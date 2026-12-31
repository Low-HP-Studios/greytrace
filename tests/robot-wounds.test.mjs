// What a robot shows of the hits it has taken (src/game/scene/robot-wounds.ts): dents that stay on the body, dead lights, a lost plate.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { standTarget } from "./flinch-body.mjs";
import { BODIES, loadBody } from "./real-body.mjs";

const { RobotWounds, WOUNDS, createRestPlace, getWounds } = await loadModule("/src/game/scene/robot-wounds.ts");
const { ROBOT_NUMBER, ROBOT_PARTS, createRobotMaterial, isPlateGone, setRobotWounds } = await loadModule("/src/game/scene/robot-look.ts");
const { raycastTarget } = await loadModule("/src/game/target-logic.ts");

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const place = (x = 0, y = 1.3) => ({ point: v3(x, y, 0.1), normal: v3(0, 0, 1), down: v3(0, -1, 0) });
const near = (a, b, most, text) => assert.ok(Math.abs(a - b) <= most, `${text}: ${a} and not ${b}`);
const createHit = () => ({ id: "", zone: "body", part: null, point: v3(0, 0, 0), normal: v3(0, 1, 0), distance: 0 });
const skeletonOf = (model) => {
  let found = null;
  model.traverse((mesh) => { found ??= mesh.isSkinnedMesh ? mesh.skeleton : null; });
  return found;
};
const stand = async (kind, options) => {
  const one = await standTarget(kind, { file: BODIES.robot, id: "m-noedge" }, options);
  for (let i = 0; i < 30; i += 1) one.frame(16);
  return one;
};

describe("the wounds of a robot", () => {
  test("the last eight stay, the oldest goes first", () => {
    const wounds = new RobotWounds();
    for (let i = 0; i < 11; i += 1) wounds.add(place(i / 100), "bullet", 18, 0.1, false, i * 100);
    assert.equal(wounds.count, WOUNDS.most);
    const places = Array.from({ length: WOUNDS.most }, (_, i) => Math.round(wounds.list[i * WOUNDS.numbers] * 100)).sort((a, b) => a - b);
    assert.deepEqual(places, [3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test("it gets worse in steps, and a new life is whole", () => {
    const wounds = new RobotWounds();
    const light = (from, ms) => {
      const seen = new Set();
      for (let t = from; t < from + ms; t += 16) {
        wounds.step(t);
        seen.add(wounds.chest);
      }
      return seen;
    };
    wounds.add(place(0.1), "bullet", 30, 0.3, false, 0);
    assert.deepEqual([...light(0, 2000)], [1]);
    assert.deepEqual([wounds.shoulders, wounds.isPlateOff], [[1, 1], false]);
    wounds.add(place(-0.1), "bullet", 15, 0.45, false, 2000);
    assert.ok(light(2000, 2000).size > 1, "it flickers");
    assert.ok(wounds.chest > 0);
    assert.deepEqual([wounds.shoulders, wounds.isPlateOff], [[1, 0], false], "the light on the side that was hit");
    wounds.add(place(0.1), "bullet", 15, 0.6, false, 4000);
    light(4000, WOUNDS.chestDiesMs + 32);
    assert.equal(wounds.chest, 0);
    assert.deepEqual(wounds.shoulders, [1, 0], "only one of them");
    wounds.add(place(), "bullet", 15, 0.75, true, 6000);
    assert.equal(wounds.isPlateOff, false, "a shot at the head leaves the belly");
    wounds.add(place(), "bullet", 15, 0.9, false, 6100);
    assert.equal(wounds.isPlateOff, true);
    const { version } = wounds;
    wounds.clear();
    assert.ok(wounds.version > version);
    assert.deepEqual([wounds.count, wounds.chest, wounds.shoulders, wounds.isPlateOff], [0, 1, [1, 1], false]);
    light(7000, 500);
    assert.equal(wounds.chest, 1);
  });

  test("a leak runs with the game clock, the same at any frame rate, and then costs nothing", () => {
    const run = (step) => {
      const wounds = new RobotWounds();
      wounds.add(place(), "bullet", 18, 0.2, false, 0);
      for (let t = 0; t <= 600; t += step) wounds.step(t);
      wounds.step(600);
      const half = wounds.list[11];
      wounds.step(600);
      assert.equal(wounds.list[11], half, "it stands in a pause");
      for (let t = 600; t <= 3000; t += step) wounds.step(t);
      return [wounds, half];
    };
    const [slow, half] = run(33);
    const [fast, other] = run(4);
    assert.equal(half, other);
    assert.equal(slow.list[11], fast.list[11]);
    assert.ok(half > 0.01 && half < slow.list[11] && slow.list[11] <= WOUNDS.leak[1] * 1.3, `${half}, ${slow.list[11]}`);
    const { version } = slow;
    slow.step(4000);
    assert.equal(slow.version, version);
  });

  test("a leak runs down along the surface, and only a little on a level one", () => {
    const wounds = new RobotWounds();
    wounds.add({ point: v3(0, 1, 0), normal: v3(0, 0.6, 0.8), down: v3(0, -1, 0) }, "bullet", 18, 0, false, 0);
    wounds.add({ point: v3(0, 1, 0), normal: v3(0, 1, 0), down: v3(0, -1, 0) }, "bullet", 18, 0, false, 0);
    wounds.step(1900);
    [[0, -0.8, 0.6]].forEach((way) => way.forEach((value, k) => near(wounds.list[8 + k], value, 1e-6, "way")));
    const flat = wounds.list.subarray(12, 24);
    near(Math.hypot(flat[8], flat[9], flat[10]), 1, 1e-6, "length of the way");
    near(flat[9], 0, 1e-6, "along the level place");
    assert.ok(flat[11] < 0.05);
  });

  test("the numbers lie where the shader reads them, and none on a bone", async () => {
    const skeleton = skeletonOf(await loadBody(BODIES.robot));
    const wounds = getWounds("somebody");
    assert.equal(getWounds("somebody"), wounds);
    for (let i = 0; i < 8; i += 1) wounds.add(place(i / 100), "slash", 30, 0.9, false, 0);
    setRobotWounds(skeleton, wounds);
    const list = skeleton.boneTexture.image.data;
    const { width, height } = skeleton.boneTexture.image;
    assert.deepEqual([width, height], [16, 16], "the shader counts on it");
    const last = list.length - 16;
    assert.deepEqual([...list.subarray(last - 96, last)], [...wounds.list]);
    assert.deepEqual([list[last + ROBOT_NUMBER.dents], list[last + ROBOT_NUMBER.plateOff]], [8, 1]);
    assert.ok(last - 96 >= skeleton.bones.length * 16);
    assert.ok(isPlateGone(skeleton));
    wounds.clear();
    setRobotWounds(skeleton, wounds);
    assert.ok(!isPlateGone(skeleton) && list[last + ROBOT_NUMBER.dents] === 0);
    // The first dent is read from that far before the end.
    const material = createRobotMaterial();
    const shader = { uniforms: {}, ...THREE.ShaderLib.standard };
    material.onBeforeCompile(shader);
    assert.ok(shader.fragmentShader.includes(`int texel = ${(16 + 96) / 4} - i * 3;`));
  });

  for (const [kind, options] of [["dummy", {}], ["bot", { vx: 4 }], ["bot", { crouch: true }]]) {
    test(`a dent stays where it was struck on the body of a ${kind} ${JSON.stringify(options)}`, async () => {
      const one = await stand(kind, options);
      const hit = createHit();
      const rest = createRestPlace();
      let checked = 0;
      const mesh = [];
      one.model.traverse((child) => { if (child.isSkinnedMesh) mesh.push(child); });
      const { position, skinIndex, skinWeight } = mesh[0].geometry.attributes;
      for (const height of [0.5, 0.9, 1.1, 1.25, 1.5]) for (const around of [0, 1.6, 3.1, 4.6]) {
        const target = v3(0, height, 0).add(one.root.position);
        const way = v3(-Math.sin(around), -0.1, -Math.cos(around)).normalize();
        if (!raycastTarget(one.handle, new THREE.Ray(target.clone().addScaledVector(way, -3), way), 10, hit)) continue;
        assert.ok(one.handle.drawn.locate(hit.point, way, rest));
        near(rest.normal.length(), 1, 1e-5, "way out");
        // Back from the resting body to the drawn one, by the bones of the nearest point there.
        let nearest = 0;
        let least = Infinity;
        const p = v3(0, 0, 0);
        for (let i = 0; i < position.count; i += 1) {
          const d = p.fromBufferAttribute(position, i).distanceToSquared(rest.point);
          if (d < least) [least, nearest] = [d, i];
        }
        const m = new THREE.Matrix4().multiplyScalar(0);
        for (let k = 0; k < 4; k += 1) {
          const bone = new THREE.Matrix4().fromArray(mesh[0].skeleton.boneMatrices, skinIndex.getComponent(nearest, k) * 16);
          bone.elements.forEach((value, e) => { m.elements[e] += value * skinWeight.getComponent(nearest, k); });
        }
        const back = rest.point.clone().applyMatrix4(mesh[0].bindMatrix).applyMatrix4(m).applyMatrix4(mesh[0].bindMatrixInverse).applyMatrix4(mesh[0].matrixWorld);
        near(back.distanceTo(hit.point), 0, 0.02, `${height} m, from ${around}`);
        const down = rest.down.clone().transformDirection(m).transformDirection(mesh[0].matrixWorld);
        assert.ok(down.y < -0.97, `down is ${down.toArray()}`);
        checked += 1;
      }
      assert.ok(checked >= 12, `only ${checked} places`);
    });
  }

  test("a plate that is gone is not hit, and what lies behind it is", async () => {
    const one = await stand("dummy", {});
    const skeleton = skeletonOf(one.model);
    // A shot straight at each triangle of the plate that nothing stands before.
    const hit = createHit();
    const shots = [];
    one.model.traverse((mesh) => {
      if (!mesh.isSkinnedMesh) return;
      const { index, attributes: { _look: look } } = mesh.geometry;
      const plate = ROBOT_PARTS.length - 2;
      const at = (i) => mesh.localToWorld(mesh.getVertexPosition(index.array[i], v3(0, 0, 0)));
      for (let i = 0; i < index.array.length; i += 3) {
        if (Math.round(look.getZ(index.array[i]) * 15) !== plate) continue;
        const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
        const way = b.clone().sub(a).cross(c.clone().sub(a)).normalize().negate();
        const middle = a.add(b).add(c).multiplyScalar(1 / 3);
        const ray = new THREE.Ray(middle.addScaledVector(way, -1), way);
        if (Math.abs(way.y) < 0.4 && raycastTarget(one.handle, ray, 10, hit) && Math.abs(hit.distance - 1) < 1e-4) shots.push(ray);
      }
    });
    assert.ok(shots.length > 10, `${shots.length} shots at the plate`);
    const wounds = new RobotWounds();
    wounds.add(place(), "bullet", 90, 0.9, false, 0);
    setRobotWounds(skeleton, wounds);
    let further = 0;
    for (const ray of shots) {
      // A shot at its very edge may go by now.
      if (!raycastTarget(one.handle, ray, 10, hit)) continue;
      assert.ok(hit.distance > 1.0001, "the plate is still there");
      assert.equal(hit.zone, "body");
      further += 1;
    }
    assert.ok(further > shots.length * 0.7, `${further} of ${shots.length} meet what is behind it`);
    wounds.clear();
    setRobotWounds(skeleton, wounds);
    for (const ray of shots) assert.ok(raycastTarget(one.handle, ray, 10, hit) && Math.abs(hit.distance - 1) < 1e-4);
  });
});
