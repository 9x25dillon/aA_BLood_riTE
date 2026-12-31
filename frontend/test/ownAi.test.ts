import { test } from "node:test";
import assert from "node:assert/strict";
import { askPrompt, chartFacts, tarotPrompt } from "../src/lib/ownAi";

const chart = {
  planets: [{ id: "Sun", degree: 23, minute: 5, sign: "Pisces", house: 10, dignity: "Peregrine", retrograde: false }],
  houses: [{ index: 1, degree: 11, minute: 38, sign: "Cancer" }],
  aspects: [{ p1: "Sun", p2: "Mars", type: "Square", orb: 3 }, { p1: "Sun", p2: "Moon", type: "Trine", orb: 1 }],
  patterns: [], meta: { zodiac: "tropical", house_system: "Placidus", birth: "1879-03-14", lat: "48.4011" },
} as never;

test("the prompt carries the computed placements, tightest aspect first", () => {
  const f = chartFacts(chart);
  assert.match(f, /Sun: 23°05' Pisces, house 10/);
  assert.ok(f.indexOf("Trine") < f.indexOf("Square"));
});
test("the prompt never carries birth date or place", () => {
  assert.doesNotMatch(askPrompt(chart, "Why?", "natal", null), /1879|48\.4/);
});
test("a selected placement is what gets asked about", () => {
  const p = askPrompt(chart, "", "natal", { type: "planet", id: "Sun" } as never);
  assert.match(p, /Focus on this planet: Sun/);
});
test("a tarot prompt fixes the drawn cards", () => {
  const p = tarotPrompt(chart, { question: "Next?", cards: [{ position: "Past", card: { name: "Death" }, reversed: true, meaning: "Change." }] } as never);
  assert.match(p, /Past: Death \(reversed\)/);
  assert.match(p, /do not redraw/);
});
