// Do two builds of the effects draw the same thing?
//   node effects/same_output.mjs one.wasm two.wasm
// The files' bytes depend on the linker of the machine that built them, so
// comparing bytes across machines says nothing. This runs every effect.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

async function run(file) {
  const { instance } = await WebAssembly.instantiate(readFileSync(file), {});
  const fx = instance.exports, n = 32, pic = n * n * 4, len = n * n * 10, out = {}, ran = new Set();
  const take = (bytes) => fx.memory.grow(Math.ceil(bytes / 65536)) * 65536;
  const call = (name, ...args) => {
    assert.ok(fx[`rite_${name}`], `${file} has no rite_${name}`);
    ran.add(`rite_${name}`);
    fx[`rite_${name}`](...args);
  };
  const keep = (name, p, bytes) => {
    out[name] = Buffer.from(new Uint8Array(fx.memory.buffer, p, bytes));
    assert.ok(out[name].some((b) => b), `${file}: rite_${name} drew nothing`);
  };
  const field = take(len * 4), px = take(pic), parts = take(20 * 24), soak = take(pic), few = take(20);
  for (let i = 1; i <= 20; i++) {
    call("drop", field, len, n, 0.5, 0.5, 0.2, 0.8, 0.4, 0.3, -0.2);
    call("fluid", field, len, n, i / 30, 1 / 30, 0.22, 0.9965);
    call("embers", parts, 20 * 6, i / 30, 1 / 30, 0.4, 0.6, 0.5);
  }
  keep("fluid", field, len * 4);
  keep("embers", parts, 20 * 24);
  call("paint", field, len, px, pic, n, 150, 138, 196, 120, 62, 104, 0.9); keep("paint", px, pic);
  call("sun", few, 2, 9210.2, 51.5, 0); keep("sun", few, 8);
  call("light", px, pic, n, 38, 170); keep("light", px, pic);
  call("wax", px, pic, n, 0.9, 0.7); keep("wax", px, pic);
  call("soak_seed", soak, n * n, n, 7); keep("soak_seed", soak, pic);
  call("soak", soak, n * n, px, pic, n, 0.5); keep("soak", px, pic);
  new Float32Array(fx.memory.buffer, few, 5).set([0.9, 0.2, 0.5, 0.1, 0.7]);
  call("plate", few, 5, px, pic, n, 1.5); keep("plate", px, pic);
  const missed = Object.keys(fx).filter((k) => /^rite_(?!root$)/.test(k) && !ran.has(k));
  assert.deepEqual(missed, [], "add the new effects to effects/same_output.mjs");
  return out;
}

const [one, two] = await Promise.all(process.argv.slice(2, 4).map(run));
for (const name of Object.keys(one)) {
  assert.ok(one[name].equals(two[name]), `rite_${name} draws differently: run make effects and commit the result`);
}
console.log(`same output from all ${Object.keys(one).length} checks`);
