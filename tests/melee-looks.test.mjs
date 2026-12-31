// The knives (weapons/melee-looks/): the model, its data, the holds of both bodies and the pictures belong together.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { clapFan, FAN_CLAP_MS, FAN_OPEN, getMeleeLook, MELEE_HOLDS, MELEE_LOOKS, readFan, readLights } = await loadModule("/src/game/weapons/melee-looks/index.ts");
const { getMeleeHolds } = await loadModule("/src/game/weapons/melee-looks/holds.ts");
const { createMeleeModel, handOnKnife, placeAtRest } = await loadModule("/src/game/scene/runtime/melee-model.ts");
const { CHARACTER_REGISTRY } = await loadModule("/src/game/characters.ts");
const { GRIP_FINGERS } = await loadModule("/src/game/weapons/grips/index.ts");
const { COLLECTION_FINISHES } = await loadModule("/src/game/weapons/finishes/catalog.ts");

const ROOT = new URL("../", import.meta.url);
const read = (address) => readFileSync(new URL(address.startsWith("/") ? `public${address}` : address, ROOT));
const readJson = (name) => JSON.parse(read(`src/game/weapons/melee-looks/${name}`).toString("utf8"));
const near = (a, b, off, text) => a.forEach((value, i) => assert.ok(Math.abs(value - b[i]) < off, `${text}: ${a} and ${b}`));

function openModel(address) {
  const file = read(address);
  const model = JSON.parse(file.toString("utf8", 20, 20 + file.readUInt32LE(12)));
  // The place of a node in the knife's frame. Nothing in the model is turned or scaled.
  const places = new Map();
  const visit = (index, at) => {
    const { name, translation = [0, 0, 0], rotation, scale, children = [] } = model.nodes[index];
    assert.ok(!rotation && !scale, `${name} is turned or scaled`);
    const own = translation.map((value, i) => value + at[i]);
    places.set(name, own);
    children.forEach((child) => visit(child, own));
  };
  model.scenes[0].nodes.forEach((index) => visit(index, [0, 0, 0]));
  return { file, model, places };
}

for (const look of MELEE_LOOKS) {
  const { file, model, places } = openModel(look.model);
  const bars = [...look.light.bars, look.light.slot];

  test(`${look.id}: the model is small and stands as the data says`, () => {
    assert.equal(look.model, `/assets/weapons/melee/gt_melee_${look.id}.glb`);
    assert.ok(file.length < 1_250_000, `${file.length} bytes`);
    const parts = model.meshes.flatMap((mesh) => mesh.primitives);
    const triangles = parts.reduce((sum, { indices }) => sum + model.accessors[indices].count / 3, 0);
    assert.ok(triangles > 1000 && triangles <= 6000, `${triangles} triangles`);
    assert.equal(model.images.length, 3, "one set of pictures");
    const low = [Infinity, Infinity, Infinity];
    const high = low.map((value) => -value);
    for (const node of model.nodes.filter(({ mesh }) => mesh !== undefined)) {
      for (const { attributes } of model.meshes[node.mesh].primitives) {
        const { min, max } = model.accessors[attributes.POSITION];
        places.get(node.name).forEach((at, i) => {
          low[i] = Math.min(low[i], at + min[i]);
          high[i] = Math.max(high[i], at + max[i]);
        });
      }
    }
    const [thick, wide, long] = high.map((value, i) => value - low[i]);
    assert.ok(long > 0.18 && long < 0.24 && wide < (look.carried === "reverse" ? 0.1 : 0.06) && thick < 0.03, `${long} x ${wide} x ${thick} m`);
    for (const { node, at } of Object.values(look.sockets)) near(places.get(node) ?? [], at, 0.0006, node);
    // The tip is the furthest point, of a claw the lowest, and the edge lies under the grip's middle and runs to it.
    const { edgeHeel, edgeEnd, tip } = look.sockets;
    if (look.carried === "reverse") near([tip.at[1]], [low[1]], 0.001, "tip");
    else near([tip.at[2]], [high[2]], 0.001, "tip");
    assert.ok(edgeHeel.at[1] < 0 && edgeEnd.at[2] - edgeHeel.at[2] > 0.07);
    for (const { node } of look.fan?.boards ?? []) assert.ok(places.has(node), node);
    for (const name of [look.ring.node, ...bars]) assert.ok(places.has(name), name);
    const ring = model.nodes.find(({ name }) => name === look.ring.node);
    assert.ok(ring.children.some((child) => model.nodes[child].name === look.sockets.ring.node), "the ring's middle goes with the ring");
  });

  test(`${look.id}: every hold of every body, solved on this model`, () => {
    // Made of the knife and both bodies (make_knife_grips.py): one of them has changed, or a hold was written by hand.
    const made = createHash("sha1").update(file);
    for (const { modelUrl } of CHARACTER_REGISTRY) made.update(read(modelUrl));
    assert.equal(readJson(`${look.id}-holds.json`).made, made.digest("hex").slice(0, 12), "run scripts/blender/make_knife_grips.py");
    for (const { id } of CHARACTER_REGISTRY) {
      const holds = getMeleeHolds(look.id, id);
      assert.deepEqual(Object.keys(holds), [...MELEE_HOLDS]);
      for (const [name, { wrist, turn, fingers }] of Object.entries(holds)) {
        assert.equal(fingers.length, GRIP_FINGERS.length * 3, name);
        for (const joint of [turn, ...fingers]) assert.ok(Math.abs(joint.length() - 1) < 1e-3, `${id} ${name}`);
        // The wrist is a hand's length from what the hand is on: the grip, or the finger in the ring.
        const from = name.startsWith("axle") ? look.sockets.ring.at : [0, 0, 0];
        const far = wrist.distanceTo(new THREE.Vector3(...from));
        assert.ok(far > 0.05 && far < 0.17, `${id} ${name}: ${far} m`);
        const { at, blade, spine } = look.rest[id][name];
        near([Math.hypot(...blade), Math.hypot(...spine)], [1, 1], 0.03, `${id} ${name}`);
        assert.ok(Math.abs(blade.reduce((sum, value, i) => sum + value * spine[i], 0)) < 0.06, `${id} ${name}: spine and blade`);
        assert.ok(at[0] > 0 && at[1] < 0 && at[2] < -0.25, `${id} ${name}: low on the right, before the eye`);
      }
    }
    assert.equal(getMeleeHolds(look.id, "nobody"), null);
    assert.equal(getMeleeHolds(look.id, undefined), null);
  });

  test(`${look.id}: at rest the crosshair is free and the blade is in the picture`, () => {
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.01, 10);
    camera.position.set(3, 1.6, -2);
    camera.rotation.set(0.2, 1, 0, "YXZ");
    camera.updateMatrixWorld(true);
    const position = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    for (const [id, rests] of Object.entries(look.rest)) {
      placeAtRest(rests[look.carried], camera, position, turn);
      const end = look.sockets.tip.at;
      // The claw is meant to reach further in, still under the crosshair.
      const free = look.carried === "reverse" ? 0.16 : 0.25;
      for (let z = -0.05; z < end[2]; z += 0.01) {
        const seen = new THREE.Vector3(0, end[1] * Math.max(0, z / end[2]) ** 2, z).applyQuaternion(turn).add(position).project(camera);
        assert.ok(Math.hypot(seen.x * 16 / 9, seen.y) > free, `${id}: ${z} m along the knife`);
        if (z > 0.05) assert.ok(Math.abs(seen.x) < 0.9 && Math.abs(seen.y) < 0.95, `${id}: ${z} m is out of the picture`);
      }
      const wrist = new THREE.Vector3();
      const hand = new THREE.Quaternion();
      const held = getMeleeHolds(look.id, id)[look.carried];
      handOnKnife(held, position, turn, wrist, hand);
      assert.ok(Math.abs(wrist.distanceTo(position) - held.wrist.length()) < 1e-6);
      // The arm comes from below.
      assert.ok(wrist.clone().project(camera).y < -0.3, `${id}: ${wrist.clone().project(camera).y}`);
    }
  });

  test(`${look.id}: its pictures are of this model, and a phone has a file of its own`, () => {
    const { width, height, from } = readJson("melee-pictures.json")[look.id];
    assert.equal(createHash("sha256").update(file).digest("hex").slice(0, 10), from, "run scripts/weapons/make-melee-pictures.cjs");
    const picture = read(look.picture);
    assert.equal(picture.toString("latin1", 8, 12), "WEBP");
    assert.ok(picture.length < 60_000 && width > height * 2);
    const mark = read(look.mark);
    // The box of the guns' marks.
    assert.deepEqual([mark.readUInt32BE(16), mark.readUInt32BE(20)], [352, 94]);
    const name = look.model.replace("/assets/", "");
    assert.ok(name in JSON.parse(read("src/game/phone/phone-set.json").toString("utf8")), "run scripts/phone/make-phone-set.py");
    assert.ok(read(`/assets/phone/${name}`).length < 400_000);
  });

  test(`${look.id}: bars count hits, a kill runs over them to the slot and goes out`, () => {
    const { light } = look;
    const count = light.bars.length;
    const at = (hits, sinceKillMs) => readLights(light, hits, sinceKillMs, []);
    const { rest, lit, flash } = light;
    assert.ok(rest > 0 && rest < lit && lit < flash);
    assert.deepEqual(at(0, null), [...Array(count).fill(rest), 0]);
    assert.deepEqual(at(1, null), [lit, ...Array(count - 1).fill(rest), 0]);
    assert.deepEqual(at(count, null), [...Array(count).fill(lit), 0]);
    // One hit too many changes nothing.
    assert.deepEqual(at(count + 1, null), at(count, null));
    const all = count * light.apartMs;
    assert.deepEqual(at(count, 0), [flash, ...Array(count - 1).fill(lit), 0]);
    assert.deepEqual(at(count, all), Array(count + 1).fill(flash));
    assert.deepEqual(at(count, all + light.holdMs), Array(count + 1).fill(flash));
    assert.deepEqual(at(count, all + light.holdMs + light.outMs), at(0, null));
    let last = at(count, all);
    for (let ms = all; ms < all + light.holdMs + light.outMs + 50; ms += 7) {
      const now = at(count, ms);
      now.forEach((level, i) => assert.ok(level <= last[i] + 1e-9 && level >= (i < count ? rest : 0) - 1e-9));
      last = now;
    }
  });

  test(`${look.id}: ready for the hand, each bar lit by itself with the one shader of the Strake line`, () => {
    // The nodes of the file with a small mesh in each, as the loader makes them: one material between them.
    const material = new THREE.MeshStandardMaterial();
    const build = (index) => {
      const node = model.nodes[index];
      const object = node.mesh === undefined ? new THREE.Object3D() : new THREE.Mesh(new THREE.BoxGeometry(), material);
      object.name = node.name;
      object.position.fromArray(node.translation ?? [0, 0, 0]);
      (node.children ?? []).forEach((child) => object.add(build(child)));
      return object;
    };
    const source = new THREE.Group();
    model.scenes[0].nodes.forEach((index) => source.add(build(index)));
    for (const held of [true, false]) {
      const knife = createMeleeModel(look, source, held);
      const ring = knife.root.getObjectByName(look.ring.node);
      knife.ring.rotation.y = 1;
      assert.equal(ring.rotation.y, look.ring.turns > 0 ? 1 : 0, "a ring of one piece with the grip turned");
      knife.ring.rotation.y = 0;
      for (const [name, { at }] of Object.entries(look.sockets)) {
        near(knife.sockets[name].getWorldPosition(new THREE.Vector3()).toArray(), at, 0.0006, name);
      }
      const own = bars.map((name) => knife.root.getObjectByName(name).material);
      assert.equal(new Set(own).size, bars.length, "a bar shares its numbers with another");
      assert.equal(new Set(own.map((each) => each.customProgramCacheKey())).size, 1, "more than one shader");
      const levels = [0.1, 0.2, 0.3, 0.4, 0.5].slice(0, bars.length);
      knife.light(levels);
      const readLevels = () => own.map((each) => {
        const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
        each.onBeforeCompile(shader, null);
        return shader.uniforms.uLevel?.value;
      });
      if (!look.fan) {
        assert.deepEqual(readLevels(), levels);
        continue;
      }
      // Its boards hang on their pins and stand open from the start; the slot is as bright as they let it be, or a kill has it.
      const turns = () => look.fan.boards.map(({ node }) => Math.round(-knife.root.getObjectByName(node).rotation.x * 180 / Math.PI * 1000) / 1000);
      assert.deepEqual(turns(), look.fan.boards.map(({ rest }) => rest));
      const { shut, rest, wide } = look.fan.light;
      assert.deepEqual(readLevels(), [...levels.slice(0, -1), rest]);
      knife.fan(FAN_OPEN.shut);
      assert.deepEqual([turns(), readLevels().at(-1)], [look.fan.boards.map(() => 0), Math.max(shut, levels.at(-1))]);
      knife.fan(FAN_OPEN.wide);
      assert.deepEqual([turns(), readLevels().at(-1)], [look.fan.boards.map((board) => board.wide), wide]);
      knife.light([...levels.slice(0, -1), look.light.flash]);
      assert.equal(readLevels().at(-1), look.light.flash);
    }
    assert.equal(source.getObjectByName(bars[0]).material, material, "the loaded model was changed");
    source.getObjectByName(bars[0]).removeFromParent();
    assert.equal(createMeleeModel(look, source, true), null);
  });
}

test("a fan: the numbers it was tried with, wider in a turn, and a clap that ends at rest", () => {
  const { boards, light } = getMeleeLook("fantail").fan;
  // Blender turned the boards through these (`--turn` of make_knife.py): other ones could go through each other.
  const made = read("scripts/blender/knives/fantail.py").toString("utf8").match(/^FAN = \{(.*)\}/ms)[1];
  const tried = [...made.matchAll(/"(\w+)": \((\d+), (\d+)\)/g)].map(([, node, rest, wide]) => ({ node, rest: Number(rest), wide: Number(wide) }));
  assert.deepEqual(boards, tried);
  const out = [];
  let last = readFan({ boards, light }, 0, out);
  assert.deepEqual([last, ...out.map(Math.abs)], [light.shut, 0, 0, 0, 0]);
  for (let opening = 0.05; opening < 2.3; opening += 0.05) {
    const before = [...out];
    const now = readFan({ boards, light }, opening, out);
    assert.ok(now >= last && out.every((turn, i) => turn <= before[i] && turn >= -boards[i].wide * Math.PI / 180 - 1e-9));
    last = now;
  }
  assert.equal(clapFan(0), FAN_OPEN.rest);
  assert.equal(clapFan(0, FAN_OPEN.wide), FAN_OPEN.wide);
  assert.ok(Math.abs(clapFan(FAN_CLAP_MS) - FAN_OPEN.rest) < 1e-9 && clapFan(FAN_CLAP_MS + 1000) === clapFan(FAN_CLAP_MS));
  const course = Array.from({ length: FAN_CLAP_MS }, (_, ms) => clapFan(ms));
  assert.ok(Math.min(...course) === FAN_OPEN.shut && Math.max(...course) > FAN_OPEN.rest && Math.max(...course) < FAN_OPEN.wide);
  // Never a jump: at most a third of the way in 12 ms.
  for (let ms = 12; ms < course.length; ms += 1) assert.ok(Math.abs(course[ms] - course[ms - 12]) < 0.36);
});

test("a saved choice is a knife that exists, or the bare fist", () => {
  assert.equal(getMeleeLook("rigger").name, "Rigger");
  for (const other of [undefined, null, "", "strake", "toString", 3, {}]) assert.equal(getMeleeLook(other), null);
  assert.equal(new Set(MELEE_LOOKS.map(({ id }) => id)).size, MELEE_LOOKS.length);
  for (const { collection } of MELEE_LOOKS) assert.ok(COLLECTION_FINISHES.some(({ id }) => id === collection));
});
