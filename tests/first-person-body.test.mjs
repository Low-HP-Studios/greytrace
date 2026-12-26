// Where the player's body stands under his own eyes, with a made-up body.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { createBody } from "./made-body.mjs";

const { createFirstPersonBody, disposeFirstPersonBody, placeFirstPersonBody } = await loadModule("/src/game/scene/runtime/fp-body.ts");

const { model } = createBody();
const body = createFirstPersonBody(model);
const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 1.5, 0.1);

/** How far the body stands behind the place it has when he looks level (metres). */
function standsBack(degrees, upright) {
  const at = (pitch) => {
    model.position.set(0, 0, 0);
    model.updateMatrixWorld(true);
    placeFirstPersonBody(body, model, camera, pitch / 57.29578, 1, 0, upright);
    return model.position.z;
  };
  return at(0) - at(degrees);
}

test("looking steeply down, a body posed by the clips stands further back, so the chest does not cover the hands", () => {
  // Less than the whole 14 cm: a part of the way this body goes anyway, to keep its chest off the camera.
  assert.ok(standsBack(-80, true) - standsBack(-80, false) > 0.08);
  for (const degrees of [60, 0, -30]) {
    assert.ok(Math.abs(standsBack(degrees, true) - standsBack(degrees, false)) < 1e-9, `${degrees}`);
  }
});

test("it goes there evenly with the look", () => {
  for (let degrees = -89; degrees < 0; degrees += 1) {
    const step = standsBack(degrees - 1, true) - standsBack(degrees, true);
    assert.ok(step > -1e-6 && step < 0.012, `${degrees}: ${step}`);
  }
  disposeFirstPersonBody(body);
});
