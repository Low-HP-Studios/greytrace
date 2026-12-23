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
