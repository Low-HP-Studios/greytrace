import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

// The gun collections (weapons/collections/) are a look: nothing here may change how a gun plays.
const { COLLECTIONS, canWearFinish, getFinishChoices, getGunLook } = await loadModule("/src/game/weapons/collections/index.ts");
const { getFinish, WEAPON_FINISHES } = await loadModule("/src/game/weapons/finishes/catalog.ts");
const { getWeapon, WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { GUN_RULES, reloadDurationMs } = await loadModule("/src/game/weapons/gun-rules.ts");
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
  assert.equal(getFinish("strake").name, "Strake");
  // A saved choice stays only on a gun that has it.
  const finishes = Object.fromEntries(WEAPON_IDS.map((id) => [id, id === "wren" ? "regatta" : "strake"]));
  const { loadout } = parsePersistedSettings({ settings: { loadout: { finishes } } }).settings;
  assert.deepEqual(loadout.finishes, Object.fromEntries(Object.entries(finishes).filter(([id, finish]) => canWearFinish(id, finish))));
  assert.equal(loadout.finishes.forge, "strake");
  assert.equal(loadout.finishes.wren, "regatta");
});

test("a look is found by the name of its file, and by nothing else", () => {
  const files = readdirSync(new URL("../src/game/weapons/collections/", import.meta.url)).filter((name) => name.includes("-")).sort();
  assert.deepEqual(files, looks.map(({ id, finish }) => `${id}-${finish}.ts`).sort());
  for (const { finish, id, look } of looks) {
    assert.ok(WEAPON_IDS.includes(id), id);
    assert.equal(look.finish, finish, id);
    assert.equal(look.model, `/assets/weapons/${finish}/gt_wpn_${id}_${finish}.glb`);
    const { from, to, round, gap = 0, steps, stepPerShot } = look.light;
    assert.ok(from < to, id);
    if (round) assert.ok(from >= 0 && to <= 1, id);
    if (gap) {
      assert.ok(round && from < 0.5 - gap / 2 && to > 0.5 + gap / 2, id);
      // No step is cut in two by it.
      const before = (steps * (0.5 - gap / 2 - from)) / (to - gap - from);
      assert.ok(Math.abs(before - Math.round(before)) < 1e-6, `${id}: ${before} steps before the gap`);
    }
    // Every step stands for as many rounds.
    if (steps) assert.equal(getWeapon(id).magazine % steps, 0, id);
    if (stepPerShot) assert.equal(GUN_RULES[id].burst.count, steps, id);
  }
});

test("its files are there: model, pictures and sounds", () => {
  for (const { finish, id, look } of looks) {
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
    if (look.plates.some(({ follows }) => !follows)) assert.ok(reload.cues.platesOpen && reload.cues.platesClose, id);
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

test("its shots are made from the gun's own as they are now", () => {
  const product = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  for (const { id, look } of looks) {
    for (const name of ["shot_1.wav", "shot_2.wav", "shot_3.wav", "tail.wav"]) {
      const own = readSound(file(`assets/audio/weapons/${id}/${name}`));
      const worn = readSound(new URL(name, file(look.sounds)));
      assert.equal(worn.length, own.length, `${id} ${name}: run scripts/audio/make_collection_sounds.py`);
      const alike = product(own, worn) / Math.sqrt(product(own, own) * product(worn, worn));
      assert.ok(alike > 0.9, `${id} ${name}: only ${alike.toFixed(2)} alike, run scripts/audio/make_collection_sounds.py`);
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
    for (const { node, follows } of look.plates) {
      assert.ok(worn.has(`${node}l`) || worn.has(`${node}r`), node);
      if (follows) assert.ok(worn.has(follows.part), `${node}: ${follows.part}`);
    }
  }
});

const plansOf = (id) => {
  const { magazine } = getWeapon(id);
  return [["empty", magazine, false], ["empty", magazine, true], ["tactical", Math.min(5, magazine - 1), false], ["action", magazine, false]]
    .map(([kind, rounds, open]) => ({ kind, need: { ms: reloadDurationMs(GUN_RULES[id], rounds), rounds, open } }));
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

/** A gun of a collection with bare nodes for plates and parts. */
function createMotion(look) {
  const hand = new THREE.Group();
  const nodes = Object.fromEntries([...look.plates.flatMap(({ node, follows }) => [`${node}l`, `${node}r`, ...(follows ? [follows.part] : [])]), "skin_light_in"]
    .map((name) => [name, Object.assign(new THREE.Object3D(), { name })]));
  hand.add(...Object.values(nodes));
  const motion = new GunLookMotion(look, hand, new THREE.Group());
  const timed = look.plates.filter(({ follows }) => !follows).flatMap(({ node }) => [nodes[`${node}l`], nodes[`${node}r`]]);
  const open = () => Math.max(0, ...timed.map(({ rotation, position }) => Math.abs(rotation.x) + Math.abs(rotation.z) + position.length()));
  return { motion, open, nodes, inner: nodes.skin_light_in };
}

/** The same thing on every gun, whether it has a look yet or not: three plates, one after the other. */
const ONE_BY_ONE = {
  finish: "strake",
  light: { from: 0, to: 1 },
  plates: [0, 0.33, 0.66].map((after, i) => ({ node: `skin_plate_${i + 1}`, turnDeg: 5, out: 0.002, after, takes: 0.33 })),
};

test("the plates open with the magazine out and are shut before the handle is worked; the line fills again", () => {
  for (const { id, look } of [...looks, ...WEAPON_IDS.map((id) => ({ id, look: ONE_BY_ONE }))]) {
    for (const { kind, need } of plansOf(id)) {
      const plan = getPlan(id, kind, need);
      const { motion, open, inner } = createMotion(look);
      const frame = createReloadFrame();
      const cues = [];
      let most = 0;
      motion.step(0, frame, 1, false, 0);
      assert.equal(open(), 0);
      const moments = getMoments(plan);
      // The first place on the gun that a hand comes to after the rounds are in; the one that brought them may still be there.
      const [seat] = plan.seats;
      const things = new Set(plan.things.map(({ node }) => node));
      const near = moments ? Math.min(...[...plan.left, ...plan.right]
        .filter(({ to, station }) => to > seat && !things.has(GUN_RELOADS[id].stations[station]?.node)).map(({ to }) => to)) : 1;
      for (let ms = 0; ms <= plan.ms; ms += 5) {
        evaluatePlan(plan, ms / plan.ms, frame);
        frame.active = true;
        motion.step(ms, frame, 1, false, 0);
        if (motion.cue) cues.push(motion.cue);
        most = Math.max(most, open());
        if (ms / plan.ms >= near) assert.equal(open(), 0, `${id} ${kind}: open under a hand`);
      }
      frame.active = false;
      for (let ms = plan.ms; ms <= plan.ms + 300; ms += 5) motion.step(ms, frame, 1, false, 0);
      const opens = look.plates.some(({ follows }) => !follows) && moments !== null;
      assert.deepEqual(cues, opens ? ["platesOpen", "platesClose"] : [], `${id} ${kind}`);
      assert.equal(most > 0, opens);
      assert.equal(open(), 0);
      assert.equal(inner.visible, false);
      assert.ok(motion.probe().full > 0.98, `${id} ${kind}: ${motion.probe().full}`);
      // Shells go in one by one and take nothing out of the gun; what is left of a reload has the rounds in.
      assert.equal(moments !== null, kind !== "action" && id !== "breach", `${id} ${kind}`);
      if (moments) {
        assert.ok(moments.leaves < moments.seats && moments.seats <= moments.home);
        assert.equal(moments.keeps, !plan.things.some(({ node }) => node === MAG), id);
      }
    }
  }
});

/** Plays a reload with the rounds counting as the rules count them, and calls `see` every 5 ms. */
function play(id, kind, look, had, see) {
  const { magazine } = getWeapon(id);
  const rounds = magazine - had;
  const plan = getPlan(id, kind, { ms: reloadDurationMs(GUN_RULES[id], rounds), rounds, open: false });
  const { motion } = createMotion(look);
  const frame = createReloadFrame();
  motion.step(0, frame, had / magazine, false, 0);
  for (let ms = 5; ms <= plan.ms; ms += 5) {
    evaluatePlan(plan, ms / plan.ms, frame);
    frame.active = true;
    const seated = plan.seats.filter((t) => ms / plan.ms >= t).length;
    motion.step(ms, frame, (had + (plan.seats.length > 1 ? seated : seated * rounds)) / magazine, false, 0);
    see(ms / plan.ms, motion.probe().full * magazine, seated, plan);
  }
}

test("a line of steps: shells light it one by one, a cylinder keeps the rounds it has, a magazine takes them along", () => {
  const seen = [];
  play("breach", "empty", ONE_BY_ONE, 0, (t, lit, seated, plan) => {
    // 200 ms after each shell its step is on, and none before its shell.
    assert.ok(lit <= seated + 1e-9);
    if (seated > 0 && (t - plan.seats[seated - 1]) * plan.ms > 200) seen[seated] = lit;
  });
  assert.deepEqual(seen.filter(Boolean).map((lit) => Math.round(lit * 10) / 10), [1, 2, 3, 4, 5]);

  let least = Infinity;
  play("anvil", "tactical", ONE_BY_ONE, 4, (_t, lit) => { least = Math.min(least, lit); });
  assert.ok(least > 3.99, `${least}`);
  play("forge", "tactical", ONE_BY_ONE, 4, (_t, lit) => { least = Math.min(least, lit); });
  assert.ok(least < 0.05, `${least}`);
});

test("a plate that goes with a part is as far open as the part has moved, also in a still step, and is not heard", () => {
  const look = {
    ...ONE_BY_ONE,
    plates: [
      { node: "skin_plate_1", turnDeg: 0, swingDeg: 30, out: 0, up: 0.002, forward: -0.01, follows: { part: "part_bolt", over: 0.02 } },
      { node: "skin_plate_2", turnDeg: 10, out: 0, follows: { part: "part_cover", over: 40 } },
    ],
  };
  const { motion, nodes, inner } = createMotion(look);
  const frame = createReloadFrame();
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);
  motion.step(0, frame, 1, false, 0);
  assert.equal(inner.visible, false);
  nodes.part_bolt.position.z = -0.01;
  motion.step(0, frame, 1, false, 0);
  near(nodes.skin_plate_1l.rotation.z, THREE.MathUtils.degToRad(15));
  near(nodes.skin_plate_1r.rotation.z, THREE.MathUtils.degToRad(-15));
  near(nodes.skin_plate_1l.position.z, -0.005);
  near(nodes.skin_plate_1l.position.y, 0.001);
  assert.equal(inner.visible, true);
  nodes.part_bolt.position.z = -0.06;
  nodes.part_cover.rotation.x = THREE.MathUtils.degToRad(20);
  motion.step(16, frame, 1, true, 0);
  near(nodes.skin_plate_1l.rotation.z, THREE.MathUtils.degToRad(30));
  near(nodes.skin_plate_2l.rotation.x, THREE.MathUtils.degToRad(5));
  assert.equal(motion.cue, null);
  nodes.part_bolt.position.z = 0;
  nodes.part_cover.rotation.x = 0;
  motion.followParts();
  assert.equal(nodes.skin_plate_1l.rotation.z, 0);
  assert.equal(inner.visible, false);
});

test("the shots of a burst flash one step each, and a line can be dimmer than the others", () => {
  const { motion } = createMotion({ ...ONE_BY_ONE, light: { from: 0, to: 1, steps: 3, stepPerShot: true, level: 0.6 } });
  const frame = createReloadFrame();
  const beats = [0, 60, 120, 345, 405, 465, 900].map((ms) => {
    motion.step(ms, frame, 1, true, 0);
    return motion.probe().beat;
  });
  assert.deepEqual(beats, [0, 1, 2, 0, 1, 2, 0]);
  assert.equal(motion.probe().level, 0.6);
  motion.step(910, frame, 1, false, 1);
  assert.ok(Math.abs(motion.probe().level - 0.15) < 1e-9);
  motion.show();
  assert.equal(motion.probe().level, 0.6);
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
