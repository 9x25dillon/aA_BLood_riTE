// resonarium.ts: a whole birth chart against the moving sky, as geometry.
//
// The surface is a torus: one direction is a longitude in the birth chart, the
// other a longitude in the sky now. That gives everything one place:
//   a birth planet      a ring that never moves
//   a planet in the sky a ring that slides as time passes
//   where two cross     that planet meeting that birth planet
//   an aspect           a fixed diagonal; a crossing on it is exact
// The torus is the Clifford torus in four dimensions, turned with torus4's
// rotations and projected to the screen.
//
// Pure: no DOM, no sound, no AI. Positions come from the app's own ephemeris.
import { wrap180 } from "./torus";
import { motherRotation, stereo3, type Mother, type Point4, type Slice3 } from "./torus4";

export interface Body { key: string; name: string; lon: number }

/** The moving bodies, fastest first, with their usual speed in degrees a day. */
export const SKY_BODIES = [
  { key: "moon", name: "Moon", speed: 13.2 },
  { key: "mercury", name: "Mercury", speed: 1.4 },
  { key: "venus", name: "Venus", speed: 1.2 },
  { key: "sun", name: "Sun", speed: 0.99 },
  { key: "mars", name: "Mars", speed: 0.52 },
  { key: "jupiter", name: "Jupiter", speed: 0.083 },
  { key: "saturn", name: "Saturn", speed: 0.034 },
  { key: "uranus", name: "Uranus", speed: 0.012 },
  { key: "neptune", name: "Neptune", speed: 0.006 },
  { key: "pluto", name: "Pluto", speed: 0.004 },
] as const;

export const ASPECTS = [
  { name: "Conjunction", glyph: "☌", angle: 0, ink: "#f7e6bf" },
  { name: "Opposition", glyph: "☍", angle: 180, ink: "#ff7486" },
  { name: "Trine", glyph: "△", angle: 120, ink: "#a9a4ff" },
  { name: "Square", glyph: "□", angle: 90, ink: "#ff7486" },
  { name: "Sextile", glyph: "✶", angle: 60, ink: "#cbc8ff" },
] as const;

/** Past this many degrees a second a planet is a blur, a siren and a strobe. */
export const MAX_DEG_PER_SECOND = 60;
export const canFollow = (degPerDay: number, daysPerSecond: number): boolean =>
  degPerDay * daysPerSecond <= MAX_DEG_PER_SECOND;

/** Degrees from exact at which a contact starts to glow and sound. */
export const ORB = 3;

export interface Contact {
  sky: Body; natal: Body;
  /** Index into ASPECTS. */
  aspect: number;
  orb: number;
  /** 0 at the edge of the orb, 1 when exact. */
  strength: number;
}

/** Every sky-to-birth aspect in force now, closest first. */
export function contacts(natal: readonly Body[], sky: readonly Body[]): Contact[] {
  const out: Contact[] = [];
  for (const s of sky) {
    for (const n of natal) {
      const apart = Math.abs(wrap180(s.lon - n.lon));
      ASPECTS.forEach((a, aspect) => {
        const orb = Math.abs(apart - a.angle);
        if (orb < ORB) out.push({ sky: s, natal: n, aspect, orb, strength: (1 - orb / ORB) ** 2 });
      });
    }
  }
  return out.sort((x, y) => x.orb - y.orb);
}

/** How hard each aspect shakes the sound plate, 0..1, in ASPECTS order. */
export function plateWeights(now: readonly Contact[]): number[] {
  const w = ASPECTS.map(() => 0);
  for (const c of now) w[c.aspect] = Math.min(1, w[c.aspect] + c.strength * 0.6);
  return w;
}

export type LonAt = (jd: number, name: string) => number | null;

export interface Exact { jd: number; sky: string; natal: string; aspect: number }

/** Every aspect that became exact as `before` moved to `after`, with the moment
 *  narrowed to under a minute. Steps must stay under 90 degrees of motion. */
export function exactBetween(
  jd0: number, jd1: number,
  natal: readonly Body[], before: readonly Body[], after: readonly Body[], lonAt: LonAt,
): Exact[] {
  const out: Exact[] = [];
  if (jd0 === jd1) return out;
  for (const b of after) {
    const a = before.find((x) => x.key === b.key);
    if (!a) continue;
    for (const n of natal) {
      ASPECTS.forEach(({ angle }, aspect) => {
        for (const target of angle === 0 || angle === 180 ? [angle] : [angle, -angle]) {
          const off = (lon: number) => wrap180(lon - n.lon - target);
          const d0 = off(a.lon);
          const d1 = off(b.lon);
          if (d0 < 0 === d1 < 0 || Math.abs(d0 - d1) > 90) continue;
          let lo = jd0, hi = jd1;
          while (Math.abs(hi - lo) > 0.0005) {
            const mid = (lo + hi) / 2;
            const lon = lonAt(mid, b.name);
            if (lon === null) break;
            if (off(lon) < 0 === d0 < 0) lo = mid; else hi = mid;
          }
          out.push({ jd: (lo + hi) / 2, sky: b.key, natal: n.key, aspect });
        }
      });
    }
  }
  return out.sort((x, y) => x.jd - y.jd);
}

/** The next exact aspect after `jd`. The Moon is left out: it makes one every
 *  few hours, which would hide everything else. */
export function nextExact(jd: number, natal: readonly Body[], lonAt: LonAt, maxDays = 400): Exact | null {
  const at = (t: number): Body[] => SKY_BODIES.flatMap(({ key, name }) => {
    const lon = key === "moon" ? null : lonAt(t, name);
    return lon === null ? [] : [{ key, name, lon }];
  });
  let before = at(jd);
  for (let d = 0; d < maxDays; d++) {
    const after = at(jd + d + 1);
    // Skip the one we are standing on.
    const hit = exactBetween(jd + d, jd + d + 1, natal, before, after, lonAt).find((e) => e.jd > jd + 0.01);
    if (hit) return hit;
    before = after;
  }
  return null;
}

/** Which of the 36 decans (ten-degree steps, an Egyptian star clock later
 *  folded into the Greek zodiac) a longitude falls in, 1 to 36. */
export const decanOf = (lon: number): number => Math.floor((((lon % 360) + 360) % 360) / 10) + 1;

/** A 4D rotation worked out once per frame, then applied to every point. */
export type Turn = readonly [Point4, Point4, Point4, Point4];
export function turnOf(mother: Mother, deg: number): Turn {
  const O = { x: 0, y: 0, z: 0, w: 0 };
  return [
    motherRotation({ ...O, x: 1 }, mother, deg), motherRotation({ ...O, y: 1 }, mother, deg),
    motherRotation({ ...O, z: 1 }, mother, deg), motherRotation({ ...O, w: 1 }, mother, deg),
  ];
}

const RAD = Math.PI / 180;
/** The point where a birth longitude meets a sky longitude, after the turn. */
export function onTorus(natalLon: number, skyLon: number, [ex, ey, ez, ew]: Turn): Slice3 {
  const a = Math.cos(natalLon * RAD) * Math.SQRT1_2, b = Math.sin(natalLon * RAD) * Math.SQRT1_2;
  const c = Math.cos(skyLon * RAD) * Math.SQRT1_2, d = Math.sin(skyLon * RAD) * Math.SQRT1_2;
  return stereo3({
    x: a * ex.x + b * ey.x + c * ez.x + d * ew.x,
    y: a * ex.y + b * ey.y + c * ez.y + d * ew.y,
    z: a * ex.z + b * ey.z + c * ez.z + d * ew.z,
    w: a * ex.w + b * ey.w + c * ez.w + d * ew.w,
  });
}
