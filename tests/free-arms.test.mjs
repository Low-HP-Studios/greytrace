import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const arms = await loadModule("/src/game/anim/free-arms.ts");
const { createHumanPose } = await loadModule("/src/game/anim/human-pose.ts");
const { createArmChain } = await loadModule("/src/game/scene/runtime/arm-ik.ts");
const { createGait, mixGait } = await loadModule("/src/game/anim/gait-presets.ts");
const { cycleSeconds } = await loadModule("/src/game/anim/gait.ts");
const DEG = Math.PI / 180;

function createArms() {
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
  const trunk = add(model, "Spine2", 0, 1.3);
  for (const [side, x] of [["Left", 1], ["Right", -1]]) {
    const upper = add(add(trunk, `${side}Shoulder`, 0.04 * x, 0.1), `${side}Arm`, 0.13 * x, 0);
    const hand = add(add(upper, `${side}ForeArm`, 0, -0.25), `${side}Hand`, 0, -0.23);
    for (const [finger, off] of [["Index", 0.03], ["Middle", 0], ["Pinky", -0.04]]) add(hand, `${side}Hand${finger}1`, off * x, -0.09);
  }
  model.updateMatrixWorld(true);
  const bind = new Map(bones.map((bone) => [bone, bone.matrixWorld.clone()]));
  return { model, left: createArmChain(model, "Left", bind), right: createArmChain(model, "Right", bind) };
}
const at = (object) => new THREE.Vector3().setFromMatrixPosition(object.matrixWorld);
const steps = (phase, more) => ({ phase, way: 1, sideways: 0, walk: 0, dash: 1, crouch: 0, firstPerson: 0, ...more });

describe("empty arms", () => {
  // (The chest stands upright here: leaning into the run, the hands go further back.)
  test("flat out the hands drive from behind the hip to the face, elbows about square, each across from the other", () => {
    const { left, right } = createArms();
    const pose = createHumanPose();
    const chest = new THREE.Quaternion();
    let [lowest, highest, back, front] = [9, -9, 9, -9];
    for (let i = 0; i < 40; i += 1) {
      arms.swingArms(pose, steps(i / 40));
      arms.poseFreeArm(left, pose.arms[0], chest, 1);
      const hand = at(left.hand).sub(at(left.upper));
      lowest = Math.min(lowest, hand.y);
      highest = Math.max(highest, hand.y);
      back = Math.min(back, hand.z);
      front = Math.max(front, hand.z);
      assert.ok(pose.arms[0].bend > 75 * DEG && pose.arms[0].bend < 120 * DEG);
      const here = pose.arms[0].swing;
      arms.swingArms(pose, steps(i / 40 + 0.5));
      arms.poseFreeArm(right, pose.arms[1], chest, 1);
      assert.ok(Math.abs(pose.arms[1].swing - here) < 1e-6, "half a cycle later the other arm is there");
      const other = at(right.hand).sub(at(right.upper));
      assert.ok(other.distanceTo(new THREE.Vector3(-hand.x, hand.y, hand.z)) < 1e-3, "both sides are mirrored");
    }
    assert.ok(front > 0.25 && back < -0.1, `${back} to ${front}`);
    assert.ok(highest > -0.02 && lowest < -0.2, `${lowest} to ${highest}`);
  });

  test("a slide has one hand back and low, the other loose in front, never both ahead", () => {
    const { left, right } = createArms();
    const pose = createHumanPose();
    arms.slideArms(pose, 0.4);
    arms.poseFreeArm(left, pose.arms[0], new THREE.Quaternion(), 1);
    arms.poseFreeArm(right, pose.arms[1], new THREE.Quaternion(), 1);
    const front = at(left.hand).sub(at(left.upper));
    const back = at(right.hand).sub(at(right.upper));
    assert.ok(front.z > 0.2 && back.z < -0.2 && back.y < -0.2, `${front.z} ${back.z} ${back.y}`);
  });

  test("laid back in a slide, as others see it, one hand goes back and down, the other ahead and outside its shoulder", () => {
    const { left, right } = createArms();
    const pose = createHumanPose();
    arms.slideArms(pose, 0.4, 1);
    // The chest lies back and is turned to the low hand, as in `slide.ts`.
    const back = new THREE.Quaternion().setFromEuler(new THREE.Euler(-38 * DEG, -42 * DEG, 0, "YXZ"));
    arms.poseFreeArm(left, pose.arms[0], back, 1);
    arms.poseFreeArm(right, pose.arms[1], back, 1);
    const out = at(left.hand).sub(at(left.upper));
    const low = at(right.hand).sub(at(right.upper));
    assert.ok(low.z < -0.2 && low.y < -0.3, `${low.toArray()}`);
    assert.ok(out.z > 0.2 && out.x > 0.1 && out.y > low.y + 0.1, `${out.toArray()}`);
  });

  test("a throw off a ledge swings both hands up and ahead, a little higher in first person so they are seen", () => {
    const { left, right } = createArms();
    const heights = [0, 1].map((firstPerson) => {
      const pose = createHumanPose();
      arms.hangArms(pose, 0, 0);
      arms.throwArms(pose, 1, firstPerson);
      return [left, right].map((arm, i) => {
        arms.poseFreeArm(arm, pose.arms[i], new THREE.Quaternion(), 1);
        const hand = at(arm.hand).sub(at(arm.upper));
        assert.ok(hand.z > 0.2, `${hand.z}`);
        return hand.y;
      });
    });
    assert.ok(heights[0].every((y, i) => y > -0.3 && heights[1][i] > y), `${heights}`);
  });

  test("no pose wrings an elbow or a wrist, whatever turn the hold on a gun had got to", () => {
    const { left, right } = createArms();
    const pose = createHumanPose();
    const poses = {
      hang: () => arms.hangArms(pose, 0, 0),
      crouch: () => arms.hangArms(pose, 1, 0),
      ...Object.fromEntries([0, 0.25, 0.5, 0.75].map((phase) => [`run ${phase}`, () => arms.swingArms(pose, steps(phase))])),
      rise: () => arms.flyArms(pose, 1, 0, 1, 0),
      fall: () => arms.flyArms(pose, 0, 1, 0, 0),
      throw: () => arms.throwArms(pose, 1, 1),
      slide: () => arms.slideArms(pose, 0.4),
      "slide laid back": () => arms.slideArms(pose, 0.4, 1),
    };
    // (From the rest pose of the arms above, whose palms look to the front: a hanging arm is a quarter turn away.)
    const twist = (q, axis) => {
      const angle = 2 * Math.atan2(axis.dot(new THREE.Vector3(q.x, q.y, q.z)), q.w);
      return Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) / DEG;
    };
    for (const [name, set] of Object.entries(poses)) {
      set();
      for (const [i, arm] of [left, right].entries()) {
        for (const before of [Number.NaN, 0, 3.9, -3.9]) {
          arm.twist.last = before;
          arms.poseFreeArm(arm, pose.arms[i], new THREE.Quaternion(), 1);
          const elbow = twist(arm.foreRest.clone().invert().multiply(arm.fore.quaternion), arm.foreAxis);
          const wrist = twist(arm.hand.quaternion.clone().multiply(arm.handRest.clone().invert()), arm.foreAxis);
          assert.ok(elbow < 90 && wrist < 90, `${name}, ${arm.side}, after ${before}: elbow ${elbow}, wrist ${wrist}`);
        }
      }
    }
  });

  test("a share of 0 leaves the arm alone", () => {
    const { left } = createArms();
    const before = left.upper.quaternion.clone();
    const pose = createHumanPose();
    arms.hangArms(pose, 0, 0);
    arms.poseFreeArm(left, pose.arms[0], new THREE.Quaternion(), 0);
    assert.ok(left.upper.quaternion.equals(before));
  });
});

test("the run flat out keeps a runner's step rate up to 15 m/s", () => {
  const gait = createGait();
  mixGait(gait, 1, 0, 0, 0, 1, 1, createGait());
  for (const speed of [9, 10.5, 12, 15]) {
    const rate = 2 / cycleSeconds(gait, speed);
    assert.ok(rate > 3.5 && rate < 5.3, `${rate} steps a second at ${speed} m/s`);
  }
});
