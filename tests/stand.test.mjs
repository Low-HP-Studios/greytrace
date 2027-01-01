import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { loadBody } from "./real-body.mjs";

const { armsAtEase, standAtEase } = await loadModule("/src/game/anim/stand.ts");

const BODIES = [
  ["m-noedge", "gt_m_body_noedge.glb"],
  ["f-swat", "gt_f_body_swat.glb"],
];

async function stand(id, file) {
  const model = await loadBody(file);
  standAtEase(model, id);
  model.updateMatrixWorld(true);
  const at = (bone) => model.getObjectByName(bone).getWorldPosition(new THREE.Vector3());
  return { model, at };
}

describe("the stand at ease with empty hands", () => {
  for (const [id, file] of BODIES) {
    test(`${id}: both feet on the ground, arms at the sides, the same left and right`, async () => {
      const rest = await loadBody(file);
      rest.updateMatrixWorld(true);
      const { at } = await stand(id, file);
      for (const side of ["Left", "Right"]) {
        const foot = at(`${side}Foot`);
        const before = rest.getObjectByName(`${side}Foot`).getWorldPosition(new THREE.Vector3());
        assert.ok(Math.abs(foot.y - before.y) < 0.003, `${side} foot ${foot.y - before.y}`);
        const hand = at(`${side}Hand`);
        const hips = at(`${side}UpLeg`);
        assert.ok(Math.abs(hand.x) > Math.abs(hips.x) + 0.05, `${side} hand beside the leg`);
        assert.ok(hand.y < at(`${side}ForeArm`).y && at(`${side}HandMiddle3`).y < hand.y, `${side} arm hangs`);
      }
      for (const bone of ["Hand", "ForeArm", "Leg", "Foot"]) {
        const left = at(`Left${bone}`);
        const right = at(`Right${bone}`);
        assert.ok(Math.hypot(left.x + right.x, left.y - right.y, left.z - right.z) < 0.03, bone);
      }
    });

    test(`${id}: every bone of the body has its turn`, async () => {
      const { model } = await stand(id, file);
      const other = await loadBody(file);
      const missed = [];
      standAtEase(other, "nobody");
      model.traverse((bone) => {
        if (bone.isBone && !/_end$|^root$|^Hips$/i.test(bone.name) && bone.quaternion.equals(other.getObjectByName(bone.name).quaternion)) missed.push(bone.name);
      });
      assert.deepEqual(missed, []);
    });
  }

  test("the arms of a dummy are shoulder to fingertip, and nothing else", () => {
    const arms = armsAtEase();
    assert.equal(arms.size, 2 * (4 + 15));
    for (const [bone, turn] of arms) {
      assert.match(bone, /^(Left|Right)(Shoulder|Arm|ForeArm|Hand)/);
      assert.ok(Math.abs(turn.length() - 1) < 1e-4);
    }
  });
});
