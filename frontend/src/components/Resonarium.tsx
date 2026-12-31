// Resonarium.tsx: a birth chart and the moving sky, to watch and to hear.
// The geometry is lib/resonarium, the picture lib/resonariumDraw, the sound
// lib/resonariumAudio. All of it runs on the device, with no AI.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localLonAt, trackEvent } from "../api/client";
import { tileWord } from "../lib/hebrew";
import { FIELD_LABELS, fieldVoices } from "../lib/natalField";
import {
  ASPECTS, canFollow, contacts, decanOf, exactBetween, nextExact, plateWeights, SKY_BODIES, turnOf,
  type Body, type Contact, type Exact, type LonAt,
} from "../lib/resonarium";
import { ResonariumVoice } from "../lib/resonariumAudio";
import { drawScene, makeBezel, type Scene } from "../lib/resonariumDraw";
import { audioSessionSupported } from "../lib/audioSession";
import { animate, loadRite, useEffectSetting, wantsStill } from "../lib/rite";
import { SEED_KEY_BY_TORUS_BODY } from "../lib/resonance";
import { getSoundtrack } from "../lib/soundtrackStore";
import { useStore } from "../store/useStore";

const JD_1970 = 2440587.5;
const toJd = (ms: number) => ms / 86_400_000 + JD_1970;
const toDate = (jd: number) => new Date((jd - JD_1970) * 86_400_000);
const isoDay = (jd: number) => toDate(jd).toISOString().slice(0, 10);

const SPEEDS = [
  { days: 1, label: "a day each second" },
  { days: 7, label: "a week each second" },
  { days: 30, label: "a month each second" },
  { days: 365, label: "a year each second" },
];
const MOTIONS = {
  flow: "Flow along the aspects",
  breathe: "Breathe through 4D",
  invert: "Turn inside out",
  still: "Hold still",
} as const;
type Motion = keyof typeof MOTIONS;

const Glyph: React.FC<{ e: Exact | Contact }> = ({ e }) => {
  const sky = typeof e.sky === "string" ? e.sky : e.sky.key;
  const natal = typeof e.natal === "string" ? e.natal : e.natal.key;
  const a = ASPECTS[e.aspect];
  return (
    <>{FIELD_LABELS[sky]} <span style={{ color: a.ink }}>{a.glyph} {a.name.toLowerCase()}</span> your {FIELD_LABELS[natal]}</>
  );
};

export const Resonarium: React.FC = () => {
  const birth = useStore((s) => s.birth);
  const chart = useStore((s) => s.chart);

  const natal = useMemo<Body[]>(() => {
    if (!chart) return [];
    const at = chart.planets.flatMap((p) => {
      const key = SEED_KEY_BY_TORUS_BODY[p.id];
      return key ? [{ key, name: p.id, lon: p.longitude }] : [];
    });
    return [...at, { key: "asc", name: "Ascendant", lon: chart.angles.ascendant },
      { key: "mc", name: "Midheaven", lon: chart.angles.midheaven }];
  }, [chart]);

  const birthJd = useMemo(() => {
    const d = new Date(0);
    d.setUTCFullYear(birth.year, birth.month - 1, birth.day);
    d.setUTCHours(birth.hour, birth.minute, 0);
    return toJd(d.getTime()) - birth.tz_offset / 24;
  }, [birth]);
  // Fixed once: the drawing and the starting date both hang on it, so a value
  // that crept forward with the clock would restart them at every render.
  const lastJd = useMemo(() => Math.max(birthJd + 100 * 365.25, toJd(Date.now()) + 20 * 365.25), [birthJd]);
  const clamp = useCallback((t: number) => Math.min(lastJd, Math.max(birthJd, t)), [birthJd, lastJd]);

  const [lonAt, setLonAt] = useState<LonAt | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [sounding, setSounding] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [shape, setShape] = useState<Scene["shape"]>("torus");
  const [motion, setMotion] = useState<Motion>(() => (wantsStill() ? "still" : "breathe"));
  // What the words on the page say. The picture moves every frame; these
  // follow a few times a second.
  const [shown, setShown] = useState<{ jd: number; now: Contact[] }>({ jd: 0, now: [] });
  const [passed, setPassed] = useState<Exact[]>([]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const plateRef = useRef<HTMLCanvasElement>(null);
  const voice = useRef<ResonariumVoice | null>(null);
  const jd = useRef(0);
  const view = useRef({ rotX: -38, rotY: 0, phase: 0 });
  const weights = useRef<number[]>([0, 0, 0, 0, 0]);
  const plate = useEffectSetting("plate");
  const live = useRef({ playing, speed, shape, motion });
  live.current = { playing, speed, shape, motion };
  const dirty = useRef(true);
  // The last frame of playback. Cleared by a jump, so nothing rings for the gap.
  const before = useRef<{ jd: number; sky: Body[] } | null>(null);
  // Not on every render: drawing updates the words, which render again.
  useEffect(() => { dirty.current = true; }, [shape, motion, playing, speed]);

  useEffect(() => {
    let gone = false;
    localLonAt(birth).then((f) => { if (!gone) setLonAt(() => f); }, (e) => { if (!gone) setErr(String(e)); });
    return () => { gone = true; };
  }, [birth]);

  // Open on whatever date the transit timeline is set to.
  useEffect(() => {
    const picked = new Date(useStore.getState().transitIso).getTime();
    jd.current = clamp(toJd(Number.isFinite(picked) ? picked : Date.now()));
    setPassed([]);
    dirty.current = true;
  }, [clamp]);

  // ── The frame loop ───────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !lonAt || !natal.length || !chart) return;
    const ascendant = chart.angles.ascendant;
    let bezel = makeBezel(10, ascendant);
    const fit = () => {
      const w = Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2));
      if (!w) return;
      canvas.width = canvas.height = w;
      bezel = makeBezel(w / 2, ascendant);
      dirty.current = true;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(canvas);
    // The first drawing may come before the text face has loaded.
    void document.fonts?.ready.then(fit);

    const skyAt = (t: number, rate: number): Body[] => SKY_BODIES.flatMap(({ key, name, speed: v }) => {
      const lon = canFollow(v, rate) ? lonAt(t, name) : null;
      return lon === null ? [] : [{ key, name, lon }];
    });
    let told = 0;

    const stop = animate(canvas, 60, (t, dt) => {
      const v = view.current;
      const { playing: go, speed: rate, shape: form, motion: how } = live.current;
      if (go) {
        jd.current = clamp(jd.current + rate * dt);
        if (jd.current >= lastJd) setPlaying(false);
      }
      const spinning = form === "torus" && how !== "still";
      if (spinning) v.phase += dt;
      if (!go && !spinning && !dirty.current) return;
      const moved = go || dirty.current;
      dirty.current = false;

      const sky = skyAt(jd.current, go ? rate : 0);
      const now = contacts(natal, sky);
      const turn = how === "flow" ? turnOf("Aleph", v.phase * 9)
        : how === "breathe" ? turnOf("Shin", 30 * Math.sin(v.phase * 0.3))
        : how === "invert" ? turnOf("Mem", v.phase * 9) : turnOf("Aleph", 0);
      drawScene(ctx, bezel, { shape: form, natal, sky, now, ascendant, turn, rotX: v.rotX, rotY: v.rotY });
      weights.current = plateWeights(now);

      if (moved) {
        voice.current?.setSky(sky.map((b) => ({
          ...b, closeness: now.find((c) => c.sky.key === b.key)?.strength ?? 0,
        })));
      }
      if (go && before.current) {
        const hits = exactBetween(before.current.jd, jd.current, natal, before.current.sky, sky, lonAt)
          // The Moon makes one every few hours: keep only its meetings.
          .filter((e) => e.sky !== "moon" || e.aspect === 0);
        if (hits.length) {
          const latest = hits.reverse();
          voice.current?.ring(ASPECTS[latest[0].aspect].angle);
          setPassed((p) => [...latest, ...p].slice(0, 8));
        }
      }
      before.current = go ? { jd: jd.current, sky } : null;
      if (moved && (!go || t - told > 0.25)) { told = t; setShown({ jd: jd.current, now: now.slice(0, 6) }); }
    }, Infinity);
    return () => { stop(); watch.disconnect(); };
  }, [lonAt, natal, chart, clamp, lastJd]);

  // ── The sound plate, drawn by Blood ──────────────────────────────────────
  const ready = !!lonAt && natal.length > 0;
  useEffect(() => {
    const canvas = plateRef.current;
    const ctx = canvas?.getContext("2d");
    if (!plate.on || !canvas || !ctx) return;
    let stop = () => {}, gone = false;
    void loadRite().then((rite) => {
      if (!rite || gone) return;
      const n = canvas.width;
      const w = rite.take(20), px = rite.take(n * n * 4);
      const eased = [0, 0, 0, 0, 0];
      const halt = animate(canvas, 15, (t, dt) => {
        // Eased, so a passing planet swells the pattern and never flashes it.
        const k = plate.still ? 1 : 1 - Math.exp(-dt * 2.5);
        weights.current.forEach((x, i) => { eased[i] += (x - eased[i]) * k; });
        rite.floats(w, 5).set(eased);
        rite.fx.rite_plate(w, 5, px, n * n * 4, n, plate.still ? 0 : t * 0.8);
        ctx.putImageData(rite.image(px, n), 0, 0);
      });
      stop = () => { halt(); rite.release(w, 20); rite.release(px, n * n * 4); };
    });
    return () => { gone = true; stop(); };
  }, [plate.on, plate.still, ready]);

  // ── Sound ────────────────────────────────────────────────────────────────
  const hush = useCallback(() => {
    void voice.current?.stop();
    voice.current = null;
    setSounding(false);
  }, []);
  useEffect(() => hush, [hush, chart]);
  const sound = async () => {
    if (!chart) return;
    try {
      const { spec, seed_keys } = getSoundtrack(birth, chart);
      const v = await ResonariumVoice.start(spec, fieldVoices(spec.bedrock_hz, new Set(seed_keys)));
      if (!v) { setErr("This device cannot play sound here."); return; }
      if (!canvasRef.current) { void v.stop(); return; }   // left while it was starting
      voice.current = v;
      dirty.current = true;
      setSounding(true);
      trackEvent("resonarium_sound");
    } catch (e) { setErr(String(e)); }
  };

  const goTo = (t: number) => { jd.current = clamp(t); before.current = null; dirty.current = true; setShown((s) => ({ ...s, jd: jd.current })); };
  const seekNext = () => {
    const hit = lonAt && nextExact(jd.current, natal, lonAt);
    if (!hit) return;
    setPlaying(false);
    goTo(hit.jd);
    voice.current?.ring(ASPECTS[hit.aspect].angle);
    setPassed((p) => [hit, ...p].slice(0, 8));
  };

  // ── Turning it by hand ───────────────────────────────────────────────────
  const drag = useRef<{ x: number; y: number } | null>(null);
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    view.current.rotY += (e.clientX - drag.current.x) * 0.4;
    view.current.rotX += (e.clientY - drag.current.y) * 0.4;
    drag.current = { x: e.clientX, y: e.clientY };
    dirty.current = true;
  };

  if (!chart) return <p className="arc-empty">Cast a chart first. The Resonarium sets it in motion.</p>;

  const hidden = playing ? SKY_BODIES.filter((b) => !canFollow(b.speed, speed)) : [];
  const age = (shown.jd - birthJd) / 365.25;
  const lead = shown.now[0];
  const tile = lead && tileWord(lead.natal.lon, lead.sky.lon);

  return (
    <div className="resonarium">
      <div className="reso-stage">
        <canvas ref={plateRef} className="reso-plate" width={160} height={160} aria-hidden="true" />
        <canvas
          ref={canvasRef}
          className="reso-canvas"
          role="img"
          aria-label={`Your birth chart and the sky on ${shown.jd ? isoDay(shown.jd) : "the chosen day"}, as a ${shape === "torus" ? "torus" : "dial"}. The closest aspects are listed below.`}
          onPointerDown={(e) => { if (shape === "torus") { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); } }}
          onPointerMove={onMove}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
        />
        {!ready && !err && <p className="reso-wait">Winding the gears…</p>}
      </div>

      <p className="reso-date">
        <b>{shown.jd ? toDate(shown.jd).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) : " "}</b>
        {shown.jd > 0 && <span> age {Math.max(0, age).toFixed(1)}</span>}
      </p>
      <input
        type="range" className="reso-time" aria-label="Date, from birth onward"
        min={birthJd} max={lastJd} step={1} value={shown.jd || birthJd}
        onChange={(e) => goTo(Number(e.target.value))}
      />

      <div className="reso-controls">
        <button className="arc-draw-btn" disabled={!ready} aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>
          {playing ? "◼ Pause" : "▶ Play time"}
        </button>
        {audioSessionSupported() && (
          <button className="ghost" disabled={!ready} aria-pressed={sounding} onClick={() => (sounding ? hush() : void sound())}>
            {sounding ? "◼ Silence" : "♪ Sound"}
          </button>
        )}
        <button className="ghost" disabled={!ready} onClick={() => goTo(birthJd)}>Birth</button>
        <button className="ghost" disabled={!ready} onClick={() => goTo(toJd(Date.now()))}>Today</button>
        <button className="ghost" disabled={!ready} onClick={seekNext}>Next exact aspect ›</button>
      </div>
      <div className="reso-controls">
        <label>Speed
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {SPEEDS.map((s) => <option key={s.days} value={s.days}>{s.label}</option>)}
          </select>
        </label>
        <label>Shape
          <select value={shape} onChange={(e) => setShape(e.target.value as Scene["shape"])}>
            <option value="torus">4D torus</option>
            <option value="dial">Flat dial</option>
          </select>
        </label>
        {shape === "torus" && (
          <label>4D motion
            <select value={motion} onChange={(e) => setMotion(e.target.value as Motion)}>
              {Object.entries(MOTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        )}
      </div>

      {err && <p className="arc-error">{err}</p>}
      {hidden.length > 0 && (
        <p className="reso-note">Too fast to follow at this speed, so hidden: {hidden.map((b) => b.name).join(", ")}.</p>
      )}

      <div className="reso-lists">
        <section>
          <h3>In force now</h3>
          {shown.now.length === 0 && <p>No close aspects at this moment.</p>}
          <ul>
            {shown.now.map((c) => (
              <li key={`${c.sky.key}${c.natal.key}${c.aspect}`}><Glyph e={c} /> <small>{c.orb.toFixed(1)}° from exact</small></li>
            ))}
          </ul>
          {tile && (
            <p className="reso-note">
              Closest pair in letters: <b lang="he">{tile.word}</b>, {tile.theta.name} ({tile.theta.value}) and {tile.phi.name} ({tile.phi.value}).
              Gematria <b>{tile.value}</b>. {FIELD_LABELS[lead.sky.key]} stands in decan {decanOf(lead.sky.lon)} of 36.
            </p>
          )}
        </section>
        <section>
          <h3>Just became exact</h3>
          {passed.length === 0 && <p>Play time, or jump to the next one.</p>}
          <ul>
            {passed.map((e) => (
              <li key={`${e.jd}${e.sky}${e.natal}${e.aspect}`}>
                <button className="reso-jump" onClick={() => { setPlaying(false); goTo(e.jd); }}><Glyph e={e} /> <small>{isoDay(e.jd)}</small></button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <details className="reso-help">
        <summary>How to read it</summary>
        <p>
          Brass rings are your birth planets and never move. Red rings are the planets in the sky, and they
          slide as time passes. Where a red ring crosses a brass one, that planet is meeting that part of
          your chart. The bright curve is the zodiac: a red planet passing a brass one there is a conjunction.
          The other curves are oppositions, trines, squares and sextiles, and a crossing glows as it comes exact.
        </p>
        <p>
          You hear the same thing. Your birth chart holds a quiet chord, and each sky planet glides along one
          scale, an octave for every half turn. A conjunction slows to one tone, an opposition lands on the
          octave, and a bell marks each aspect. The pattern behind takes its symmetry from the aspects in force.
        </p>
        <p>
          The case is modelled on the Antikythera mechanism, a Greek bronze calculator of the sky. Its scale
          carries the 36 decans that came into the zodiac from Egypt. Each gear turns with one planet: Saturn,
          the Sun, Jupiter and Mars.
        </p>
      </details>
      <p className="reso-note">A symbolic mirror, not a prediction. Worked out on your device.</p>
    </div>
  );
};
