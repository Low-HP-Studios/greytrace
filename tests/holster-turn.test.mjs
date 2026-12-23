import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { turnToHolster } = await loadModule("/src/game/scene/runtime/weapon-visuals.ts");

const about = (degrees) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), degrees / 57.29578);
const apart = (a, b) => a.angleTo(b) * 57.29578;

test("a gun on its way to the holster never flips over when the hand turns past 180 degrees from it", () => {
  const turn = new THREE.Quaternion(0, 0, 0, 0);
  let last = null;
  for (let degrees = 150; degrees <= 210; degrees += 5) {
    const gun = about(0);
    turnToHolster(gun, about(degrees), turn, 0.7);
    assert.ok(apart(gun, about(degrees * 0.7)) < 0.1, `${degrees}`);
    if (last) assert.ok(apart(gun, last) < 5);
    last = gun;
  }
});

test("a gun just shown takes the shorter way, and both ends are exact", () => {
  for (const [t, wanted] of [[0, 0], [0.5, -75], [1, 210]]) {
    const gun = about(0);
    turnToHolster(gun, about(210), new THREE.Quaternion(0, 0, 0, 0), t);
    assert.ok(apart(gun, about(wanted)) < 0.1, `${t}`);
  }
  const gun = about(40);
  turnToHolster(gun, about(40), new THREE.Quaternion(0, 0, 0, 0), 0.5);
  assert.ok(apart(gun, about(40)) < 0.1);
});
