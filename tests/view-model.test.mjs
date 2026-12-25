// The held gun is drawn before the walls it reaches into.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { updateViewModelArms, updateViewModelDepth, updateViewModelScale, viewModelArms, viewModelDepth, viewModelScale } = await loadModule("/src/game/scene/runtime/view-model.ts");

describe("the depth of the held gun", () => {
  afterEach(() => updateViewModelDepth(false));

  /** The depth of a point this far ahead, as the shader works it out: the gun's with its share of the range. */
  const depth = (near, metres, share) => {
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, near, 1000);
    const at = new THREE.Vector4(0, 0, -metres, 1).applyMatrix4(camera.projectionMatrix);
    return (-at.w + (at.z + at.w) * share) / at.w;
  };

  test("in first person all of it lies before a wall right in front of him", () => {
    updateViewModelDepth(true);
    for (const near of [0.02, 0.05]) assert.ok(depth(near, 1, viewModelDepth.value) < depth(near, 0.14, 1), `near ${near}`);
  });

  test("its parts still cover each other", () => {
    updateViewModelDepth(true);
    let last = -1;
    for (let metres = 0.06; metres < 1.2; metres += 0.02) {
      const now = depth(0.05, metres, viewModelDepth.value);
      assert.ok(now > last);
      last = now;
    }
  });

  test("from outside, or with a hand on a real edge, nothing is changed", () => {
    updateViewModelDepth(false);
    assert.equal(viewModelDepth.value, 1);
  });
});

describe("the size of a hand on a real edge", () => {
  afterEach(() => updateViewModelScale(50, 1, 40, 0));

  test("it leaves the gun's size for the one the camera sees the edge in, and the other hand keeps it", () => {
    updateViewModelScale(77.55, 1, 40, 0, 1.72);
    assert.deepEqual(viewModelArms.value.toArray(), [1.72, 1.72]);
    updateViewModelArms(1, 0);
    assert.ok(Math.abs(viewModelArms.value.x - 1) < 1e-9);
    assert.equal(viewModelArms.value.y, 1.72);
    assert.equal(viewModelScale.value, 1.72);
  });

  test("on the way there it changes evenly", () => {
    updateViewModelScale(77.55, 1, 40, 0, 1.72);
    let last = 1.72;
    for (let share = 0.1; share <= 1.001; share += 0.1) {
      updateViewModelArms(share, share);
      assert.ok(Math.abs(last - viewModelArms.value.x - 0.072) < 1e-6);
      last = viewModelArms.value.x;
    }
  });

  test("with the default field of view nothing changes, aiming or not", () => {
    for (const raised of [0, 0.4, 1]) {
      updateViewModelScale(40, 1.3, 38, raised);
      const gun = viewModelScale.value;
      for (const share of [0, 0.37, 1]) {
        updateViewModelArms(share, share);
        assert.deepEqual(viewModelArms.value.toArray(), [gun, gun]);
      }
    }
  });
});
