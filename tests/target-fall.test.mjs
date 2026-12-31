import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { standTarget } from "./flinch-body.mjs";

const { strikeTarget } = await loadModule("/src/game/scene/runtime/target-fall.ts");
const { getBodyGrips } = await loadModule("/src/game/weapons/grips/index.ts");
const { FALL_PUSH, RAGDOLL } = await loadModule("/src/sim/ragdoll/ragdoll-data.ts");
const { PART } = await loadModule("/src/sim/ragdoll/human-shape.ts");
const { createRandom } = await loadModule("/src/sim/random.ts");

const MALE = { file: "gt_m_body_noedge.glb", id: "m-noedge" };
const FEMALE = { file: "gt_f_body_swat.glb", id: "f-swat" };
const SAND = { boxes: [], ramps: [], floors: [{ minX: -100, maxX: 100, minZ: -100, maxZ: 100, y: 0 }] };
const UP = new THREE.Vector3(0, 1, 0);

/** Where a hit lands (to his left, up, ahead) and which way it goes, as he stands. */
const HITS = {
  head: ["head", [0.02, 1.5, 0.1], [0, 0, -1], FALL_PUSH.middle],
  temple: ["head", [0.08, 1.48, 0], [-1, 0, -0.2], FALL_PUSH.middle],
  chest: ["body", [0.1, 1.2, 0.12], [0, -0.05, -1], FALL_PUSH.middle],
  back: ["body", [0.05, 1.15, -0.12], [0, 0, 1], FALL_PUSH.close],
  leg: ["leg", [0.1, 0.5, 0.06], [0, -0.1, -1], FALL_PUSH.middle],
  breach: ["body", [0, 1.2, 0.12], [0, 0, -1], FALL_PUSH.breach],
  fist: ["head", [0.04, 1.46, 0.1], [-0.35, 0, -1], FALL_PUSH.punch],
};

function kill(target, [zone, at, way, push], { world = SAND, vx = 0, gun = null } = {}) {
  const turn = ([left, up, ahead]) => new THREE.Vector3(-left, up, -ahead).applyAxisAngle(UP, target.root.rotation.y);
  strikeTarget(target.handle, zone, turn(at).add(target.root.position), turn(way).normalize(), push);
  target.fall.start(world, 0, vx, 0, gun);
}

const MASSES = { Spine2: 25, Hips: 15, Head: 5.5, LeftLeg: 12, RightLeg: 12, LeftForeArm: 4, RightForeArm: 4 };
const heightOf = (target, bone) => target.bones[bone].matrixWorld.elements[13];
function middleOf(target) {
  let height = 0;
  let mass = 0;
  for (const [bone, weight] of Object.entries(MASSES)) {
    height += heightOf(target, bone) * weight;
    mass += weight;
  }
  return height / mass;
}

/** How deep his limbs are in his trunk. */
function depthInTrunk(target) {
  const { body } = target.fall;
  let depth = 0;
  body.shape.pairs.forEach((pair, p) => {
    if (!pair.gun && (pair.b === PART.chest || pair.b === PART.pelvis)) depth = Math.max(depth, body.pairDepth(p));
  });
  return depth;
}

/** To the end; returns what was seen on the way. */
function watch(target, fps = 60) {
  const seen = { stillS: null, rise: 0, at09: 0 };
  let lowest = Infinity;
  for (let frame = 1; frame <= 4 * fps; frame += 1) {
    target.frame(1000 / fps);
    const height = middleOf(target);
    lowest = Math.min(lowest, height);
    seen.rise = Math.max(seen.rise, height - lowest);
    if (frame / fps <= 0.9) seen.at09 = height;
    if (!target.fall.moves) {
      seen.stillS = frame / fps;
      break;
    }
  }
  return seen;
}

describe("the fall of a dummy or a bot", () => {
  beforeEach(() => {
    assert.equal(RAGDOLL.gravity, 11, "the numbers are the game's");
  });

  for (const [who, body] of [["male", MALE], ["female", FEMALE]]) {
    for (const kind of ["dummy", "bot"]) {
      test(`${who} ${kind}: starts as he was drawn, goes down, lies still, and never gets up`, async () => {
        for (const [name, hit] of Object.entries(HITS)) {
          const target = await standTarget(kind, body, { yaw: 0.7 });
          const names = Object.keys(target.bones);
          const before = names.map((bone) => target.bones[bone].matrixWorld.clone());
          kill(target, hit);
          target.frame(0);
          names.forEach((bone, i) => {
            const off = Math.max(...before[i].elements.map((value, k) => Math.abs(value - target.bones[bone].matrixWorld.elements[k])));
            assert.ok(off < 1e-5, `${name}: no jump in the first frame, ${bone} ${off}`);
          });
          const seen = watch(target);
          assert.ok(seen.stillS !== null && seen.stillS < 2.4, `${name}: lies still after ${seen.stillS} s`);
          // Shot in the leg he goes over his knee first.
          assert.ok(seen.at09 < (name === "leg" ? 0.42 : 0.3), `${name}: down after 0.9 s, his middle is ${seen.at09} m high`);
          assert.ok(seen.rise < 0.06, `${name}: rose by ${seen.rise} m`);
          for (const bone of ["Head", "Hips", "Spine2"]) {
            const height = heightOf(target, bone);
            assert.ok(height > 0.03 && height < 0.36, `${name}: ${bone} lies at ${height} m`);
          }
          assert.ok(depthInTrunk(target) < 0.025, `${name}: a limb is ${depthInTrunk(target)} m deep in the trunk`);
        }
      });
    }
  }

  test("the same fall at any frame rate and through a pause", async () => {
    const ends = [];
    for (const fps of [30, 60, 144.3, 200]) {
      const target = await standTarget("bot", MALE, { vx: 5 });
      kill(target, HITS.chest, { vx: 5 });
      for (let t = 0; t < 0.3; t += 1 / fps) target.frame(1000 / fps);
      const standing = target.pose();
      for (let i = 0; i < 30; i += 1) target.frame(0);
      assert.deepEqual(target.pose(), standing, "a pause changes nothing");
      watch(target, fps);
      ends.push(target.pose());
    }
    for (const end of ends) assert.deepEqual(end, ends[0]);
  });

  test("a runner keeps his speed: he comes to lie well ahead of where he was hit", async () => {
    const ways = [];
    for (const vx of [0, 5.4]) {
      const target = await standTarget("bot", MALE, { yaw: -Math.PI / 2, vx });
      const from = target.bones.Hips.matrixWorld.elements[12];
      kill(target, HITS.back, { vx });
      for (let i = 0; i < 6; i += 1) target.frame(1000 / 60);
      if (vx) assert.ok(target.bones.Hips.matrixWorld.elements[12] - from > 0.4, "at once");
      watch(target);
      ways.push(target.bones.Hips.matrixWorld.elements[12] - from);
    }
    assert.ok(ways[1] - ways[0] > 0.8 && ways[1] < 5.2, `${ways}`);
  });

  test("walls and cover hold him, and no hit makes a fall that is wrong", async () => {
    const random = createRandom(31);
    const zones = [["head", 1.45, 0.06], ["body", 1.1, 0.15], ["leg", 0.5, 0.12]];
    const pushes = Object.values(FALL_PUSH);
    for (let i = 0; i < 48; i += 1) {
      const running = i % 4 === 1;
      const target = await standTarget(i % 2 ? "bot" : "dummy", i % 3 ? MALE : FEMALE, { yaw: random() * 6.28, vx: running ? 5.4 : 0, crouch: i % 8 === 3 });
      const [zone, height, wide] = zones[Math.floor(random() * 3)];
      const angle = random() * 6.28;
      const far = 0.42 + random() * 0.5;
      const side = Math.floor(random() * 4) * (Math.PI / 2);
      const { x, z } = target.root.position;
      const [cx, cz] = [x + Math.sin(side) * (far + 0.5), z + Math.cos(side) * (far + 0.5)];
      const box = { minX: cx - 0.5, maxX: cx + 0.5, minY: 0, maxY: random() < 0.5 ? 2.4 : 0.9, minZ: cz - 0.5, maxZ: cz + 0.5 };
      kill(
        target, [zone, [(random() * 2 - 1) * wide, height, 0.05], [Math.sin(angle), (random() - 0.6) * 0.3, Math.cos(angle)], pushes[i % pushes.length]],
        { world: { ...SAND, boxes: [box] }, vx: running ? 5.4 : 0 },
      );
      const seen = watch(target);
      const about = `fall ${i}, ${zone}`;
      assert.ok(seen.stillS !== null && seen.stillS <= RAGDOLL.longestS + 0.05, `${about}: ${seen.stillS}`);
      assert.ok(seen.rise < 0.09, `${about}: rose by ${seen.rise}`);
      assert.ok(depthInTrunk(target) < 0.05, `${about}: a limb in the trunk ${depthInTrunk(target)}`);
      for (const [name, bone] of Object.entries(target.bones)) {
        const [px, py, pz] = bone.matrixWorld.elements.slice(12, 15);
        assert.ok(Number.isFinite(px + py + pz), `${about}: ${name}`);
        assert.ok(py > -0.06, `${about}: ${name} is ${py} m under the sand`);
        const inBox = Math.min(px - box.minX, box.maxX - px, pz - box.minZ, box.maxZ - pz, box.maxY - py);
        assert.ok(inBox < 0.05, `${about}: ${name} is ${inBox} m in the block`);
      }
    }
  });

  test("his gun falls beside him and lies on the ground", async () => {
    const target = await standTarget("bot", MALE);
    const { wrist, turn } = getBodyGrips(MALE.id).guns.forge.right;
    const hand = target.bones.RightHand.matrixWorld;
    const back = turn.clone().invert();
    const gun = new THREE.Matrix4().extractRotation(hand)
      .multiply(new THREE.Matrix4().makeRotationFromQuaternion(back));
    gun.setPosition(wrist.clone().negate().applyMatrix4(gun.clone()).add(new THREE.Vector3().setFromMatrixPosition(hand)));
    kill(target, HITS.chest, { gun });
    const now = new THREE.Matrix4();
    assert.ok(target.fall.placeGun(now));
    gun.elements.forEach((value, i) => assert.ok(Math.abs(value - now.elements[i]) < 1e-6, "it starts in his hands"));
    watch(target);
    target.fall.placeGun(now);
    assert.ok(now.elements[13] > 0 && now.elements[13] < 0.3, `${now.elements[13]}`);
  });

  test("once he lies still nothing is worked out, and a new life has every bone back", async () => {
    for (const clips of [false, true]) {
      const target = await standTarget("dummy", MALE, { clips });
      const alive = target.pose();
      kill(target, HITS.head);
      watch(target);
      for (let i = 0; i < 3; i += 1) target.frame(16);
      const { poses } = target.lod;
      const lying = target.pose();
      for (let i = 0; i < 20; i += 1) target.frame(16);
      assert.equal(target.lod.poses, poses, "no bone is touched");
      assert.deepEqual(target.pose(), lying);
      target.fall.rise();
      assert.deepEqual(target.pose(), alive);
      assert.equal(target.lod.still, false);
      // And again, by nobody: a hit is used once.
      target.frame(16);
      target.fall.start(SAND, 0, 0, 0, null);
      const seen = watch(target);
      assert.ok(seen.at09 < 0.3);
      target.fall.rise();
    }
  });

  test("a body that is found lying there lies at once", async () => {
    const target = await standTarget("dummy", FEMALE);
    target.fall.start(SAND, 0, 0, 0, null, true);
    assert.equal(target.fall.moves, false);
    target.frame(16);
    assert.ok(middleOf(target) < 0.3);
  });
});
