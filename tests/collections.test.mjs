import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

// The gun collections (weapons/collections/) are a look: nothing here may change how a gun plays.
const { COLLECTIONS, canWearFinish, getFinishChoices, getGunLook } = await loadModule("/src/game/weapons/collections/index.ts");
const { getFinish, WEAPON_FINISHES } = await loadModule("/src/game/weapons/finishes/catalog.ts");
const { getWeapon, WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { GUN_RELOADS, getPlan } = await loadModule("/src/game/weapons/reloads/index.ts");
const { MAG } = await loadModule("/src/game/weapons/reloads/plan.ts");
const { createReloadFrame, evaluatePlan } = await loadModule("/src/game/weapons/reload-choreography.ts");
const { getMoments, GunLookMotion } = await loadModule("/src/game/scene/runtime/gun-look.ts");
const { getPictureLayers, getSwatchBackground } = await loadModule("/src/game/hud/rack/gun-pictures.ts");
const { parsePersistedSettings } = await loadModule("/src/game/settings/settings-storage.ts");

const PUBLIC = new URL("../public/", import.meta.url);
const file = (address) => new URL(address.replace(/^\//, "").replace(/\?.*$/, ""), PUBLIC);
const looks = Object.entries(COLLECTIONS).flatMap(([finish, guns]) => Object.entries(guns).map(([id, look]) => ({ finish, id, look })));

function readNodes(address) {
  const glb = readFileSync(file(address));
  const { nodes } = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
  return new Map(nodes.map(({ name, translation = [0, 0, 0] }) => [name, translation]));
}

/** 16-bit mono samples, -1 to 1. */
function readSound(address) {
  const wav = readFileSync(address);
  const data = wav.indexOf("data") + 8;
  return Float32Array.from({ length: (wav.length - data) >> 1 }, (_, i) => wav.readInt16LE(data + i * 2) / 32768);
}

test("a collection is offered only for the guns it has a look for", () => {
  for (const id of WEAPON_IDS) {
    const extra = getFinishChoices(id).slice(WEAPON_FINISHES.length).map((finish) => finish.id);
    assert.deepEqual(extra, looks.filter((entry) => entry.id === id).map(({ finish }) => finish), id);
  }
  assert.equal(canWearFinish("forge", "strake"), true);
  assert.equal(canWearFinish("arc", "strake"), false);
  assert.equal(getFinish("strake").name, "Strake");
  const { loadout } = parsePersistedSettings({ settings: { loadout: { finishes: { forge: "strake", arc: "strake", wren: "regatta" } } } }).settings;
  assert.deepEqual(loadout.finishes, { forge: "strake", wren: "regatta" });
});

test("its files are there: model, pictures and sounds", () => {
  for (const { finish, id, look } of looks) {
    assert.equal(look.finish, finish);
    const pictures = getPictureLayers(id, finish).map(({ url }) => url);
    const [, tile] = /url\("(.+)"\)/.exec(getSwatchBackground(id, finish).backgroundImage);
    for (const address of [look.model, tile, ...pictures]) assert.ok(existsSync(file(address)), address);
    const folder = file(look.sounds);
    const { extras } = JSON.parse(readFileSync(new URL("info.json", folder), "utf8"));
    const reload = JSON.parse(readFileSync(new URL("reload.json", folder), "utf8"));
    const named = [
      "shot_1.wav", "shot_2.wav", "shot_3.wav", "tail.wav",
      ...Object.values(extras).flat().filter((value) => /\.wav$/.test(value)),
      ...Object.values(reload.cues ?? {}).flatMap(({ files }) => files),
    ];
    for (const name of named) assert.ok(existsSync(new URL(name, folder)), `${id}: ${name}`);
    if (look.plates.length > 0) assert.ok(reload.cues.platesOpen && reload.cues.platesClose, id);
  }
});

test("its shots are no louder than the gun's own, with peaks under -1 dB", () => {
  const level = (samples) => {
    const start = samples.subarray(0, 48000 * 0.16);
    return 10 * Math.log10(start.reduce((sum, v) => sum + v * v, 0) / start.length);
  };
  for (const { id, look } of looks) {
    for (const take of [1, 2, 3]) {
      const own = readSound(file(`assets/audio/weapons/${id}/shot_${take}.wav`));
      const worn = readSound(new URL(`shot_${take}.wav`, file(look.sounds)));
      assert.ok(worn.every((v) => Math.abs(v) <= 0.8914), `${id} ${take}: peak`);
      // The script compares the loudness as it is heard; plain energy counts low notes for more.
      assert.ok(level(worn) - level(own) < 1.5, `${id} ${take}: ${(level(worn) - level(own)).toFixed(2)} dB`);
    }
  }
});

test("every part, socket and sight of the normal gun is in its model, at the same place", () => {
  for (const { id, look } of looks) {
    const own = readNodes(`assets/weapons/gt_wpn_${id}.glb`);
    const worn = readNodes(look.model);
    for (const [name, place] of own) {
      const other = worn.get(name);
      assert.ok(other, `${id}: ${name}`);
      place.forEach((v, axis) => assert.ok(Math.abs(v - other[axis]) < 1e-5, `${id}: ${name}`));
    }
    for (const { node } of look.plates) assert.ok(worn.has(`${node}l`) && worn.has(`${node}r`), node);
  }
});

const plansOf = (id) => {
  const { reloadMs: ms, magazine: rounds } = getWeapon(id);
  return [["empty", rounds, false], ["empty", rounds, true], ["tactical", 5, false], ["action", rounds, false]]
    .map(([kind, count, open]) => ({ kind, need: { ms, rounds: count, open } }));
};

test("a reload keeps its times, its poses, both hands and every part", () => {
  for (const { id, look } of looks) {
    for (const { kind, need } of plansOf(id)) {
      const own = getPlan(id, kind, need);
      const worn = getPlan(id, kind, need, look);
      for (const key of ["kind", "ms", "seats", "settled", "opensAt", "workedAt", "stop", "start", "reach", "view", "body", "left", "right", "parts"]) {
        assert.deepEqual(worn[key], own[key], `${id} ${kind}: ${key}`);
      }
      assert.deepEqual(worn.cues.map(({ t, cue }) => [t, cue]), own.cues.map(({ t, cue }) => [t, cue]));
      const way = ({ things }) => things.map(({ node, keys }) => [node, keys.map(({ spin, ...key }) => key)]);
      assert.deepEqual(way(worn), way(own));
      assert.deepEqual(worn.pushes.slice(0, own.pushes.length), own.pushes);
      for (const { pose } of worn.pushes.slice(own.pushes.length)) assert.deepEqual([pose.right, pose.up, pose.back].map(Math.abs), [0, 0, 0], "no nearer to the eye");
      worn.things.forEach(({ state }, i) => assert.notEqual(state, own.things[i].state, "each its own state"));
    }
  }
});

/** A gun of a collection with bare nodes for plates. */
function createMotion(look) {
  const hand = new THREE.Group();
  const names = [...look.plates.flatMap(({ node }) => [`${node}l`, `${node}r`]), "skin_light_in"];
  for (const name of names) hand.add(Object.assign(new THREE.Object3D(), { name }));
  const motion = new GunLookMotion(look, hand, new THREE.Group());
  const open = () => Math.max(0, ...hand.children.filter(({ name }) => name !== "skin_light_in").map(({ rotation }) => rotation.x));
  return { motion, open, inner: hand.children.at(-1) };
}

test("the plates open with the magazine out and are shut before the handle is worked; the line fills again", () => {
  for (const { id, look } of looks) {
    for (const { kind, need } of plansOf(id)) {
      const plan = getPlan(id, kind, need, look);
      const { motion, open, inner } = createMotion(look);
      const frame = createReloadFrame();
      const cues = [];
      let most = 0;
      motion.step(0, frame, 1, false, 0);
      assert.equal(open(), 0);
      const handle = plan.cues.find(({ cue }) => cue === "chargingBack")?.t ?? 1;
      for (let ms = 0; ms <= plan.ms; ms += 5) {
        evaluatePlan(plan, ms / plan.ms, frame);
        frame.active = true;
        motion.step(ms, frame, 1, false, 0);
        if (motion.cue) cues.push(motion.cue);
        most = Math.max(most, open());
        if (ms / plan.ms >= handle) assert.equal(open(), 0, `${id} ${kind}: open at the handle`);
      }
      frame.active = false;
      for (let ms = plan.ms; ms <= plan.ms + 300; ms += 5) motion.step(ms, frame, 1, false, 0);
      const opens = look.plates.length > 0 && plan.things.some(({ node }) => node === MAG) && kind !== "action";
      assert.deepEqual(cues, opens ? ["platesOpen", "platesClose"] : [], `${id} ${kind}`);
      assert.equal(most > 0, opens);
      assert.equal(open(), 0);
      assert.equal(inner.visible, false);
      assert.ok(motion.probe().full > 0.98, `${id} ${kind}: ${motion.probe().full}`);
      if (kind !== "action") {
        const { leaves, seats, home } = getMoments(plan);
        assert.ok(leaves < seats && seats <= home);
      }
    }
  }
});

test("the gun on the back shows its own rounds, whatever the one in the hands does", () => {
  for (const { look } of looks) {
    const { motion } = createMotion(look);
    const frame = createReloadFrame();
    motion.sling(0.25);
    motion.step(0, frame, 1, false, 0);
    assert.deepEqual([motion.probe().slung, motion.probe().full], [0.25, 1]);
    motion.sling(0);
    motion.show();
    assert.equal(motion.probe().slung, 0);
  }
});

test("a reload that is cut shuts the plates in 90 ms, and a still step changes nothing", () => {
  const look = getGunLook("forge", "strake");
  const { kind, need } = plansOf("forge")[0];
  const plan = getPlan("forge", kind, need, look);
  const { motion, open } = createMotion(look);
  const frame = createReloadFrame();
  let ms = 0;
  for (; ms < plan.ms * 0.4; ms += 5) {
    evaluatePlan(plan, ms / plan.ms, frame);
    frame.active = true;
    motion.step(ms, frame, 1, false, 0);
  }
  assert.ok(open() > 0.05);
  const before = motion.probe();
  motion.step(ms - 5, frame, 1, false, 0);
  assert.deepEqual(motion.probe(), before);
  frame.active = false;
  for (const end = ms + 95; ms <= end; ms += 5) motion.step(ms, frame, 0.5, false, 0);
  assert.equal(open(), 0);
});

test("its own look at the gun ends as it began", () => {
  for (const { id, look } of looks) {
    if (!look.inspect) continue;
    const plan = getPlan(id, "inspect", { ms: look.inspect.ms, rounds: 0, open: false }, look);
    assert.equal(plan.kind, "inspect");
    assert.ok(look.inspect.ms <= GUN_RELOADS[id].inspectMs * 1.5);
    const frame = createReloadFrame();
    evaluatePlan(plan, 1, frame);
    for (const key of ["roll", "pitch", "yaw", "right", "up", "back"]) assert.ok(Math.abs(frame.view[key]) < 1e-9, key);
    assert.equal(look.inspect.open.at(-1)[1], 0);
    assert.equal(look.inspect.light.at(-1)[1], 1);
  }
});
