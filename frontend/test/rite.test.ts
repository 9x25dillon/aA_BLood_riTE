// The Blood effects module, exactly as the app ships it.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const file = new URL("../src/effects/rite.wasm", import.meta.url);

test("the effects module needs nothing from the page and exports every effect", async () => {
  const module = await WebAssembly.compile(readFileSync(file));
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const names = WebAssembly.Module.exports(module).map((e) => e.name);
  for (const fn of ["fluid", "drop", "paint", "embers", "sun", "light", "wax", "soak_seed", "soak", "plate"]) {
    assert.ok(names.includes(`rite_${fn}`), `rite_${fn} is missing: run make effects`);
  }
});

test("the shipped build aims the light at the real Sun", async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync(file), {});
  const e = instance.exports as unknown as {
    memory: WebAssembly.Memory; rite_sun(p: number, n: number, d: number, la: number, lo: number): number;
  };
  const at = e.memory.grow(1) * 65536;
  // Greenwich, solar noon on the March 2025 equinox: 38.6 degrees up, due south.
  e.rite_sun(at, 2, 9210.00486, 51.4769, 0);
  const [alt, az] = new Float32Array(e.memory.buffer, at, 2);
  assert.ok(Math.abs(alt - 38.6) < 0.4 && Math.abs(az - 180) < 1, `${alt} ${az}`);
});

test("the chart and tarot engines never load the effects", () => {
  const core = new URL("../../packages/astra-core/src/", import.meta.url);
  for (const f of readdirSync(core).filter((n) => n.endsWith(".ts"))) {
    assert.doesNotMatch(readFileSync(new URL(f, core), "utf8"), /rite_|rite\.wasm|effects\/rite/, f);
  }
});
