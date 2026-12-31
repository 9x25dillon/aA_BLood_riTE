// rite.ts: loads the Blood effects (effects/rite.blood, prebuilt as
// src/effects/rite.wasm) and holds the reader's display settings.
//
// Everything here is decoration. If WebAssembly, the file or the canvas is
// missing, callers get null and the page simply stays still.
import { useEffect, useState } from "react";
import riteUrl from "../effects/rite.wasm?url";

interface Exports {
  memory: WebAssembly.Memory;
  rite_fluid(p: number, len: number, n: number, t: number, dt: number, lift: number, fade: number): number;
  rite_drop(p: number, len: number, n: number, x: number, y: number, radius: number, a: number, b: number, vx: number, vy: number): number;
  rite_paint(p: number, len: number, px: number, pxLen: number, n: number,
    r1: number, g1: number, b1: number, r2: number, g2: number, b2: number, strength: number): number;
  rite_embers(p: number, len: number, t: number, dt: number, x: number, y: number, force: number): number;
  rite_sun(out: number, len: number, days: number, lat: number, lng: number): number;
  rite_light(px: number, len: number, n: number, alt: number, az: number): number;
  rite_wax(px: number, len: number, n: number, pour: number, press: number): number;
  rite_soak_seed(f: number, len: number, n: number, seed: number): number;
  rite_plate(w: number, len: number, px: number, pxLen: number, n: number, t: number): number;
  rite_soak(f: number, len: number, px: number, pxLen: number, n: number, progress: number): number;
}

export interface Rite {
  fx: Exports;
  /** Borrow memory for an effect; `release` hands it to the next one. */
  take(bytes: number): number;
  release(ptr: number, bytes: number): void;
  floats(ptr: number, count: number): Float32Array;
  image(ptr: number, n: number): ImageData;
}

let loading: Promise<Rite | null> | null = null;

export function loadRite(): Promise<Rite | null> {
  loading ??= (async () => {
    try {
      const bytes = await (await fetch(riteUrl)).arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      const fx = instance.exports as unknown as Exports;
      const free = new Map<number, number[]>();
      const pages = (b: number) => Math.ceil(b / 65536);
      return {
        fx,
        take(b) {
          const ptr = free.get(pages(b))?.pop() ?? fx.memory.grow(pages(b)) * 65536;
          new Uint8Array(fx.memory.buffer, ptr, b).fill(0);
          return ptr;
        },
        release(ptr, b) {
          const k = pages(b);
          free.set(k, [...(free.get(k) ?? []), ptr]);
        },
        // Views are made fresh each time: growing memory detaches old ones.
        floats: (ptr, count) => new Float32Array(fx.memory.buffer, ptr, count),
        image: (ptr, n) =>
          new ImageData(new Uint8ClampedArray(fx.memory.buffer as ArrayBuffer, ptr, n * n * 4), n, n),
      } satisfies Rite;
    } catch {
      return null;
    }
  })();
  return loading;
}

// ── Settings ────────────────────────────────────────────────────────────────

export const EFFECTS = {
  ink: "Ink behind the wheel",
  candles: "Candle smoke and embers",
  light: "Sunlight through the window",
  seal: "Wax seal on saved readings",
  soak: "Ink reveal on tarot cards",
  plate: "Sound pattern in the Resonarium",
} as const;
export type Effect = keyof typeof EFFECTS;

const key = (name: Effect | "large_text") => `aae.fx.${name}`;
const CHANGED = "rite:settings";

const read = (k: string): string | null => {
  try { return localStorage.getItem(k); } catch { return null; }
};
const write = (k: string, on: boolean) => {
  try { localStorage.setItem(k, on ? "1" : "0"); } catch { /* private mode: lasts until reload */ }
  window.dispatchEvent(new Event(CHANGED));
};

export const effectOn = (e: Effect): boolean => read(key(e)) !== "0";
export const setEffect = (e: Effect, on: boolean): void => write(key(e), on);

export const largeText = (): boolean => read(key("large_text")) === "1";
export function setLargeText(on: boolean): void {
  write(key("large_text"), on);
  document.documentElement.toggleAttribute("data-large-text", on);
}
/** Called before the first render, so text never jumps size after it. */
export const applyLargeText = (): void => {
  document.documentElement.toggleAttribute("data-large-text", largeText());
};

const stillQuery = () => window.matchMedia("(prefers-reduced-motion: reduce)");
export const wantsStill = (): boolean => stillQuery().matches;

/** Live settings for one effect: is it on, and must it hold still? */
export function useEffectSetting(e: Effect): { on: boolean; still: boolean } {
  const [state, setState] = useState(() => ({ on: effectOn(e), still: wantsStill() }));
  useEffect(() => {
    const q = stillQuery();
    const sync = () => setState({ on: effectOn(e), still: q.matches });
    window.addEventListener(CHANGED, sync);
    q.addEventListener("change", sync);
    return () => {
      window.removeEventListener(CHANGED, sync);
      q.removeEventListener("change", sync);
    };
  }, [e]);
  return state;
}

// ── Frame loop ──────────────────────────────────────────────────────────────

/** Average cost, in ms, an effect may spend per frame before it is stopped. */
export const FRAME_BUDGET_MS = 7;

/** Run `draw` at up to `fps`. Sleeps while the app is in the background or the
 *  canvas is off screen, and gives up on a device too slow for it, leaving the
 *  last frame as a still picture. Something the reader started by hand passes
 *  `budget` Infinity so it never gives up. Returns a stop function. */
export function animate(
  el: Element, fps: number, draw: (t: number, dt: number) => void, budget = FRAME_BUDGET_MS,
): () => void {
  let raf = 0, last = 0, t = 0, spent = 0, frames = 0;
  let seen = true, dead = false;
  const step = (now: number) => {
    raf = requestAnimationFrame(step);
    if (now - last < 1000 / fps - 4) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    t += dt;
    const from = performance.now();
    draw(t, dt);
    spent += performance.now() - from;
    if (++frames === 90) {
      if (spent / frames > budget) { dead = true; wake(); }
      spent = frames = 0;
    }
  };
  const wake = () => {
    cancelAnimationFrame(raf);
    if (!dead && seen && !document.hidden) raf = requestAnimationFrame(step);
  };
  const watch = new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); });
  watch.observe(el);
  document.addEventListener("visibilitychange", wake);
  wake();
  return () => {
    dead = true;
    cancelAnimationFrame(raf);
    watch.disconnect();
    document.removeEventListener("visibilitychange", wake);
  };
}

/** Days since noon on 1 January 2000 UTC, which is what rite_sun expects. */
export const daysSince2000 = (ms: number): number => (ms - Date.UTC(2000, 0, 1, 12)) / 86_400_000;
