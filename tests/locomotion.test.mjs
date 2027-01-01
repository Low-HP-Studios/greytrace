import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { CrouchChange, GunSprint, stepRate } = await loadModule("/src/game/scene/runtime/locomotion.ts");

test("the sound of a step goes by his pace and his way", () => {
  const jog = { armed: true, aims: false, crouched: false, between: false, sprints: false, tier: "jog", right: 0, ahead: 5.616 };
  assert.ok(Math.abs(stepRate(jog) - 1.12) < 1e-9);
  assert.ok(stepRate({ ...jog, ahead: 3 }) < stepRate(jog), "slower, deeper");
  assert.ok(Math.abs(stepRate({ ...jog, right: 5.616, ahead: 0 }) - 1.06) < 1e-9, "sideways");
  assert.equal(stepRate({ ...jog, crouched: true, ahead: 2 }), 0.84);
  assert.equal(stepRate({ ...jog, armed: false, tier: "run", ahead: 8.6 }), 1.22);
  assert.equal(stepRate({ ...jog, armed: false, ahead: 0 }), 1, "against a wall, as recorded");
  assert.ok(Math.abs(stepRate({ ...jog, ahead: 0 }) - 1.12 * 0.55) < 1e-9, "with a gun as slow as it gets");
  assert.equal(stepRate({ ...jog, between: true }), 1);
});

test("a gun is in the sprint while he sprints, and out of it at once for the trigger", () => {
  const sprint = {
    carries: true, moves: true, sprintPressed: true, held: false, moveX: 0, moveY: 1, speed: 8, sliding: false, nowMs: 1000,
  };
  const gun = new GunSprint();
  assert.equal(gun.step(sprint), true);
  assert.equal(gun.step({ ...sprint, held: true, nowMs: 1016 }), false);
  assert.equal(gun.step({ ...sprint, nowMs: 1032 }), true);
  assert.equal(gun.step({ ...sprint, moveX: 1, moveY: 0, nowMs: 1100 }), true, "a key gone for a moment");
  assert.equal(gun.step({ ...sprint, moveX: 1, moveY: 0, nowMs: 1200 }), false);
  gun.step({ ...sprint, nowMs: 1300 });
  assert.equal(gun.step({ ...sprint, carries: false, nowMs: 1316 }), false, "he aims, crouches or has none");
});

test("he is on his way down and up for a fifth of a second", () => {
  const crouch = new CrouchChange();
  crouch.step(false, false, false, 0);
  crouch.step(true, false, true, 16);
  assert.equal(crouch.changing, true);
  crouch.step(true, false, true, 120);
  assert.equal(crouch.changing, true);
  crouch.step(true, false, true, 300);
  assert.equal(crouch.changing, false);
});
