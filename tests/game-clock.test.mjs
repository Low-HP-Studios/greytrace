import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { createGameClock } = await loadModule("/src/game/game-clock.ts");

function setup(start = 5000) {
  const real = { now: start };
  return { real, clock: createGameClock(() => real.now) };
}

test("the game clock is the real clock until the first freeze", () => {
  const { real, clock } = setup(5000.25);
  assert.equal(clock.now(), 5000.25);
  real.now += 16.7;
  assert.equal(clock.now(), real.now);
  assert.equal(clock.isFrozen(), false);
});

test("frozen time does not count", () => {
  const { real, clock } = setup();
  clock.setFrozen(true);
  real.now += 3000;
  assert.equal(clock.now(), 5000);
  assert.equal(clock.isFrozen(), true);
  clock.setFrozen(false);
  assert.equal(clock.now(), 5000);
  real.now += 40;
  assert.equal(clock.now(), 5040);
  clock.setFrozen(true);
  real.now += 1000;
  clock.setFrozen(false);
  real.now += 10;
  assert.equal(clock.now(), 5050);
});

test("freezing twice or thawing a running clock changes nothing", () => {
  const { real, clock } = setup();
  clock.setFrozen(false);
  clock.setFrozen(true);
  real.now += 100;
  clock.setFrozen(true);
  real.now += 100;
  clock.setFrozen(false);
  clock.setFrozen(false);
  assert.equal(clock.now(), 5000);
});
