// store/useStore.ts — central Zustand state for the observatory.
import { create } from "zustand";
import {
  aiAsk,
  aiAskStream,
  aiSuggestions,
  fetchTransits,
  generateChart,
  localChart,
  type AIResult,
} from "../api/client";
import { replayLookup, replayStore } from "../lib/replay";
const LAST_CHART_KEY = "aae.last_chart";
const ASK_QUEUE_KEY = "aae.ask_queue";
const OFFLINE_PREF_KEY = "aae.prefer_offline";

/** Persisted so a deliberate choice survives a reload — a preference the reader
 *  has to re-make every visit is one they will stop making. */
function loadOfflinePref(): boolean {
  try {
    return localStorage.getItem(OFFLINE_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

import type {
  BirthInput,
  ChartResponse,
  Lens,
  LayerState,
  MarginNote,
  Selection,
  TransitResponse,
} from "../types";
import { trackEvent } from "../api/client";
import { toDatetimeLocal } from "../lib/datetime";
import { decodeBirthShare, extractChartToken } from "../lib/shareChart";
import { sameBirth } from "../lib/birthIdentity";

// The neutral settings a chart falls back to when nobody has chosen any:
// Greenwich, UTC, Placidus, tropical. Kept as the base for the arrival sky
// below (Track E-1) — it is also still an obviously-synthetic sample moment,
// distinct from PLACEHOLDER_BIRTH so personal forecast features stay active.
export const DEFAULT_BIRTH: BirthInput = {
  year: 2000,
  month: 1,
  day: 1,
  hour: 12,
  minute: 0,
  second: 0,
  lat: 51.4826, // Greenwich
  lng: 0.0,
  tz_offset: 0, // UTC
  house_system: "P",
  zodiac: "tropical",
  ayanamsha: 1,
  label: "Sample · 2000-01-01",
};

// Track E-1, the threshold: a first-time visitor meets the instrument already
// running rather than a form. "The sky right now" is just a chart whose moment
// is the present one — no new engine, no new endpoint, the same cast the
// observatory always did.
//
// Quantised to the minute on purpose. The moment doubles as the offline
// cache key (sameBirth), and a to-the-second moment would miss its own cache on
// every reload; to-the-minute means a reload inside the same minute is a hit.
// Local clock fields + the browser's real offset, so the instant is genuinely
// now and the displayed time matches the visitor's own clock.
export const SKY_LABEL = "The sky right now";

export function currentSkyBirth(now: Date = new Date()): BirthInput {
  return {
    ...DEFAULT_BIRTH,
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
    second: 0,
    tz_offset: -now.getTimezoneOffset() / 60,
    label: SKY_LABEL,
  };
}

// A distinct reference chart (Einstein — public natal data) used only to detect
// the "no personal chart cast yet" state. The synthetic default above differs
// from this, so personal forecast features stay active for the demo chart.
export const PLACEHOLDER_BIRTH: BirthInput = {
  year: 1879, month: 3, day: 14, hour: 11, minute: 30, second: 0,
  lat: 48.4011, lng: 9.9876, tz_offset: 0.67,
  house_system: "P", zodiac: "tropical", ayanamsha: 1, label: "",
};

// Offline app shell (MOBILE_ROADMAP §7.4): the last successful cast persists
// so a network-dead reload still boots a living observatory. The label is
// excluded — it's cosmetic, not chart-determining.
// The field list and the comparison live in lib/birthIdentity.ts — three
// copies of "which fields make this the same chart" is three chances for two
// surfaces to disagree about whether a stored artifact belongs to the chart
// on screen.

function readLastChart(): { birth: BirthInput; chart: ChartResponse } | null {
  try {
    const raw = localStorage.getItem(LAST_CHART_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

interface AstroState {
  // Inputs
  birth: BirthInput;
  lens: Lens;
  layers: LayerState;

  // Data
  // Track E-1: true while the wheel is showing the live sky rather than a chart
  // anyone asked for — the threshold state, before any birth data exists.
  isCurrentSky: boolean;
  chart: ChartResponse | null;
  chartFromCache: boolean; // chart from offline fallback (cache or on-device), not the API
  chartFromLocal: boolean; // chart computed on-device by @astra/core
  transit: TransitResponse | null;
  transitIso: string; // ISO datetime for the slider

  // UI
  selection: Selection | null;
  hovered: Selection | null;
  // Track R (R-2): the margin glass. Chapters publish their selection here;
  // DetailPanel renders it, falling back to chart detail when null (chapter I).
  marginContent: MarginNote | null;
  loading: boolean;
  error: string | null;
  autoSpeak: boolean; // read each new interpretation aloud automatically
  /** Reader has ASKED for the deterministic engine: free, instant, private,
   *  reproducible. Distinct from being pushed there by the spend cap. */
  preferOffline: boolean;

  // AI
  aiResult: AIResult | null;
  aiLoading: boolean;
  aiStreaming: boolean;
  queuedAsks: number; // asks captured while offline, awaiting reconnection

  // Actions
  setBirth: (b: Partial<BirthInput>) => void;
  setLens: (l: Lens) => void;
  toggleLayer: (k: keyof LayerState) => void;
  select: (s: Selection | null) => void;
  setMargin: (m: MarginNote | null) => void;
  hover: (s: Selection | null) => void;
  setTransitIso: (iso: string) => void;
  toggleAutoSpeak: () => void;

  generate: () => Promise<void>;
  loadTransit: (iso: string) => Promise<void>;
  ask: (query: string, depth?: "quick" | "deep") => Promise<void>;
  toggleOfflineMode: () => void;
  flushAskQueue: () => Promise<void>;
  suggest: () => Promise<void>;

  /** Show and keep a reading the reader's own AI app wrote. */
  keepOwnReading: (query: string, text: string, app: string) => void;
}

const EMPTY_RESULT: AIResult = {
  interpretation: "",
  source: "llm",
  model: "",
  provider: undefined,
};

// Offline ask queue — persisted so a reflection typed with no connection
// survives reload and fires when the network returns (flushAskQueue).
interface QueuedAsk {
  query: string;
  depth: "quick" | "deep";
  lens: Lens;
  selType: Selection["type"] | null;
  selId: string | null;
}
const loadAskQueue = (): QueuedAsk[] => {
  try { return JSON.parse(localStorage.getItem(ASK_QUEUE_KEY) || "[]"); } catch { return []; }
};
const saveAskQueue = (q: QueuedAsk[]) => {
  try { localStorage.setItem(ASK_QUEUE_KEY, JSON.stringify(q)); } catch { /* best-effort */ }
};
// Guards against two 'online'/startup triggers draining the queue concurrently
// (which would double-send the head entry).
let flushing = false;
// A fetch that fails because we're offline throws a TypeError, not an HTTP status.
const isOfflineError = (msg: string) =>
  !navigator.onLine || /failed to fetch|networkerror|load failed/i.test(msg);

// Shared-chart import: a `?chart=<token>` link (or a share_target payload whose
// `text`/`url` embeds one) decodes into a BirthInput used as the initial cast.
// Scrubbed from the address bar so a reload doesn't re-import stale data.
const SHARED_BIRTH: BirthInput | null = (() => {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = extractChartToken(
      params.get("chart") ?? params.get("text") ?? params.get("url")
    );
    if (!token) return null;
    const birth = decodeBirthShare(token);
    for (const k of ["chart", "text", "url", "title"]) params.delete(k);
    const rest = params.toString();
    window.history.replaceState(
      null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
    if (birth) trackEvent("chart_shared_in");
    return birth;
  } catch {
    return null;
  }
})();

// What the observatory opens on, in order of precedence: a shared chart link,
// then whatever this browser last cast (a returning visitor keeps their sky —
// and it keeps the offline cache key stable across a reload), and only on a
// genuinely new browser, the sky as it is right now.
const ARRIVAL: { birth: BirthInput; isSky: boolean } = (() => {
  if (SHARED_BIRTH) return { birth: SHARED_BIRTH, isSky: false };
  const last = readLastChart();
  if (last?.birth) return { birth: last.birth, isSky: last.birth.label === SKY_LABEL };
  return { birth: currentSkyBirth(), isSky: true };
})();

export const useStore = create<AstroState>((set, get) => ({
  birth: ARRIVAL.birth,
  isCurrentSky: ARRIVAL.isSky,
  lens: "psychological",
  layers: {
    zodiac: true,
    houses: true,
    planets: true,
    aspects: true,
    transits: false,
    minorAspects: false,
  },

  chart: null,
  chartFromCache: false,
  chartFromLocal: false,
  transit: null,
  transitIso: toDatetimeLocal(new Date()),

  selection: null,
  hovered: null,
  marginContent: null,
  loading: false,
  error: null,
  autoSpeak: false,
  preferOffline: loadOfflinePref(),

  aiResult: null,
  aiLoading: false,
  aiStreaming: false,
  queuedAsks: loadAskQueue().length,

  // Any birth data someone actually chose ends the threshold state — the wheel
  // stops being "the sky right now" the moment it becomes somebody's chart.
  setBirth: (b) =>
    set((s) => {
      const birth = { ...s.birth, ...b };
      // Typing over the date, time or place makes it somebody's chart, so the
      // "right now" label cannot stay on it. House system and zodiac can change.
      const moved = (["year", "month", "day", "hour", "minute", "tz_offset", "lat", "lng"] as const)
        .some((k) => birth[k] !== s.birth[k]);
      if (moved && b.label === undefined && birth.label === SKY_LABEL) birth.label = "";
      return { birth, isCurrentSky: birth.label === SKY_LABEL };
    }),
  setLens: (lens) => { set({ lens }); trackEvent("lens_changed", { lens }); },
  toggleLayer: (k) =>
    set((s) => ({ layers: { ...s.layers, [k]: !s.layers[k] } })),
  select: (selection) => {
    set({ selection, aiResult: null });
    if (selection) trackEvent("element_selected", { type: selection.type, id: selection.id });
  },
  setMargin: (marginContent) => set({ marginContent }),
  hover: (hovered) => set({ hovered }),
  setTransitIso: (transitIso) => set({ transitIso }),
  toggleAutoSpeak: () => set((s) => ({ autoSpeak: !s.autoSpeak })),
  toggleOfflineMode: () =>
    set((s) => {
      const preferOffline = !s.preferOffline;
      try {
        localStorage.setItem(OFFLINE_PREF_KEY, preferOffline ? "1" : "0");
      } catch {
        /* private mode / quota — the preference simply won't persist */
      }
      return { preferOffline };
    }),

  generate: async () => {
    set({ loading: true, error: null });
    try {
      const chart = await generateChart(get().birth);
      set({ chart, loading: false, selection: null, marginContent: null, transit: null,
            chartFromCache: false, chartFromLocal: false });
      try {
        localStorage.setItem(LAST_CHART_KEY, JSON.stringify({ birth: get().birth, chart }));
      } catch {
        /* storage full or sandboxed — the offline cache is best-effort */
      }
    } catch (e) {
      // Offline degradation ladder. 1) The last successful cast of the SAME
      // birth data is the best offline chart (full body set) — restore it.
      const cached = readLastChart();
      if (cached && sameBirth(cached.birth, get().birth)) {
        set({ chart: cached.chart, loading: false, error: null, selection: null,
              marginContent: null, transit: null, chartFromCache: true, chartFromLocal: false });
        return;
      }
      // 2) No cache for this birth — cast it on-device with @astra/core
      // (full body set via the bundled WASM Swiss engine). Genuinely offline-capable, any birth data.
      try {
        const chart = await localChart(get().birth);
        set({ chart, loading: false, error: null, selection: null,
              marginContent: null, transit: null, chartFromCache: true, chartFromLocal: true });
        return;
      } catch {
        /* local engine unavailable — fall through to the error */
      }
      set({ loading: false, error: (e as Error).message });
    }
  },

  loadTransit: async (iso) => {
    // Keep transitIso in local datetime-local format: a raw toISOString()
    // value (trailing seconds + "Z") blanks <input type="datetime-local">.
    set({ transitIso: toDatetimeLocal(iso) });
    try {
      const transit = await fetchTransits(get().birth, new Date(iso).toISOString());
      set({ transit });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  ask: async (query, depth = "quick") => {
    const { chart, birth, lens, selection, preferOffline } = get();
    if (!chart) return;
    // REPLAY. The same question, of the same chart, must come
    // back as the same reading — a second answer to one question is a
    // contradiction here, not a cache miss. Checked before the spend, so it also
    // costs nothing. Offline-by-choice skips it: that path is already
    // deterministic and free, and a stored model reading would quietly override
    // the engine the reader asked for.
    const replayInputs = { birth, query, lens, depth, selection };
    if (!preferOffline) {
      const remembered = await replayLookup(replayInputs);
      if (remembered) {
        set({ aiResult: remembered, aiLoading: false, aiStreaming: false });
        return;
      }
    }

    set({ aiLoading: true, aiStreaming: true, aiResult: null });
    let acc = "";
    let meta: Partial<AIResult> = {};
    try {
      await aiAskStream(query, chart, lens, selection, depth, {
        onMeta: (m) => {
          meta = { provider: m.provider as AIResult["provider"], model: m.model };
          set({ aiResult: { ...EMPTY_RESULT, ...meta } });
        },
        onChunk: (t) => {
          acc += t;
          // First token arrived — drop the spinner, show streaming text.
          set((s) => ({
            aiLoading: false,
            aiResult: { ...EMPTY_RESULT, ...meta, ...s.aiResult, interpretation: acc },
          }));
        },
        onDone: (d) => {
          const finished = {
            ...EMPTY_RESULT,
            ...meta,
            ...d,
            interpretation: acc || (d.interpretation ?? ""),
          } as AIResult;
          set({ aiResult: finished, aiStreaming: false, aiLoading: false });
          // Fire-and-forget: a replay write must never delay the reading or
          // fail the ask.
          void replayStore(replayInputs, finished);
        },
        onError: (msg) => set({ error: msg, aiStreaming: false, aiLoading: false }),
      }, undefined, preferOffline);
    } catch (e) {
      // Network/abort — fall back to the non-streaming endpoint once.
      try {
        const aiResult = await aiAsk(
          query, chart, lens, selection, depth, preferOffline);
        set({ aiResult, aiLoading: false, aiStreaming: false });
        void replayStore(replayInputs, aiResult);
      } catch (e2) {
        const msg = (e2 as Error).message;
        if (isOfflineError(msg)) {
          // Offline: capture the ask so it fires when the network returns,
          // rather than surfacing a dead-end error.
          const q = loadAskQueue();
          q.push({ query, depth, lens, selType: selection?.type ?? null, selId: selection?.id ?? null });
          saveAskQueue(q);
          set({ aiLoading: false, aiStreaming: false, queuedAsks: q.length });
          trackEvent("ask_queued_offline");
        } else {
          set({ aiLoading: false, aiStreaming: false, error: msg });
        }
      }
    }
  },

  // Drain the offline ask queue oldest-first. Called on the window 'online'
  // event and at startup. We don't trust navigator.onLine (it tracks a network
  // interface, not real reachability, and can lag the event) — we just attempt
  // the send and stop on the first genuine network failure, keeping the queue.
  flushAskQueue: async () => {
    if (flushing) return;
    const { chart } = get();
    if (!chart) return; // need a cast to interpret against
    if (loadAskQueue().length === 0) return;
    flushing = true;
    try {
      let q = loadAskQueue();
      while (q.length > 0) {
        const item = q[0];
        const selection = item.selType
          ? ({ type: item.selType, id: item.selId } as Selection)
          : null;
        try {
          const aiResult = await aiAsk(item.query, chart, item.lens, selection, item.depth);
          set({ aiResult });
        } catch {
          break; // still offline or the server is down: keep the queue
        }
        q = loadAskQueue();
        q.shift();
        saveAskQueue(q);
        set({ queuedAsks: q.length });
      }
    } finally {
      flushing = false;
    }
  },

  suggest: async () => {
    const { chart, lens } = get();
    if (!chart) return;
    set({ aiLoading: true, aiResult: null });
    try {
      const aiResult = await aiSuggestions(chart, lens);
      set({ aiResult, aiLoading: false });
    } catch (e) {
      set({ aiLoading: false, error: (e as Error).message });
    }
  },

  keepOwnReading: (query, text, app) => {
    const { birth, lens, selection } = get();
    const reading: AIResult = { interpretation: text, source: "llm", model: app, provider: "own" };
    set({ aiResult: reading, aiLoading: false, aiStreaming: false, error: null });
    void replayStore({ birth, query, lens, depth: "quick", selection }, reading);
  },
}));

