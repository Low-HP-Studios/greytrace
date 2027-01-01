import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const movement = await loadModule("/src/game/movement.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { LAB_AT_START, play } = await loadModule("/src/sim/movement/lab-run.ts");
const { LAB_WORLD } = await loadModule("/src/sim/movement/lab.ts");

test("what looks ahead speeds up, slows down and turns round as the player does", () => {
  const flat = { ...LAB_WORLD, boxes: [], ramps: [], circles: [] };
  /** Keys by time: jog, sprint and back to a jog, stop, jog, turn round. */
  const drive = (t) => t < 0.6 ? { w: true } : t < 2.4 ? { w: true, shift: true } : t < 3.2 ? { w: true } : t < 3.8 ? {} : t < 4.4 ? { w: true } : { s: true };
  const { rows } = play(flat, { start: LAB_AT_START(0, 0), maxS: 5, drive: (_, t) => ({ ...drive(t), yaw: 0 }) });
  const velocity = new THREE.Vector2();
  const wish = new THREE.Vector2();
  const speedAt = (i) => (rows[i].z - rows[i - 1].z) * 120;
  let checked = 0;
  for (let i = 2; i < rows.length; i += 1) {
    const { t } = rows[i];
    const { w, s, shift } = drive(rows[i - 1].t);
    // The run-up into a sprint is a rule of its own.
    if (!shift) {
      velocity.set(0, speedAt(i - 1));
      wish.set(0, w ? -MOVE.jog : s ? MOVE.jog * MOVE.backShare : 0);
      movement.stepGroundPlanarVelocity(velocity, wish, 1 / 120);
      assert.ok(Math.abs(velocity.y - speedAt(i)) < 0.02, `at ${t.toFixed(3)} s: ${velocity.y}, the player ${speedAt(i)}`);
      checked += 1;
    }
  }
  assert.ok(checked > 300);
});

test("forward runs along the aim and turns back into the same local vector", () => {
  const world = new THREE.Vector2();
  for (const aimYaw of [0, 0.7, -2.4, Math.PI]) {
    movement.resolveDesiredPlanarVelocity(world, { moveX: 0.6, moveY: 0.8, aimYaw, desiredSpeed: 5 });
    assert.ok(Math.abs(world.length() - 5) < 1e-9);
    const [sin, cos] = [Math.sin(aimYaw), Math.cos(aimYaw)];
    const local = { x: world.x * cos - world.y * sin, y: -(world.x * sin + world.y * cos) };
    assert.ok(Math.abs(local.x - 3) < 1e-9 && Math.abs(local.y - 4) < 1e-9, `yaw ${aimYaw}`);
  }
});

test("sprint needs mostly forward input", () => {
  assert.equal(movement.isSprintInputEligible(0, 1), true);
  assert.equal(movement.isSprintInputEligible(1, 1), true);
  assert.equal(movement.isSprintInputEligible(1, 0), false);
  assert.equal(movement.isSprintInputEligible(0, -1), false);
});

test("a landing dips the view by how hard it was, down and back up", () => {
  const { landDipMinImpact, landDipMax, landDipPeakS } = movement.VIEW_TUNING;
  assert.equal(movement.resolveLandingDip(landDipMinImpact - 0.1), 0);
  const [soft, hard] = [movement.resolveLandingDip(5), movement.resolveLandingDip(20)];
  assert.ok(soft > 0 && soft < hard && hard === landDipMax);
  assert.equal(movement.sampleLandingDip(hard, 0), 0);
  assert.ok(Math.abs(movement.sampleLandingDip(hard, landDipPeakS) - hard) < 1e-9, "deepest");
  assert.equal(movement.sampleLandingDip(hard, 1), 0);
});
