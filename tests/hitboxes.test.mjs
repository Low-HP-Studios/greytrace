// The hitboxes of the two real bodies: no way through the trunk, however straight or bent the back is.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { loadModule } from "../scripts/load-module.mjs";

const { HitboxRig, createHitboxHit } = await loadModule("/src/game/hitboxes.ts");
const { normalizeBoneName } = await loadModule("/src/game/scene/CharacterModel.ts");
const DEG = Math.PI / 180;

/** A body without its pictures, which Node cannot read. */
function loadBody(file) {
  const glb = readFileSync(new URL(`../public/assets/models/character/base/${file}`, import.meta.url));
  const length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString("utf8", 20, 20 + length));
  for (const key of ["materials", "textures", "images", "samplers", "extensionsUsed", "extensionsRequired"]) delete json[key];
  for (const { primitives } of json.meshes) for (const primitive of primitives) delete primitive.material;
  let text = JSON.stringify(json);
  while (text.length % 4) text += " ";
  const head = Buffer.from(glb.subarray(0, 20));
  const rest = glb.subarray(20 + length);
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  const all = Uint8Array.from(Buffer.concat([head, Buffer.from(text), rest]));
  return new Promise((resolve, reject) => new GLTFLoader().parse(all.buffer, "", ({ scene }) => resolve(scene), reject));
}

const BODIES = { male: "gt_m_body_noedge.glb", female: "gt_f_body_swat.glb" };

describe("hitboxes of the trunk", () => {
  for (const [name, file] of Object.entries(BODIES)) {
    test(`no gap between the chest, the stomach and the pelvis, ${name} body`, async () => {
      const body = await loadBody(file);
      const bones = {};
      body.traverse((node) => { if (node.isBone) bones[normalizeBoneName(node.name)] = node; });
      const spine = Object.keys(bones).filter((key) => /spine/i.test(key)).map((key) => bones[key]);
      const neck = bones[Object.keys(bones).find((key) => /neck$/i.test(key))];
      const hips = bones[Object.keys(bones).find((key) => /hips$/i.test(key))];
      assert.ok(spine.length >= 3 && neck && hips);
      const rest = spine.map(({ quaternion }) => quaternion.clone());
      const rig = HitboxRig.fromObject(body);
      const hit = createHitboxHit();
      const [low, high] = [new THREE.Vector3(), new THREE.Vector3()];
      // Each of the three joints turns this far: back, straight and well forward; then to the side.
      for (const [axis, bends] of [["x", [-10, -6, -3, 0, 3, 6, 10, 15]], ["z", [-8, 8]]]) {
        for (const bend of bends) {
          spine.forEach((bone, i) => {
            bone.quaternion.copy(rest[i]).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(axis === "x" ? bend * DEG : 0, 0, axis === "z" ? bend * DEG : 0)));
          });
          body.updateMatrixWorld(true);
          hips.getWorldPosition(low);
          neck.getWorldPosition(high);
          for (let share = 0; share <= 0.9; share += 0.01) {
            const middle = low.clone().lerp(high, share);
            for (const around of [0, 45, 180, 225]) {
              const to = new THREE.Vector3(-Math.sin(around * DEG), 0, -Math.cos(around * DEG));
              const right = new THREE.Vector3(-to.z, 0, to.x);
              for (const side of [-0.06, 0, 0.06]) {
                const origin = middle.clone().addScaledVector(to, -4).addScaledVector(right, side);
                const place = `${axis} ${bend} degrees, from ${around}, ${Math.round(share * 100)}% up, ${side} m aside`;
                assert.ok(rig.raycast(new THREE.Ray(origin, to), 10, hit), place);
                assert.equal(hit.zone, "body", place);
              }
            }
          }
        }
      }
    });
  }

  test("loose clothes make nobody easier to hit: the shapes are the ones measured under them", async () => {
    const saved = JSON.parse(readFileSync(new URL("../src/game/hitbox-fits.json", import.meta.url), "utf8"));
    const point = new THREE.Vector3();
    for (const [name, file] of Object.entries(BODIES)) {
      const body = await loadBody(file);
      body.updateMatrixWorld(true);
      const { shapes } = HitboxRig.fromObject(body);
      const fits = saved[name === "male" ? "gt_m_body" : "gt_f_body"];
      assert.deepEqual(shapes.map(({ part }) => part), fits.map(({ part }) => part));
      const meshes = [];
      const bones = {};
      body.traverse((node) => {
        if (node.isSkinnedMesh) meshes.push(node);
        if (node.isBone) bones[normalizeBoneName(node.name)] = node;
      });
      for (const { part, boneName, half, center } of fits.filter(({ part }) => ["chest", "stomach", "pelvis"].includes(part))) {
        const shape = shapes.find((other) => other.part === part);
        for (const [i, axis] of ["x", "y", "z"].entries()) assert.ok(Math.abs(shape.half[axis] - half[i]) < 1e-4, `${name} ${part}`);
        // Front and back of what is drawn at the height of the box.
        const bone = bones[normalizeBoneName(boneName)] ?? bones[boneName];
        let [front, back] = [-Infinity, Infinity];
        for (const mesh of meshes) for (let v = 0; v < mesh.geometry.attributes.position.count; v++) {
          bone.worldToLocal(mesh.localToWorld(mesh.getVertexPosition(v, point)));
          if (Math.abs(point.y - center[1]) > half[1] || Math.abs(point.x - center[0]) > half[0]) continue;
          front = Math.max(front, point.z);
          back = Math.min(back, point.z);
        }
        assert.ok(center[2] + half[2] < front + 0.01 && center[2] - half[2] > back - 0.01, `${name} ${part} stands out of the clothes`);
      }
    }
  });

  test("the longer stomach box stays inside the outline of the chest and the pelvis", async () => {
    for (const file of Object.values(BODIES)) {
      const body = await loadBody(file);
      body.updateMatrixWorld(true);
      const rig = HitboxRig.fromObject(body);
      rig.update();
      const boxOf = (part) => rig.shapes.find((shape) => shape.part === part);
      const wide = (part) => boxOf(part).half.x;
      assert.ok(wide("stomach") < wide("chest") && wide("stomach") < wide("pelvis"));
    }
  });
});
