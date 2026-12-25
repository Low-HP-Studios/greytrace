// The held gun is drawn before the walls it reaches into.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { updateViewModelDepth, viewModelDepth } = await loadModule("/src/game/scene/runtime/view-model.ts");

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
