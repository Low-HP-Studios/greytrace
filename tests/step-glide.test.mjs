import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { closeLoader, loadModule } from "../scripts/load-module.mjs";

const THREE = await import("three");
const { PlayerMotion } = await loadModule("/src/game/scene/runtime/player-motion.ts");
const { placeFirstPersonBody } = await loadModule("/src/game/scene/runtime/fp-body.ts");

/** The eye's height in the head and over a step just taken (metres). */
const EYE = 1.4;
const SOFT = -0.24;

describe("the glide over a step", () => {
  after(closeLoader);

  test("is in the eye once, whoever has it", () => {
    const motion = new PlayerMotion();
    motion.eye.height = EYE;
    motion.frame.eyeSoft = SOFT;
    for (const share of [0, 0.3, 1]) {
      motion.eyeShare.value = share;
      assert.ok(Math.abs(motion.eyeHeight(EYE + SOFT) - (EYE + SOFT)) < 1e-9, `${share}`);
    }
  });

  test("takes the first-person body along, so the arms reach the gun", () => {
    const headUnderEye = (soft) => {
      const root = new THREE.Object3D();
      const head = new THREE.Bone();
      head.position.set(0, EYE + 0.08, 0);
      root.add(head);
      root.updateMatrixWorld(true);
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(0, EYE + soft, 0);
      camera.updateMatrixWorld(true);
      placeFirstPersonBody({ head }, root, camera, 0, 1, undefined, soft);
      return head.getWorldPosition(new THREE.Vector3()).sub(camera.position).y;
    };
    for (const soft of [SOFT, -SOFT]) assert.ok(Math.abs(headUnderEye(soft) - headUnderEye(0)) < 1e-9, `${soft}`);
  });
});
