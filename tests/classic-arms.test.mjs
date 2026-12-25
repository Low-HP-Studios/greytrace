import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { ClassicArms } = await loadModule("/src/game/scene/runtime/classic-arms.ts");
const { createArmChain, solveArmIK } = await loadModule("/src/game/scene/runtime/arm-ik.ts");

/** A trunk with two arms, and a clip that holds both hands where a rifle would be. */
function createBody() {
  const model = new THREE.Group();
  const bones = [];
  const add = (parent, name, x, y) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y, 0);
    parent.add(bone);
    bones.push(bone);
    return bone;
  };
  const chest = add(model, "Spine2", 0, 1.3);
  for (const [side, x] of [["Left", 1], ["Right", -1]]) {
    const upper = add(add(chest, `${side}Shoulder`, 0.04 * x, 0.1), `${side}Arm`, 0.13 * x, 0);
    const hand = add(add(upper, `${side}ForeArm`, 0, -0.25), `${side}Hand`, 0, -0.23);
    for (const [finger, off] of [["Index", 0.03], ["Middle", 0], ["Pinky", -0.04]]) add(hand, `${side}Hand${finger}1`, off * x, -0.09);
  }
  model.updateMatrixWorld(true);
  const bind = new Map(bones.map((bone) => [bone, bone.matrixWorld.clone()]));
  const left = createArmChain(model, "Left", bind);
  const right = createArmChain(model, "Right", bind);
  const clip = () => {
    for (const { upper, fore, hand } of [left, right]) {
      upper.rotation.set(-0.5, 0, 0);
      fore.rotation.set(-1.4, 0, 0);
      hand.quaternion.identity();
    }
    model.updateMatrixWorld(true);
  };
  return { model, skeleton: { left, right, chest, chestRestInverse: new THREE.Quaternion() }, clip };
}

function createController(more) {
  return {
    getSlideState: () => ({ active: false }), isGrounded: () => true, getMoveInput: () => ({ x: 0, y: 1 }),
    isMoving: () => true, isCrouched: () => false, getLeanValue: () => 0, isSprinting: () => true,
    getVerticalVelocity: () => -1, getBodyYaw: () => 0, getMovementTier: () => "sprint", ...more,
  };
}

const placeOf = (bone) => new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
const GRIP = new THREE.Vector3(-0.12, 1.15, 0.36);
const DOWN = new THREE.Vector3(0, -1, 0);

describe("empty arms on Classic", () => {
  const poses = {
    slide: { getSlideState: () => ({ active: true }) },
    air: { isGrounded: () => false },
    crouch: { isCrouched: () => true },
  };
  for (const [name, more] of Object.entries(poses)) {
    // The gun may come when the arms are still on their way into the pose.
    for (const hz of [60, 144]) for (const emptyFor of [0.12, 0.15, 0.2, 0.6]) {
      test(`a gun drawn ${emptyFor} s into the ${name} has the hand without a jump, at ${hz}`, () => {
        const { model, skeleton, clip } = createBody();
        const arms = new ClassicArms(model, skeleton);
        const controller = createController(more);
        const { hand } = skeleton.right;
        const dt = 1 / hz;
        for (let t = 0; t < emptyFor; t += dt) {
          clip();
          arms.update(controller, true, dt);
        }
        const last = placeOf(hand);
        const start = last.distanceTo(GRIP);
        let before = 0;
        let ended = 0;
        for (let t = 0; t < 0.6; t += dt) {
          clip();
          const share = arms.handOver(controller, true, dt);
          if (share === null) ended ||= t;
          else {
            assert.ok(ended === 0, "it is over once");
            assert.ok(share >= before && share < 1, `${before} to ${share}`);
            before = share;
          }
          solveArmIK(skeleton.right, GRIP, new THREE.Quaternion(), DOWN, share ?? 1, 0);
          const now = placeOf(hand);
          const step = now.distanceTo(last);
          assert.ok(step < (0.03 + start * 0.17) * (60 / hz), `${step} m of ${start} at ${t.toFixed(3)} s`);
          last.copy(now);
        }
        assert.ok(ended > 0.15 && ended < 0.5, `${ended}`);
        assert.ok(last.distanceTo(GRIP) < 0.02);
      });
    }
  }

  test("with nothing to hand over the gun's own blend goes on", () => {
    const { model, skeleton, clip } = createBody();
    const arms = new ClassicArms(model, skeleton);
    const controller = createController();
    clip();
    assert.equal(arms.update(controller, true, 0.016), 0);
    const { hand } = skeleton.right;
    const was = placeOf(hand);
    assert.equal(arms.handOver(controller, true, 0.016), null);
    assert.ok(placeOf(hand).distanceTo(was) < 1e-9);
  });
});
