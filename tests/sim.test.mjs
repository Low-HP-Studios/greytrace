import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { TICK_HZ, TICK_MS, toMs, toTickTime } = await loadModule("/src/sim/tick.ts");
const { createRandom, hashSeed } = await loadModule("/src/sim/random.ts");

test("a time survives the trip to a tick and back", () => {
  const random = createRandom(1);
  for (let i = 0; i < 20_000; i += 1) {
    const ms = random() * 10 * 3_600_000;
    const time = toTickTime(ms);
    assert.ok(Number.isInteger(time.tick) && time.offsetMs >= 0 && time.offsetMs < TICK_MS, `${ms}`);
    assert.ok(Math.abs(toMs(time) - ms) < 1e-6, `${ms}`);
  }
});

test("the start of a tick belongs to that tick", () => {
  for (let tick = 0; tick < 10 * 3600 * TICK_HZ; tick += 7) {
    const time = toTickTime((tick * 1000) / TICK_HZ);
    assert.ok(time.tick === tick && time.offsetMs < 1e-6, `${tick}`);
  }
});

test("the same seed gives the same numbers, another seed different ones", () => {
  const take = (seed) => Array.from({ length: 50 }, createRandom(seed));
  assert.deepEqual(take(42), take(42));
  assert.notDeepEqual(take(42), take(43));
});

test("random numbers are spread evenly over 0..1", () => {
  const random = createRandom(hashSeed(7));
  const bins = new Array(10).fill(0);
  for (let i = 0; i < 100_000; i += 1) {
    const value = random();
    assert.ok(value >= 0 && value < 1);
    bins[Math.floor(value * 10)] += 1;
  }
  for (const count of bins) assert.ok(Math.abs(count - 10_000) < 500, `${bins}`);
});

test("neighbouring shots get unrelated seeds", () => {
  const seeds = new Set();
  let firstDraws = 0;
  for (let player = 0; player < 20; player += 1) {
    for (let shot = 0; shot < 500; shot += 1) {
      const seed = hashSeed(player, shot);
      seeds.add(seed);
      firstDraws += createRandom(seed)();
    }
  }
  assert.equal(seeds.size, 10_000);
  assert.ok(Math.abs(firstDraws / 10_000 - 0.5) < 0.01);
  assert.notEqual(hashSeed(1, 2), hashSeed(2, 1));
});
