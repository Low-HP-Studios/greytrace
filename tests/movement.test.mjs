import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const movement = await loadModule("/src/game/movement.ts");
const { MOVEMENT_TUNING: tuning } = movement;

/** Seconds until the velocity reaches `target`. */
function timeToReach(from, target, fps) {
  const velocity = new THREE.Vector2(0, from);
  const desired = new THREE.Vector2(0, target);
  let seconds = 0;
  while (Math.abs(velocity.y - target) > 1e-3 && seconds < 5) {
    movement.stepGroundPlanarVelocity(velocity, desired, target !== 0, 1 / fps);
    seconds += 1 / fps;
  }
  return seconds;
}

test("starting and stopping take the same time at every frame rate", () => {
  for (const fps of [30, 60, 144]) {
    const start = timeToReach(0, tuning.jogSpeed, fps);
    const stop = timeToReach(tuning.sprintSpeed, 0, fps);
    assert.ok(Math.abs(start - tuning.jogSpeed / tuning.groundAccel) <= 1 / fps + 1e-6, `start at ${fps} fps`);
    assert.ok(Math.abs(stop - tuning.sprintSpeed / tuning.groundDecel) <= 1 / fps + 1e-6, `stop at ${fps} fps`);
  }
});

test("air control never adds speed above the cap", () => {
  const velocity = new THREE.Vector2(0, -8);
  const cap = movement.resolveAirSpeedCap(velocity.length());
  for (let frame = 0; frame < 120; frame += 1) {
    movement.stepAirPlanarVelocity(velocity, 1, -1, cap, 1 / 60);
    assert.ok(velocity.length() <= cap + 1e-9);
  }
  assert.ok(velocity.x > 1);
});

test("forward runs along the aim and turns back into the same local vector", () => {
  const world = new THREE.Vector2();
  const local = new THREE.Vector2();
  for (const aimYaw of [0, 0.7, -2.4, Math.PI]) {
    movement.resolveDesiredPlanarVelocity(world, { moveX: 0.6, moveY: 0.8, aimYaw, desiredSpeed: 5 });
    assert.ok(Math.abs(world.length() - 5) < 1e-9);
    movement.resolveLocalPlanarVector(local, world.x, world.y, aimYaw);
    assert.ok(Math.abs(local.x - 3) < 1e-9 && Math.abs(local.y - 4) < 1e-9, `yaw ${aimYaw}`);
  }
});

test("sprint needs mostly forward input", () => {
  assert.equal(movement.isSprintInputEligible(0, 1), true);
  assert.equal(movement.isSprintInputEligible(1, 1), true);
  assert.equal(movement.isSprintInputEligible(1, 0), false);
  assert.equal(movement.isSprintInputEligible(0, -1), false);
});

test("without a build-up a sprint is at its full speed at once", () => {
  const runUp = { share: 0.3, lostS: 1 };
  movement.stepSprintRunUp(runUp, false, true, 0, 5.6, 1 / 60);
  assert.equal(runUp.share, 1);
  assert.equal(movement.resolveSprintSpeed(5.6, 8.6, runUp.share), 8.6);
});

test("a build-up takes its time, forgives a slip and is dropped by aiming", () => {
  const slow = { ...tuning, sprintRunUpS: 0.6 };
  const runUp = { share: 0, lostS: 0 };
  const run = (seconds, sprinting, aiming, speed = 5.6) => {
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) movement.stepSprintRunUp(runUp, sprinting, aiming, speed, 5.6, 1 / 60, slow);
  };
  run(0.5, true, false, 3);
  assert.equal(runUp.share, 0, "not from a stand");
  run(0.3, true, false);
  assert.ok(Math.abs(runUp.share - 0.5) < 1e-6);
  const half = movement.resolveSprintSpeed(5.6, 8.6, runUp.share);
  assert.ok(half > 5.6 && half < 8.6);
  run(0.2, false, false);
  assert.ok(Math.abs(runUp.share - 0.5) < 1e-6, "a short slip costs nothing");
  run(0.5, false, false);
  assert.equal(runUp.share, 0);
  run(1, true, false);
  assert.equal(runUp.share, 1);
  run(1 / 60, false, true);
  assert.equal(runUp.share, 0);
});

test("an early slide empties the push, or costs only the wait that is tuned", () => {
  assert.equal(movement.resolveSlideChargeAfterStart(1), 0);
  assert.equal(movement.resolveSlideChargeAfterStart(0.7), 0);
  const core = { ...tuning, slideBoostRechargeS: 2, slideEarlyPush: 0, slideEarlyWaitS: 1.5 };
  assert.equal(movement.resolveSlideChargeAfterStart(1, core), 0);
  assert.equal(movement.resolveSlideChargeAfterStart(0.7, core), 0.25);
  assert.equal(movement.resolveSlideChargeAfterStart(0.1, core), 0.1);
  assert.equal(movement.resolveSlideEntrySpeed(8, 0.7, core), 8);
  assert.equal(movement.resolveSlideEntrySpeed(8, 1, core), 11);
});
