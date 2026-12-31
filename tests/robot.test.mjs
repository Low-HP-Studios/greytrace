// The robot that dummies and bots are (scripts/blender/make_robot.py, src/game/scene/robot-look.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { BODIES, loadBody } from "./real-body.mjs";
import { measureSize } from "./target-size.mjs";

const { ROBOT_PARTS, createRobotMaterial, setRobotNumber } = await loadModule("/src/game/scene/robot-look.ts");
const { TARGET_PALETTES } = await loadModule("/src/game/settings/target-colors.ts");
const { HITBOX_PART_ZONE, HitboxRig } = await loadModule("/src/game/hitboxes.ts");
const { registerFarMeshes } = await loadModule("/src/game/scene/runtime/character-mesh-lod.ts");
const { attachTargetAnimLod, createTargetAnimLod } = await loadModule("/src/game/scene/runtime/target-anim-lod.ts");

const FILES = ["gt_robot", "gt_robot_lod1", "gt_robot_lod2"].map((name) => `../robot/${name}.glb`);
const MOST_TRIANGLES = [38_000, 6_200, 3_200];

function meshOf(model) {
  const meshes = [];
  model.traverse((mesh) => { if (mesh.isSkinnedMesh) meshes.push(mesh); });
  assert.equal(meshes.length, 1);
  return meshes[0];
}

describe("the robot", () => {
  test("each file is one mesh on the man's bones, as high as he is, without pictures", async () => {
    const man = [];
    (await loadBody(BODIES.male)).traverse((mesh) => { if (mesh.isSkinnedMesh) man.push(mesh); });
    for (const [level, file] of FILES.entries()) {
      const glb = readFileSync(new URL(`../public/assets/models/character/base/${file}`, import.meta.url));
      const json = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
      assert.equal(json.images?.length ?? 0, 0);
      assert.deepEqual(json.materials.map(({ name }) => name), ["robot"]);
      const { geometry, skeleton } = meshOf(await loadBody(file));
      assert.deepEqual(skeleton.bones.map(({ name }) => name), man[0].skeleton.bones.map(({ name }) => name));
      skeleton.boneInverses.forEach((inverse, i) => inverse.elements.forEach((value, k) =>
        assert.ok(Math.abs(value - man[0].skeleton.boneInverses[i].elements[k]) < 1e-4, skeleton.bones[i].name)));
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      assert.ok(Math.abs(min.y) < 0.002 && Math.abs(max.y - 1.8) < 0.002, `${file}: ${min.y} to ${max.y}`);
      assert.ok(geometry.index.count / 3 <= MOST_TRIANGLES[level], `${file}: ${geometry.index.count / 3} triangles`);
      const { _look: look, skinWeight } = geometry.attributes;
      for (let i = 0; i < look.count; i += 1) {
        const part = Math.round(look.getZ(i) * 15);
        assert.ok(Math.abs(look.getZ(i) * 15 - part) < 0.01 && part < ROBOT_PARTS.length, `${file}: part ${part}`);
        const sum = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i);
        assert.ok(Math.abs(sum - 1) < 0.01, `${file}: weights of ${sum}`);
      }
    }
  });

  test("the far ones can take the place of the near one", async () => {
    const [near, ...far] = await Promise.all(FILES.map(loadBody));
    for (const model of [near, ...far]) meshOf(model).material.name = "robot";
    const warned = [];
    const { warn } = console;
    console.warn = (...words) => warned.push(words.join(" "));
    try {
      registerFarMeshes(near, far);
    } finally {
      console.warn = warn;
    }
    assert.deepEqual(warned, []);
  });

  test("the paint says which zone a shot meets", async () => {
    const zones = { head: "head", top: "body", bottom: "leg" };
    for (const file of FILES) {
      const model = await loadBody(file);
      const { geometry, skeleton } = meshOf(model);
      const rig = HitboxRig.fromObject(model);
      const { _look: look, skinIndex, skinWeight } = geometry.attributes;
      for (let i = 0; i < look.count; i += 1) {
        const zone = zones[ROBOT_PARTS[Math.round(look.getZ(i) * 15)].color];
        if (!zone) continue;
        const weights = [0, 1, 2, 3].map((k) => skinWeight.getComponent(i, k));
        const bone = skeleton.bones[skinIndex.getComponent(i, weights.indexOf(Math.max(...weights)))];
        assert.equal(HITBOX_PART_ZONE[rig.partOfBone(bone)], zone, `${file}: ${bone.name}`);
      }
    }
  });

  test("head, trunk and legs are told apart by brightness in every color", () => {
    const brightness = (color) => {
      const { r, g, b } = new THREE.Color(color);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const [name, { head, top, bottom }] of Object.entries(TARGET_PALETTES)) {
      assert.ok(brightness(head) > brightness(top) * 1.8, `${name}: head`);
      assert.ok(brightness(top) > brightness(bottom) * 1.8, `${name}: legs`);
    }
  });

  test("it is as large to hit as the body before it, near and far", async () => {
    for (const pose of ["stands", "runs"]) {
      const how = { sides: 6, cell: 0.014 };
      const man = await measureSize({ file: BODIES.male, id: "m-noedge" }, pose, how);
      for (const file of FILES) {
        const size = await measureSize({ file, id: "m-noedge" }, pose, how);
        for (const zone of ["head", "body", "leg"]) {
          const more = size[zone] / man[zone] - 1;
          // Six sides are coarse; scripts/characters/robot-size.mjs has all 24.
          assert.ok(Math.abs(more) < 0.09, `${file} ${pose}: ${zone} ${(more * 100).toFixed(1)}%`);
        }
      }
    }
  });

  test("its shader is made from three's own, and a new color only changes numbers", () => {
    const material = createRobotMaterial();
    const shader = { uniforms: {}, ...THREE.ShaderLib.standard };
    material.onBeforeCompile(shader);
    for (const color of Object.keys(TARGET_PALETTES)) {
      const { version } = material;
      material.setColor(color);
      assert.equal(material.version, version);
      ["head", "top", "bottom"].forEach((name, i) =>
        assert.equal(shader.uniforms.robotColor.value[i].getHexString(), TARGET_PALETTES[color][name].slice(1)));
    }
  });

  test("flash and lights are numbers of one robot, seen at once also while its bones rest", async () => {
    const [one, other] = await Promise.all([loadBody(FILES[2]), loadBody(FILES[2])]);
    const { skeleton } = meshOf(one);
    const lod = createTargetAnimLod();
    attachTargetAnimLod(lod, one);
    one.updateMatrixWorld(true);
    skeleton.update();
    setRobotNumber(skeleton, "flash", 0.5);
    lod.frozen = true;
    const { version } = skeleton.boneTexture;
    const bones = skeleton.boneMatrices.slice(0, 52 * 16);
    setRobotNumber(skeleton, "dark", 1);
    assert.ok(skeleton.boneTexture.version > version);
    setRobotNumber(skeleton, "dark", 1);
    assert.equal(skeleton.boneTexture.version, version + 1, "the same number again costs nothing");
    // As the shader reads them: the last matrix of the picture.
    assert.equal(skeleton.boneTexture.image.width, 16);
    assert.deepEqual([...skeleton.boneTexture.image.data.slice(63 * 16, 63 * 16 + 2)], [0.5, 1]);
    assert.deepEqual(skeleton.boneMatrices.slice(0, 52 * 16), bones);
    lod.frozen = false;
    one.updateMatrixWorld(true);
    skeleton.update();
    assert.deepEqual([...skeleton.boneMatrices.slice(63 * 16, 63 * 16 + 2)], [0.5, 1], "a new pose keeps them");
    assert.notEqual(meshOf(other).skeleton.boneMatrices?.[63 * 16], 0.5);
  });
});
