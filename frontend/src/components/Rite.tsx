// Rite.tsx: the five Blood-powered effects and their settings.
// Each one is a decorative canvas: hidden from screen readers, never in the way
// of a tap, and still (not missing) when the phone asks for reduced motion.
import React, { useEffect, useRef, useState } from "react";
import {
  animate, daysSince2000, EFFECTS, effectOn, type Effect, largeText, loadRite, type Rite,
  setEffect, setLargeText, useEffectSetting, wantsStill,
} from "../lib/rite";
import { useStore } from "../store/useStore";

/** Load the module, run `setup` on the canvas, and clean up after it. */
function useRite(
  ref: React.RefObject<HTMLCanvasElement | null>,
  active: boolean,
  setup: (rite: Rite, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => () => void,
  deps: React.DependencyList,
) {
  useEffect(() => {
    if (!active) return;
    let done = false;
    let stop = () => {};
    void loadRite().then((rite) => {
      const ctx = ref.current?.getContext("2d");
      if (!done && rite && ctx) stop = setup(rite, ref.current!, ctx);
    });
    return () => { done = true; stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, ...deps]);
}

type RGB = [number, number, number];
const CRIMSON: RGB = [214, 30, 68];
const INDIGO: RGB = [96, 82, 236];
// The strongest element leads; the other dye is its opposite.
const INK: Record<string, [RGB, RGB]> = {
  Fire: [[228, 34, 58], INDIGO],
  Earth: [[176, 26, 92], [150, 104, 60]],
  Air: [[132, 120, 255], CRIMSON],
  Water: [[70, 66, 226], [156, 28, 110]],
};

export const InkWater: React.FC<{ elements: Record<string, number> }> = ({ elements }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const { on, still } = useEffectSetting("ink");
  const lead = Object.entries(elements).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Fire";

  useRite(ref, on, (rite, canvas, ctx) => {
    const n = canvas.width;
    const len = n * n * 10;
    const field = rite.take(len * 4);
    const px = rite.take(n * n * 4);
    const [a, b] = INK[lead] ?? INK.Fire;
    let next = 0;
    const step = (t: number, dt: number) => {
      if (t >= next) {
        // A fresh drop near the rim, two of the leading color to one of the other.
        const turn = Math.random() * Math.PI * 2;
        const r = 0.18 + Math.random() * 0.2;
        const major = Math.random() < 0.67;
        rite.fx.rite_drop(field, len, n, 0.5 + Math.cos(turn) * r, 0.45 + Math.sin(turn) * r,
          0.045 + Math.random() * 0.05, major ? 1.5 : 0, major ? 0 : 1.5,
          -Math.cos(turn) * 0.12, 0.1 + Math.random() * 0.2);
        next = t + 0.7 + Math.random() * 0.8;
      }
      rite.fx.rite_fluid(field, len, n, t, dt, 0.22, 0.9965);
    };
    const paint = () => {
      rite.fx.rite_paint(field, len, px, n * n * 4, n, ...a, ...b, 0.9);
      ctx.putImageData(rite.image(px, n), 0, 0);
    };
    // Start with ink already in the water, so there is no empty first second.
    for (let i = 0; i < 130; i++) step(i / 20, 1 / 20);
    next = 0;
    paint();
    const stop = still ? () => {} : animate(canvas, 24, (t, dt) => { step(t, dt); paint(); });
    return () => {
      stop();
      rite.release(field, len * 4);
      rite.release(px, n * n * 4);
    };
  }, [still, lead]);

  return on ? <canvas ref={ref} className="rite-ink" width={72} height={72} aria-hidden="true" /> : null;
};

const EMBERS = 46;

export const Candlelight: React.FC = () => {
  const smokeRef = useRef<HTMLCanvasElement>(null);
  const emberRef = useRef<HTMLCanvasElement>(null);
  const { on, still } = useEffectSetting("candles");

  useRite(smokeRef, on && !still, (rite, canvas, ctx) => {
    const spark = emberRef.current;
    const ectx = spark?.getContext("2d");
    if (!spark || !ectx) return () => {};
    const n = canvas.width;
    const len = n * n * 10;
    const field = rite.take(len * 4);
    const px = rite.take(n * n * 4);
    const parts = rite.take(EMBERS * 24);
    const seedView = rite.floats(parts, EMBERS * 6);
    for (let i = 0; i < EMBERS; i++) {
      seedView.set([Math.random() < 0.5 ? 0.1 : 0.9, 1 + Math.random(), 0, -0.05, Math.random(), Math.random()], i * 6);
    }
    // One glowing dot, drawn once and stamped for every ember.
    const dot = document.createElement("canvas");
    dot.width = dot.height = 24;
    const d = dot.getContext("2d")!;
    const glow = d.createRadialGradient(12, 12, 0, 12, 12, 12);
    glow.addColorStop(0, "rgba(255, 226, 170, 1)");
    glow.addColorStop(0.25, "rgba(255, 120, 70, 0.75)");
    glow.addColorStop(1, "rgba(163, 20, 47, 0)");
    d.fillStyle = glow;
    d.fillRect(0, 0, 24, 24);

    const size = () => {
      spark.width = Math.round(spark.clientWidth);
      spark.height = Math.round(spark.clientHeight);
    };
    size();
    let x = -9, y = -9, force = 0;
    const onMove = (e: PointerEvent) => {
      const box = spark.getBoundingClientRect();
      const nx = (e.clientX - box.left) / box.width;
      const ny = (e.clientY - box.top) / box.height;
      if (x > -1 && ny > 0) {
        const push = (v: number) => Math.max(-0.5, Math.min(0.5, v * 3));
        rite.fx.rite_drop(field, len, n, nx, ny, 0.09, 0.04, 0.02, push(nx - x), push(ny - y));
      }
      x = nx; y = ny; force = 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    window.addEventListener("resize", size);
    const stop = animate(spark, 24, (t, dt) => {
      for (const side of [0.1, 0.9]) {
        rite.fx.rite_drop(field, len, n, side + Math.sin(t * 1.3 + side * 9) * 0.012, 0.95, 0.035, 0.09, 0.05, 0, -0.02);
      }
      rite.fx.rite_fluid(field, len, n, t, dt, -0.5, 0.985);
      rite.fx.rite_paint(field, len, px, n * n * 4, n, 150, 138, 196, 120, 62, 104, 0.34);
      ctx.putImageData(rite.image(px, n), 0, 0);

      rite.fx.rite_embers(parts, EMBERS * 6, t, dt, x, y, force);
      force *= 0.94;
      const p = rite.floats(parts, EMBERS * 6);
      ectx.clearRect(0, 0, spark.width, spark.height);
      for (let i = 0; i < EMBERS; i++) {
        const o = i * 6;
        const r = 2.5 + p[o + 5] * 5;
        ectx.globalAlpha = Math.max(0, Math.sin(Math.PI * Math.min(1, p[o + 4]))) * 0.85;
        ectx.drawImage(dot, p[o] * spark.width - r, p[o + 1] * spark.height - r, r * 2, r * 2);
      }
    });
    return () => {
      stop();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      window.removeEventListener("resize", size);
      rite.release(field, len * 4);
      rite.release(px, n * n * 4);
      rite.release(parts, EMBERS * 24);
    };
  }, [still]);

  if (!on) return null;
  // Reduced motion keeps the warm glow at both sides (CSS) and nothing moves.
  return (
    <div className="rite-candles" aria-hidden="true">
      <canvas ref={smokeRef} width={56} height={56} />
      <canvas ref={emberRef} />
    </div>
  );
};

export const WindowLight: React.FC = () => {
  const ref = useRef<HTMLCanvasElement>(null);
  const { on } = useEffectSetting("light");
  const lat = useStore((s) => s.birth.lat);
  const lng = useStore((s) => s.birth.lng);

  useRite(ref, on, (rite, canvas, ctx) => {
    const n = canvas.width;
    const px = rite.take(n * n * 4);
    const out = rite.take(8);
    // The Sun moves a quarter of a degree a minute, so this is not a frame loop.
    const cast = () => {
      if (document.hidden) return;
      rite.fx.rite_sun(out, 2, daysSince2000(Date.now()), lat, lng);
      const [alt, az] = rite.floats(out, 2);
      rite.fx.rite_light(px, n * n * 4, n, alt, az);
      ctx.putImageData(rite.image(px, n), 0, 0);
      canvas.dataset.sun = alt.toFixed(1);
    };
    cast();
    const timer = window.setInterval(cast, 60_000);
    document.addEventListener("visibilitychange", cast);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", cast);
      rite.release(px, n * n * 4);
      rite.release(out, 8);
    };
  }, [lat, lng]);

  return on ? <canvas ref={ref} className="rite-light" width={160} height={160} aria-hidden="true" /> : null;
};

const ease = (x: number) => 1 - (1 - x) ** 3;

/** Pours, presses and fades whenever bookshelf.ts saves a new reading. */
export const WaxSeal: React.FC = () => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [count, setCount] = useState(0);
  useEffect(() => {
    const onSealed = () => { if (effectOn("seal")) setCount((c) => c + 1); };
    window.addEventListener("rite:sealed", onSealed);
    return () => window.removeEventListener("rite:sealed", onSealed);
  }, []);
  useEffect(() => {
    if (!count) return;
    const timer = window.setTimeout(() => setCount(0), 3200);
    return () => window.clearTimeout(timer);
  }, [count]);

  useRite(ref, count > 0, (rite, canvas, ctx) => {
    const n = canvas.width;
    const px = rite.take(n * n * 4);
    const paint = (pour: number, press: number) => {
      rite.fx.rite_wax(px, n * n * 4, n, pour, press);
      ctx.putImageData(rite.image(px, n), 0, 0);
    };
    let settled = false;
    let stop = () => {};
    if (wantsStill()) paint(1, 1);
    else {
      stop = animate(canvas, 30, (t) => {
        if (settled) return;
        paint(ease(Math.min(1, t / 0.9)), ease(Math.max(0, Math.min(1, (t - 1.0) / 0.22))));
        settled = t > 1.3;
      });
    }
    return () => { stop(); rite.release(px, n * n * 4); };
  }, [count]);

  if (!count) return null;
  return (
    <div className="rite-seal" role="status" key={count}>
      <canvas ref={ref} width={144} height={144} aria-hidden="true" />
      <span>Reading saved</span>
    </div>
  );
};

/** Ink soaks across bare vellum to uncover a card, once, as it is turned. */
export const InkReveal: React.FC<{ revealed: boolean }> = ({ revealed }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const began = useRef(revealed);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    if (revealed && !began.current && effectOn("soak") && !wantsStill()) setRunning(true);
    began.current = revealed;
  }, [revealed]);
  // Whatever happens to the animation, the card must end up uncovered.
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => setRunning(false), 1700);
    return () => window.clearTimeout(timer);
  }, [running]);

  useRite(ref, running, (rite, canvas, ctx) => {
    const n = canvas.width;
    const field = rite.take(n * n * 4);
    const px = rite.take(n * n * 4);
    rite.fx.rite_soak_seed(field, n * n, n, Math.random() * 40);
    const stop = animate(canvas, 40, (t) => {
      rite.fx.rite_soak(field, n * n, px, n * n * 4, n, Math.min(1, t / 1.25));
      ctx.putImageData(rite.image(px, n), 0, 0);
    });
    return () => {
      stop();
      rite.release(field, n * n * 4);
      rite.release(px, n * n * 4);
    };
  }, []);

  return running ? <canvas ref={ref} className="rite-soak" width={96} height={96} aria-hidden="true" /> : null;
};

export const DisplaySettings: React.FC = () => {
  const [large, setLarge] = useState(largeText);
  const [fx, setFx] = useState(() =>
    Object.fromEntries((Object.keys(EFFECTS) as Effect[]).map((e) => [e, effectOn(e)])) as Record<Effect, boolean>);
  return (
    <section className="display-settings" aria-label="Display">
      <h2 className="section" style={{ marginTop: 18 }}>Display</h2>
      <label>
        <input type="checkbox" checked={large}
          onChange={(e) => { setLarge(e.target.checked); setLargeText(e.target.checked); }} />
        <span>Large text</span>
      </label>
      {(Object.keys(EFFECTS) as Effect[]).map((e) => (
        <label key={e}>
          <input type="checkbox" checked={fx[e]}
            onChange={(ev) => { setFx({ ...fx, [e]: ev.target.checked }); setEffect(e, ev.target.checked); }} />
          <span>{EFFECTS[e]}</span>
        </label>
      ))}
    </section>
  );
};
