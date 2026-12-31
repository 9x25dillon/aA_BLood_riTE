// The Resonarium's geometry, against the same ephemeris the app ships.
import assert from "node:assert/strict";
import { test } from "node:test";
import { eclipticLonSpeed, initSwisseph } from "@astra/core";
import {
  ASPECTS, canFollow, contacts, decanOf, exactBetween, nextExact, onTorus, plateWeights, SKY_BODIES,
  turnOf, type Body, type LonAt,
} from "../src/lib/resonarium";
import { cliffordPoint, motherRotation, stereo3 } from "../src/lib/torus4";
import { bellHz, droneHz } from "../src/lib/resonance";

await initSwisseph();
const lonAt: LonAt = (jd, name) => eclipticLonSpeed(jd, name)?.lon ?? null;
const b = (key: string, lon: number): Body => ({ key, name: key, lon });
const JD_2000 = 2451545;
const apart = (x: number, y: number) => Math.abs(((x - y + 540) % 360) - 180);

test("contacts find each aspect across the 0/360 seam", () => {
  const got = contacts([b("sun", 359)], [b("mars", 1), b("moon", 179.5), b("venus", 118), b("mercury", 45)]);
  assert.deepEqual(got.map((c) => [c.sky.key, ASPECTS[c.aspect].name]).sort(),
    [["mars", "Conjunction"], ["moon", "Opposition"], ["venus", "Trine"]].sort());
  assert.equal(got[0].sky.key, "moon"); // the closest comes first
});

test("an exact aspect is found, and the real planet is there at that moment", () => {
  const natal = [b("sun", 100)];
  let hits = 0;
  for (let d = 0; d < 365; d += 10) {
    const sky = (jd: number) => SKY_BODIES.slice(1).map(({ key, name }) => ({ key, name, lon: lonAt(jd, name)! }));
    const jd = JD_2000 + d;
    for (const e of exactBetween(jd, jd + 10, natal, sky(jd), sky(jd + 10), lonAt)) {
      const name = SKY_BODIES.find((s) => s.key === e.sky)!.name;
      const off = Math.abs(apart(lonAt(e.jd, name)!, 100) - ASPECTS[e.aspect].angle);
      assert.ok(off < 0.01, `${name} ${ASPECTS[e.aspect].name} was ${off} degrees off`);
      assert.ok(e.jd >= jd && e.jd <= jd + 10);
      hits++;
    }
  }
  // In a year the Sun alone makes eight: one conjunction, one opposition, two each of the rest.
  assert.ok(hits >= 8, String(hits));
});

test("the next exact aspect moves forward each time it is asked for", () => {
  const natal = [b("sun", 100), b("moon", 222)];
  const one = nextExact(JD_2000, natal, lonAt)!;
  const two = nextExact(one.jd, natal, lonAt)!;
  assert.ok(one.jd > JD_2000 && two.jd > one.jd);
});

test("planets too fast to watch are left out", () => {
  const seen = (rate: number) => SKY_BODIES.filter((s) => canFollow(s.speed, rate)).map((s) => s.key);
  assert.equal(seen(1).length, 10);
  assert.ok(!seen(7).includes("moon"));
  assert.deepEqual(seen(365), ["jupiter", "saturn", "uranus", "neptune", "pluto"]);
});

test("the fast path matches torus4's own rotation", () => {
  for (const mother of ["Aleph", "Mem", "Shin"] as const) {
    const want = stereo3(motherRotation(cliffordPoint(33, 210), mother, 27));
    const got = onTorus(33, 210, turnOf(mother, 27));
    for (const k of ["x", "y", "z", "w"] as const) assert.ok(Math.abs(want[k] - got[k]) < 1e-9);
  }
});

test("what you see is what you hear", () => {
  assert.ok(Math.abs(droneHz(190) / droneHz(10) - 2) < 1e-9);       // opposition: the octave
  assert.equal(new Set(ASPECTS.map((a) => bellHz(a.angle))).size, 5); // five aspects, five bells
  const w = plateWeights(contacts([b("sun", 0)], [b("mars", 90)]));
  assert.deepEqual(w.map((x) => x > 0), [false, false, false, true, false]);
});

test("36 decans of ten degrees", () => {
  assert.deepEqual([0, 9.99, 10, 359.9, 360, -1].map(decanOf), [1, 1, 2, 36, 1, 36]);
});
