// resonariumDraw.ts: draws the Resonarium as a bronze sky-calculator.
//
// The frame follows the Antikythera mechanism, a Greek geared calendar of the
// sky: a zodiac scale with pointers, over gears. The scale carries the 36
// decans that Egypt gave the zodiac, and a Greek key runs round the rim. The
// gears are not ornament: each turns with the planet it is named for.
import { glyphText, lonToAngle, SIGN_GLYPHS } from "./astro";
import { FIELD_GLYPHS } from "./natalField";
import { ASPECTS, onTorus, type Body, type Contact, type Turn } from "./resonarium";
import { project, type Camera } from "./torus";

export interface Scene {
  shape: "torus" | "dial";
  natal: readonly Body[];
  sky: readonly Body[];
  now: readonly Contact[];
  ascendant: number;
  turn: Turn;
  rotX: number;
  rotY: number;
}

const BRASS = "#d2ab62", BRIGHT = "#f7e6bf", BONE = "#f1e6d8", SKY = "#ff8292";
const GLYPH_FONT = '"Noto Sans Symbols 2", "Noto Sans Symbols", "Segoe UI Symbol", "Apple Symbols", serif';
const TAU = Math.PI * 2;

const polar = (r: number, a: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];

function bronze(ctx: CanvasRenderingContext2D, r: number): CanvasGradient {
  const g = ctx.createLinearGradient(-r, -r, r, r);
  g.addColorStop(0, "#8d6a33"); g.addColorStop(0.3, "#e0bd78");
  g.addColorStop(0.55, "#80602d"); g.addColorStop(0.8, "#cfa65c"); g.addColorStop(1, "#5f4520");
  return g;
}

/** The part that never moves, so it is drawn once: rim, Greek key, rivets,
 *  sign scale and decans. `R` is the outer radius in real pixels. */
export function makeBezel(R: number, ascendant: number): HTMLCanvasElement {
  medallions.clear();   // a new size, or the text face has just loaded
  const c = document.createElement("canvas");
  c.width = c.height = Math.ceil(R * 2);
  const ctx = c.getContext("2d")!;
  ctx.translate(R, R);
  const ring = (r0: number, r1: number, fill: string | CanvasGradient) => {
    ctx.beginPath();
    ctx.arc(0, 0, r1, 0, TAU);
    ctx.arc(0, 0, r0, 0, TAU, true);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  ring(R * 0.925, R * 0.995, bronze(ctx, R));
  ring(R * 0.79, R * 0.925, "rgba(20, 13, 34, 0.94)");
  ring(R * 0.778, R * 0.79, bronze(ctx, R));

  // Greek key, cut into the bronze.
  const keys = 60, step = TAU / keys, lo = 0.938 * R, hi = 0.982 * R, mid = (lo + hi) / 2;
  ctx.strokeStyle = "rgba(28, 14, 12, 0.85)";
  ctx.lineWidth = Math.max(1, R * 0.0055);
  ctx.beginPath();
  for (let i = 0; i < keys; i++) {
    const a = i * step;
    const at = (r: number, f: number) => polar(r, a + step * f);
    const path = [at(lo, 0), at(hi, 0), at(hi, 0.78), at(mid - R * 0.006, 0.78), at(mid - R * 0.006, 0.36),
      at(mid + R * 0.008, 0.36), at(mid + R * 0.008, 0.56)];
    path.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.moveTo(...at(lo, 0)); ctx.lineTo(...at(lo, 1));
  }
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let deg = 0; deg < 360; deg += 2.5) {
    const a = lonToAngle(deg, ascendant);
    const sign = deg % 30 === 0, decan = deg % 10 === 0;
    ctx.strokeStyle = sign ? BRIGHT : BRASS;
    ctx.globalAlpha = sign ? 1 : decan ? 0.8 : 0.35;
    ctx.lineWidth = Math.max(1, R * (sign ? 0.006 : 0.003));
    ctx.beginPath();
    ctx.moveTo(...polar(R * 0.79, a));
    ctx.lineTo(...polar(R * (sign ? 0.925 : decan ? 0.825 : 0.805), a));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = BRIGHT;
  ctx.font = `${Math.round(R * 0.075)}px ${GLYPH_FONT}`;
  SIGN_GLYPHS.forEach((g, i) => {
    const [x, y] = polar(R * 0.872, lonToAngle(i * 30 + 15, ascendant));
    ctx.fillText(glyphText(g), x, y);
  });
  return c;
}

const gearPaths = new Map<number, Path2D>();
/** A spoked wheel of radius 1, triangular teeth like the ancient ones. */
function gear(teeth: number): Path2D {
  let p = gearPaths.get(teeth);
  if (p) return p;
  p = new Path2D();
  for (let i = 0; i <= teeth * 2; i++) {
    const [x, y] = polar(i % 2 ? 0.94 : 1, (i / (teeth * 2)) * TAU);
    if (i) p.lineTo(x, y); else p.moveTo(x, y);
  }
  p.moveTo(0.82, 0); p.arc(0, 0, 0.82, 0, TAU);
  p.moveTo(0.16, 0); p.arc(0, 0, 0.16, 0, TAU);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    for (const w of [-1, 1]) {
      p.moveTo(...polar(0.16, a + w * 0.4));
      p.lineTo(...polar(0.82, a + w * 0.07));
    }
  }
  gearPaths.set(teeth, p);
  return p;
}

/** Where each gear sits, in units of the inner radius. */
const GEARS = [
  { key: "saturn", x: 0, y: 0, r: 0.93, teeth: 96 },
  { key: "sun", x: -0.42, y: 0.36, r: 0.4, teeth: 48 },
  { key: "jupiter", x: 0.47, y: 0.33, r: 0.34, teeth: 40 },
  { key: "mars", x: 0.16, y: -0.58, r: 0.28, teeth: 32 },
];

// Text is the slowest thing a phone draws here, so each planet's medallion is
// drawn once and stamped after that.
const medallions = new Map<string, HTMLCanvasElement>();
function medallion(key: string, size: number, ink: string, filled: boolean): HTMLCanvasElement {
  const id = `${key} ${size} ${ink} ${filled}`;
  let c = medallions.get(id);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = c.height = Math.ceil(size * 2.3);
  const ctx = c.getContext("2d")!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const g = FIELD_GLYPHS[key];
  const word = g.length > 1;
  ctx.beginPath();
  ctx.arc(0, 0, size, 0, TAU);
  ctx.fillStyle = filled ? "#7d1027" : "#0c0814";
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(1, size * 0.11);
  ctx.stroke();
  ctx.fillStyle = filled ? "#fff3ea" : ink;
  ctx.font = `${Math.round(size * (word ? 0.82 : 1.35))}px ${word ? '"EB Garamond", serif' : GLYPH_FONT}`;
  ctx.fillText(word ? g : glyphText(g), 0, size * 0.06);
  medallions.set(id, c);
  return c;
}
function label(ctx: CanvasRenderingContext2D, x: number, y: number, key: string, size: number, ink: string, filled: boolean) {
  const c = medallion(key, size, ink, filled);
  ctx.drawImage(c, x - c.width / 2, y - c.height / 2);
}

export function drawScene(ctx: CanvasRenderingContext2D, bezel: HTMLCanvasElement, s: Scene): void {
  const { width: W, height: H } = ctx.canvas;
  const R = bezel.width / 2;
  const inner = R * 0.775;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.setTransform(1, 0, 0, 1, W / 2, H / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineCap = "round";

  // Gears, faint, behind everything.
  ctx.strokeStyle = BRASS;
  for (const g of GEARS) {
    const lon = s.sky.find((b) => b.key === g.key)?.lon ?? 0;
    ctx.save();
    ctx.translate(g.x * inner, g.y * inner);
    ctx.rotate(lonToAngle(lon, s.ascendant));
    ctx.scale(g.r * inner, g.r * inner);
    ctx.lineWidth = 1.4 / (g.r * inner);
    ctx.globalAlpha = 0.2;
    ctx.stroke(gear(g.teeth));
    ctx.restore();
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, inner, 0, TAU);
  ctx.clip();
  if (s.shape === "torus") torus(ctx, inner, s); else dial(ctx, inner, s);
  ctx.restore();
  ctx.globalAlpha = 1;

  ctx.drawImage(bezel, -R, -R);

  // Pointers on the scale: the sky as it stands, readable in either shape.
  for (const b of s.sky) {
    const a = lonToAngle(b.lon, s.ascendant);
    ctx.fillStyle = SKY;
    ctx.beginPath();
    ctx.moveTo(...polar(R * 0.825, a));
    ctx.lineTo(...polar(R * 0.772, a - 0.018));
    ctx.lineTo(...polar(R * 0.772, a + 0.018));
    ctx.fill();
  }
}

function torus(ctx: CanvasRenderingContext2D, inner: number, s: Scene): void {
  const cam: Camera = { rotXDeg: s.rotX, rotYDeg: s.rotY, dist: 7, scale: inner / 2.75 };
  const at = (natalLon: number, skyLon: number) => project(onTorus(natalLon, skyLon, s.turn), cam);

  // One closed curve, its far half fainter than its near half.
  const curve = (f: (deg: number) => [number, number], ink: string, width: number, alpha: number, steps: number) => {
    const near = new Path2D(), far = new Path2D();
    let p = at(...f(0));
    for (let i = 1; i <= steps; i++) {
      const q = at(...f((i / steps) * 360));
      const half = p.depth + q.depth > 0 ? near : far;
      half.moveTo(p.x, p.y);
      half.lineTo(q.x, q.y);
      p = q;
    }
    ctx.strokeStyle = ink;
    ctx.lineWidth = width;
    ctx.globalAlpha = alpha * 0.4; ctx.stroke(far);
    ctx.globalAlpha = alpha; ctx.stroke(near);
  };
  const px = inner / 260;

  for (let g = 0; g < 360; g += 30) {
    curve((d) => [g, d], "#6f68c9", px * 0.7, 0.3, 32);
    curve((d) => [d, g], "#6f68c9", px * 0.7, 0.3, 32);
  }
  ASPECTS.forEach(({ angle, ink }, i) => {
    const live = s.now.reduce((m, c) => (c.aspect === i ? Math.max(m, c.strength) : m), 0);
    for (const t of angle === 0 || angle === 180 ? [angle] : [angle, -angle]) {
      curve((d) => [d, d + t], ink, px * (angle === 0 ? 2 : 1 + live), angle === 0 ? 0.75 : 0.16 + 0.45 * live, 60);
    }
  });
  for (const n of s.natal) curve((d) => [n.lon, d], BRASS, px * 1.1, 0.55, 40);
  for (const b of s.sky) curve((d) => [d, b.lon], SKY, px * 1.3, 0.6, 40);

  // Contacts: a glow where the two rings cross, sharper as it comes exact.
  for (const c of s.now) {
    const p = at(c.natal.lon, c.sky.lon);
    const ink = ASPECTS[c.aspect].ink;
    ctx.fillStyle = ink;
    ctx.globalAlpha = 0.2 * c.strength + 0.05;
    ctx.beginPath(); ctx.arc(p.x, p.y, px * (7 + 15 * c.strength), 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.35 + 0.65 * c.strength;
    ctx.beginPath(); ctx.arc(p.x, p.y, px * (2 + 3 * c.strength), 0, TAU); ctx.fill();
  }

  // Both sets of planets ride the conjunction diagonal, which is the zodiac.
  const marks = [
    ...s.natal.map((b) => ({ b, filled: false })), ...s.sky.map((b) => ({ b, filled: true })),
  ].map((m) => ({ ...m, p: at(m.b.lon, m.b.lon) })).sort((x, y) => x.p.depth - y.p.depth);
  for (const { b, filled, p } of marks) {
    ctx.globalAlpha = p.depth > 0 ? 1 : 0.6;
    label(ctx, p.x, p.y, b.key, inner * (filled ? 0.064 : 0.056), filled ? SKY : BRASS, filled);
  }
}

/** The same facts laid flat: birth chart inside, sky outside, threads between. */
function dial(ctx: CanvasRenderingContext2D, inner: number, s: Scene): void {
  const rn = inner * 0.6, rs = inner * 0.87;
  ctx.strokeStyle = BRASS;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = inner / 260;
  for (const r of [rn, rs]) { ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke(); }
  const natal = spread(s.natal), sky = spread(s.sky);
  const spot = (set: typeof sky, r: number, key: string) => {
    const b = set.find((x) => x.key === key)!;
    return polar(r + b.lift * LIFT * inner, lonToAngle(b.lon, s.ascendant));
  };
  for (const c of s.now) {
    const [x1, y1] = spot(sky, rs, c.sky.key);
    const [x2, y2] = spot(natal, rn, c.natal.key);
    ctx.strokeStyle = ASPECTS[c.aspect].ink;
    ctx.globalAlpha = 0.25 + 0.75 * c.strength;
    ctx.lineWidth = (inner / 260) * (1 + 3 * c.strength);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (c.aspect === 0) ctx.lineTo(x2, y2); else ctx.quadraticCurveTo(0, 0, x2, y2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const [set, r, filled] of [[natal, rn, false], [sky, rs, true]] as const) {
    for (const b of set) {
      const [x, y] = spot(set, r, b.key);
      label(ctx, x, y, b.key, inner * 0.06, filled ? SKY : BONE, filled);
    }
  }
}

const LIFT = 0.125;

/** Planets close together step inward one after another, so none is hidden. */
function spread(set: readonly Body[]): (Body & { lift: number })[] {
  let last = -99, lift = 0;
  return [...set].sort((a, b) => a.lon - b.lon).map((b) => {
    lift = b.lon - last < 9 ? (lift - 1) % 3 : 0;
    last = b.lon;
    return { ...b, lift };
  });
}
