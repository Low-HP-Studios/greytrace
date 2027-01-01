import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { VIEW_TUNING } = await loadModule("/src/game/movement.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { LAB_WORLD } = await loadModule("/src/sim/movement/lab.ts");
const { LAB_AT_START, play } = await loadModule("/src/sim/movement/lab-run.ts");
const { fullSlide } = await loadModule("/src/game/tuning/movement-values.ts");
const { TuningBook } = await loadModule("/src/game/tuning/values.ts");
const { TUNING_TABS } = await loadModule("/src/game/tuning/tabs.ts");
const { createTuner } = await loadModule("/src/game/tuning/tuner-store.ts");
const { describeSave, numbersOf } = await loadModule("/src/game/tuning/saves.ts");

const { getBulletSpeed, getWeapon, resolveWeaponDamage, WEAPON_CATALOG, WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { GUN_FAMILIES, hipRingAt, kickAt, pelletReach, recoilAt } = await loadModule("/src/game/weapons/gun-rules.ts");
const { TARGET_RULES } = await loadModule("/src/game/target-health.ts");
const { WeaponSystem } = await loadModule("/src/game/Weapon.ts");
const { describeGun, getHitsToKill, getKick } = await loadModule("/src/game/hud/rack/gun-facts.ts");
const { valuesForPathEnd } = await loadModule("/src/game/tuning/gun-values.ts");
const { ownShape } = await loadModule("/src/game/tuning/recoil-shapes.ts");
/** What he saved, the newest last. */
const ownerChanges = await Promise.all(["owner-changes", "owner-changes-2", "owner-changes-3", "owner-changes-4"].map(async (name) =>
  JSON.parse(await readFile(new URL(`./settled/${name}.json`, import.meta.url), "utf8")).changed
));

/** The numbers the Movement tab writes into. Pulls point down and stay so, nothing else gets below 0. */
const numbers = { MOVE, VIEW_TUNING };
const before = structuredClone(numbers);
const assertSound = (what) => {
  for (const set in numbers) {
    for (const [name, number] of Object.entries(numbers[set])) {
      assert.ok(Number.isFinite(number) && (before[set][name] < 0 ? number < 0 : number >= 0), `${what}: ${name} is ${number}`);
    }
  }
};
const gunsBefore = structuredClone([WEAPON_CATALOG, GUN_FAMILIES, TARGET_RULES]);
const book = new TuningBook(TUNING_TABS);
const values = [...book.byKey.values()];
const byKey = (key) => book.byKey.get(key);
const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} instead of ${b}`);

beforeEach(() => book.apply({}));

test("every value starts inside its limits and says what you will feel", () => {
  for (const { key, name, hint, min, max, step, get } of values) {
    assert.ok(get() >= min && get() <= max, `${key}: ${get()} is outside ${min} to ${max}`);
    assert.ok(step > 0 && name && hint, key);
  }
});

test("a value goes in and comes back, and a reset leaves no trace", () => {
  for (const { key, min, max, step, get, shown } of values) {
    for (const wanted of [min, max]) {
      const cleaned = book.clean(key, wanted);
      if (cleaned === null) continue;
      book.apply({ [key]: cleaned });
      if (shown?.() !== false) near(get(), cleaned, step / 1000, key);
      assertSound(key);
    }
    book.apply({});
    assert.deepEqual(numbers, before, key);
    assert.deepEqual([WEAPON_CATALOG, GUN_FAMILIES, TARGET_RULES], gunsBefore, key);
  }
});

test("all lowest and all highest values at once keep every number sound", () => {
  for (const end of ["min", "max"]) {
    book.apply(book.cleanAll(Object.fromEntries(values.map((value) => [value.key, value[end]]))));
    assertSound(end);
    for (const tab of TUNING_TABS) {
      for (const group of tab.groups) {
        for (const text of [group.live?.(), ...group.values.map(({ live }) => live?.())]) {
          assert.ok(!/NaN|Infinity/.test(text ?? ""), text);
        }
      }
    }
  }
});

test("a typed or loaded number is kept inside the limits, on a step", () => {
  const { min, max } = byKey("move2.sprint");
  assert.equal(book.clean("move2.sprint", 500), max);
  assert.equal(book.clean("move2.sprint", -5), min);
  assert.equal(book.clean("move2.sprint", 9.13), 9.1);
  assert.equal(book.clean("move2.sprint", book.todayOf("move2.sprint")), null);
  for (const junk of [NaN, Infinity, "9", null, undefined, {}]) assert.equal(book.clean("move2.sprint", junk), null);
  assert.deepEqual(book.cleanAll({ "move2.sprint": 9, gone: 4, "move2.jog": "x" }), { "move2.sprint": 9 });
  for (const junk of [null, "x", 4]) assert.deepEqual(book.cleanAll(junk), {});
});

test("a jump keeps its height when only the pull changes", () => {
  book.apply({ "move2.gUp": 40 });
  near(byKey("move2.jumpHeight").get(), book.todayOf("move2.jumpHeight"), 1e-9, "height");
  assert.ok(MOVE.jumpV > before.MOVE.jumpV);
});

test("the movement plays the tuned numbers", () => {
  const sprintOn = (seconds, keys = {}) => play(
    { ...LAB_WORLD, boxes: [], ramps: [], circles: [] },
    { start: LAB_AT_START(0, 0), maxS: seconds, drive: (_, t) => ({ w: true, shift: true, yaw: 0, ...(typeof keys === "function" ? keys(t) : keys) }) },
  ).rows;
  const fastest = (rows) => Math.max(...rows.map(({ v }) => v));
  const jumpAt2 = (t) => ({ w: false, shift: false, jump: t > 1 && t < 1.05 });
  const highest = (rows) => Math.max(...rows.map(({ y }) => y)) - rows[0].y;
  near(fastest(sprintOn(3)), 8.6, 0.01, "sprint");
  near(highest(sprintOn(3, jumpAt2)), byKey("move2.jumpHeight").get(), 0.02, "jump");
  book.apply({ "move2.sprint": 9.5, "move2.jumpHeight": 1.5, "move2.gUp": 40 });
  near(fastest(sprintOn(3)), 9.5, 0.01, "tuned sprint");
  near(highest(sprintOn(3, jumpAt2)), 1.5, 0.03, "tuned jump");
  near(byKey("move2.jumpHeight").get(), 1.5, 1e-9, "the height stays when the pull changes");
  // What the menu says about a slide is what a slide does.
  for (const changed of [{}, { "move2.boost": 4.5, "move2.earlyS": 0.8 }, { "move2.slideBase": 8 }]) {
    book.apply(changed);
    const rows = sprintOn(7, (t) => ({ crouch: t > 2 }));
    const slide = rows.filter(({ mode }) => mode === "slide");
    assert.ok(slide.length > 10, "it slides");
    near(fastest(rows), 8.6 + (changed["move2.boost"] ?? 3), 0.1, "push");
    near(slide[slide.length - 1].t - slide[0].t, fullSlide().time, 0.05, JSON.stringify(changed));
  }
});

test("one tab for the movement, one for the guns", () => {
  assert.deepEqual(TUNING_TABS.map(({ name }) => name), ["Movement", "Guns", "Hands", "Run", "Melee"]);
  const groups = TUNING_TABS.flatMap(({ groups }) => groups.filter(({ gun }) => !gun).map(({ id }) => id));
  assert.equal(new Set(groups).size, groups.length, "folds go by the group's id");
});

const memory = (entries = {}) => ({
  entries,
  getItem(key) { return this.entries[key] ?? null; },
  setItem(key, value) { this.entries[key] = value; },
});
const NEWEST = "greytrace.tuning.v2";

test("the two slots keep their own values, over a reload too", () => {
  const storage = memory();
  const tuner = createTuner(book, storage);
  tuner.setValue("move2.jog", 6);
  tuner.swap();
  assert.equal(MOVE.jog, before.MOVE.jog);
  tuner.setValue("move2.sprint", 9);
  const again = createTuner(book, storage).get();
  assert.equal(again.active, "B");
  assert.deepEqual(again.slots.A.values, { "move2.jog": 6 });
  assert.deepEqual(again.slots.B.values, { "move2.sprint": 9 });
  near(byKey("move2.sprint").get(), 9, 1e-9, "sprint after a reload");
});

test("broken storage starts as today", () => {
  for (const text of ["{", "null", "[]", '{"A":4,"B":{"values":{"move2.jog":"x"}}}']) {
    const { slots } = createTuner(book, memory({ [NEWEST]: text })).get();
    assert.deepEqual([slots.A.values, slots.B.values], [{}, {}], text);
    assert.deepEqual(numbers, before);
    assert.deepEqual([WEAPON_CATALOG, GUN_FAMILIES, TARGET_RULES], gunsBefore, text);
  }
});

/** The keys of the movement before MovementSim, as his files and slots have them. */
const GONE = {
  jogSpeed: 6.2, sprintSpeed: 9.4, walkSpeed: 1.5, gravityUp: 30, jumpHeight: 1.4, slideWait: 2, sprintRunUpS: 0.4, slideFrom: 6,
};

test("numbers of the movement that is gone are left out, the rest of the save is played", () => {
  const changed = { ...GONE, "move2.jog": 6, landDip: 12, "arc.magazine": 20 };
  const kept = { "move2.jog": 6, landDip: 12, "arc.magazine": 20 };
  for (const saved of [{ changed }, { changed, all: { ...book.everyNumber({}), ...changed } }]) assert.deepEqual(book.changesFor(saved), kept);
  const stored = { active: "A", A: { name: "from then", values: changed, all: { ...book.everyNumber({}), ...changed } }, B: { name: "only old", values: GONE, all: GONE } };
  const tuner = createTuner(book, memory({ [NEWEST]: JSON.stringify(stored) }));
  assert.deepEqual(tuner.get().slots, { A: { name: "from then", values: kept }, B: { name: "Today", values: {} } });
  near(MOVE.jog, 6, 1e-9, "jog");
  near(VIEW_TUNING.landDipMax, 0.12, 1e-9, "dip");
  tuner.load("only old", { changed: GONE, all: GONE });
  assert.deepEqual(tuner.get().slots.A, { name: "Today", values: {} });
  assert.deepEqual(numbers, before);
});

/** The movement of 24 December. A save from then has no number for what came on the 25th. */
const DECEMBER_24 = {
  "move2.runUpS": 0.6, "move2.handsFree": 108, "move2.accel": 42, "move2.decel": 56, "move2.reverse": 64, "move2.steer": 63.025,
  "move2.gUp": 28, "move2.gPeak": 16, "move2.gDown": 48, "move2.jumpHeight": 1.113, landDip: 8.5, landDipTime: 70, crouchDown: 260, crouchUp: 320,
};
const NEW_ON_25 = {
  "move2.runUpFrom": 80, "move2.shotKeeps": 0, "move2.earlyKeeps": 100, "move2.diagonalShare": 94.643, "move2.handsFreeJog": 108, "move2.glide": 20, "move2.turnKeep": 0,
  recoilOnTheMove: 0, "move2.airBend": 6, "move2.airTurn": 0, "move2.ledgeBoost": 0, slideTilt: 3.2, "move2.softStep": 23,
};

test("a save from before the quicker movement plays without what came with it", () => {
  const {
    "move2.airTurnS": _s, "move2.airTurnCost": _c, "move2.ledgeS": _l,
    "move2.wheelTurn": _w, "move2.wheelTurnNext": _n, "move2.wheelTurnS": _t, "move2.wheelHoldS": _h, ...all
  } = { ...book.everyNumber({}), ...DECEMBER_24 };
  for (const key of Object.keys(NEW_ON_25)) delete all[key];
  const changes = book.changesFor({ changed: {}, all });
  for (const [key, was] of Object.entries({ ...DECEMBER_24, ...NEW_ON_25 })) near(changes[key], was, 1e-3, key);
  assert.equal(Object.keys(changes).length, Object.keys({ ...DECEMBER_24, ...NEW_ON_25 }).length);
  book.apply(changes);
  near(MOVE.jumpV, 7.8, 0.002, "jump");
  near(MOVE.diagonalShare, (1 + MOVE.sideShare) / 2, 1e-4, "to the side");
  assert.deepEqual([MOVE.airTurn, MOVE.ledgeBoost, MOVE.turnKeep, MOVE.shotKeeps, MOVE.earlyKeeps, MOVE.glide], [0, 0, 0, 0, 1, MOVE.slow]);
  near(VIEW_TUNING.landDipPerMps, 0.011, 1e-9, "dip");
});

// ── Saves made on other numbers of the game ──

const numbersIn = (changes, entry) => Object.fromEntries(changes.map((change) => [change.key, change[entry]]));
const [firstHis, secondHis, thirdHis, fourthHis] = ownerChanges.map((changes) => numbersIn(changes, "value"));
/** All that holds today of the last two: the newest counts. */
const his = { ...thirdHis, ...fourthHis };
/** Every number as he played it on 31 December 2026, before the faster bullets and the calmer Anvil. These two go with their families. */
const fourthNumbers = () => ({ ...book.everyNumber({}), ...numbersIn(ownerChanges[3], "was"), "lancer.bulletSpeed": 340, "grinder.bulletSpeed": 480 });
/** The game's numbers after he had tuned it twice, once, and before: `all` of a file from then. A gun had no bullet speed of its own yet. */
const thirdNumbers = () => {
  const all = { ...fourthNumbers(), ...numbersIn(ownerChanges[2], "was"), "hornet.damageFar": 5, "hush.damageFar": 8, "tally.damageFar": 40, "kestrel.damageFar": 90 };
  return Object.fromEntries(Object.entries(all).filter(([key]) => !WEAPON_IDS.some((id) => key === `${id}.bulletSpeed`)));
};
const secondNumbers = () => ({ ...thirdNumbers(), ...numbersIn(ownerChanges[1], "was"), "viper.damageFar": 5, "hush.damageFar": 9, "arc.damageFar": 17, "tally.damageFar": 36, "kestrel.damageFar": 110 });
const firstNumbers = (changed) => ({
  ...secondNumbers(),
  ...numbersIn(ownerChanges[0], "was"),
  // These moved along with the body's damage.
  "wren.damageFar": 18, "hornet.damageFar": 8, "forge.damageFar": 34,
  ...changed,
});
const guns = () => structuredClone([WEAPON_CATALOG, GUN_FAMILIES, TARGET_RULES]);

test("his own values are today's: nothing is changed, and nothing goes in twice", () => {
  assert.equal(Object.keys(his).length, 57 + 6);
  for (const [key, value] of Object.entries(his)) near(byKey(key).get(), value, 1e-9, key);
  assert.deepEqual(book.cleanAll(his), {});

  // Slot A as his browser holds it, and his file.
  const all = { ...book.everyNumber({}), ...his };
  const storage = memory({ [NEWEST]: JSON.stringify({ active: "A", A: { values: his, all, name: "Your own" }, B: { values: {}, name: "Today" } }) });
  const tuner = createTuner(book, storage);
  assert.deepEqual(tuner.get().slots, { A: { values: {}, name: "Today" }, B: { values: {}, name: "Today" } });
  assert.deepEqual(guns(), gunsBefore);
  tuner.load("guns-try-31-december-speeds", { changed: his, all });
  assert.deepEqual(tuner.get().slots.A, { values: {}, name: "Today" });
  assert.deepEqual(guns(), gunsBefore);

  // A change from here on is that change alone.
  tuner.setValue("arc.up", 165);
  assert.deepEqual(createTuner(book, storage).get().slots.A.values, { "arc.up": 165 });
  near(recoilAt(getWeapon("arc"), 26)[0], 4.8 * 1.65, 1e-9, "arc");
});

test("the file he played in slot B, from before a gun had its own bullet speed, differs in the speeds and in the Anvil alone", () => {
  const speeds = Object.fromEntries(Object.entries(thirdHis).filter(([key]) => key.endsWith(".bulletSpeed")));
  const changed = Object.fromEntries(Object.entries(thirdHis).filter(([key]) => !(key in speeds)));
  assert.equal(Object.keys(changed).length, 46);
  const all = { ...thirdNumbers(), ...changed, "hornet.damageFar": 6, "hush.damageFar": 10, "tally.damageFar": 50, "kestrel.damageFar": 100 };
  assert.deepEqual(book.changesFor({ changed, all }), {
    ...numbersIn(ownerChanges[2].filter(({ key }) => key in speeds), "was"),
    ...numbersIn(ownerChanges[3].filter(({ key }) => !(key in speeds)), "was"),
  });
  // And one from after that plays exactly as it did before the faster bullets.
  assert.deepEqual(book.changesFor({ changed: {}, all: fourthNumbers() }), numbersIn(ownerChanges[3], "was"));
});

test("a save from before the new run plays the old one; one from the choice between two ways plays the run that was kept", () => {
  const all = book.everyNumber({});
  const { "run.amount": amount, ...older } = all;
  assert.equal(amount, 100);
  assert.deepEqual(book.changesFor({ changed: {}, all: older }), { "run.amount": 0 });
  assert.deepEqual(book.changesFor({ changed: { "run.way": 1 }, all: { ...all, "run.way": 1, "run.b.chest": 19 } }), {});
});

test("under a save from before the knife had its own times it strikes as slowly as it does now", () => {
  const older = Object.fromEntries(Object.entries({ ...book.everyNumber({}), "melee.punch.landMs": 120 }).filter(([key]) => !key.startsWith("melee.knife.")));
  assert.deepEqual(book.changesFor({ changed: { "melee.punch.landMs": 120 }, all: older }), { "melee.punch.landMs": 120 });
});

test("a save from before his numbers gives the game from before", () => {
  const viper = Object.fromEntries(Object.entries(firstHis).filter(([key]) => key.startsWith("viper.") && key !== "viper.ring"));
  const tuner = createTuner(book, null);
  tuner.load("viper fixed", { changed: viper, all: firstNumbers(viper) });
  for (const [key, was] of Object.entries(firstNumbers(viper))) {
    const { get, shown } = byKey(key);
    // An automatic gun has no burst, so its numbers say nothing.
    if (shown?.() !== false) near(get(), was, 5e-4, key);
  }
  for (const id of WEAPON_IDS) assert.equal(getBulletSpeed(id), GUN_FAMILIES[getWeapon(id).family].bulletSpeed, id);
  assert.deepEqual(getWeapon("viper").recoil, [[0, 0, 0], [1, 0.396, 0], [4, 1.476, 0], [27, 6.516, -3.3]]);
  assert.deepEqual(getWeapon("arc").recoil, [[0, 0, 0], [2, 0.5, 0], [26, 4.8, 3.4]]);
  assert.deepEqual(getWeapon("breach").recoil, [[0, 0, 0], [1, 3.2, 0]]);
  assert.deepEqual([getWeapon("arc").fireMode, getWeapon("arc").burst, getWeapon("arc").kickEaseMs], ["auto", undefined, undefined]);
  assert.equal(resolveWeaponDamage("wren", "body", 40), 18);
  assert.equal(tuner.get().slots.A.name, "viper fixed");
  const inFile = tuner.get().slots.A.values;

  // Saved again and loaded: the same.
  const again = describeSave(book, { name: "viper fixed", values: inFile }, "", "2026-01-01T00:00:00Z");
  assert.deepEqual(book.changesFor(numbersOf(JSON.parse(JSON.stringify(again)))), inFile);

  // The file of his first round, played today.
  tuner.load("all good", { changed: firstHis, all: secondNumbers() });
  for (const [key, was] of Object.entries(secondNumbers())) {
    if (byKey(key).shown?.() !== false) near(byKey(key).get(), was, 5e-4, key);
  }
  assert.deepEqual(getWeapon("forge").recoil, [[0, 0, 0], [1, 0.126, -0.015], [14, 2.466, -0.2936]]);
  near(hipRingAt(getWeapon("tally"), 15), 0.49, 1e-9, "a ring that closes comes back");

  // And of his second.
  tuner.load("final-gun-config", { changed: secondHis, all: thirdNumbers() });
  for (const [key, was] of Object.entries(thirdNumbers())) {
    if (byKey(key).shown?.() !== false) near(byKey(key).get(), was, 5e-4, key);
  }
  assert.deepEqual([getWeapon("arc").ownReturn, getWeapon("arc").hipRing, getWeapon("forge").farFrom], [true, 0.3, Infinity]);
  assert.deepEqual(getWeapon("tally").recoil, [[0, 0, 0], [1, 2.34, 0.416], [2, 4.14, 0.736]]);
});

test("a hand-made file without all numbers changes only what it lists", () => {
  const save = { changed: [{ key: "viper.magazine", value: 30.4 }, { key: "gone", value: 1 }, { key: "arc.up", value: "x" }, null] };
  assert.deepEqual(book.changesFor(numbersOf(save)), { "viper.magazine": 30 });
  for (const junk of [null, {}, { changed: 4, all: "x" }]) assert.deepEqual(book.changesFor(numbersOf(junk)), {});
});

test("today's number, a reset and an undo", () => {
  const tuner = createTuner(book, null);
  tuner.setValue("move2.jog", 6);
  tuner.setValue("move2.jog", NaN);
  assert.deepEqual(tuner.get().slots.A.values, { "move2.jog": 6 });
  tuner.setValue("move2.jog", book.todayOf("move2.jog"));
  assert.deepEqual(tuner.get().slots.A, { values: {}, name: "Today" });
  tuner.setValue("move2.jog", 6);
  tuner.load("another day", { changed: { "move2.sprint": 9 } });
  assert.deepEqual(tuner.get().slots.A, { values: { "move2.sprint": 9 }, name: "another day" });
  tuner.undo();
  assert.deepEqual(tuner.get().slots.A.values, { "move2.jog": 6 });
  tuner.reset(["move2.jog"]);
  assert.deepEqual(numbers, before);
});

test("undo goes back change by change, a slider on its way being one", () => {
  const tuner = createTuner(book, null);
  for (const speed of [6, 6.1, 6.2]) tuner.setValue("move2.jog", speed);
  tuner.setValue("move2.sprint", 9);
  tuner.setValue("move2.jog", 7);
  const steps = [{ "move2.jog": 6.2, "move2.sprint": 9 }, { "move2.jog": 6.2 }, {}];
  for (const step of steps) {
    tuner.undo();
    assert.deepEqual(tuner.get().slots.A.values, step);
  }
  assert.deepEqual(numbers, before);
  tuner.undo();
  assert.deepEqual(tuner.get().undo, []);
});

test("a saved file says what changed, from what, and what it becomes", () => {
  book.apply({ "move2.sprint": 9 });
  const save = describeSave(book, { name: "Your own", values: { "move2.sprint": 9 } }, " quick ", "2026-01-01T00:00:00Z");
  assert.equal(save.note, "quick");
  assert.deepEqual(save.changed, [{
    where: "Movement: Speed on foot", name: "Sprint", key: "move2.sprint",
    value: 9, today: 8.6, unit: "m/s", code: "src/sim/movement/tuning.ts: MOVE.sprint", becomes: "sprint: 9",
  }]);
  assert.equal(Object.keys(save.all).length, values.length);
});

// ── Guns ──

const camera = new THREE.PerspectiveCamera();
camera.updateMatrixWorld();

test("a stronger path is the same path, only higher; the side has its own slider", () => {
  for (const id of WEAPON_IDS) {
    const gun = getWeapon(id);
    const today = { recoil: gun.recoil };
    const own = ownShape(id);
    book.apply({ [`${id}.up`]: own.up * 1.5 });
    for (let shot = 0; shot <= gun.magazine + 5; shot += 1) {
      const [up, right] = recoilAt(gun, shot);
      const [wasUp, wasRight] = recoilAt(today, shot);
      near(up, wasUp * 1.5, 2e-2, `${id} up at ${shot}`);
      near(right, wasRight, 2e-2, `${id} right at ${shot}`);
    }
    book.apply({ [`${id}.first`]: own.first * 2 });
    near(kickAt(gun, 0)[0], kickAt(today, 0)[0] * 2, 1e-3, `${id} first shot`);
    for (let shot = 1; shot < 5; shot += 1) near(kickAt(gun, shot)[0], kickAt(today, shot)[0], 1e-3, `${id} shot ${shot}`);
  }
});

test("side and bend move only the lean", () => {
  const viper = getWeapon("viper");
  book.apply({ "viper.side": 3, "viper.bend": 10 });
  near(recoilAt(viper, 10)[1], 0, 1e-9, "straight until it bends");
  near(recoilAt(viper, 27)[1], 3, 1e-9, "end");
  near(recoilAt(viper, 4)[0], 0.9405, 1e-9, "up is left alone");
  book.apply({ "hush.side": -2 });
  assert.deepEqual(recoilAt(getWeapon("hush"), 30), [4.4496, -2]);
  const grinder = getWeapon("grinder");
  const [[, swing], [end]] = [11, 80].map((shots) => recoilAt({ recoil: grinder.recoil }, shots));
  book.apply({ "grinder.settle": 45 });
  // The first shot's extra is part of the path, and a slower swing begins smaller.
  near(recoilAt(grinder, 15)[1], swing, 0.03, "the swing takes longer");
  near(recoilAt(grinder, 80)[0], end, 0.08, "and ends in the same place");
});

test("a dragged end is where the last shot goes", () => {
  for (const id of ["viper", "arc", "hush", "hornet", "forge", "grinder"]) {
    // The Grinder leans only once it has settled, and that is late in its magazine.
    const side = id === "grinder" ? 0.5 : 2;
    book.apply(book.cleanAll(valuesForPathEnd(id, 5, side)));
    const gun = getWeapon(id);
    const [up, right] = recoilAt(gun, gun.magazine - 1);
    near(up, 5, 0.25, `${id} up`);
    near(right, side, 0.1, `${id} right`);
    book.apply({});
  }
});

test("no value can stop a gun from firing or break its numbers", () => {
  for (const end of ["min", "max"]) {
    for (const mode of [0, 1, 2]) {
      const all = Object.fromEntries(values.map((value) => [value.key, value.key.endsWith(".mode") ? mode : value[end]]));
      book.apply(book.cleanAll(all));
      for (const id of WEAPON_IDS) {
        const weapon = new WeaponSystem();
        weapon.equipSlotWithWeapon("slotA", id, { infiniteReserveAmmo: true });
        let shots = 0;
        for (let now = 1000; now < 21_000; now += 1000 / 60) {
          if (Math.round(now) % 5 === 0) weapon.pressTrigger(now);
          for (const { direction, kick } of weapon.update(1 / 60, now, camera)) {
            assert.ok(direction.toArray().every(Number.isFinite), id);
            if (!kick) continue;
            shots += 1;
            assert.ok([kick.pitch, kick.yaw, kick.hop, kick.returnMs, kick.returnDelayMs].every(Number.isFinite), id);
          }
          assert.ok(Number.isFinite(weapon.getCurrentSpreadDegrees(now)), id);
        }
        assert.ok(shots > 1, `${id}, ${end}, mode ${mode}: ${shots} shots`);
      }
    }
  }
});

test("a magazine changes while it is in use", () => {
  const { magazine } = getWeapon("arc");
  const weapon = new WeaponSystem();
  weapon.equipSlotWithWeapon("slotA", "arc", { infiniteReserveAmmo: true });
  weapon.pressTrigger(1000);
  weapon.releaseTrigger();
  weapon.update(1 / 60, 1000, camera);
  const rounds = () => {
    weapon.update(1 / 60, 1016, camera);
    const { magAmmo, maxMagAmmo } = weapon.getLoadoutState().slotA;
    return [magAmmo, maxMagAmmo];
  };
  assert.deepEqual(rounds(), [magazine - 1, magazine]);
  book.apply({ "arc.magazine": 40 });
  assert.deepEqual(rounds(), [39, 40]);
  book.apply({ "arc.magazine": 1 });
  assert.deepEqual(rounds(), [1, 1]);
  book.apply({});
  assert.deepEqual(rounds(), [magazine, magazine]);
});

test("what a value hangs on is what the menu shows", () => {
  book.apply({ "grinder.ring": 6 });
  near(hipRingAt(getWeapon("grinder"), 40), 2.4, 1e-3, "still four tenths");
  book.apply({ "arc.mode": 2 });
  assert.deepEqual(getWeapon("arc").burst, { count: 4, intervalMs: 70 });
  book.apply({ "lancer.mode": 0 });
  assert.equal(getWeapon("lancer").burst, undefined);
  // A gun that has no burst by itself starts with a small one.
  book.apply({ "forge.mode": 2 });
  assert.deepEqual(getWeapon("forge").burst, { count: 3, intervalMs: 60 });
});

test("far damage moves along with the body until it is set itself", () => {
  const tuner = createTuner(book, null);
  const { slots } = tuner.get();
  const far = () => resolveWeaponDamage("viper", "body", 40);
  const values = () => tuner.get().slots.A.values;
  assert.equal(far(), 11);
  tuner.setValue("viper.damage", 34);
  assert.equal(far(), 22);
  assert.deepEqual(values(), { "viper.damage": 34 });
  // Today's number is a choice of its own now.
  tuner.setValue("viper.damageFar", 11);
  assert.equal(far(), 11);
  tuner.setValue("viper.damage", 51);
  assert.equal(far(), 11);
  // Also in a saved file and over a reload.
  const loaded = book.cleanAll({ "viper.damageFar": 11, "viper.damage": 51 });
  assert.deepEqual(loaded, { "viper.damageFar": 11, "viper.damage": 51 });
  tuner.reset(["viper.damageFar"]);
  assert.equal(far(), 33);
  const { all } = describeSave(book, tuner.get().slots.A, "", "2026-01-01T00:00:00Z");
  assert.equal(all["viper.damageFar"], 33);
  // The number it has by itself is no change.
  tuner.setValue("viper.damageFar", 33);
  assert.deepEqual(values(), { "viper.damage": 51 });
  tuner.put(TUNING_TABS[1].presets[0].values);
  assert.deepEqual(values(), slots.A.values);
  // A gun without a far damage keeps one number; each pellet follows too.
  book.apply({ "arc.damage": 30, "breach.pelletDamage": 30 });
  assert.deepEqual([getWeapon("arc").damageFar, getWeapon("breach").damageFar], [30, 10]);
});

test("the gun rack says what the tuned guns do", () => {
  assert.deepEqual(getHitsToKill("viper", 10), { body: 6, head: 3 });
  book.apply({ targetHealth: 125 });
  assert.deepEqual(getHitsToKill("viper", 10), { body: 8, head: 4 });
  book.apply({ "viper.damage": 50, "viper.mode": 1, "viper.hop": 1 });
  assert.deepEqual(getHitsToKill("viper", 10), { body: 2, head: 1 });
  assert.equal(describeGun("viper"), "SMG, single shots");
  assert.deepEqual([getKick("viper").shots, getKick("viper").jumps], ["1 shot", true]);
  book.apply({ "breach.pelletSpread": 50, "breach.farFrom": 30, "arc.up": 400 });
  assert.equal(getHitsToKill("breach", 13).body, 1);
  assert.equal(getKick("arc").word, "strong");
  assert.ok(pelletReach(getWeapon("breach")) < 0.81);
  book.apply({});
  assert.ok(pelletReach(getWeapon("breach")) > 1.59);
});

test("a preset changes only its own values", () => {
  const tuner = createTuner(book, null);
  const preset = (name) => TUNING_TABS[1].presets.find((entry) => entry.name === name);
  tuner.put(preset("Quick kills").values, "Quick kills");
  assert.deepEqual(tuner.get().slots.A, { values: { targetHealth: 75 }, name: "Quick kills" });
  tuner.setValue("move2.jog", 6);
  tuner.put(preset("Calm recoil").values, "Calm recoil");
  assert.equal(tuner.get().slots.A.name, "Calm recoil, changed");
  // Less than each gun's own climb, whatever its slider stands at.
  near(byKey("arc.up").get(), 71.5, 1.5, "arc");
  near(byKey("wren.up").get(), 65, 1, "wren");
  assert.equal(Object.keys(tuner.get().slots.A.values).length, 2 + WEAPON_IDS.length);
  tuner.put(preset("All guns as today").values, "All guns as today");
  assert.deepEqual(tuner.get().slots.A.values, { "move2.jog": 6 });
  tuner.undo();
  assert.equal(tuner.get().slots.A.values.targetHealth, 75);
  tuner.reset(Object.keys(tuner.get().slots.A.values));
  assert.deepEqual([WEAPON_CATALOG, GUN_FAMILIES, TARGET_RULES], gunsBefore);
});

test("a saved file names the gun and the number in the code", () => {
  const slot = { name: "Your own", values: { "viper.damage": 16, "viper.up": 80, "viper.first": 100, "lancer.mode": 1, "aimShare.close": 60, "bulletSpeed.far": 1200 } };
  book.apply(slot.values);
  const { changed } = describeSave(book, slot, "", "2026-01-01T00:00:00Z");
  const of = (key) => changed.find((entry) => entry.key === key);
  assert.equal(changed.length, 6);
  assert.deepEqual(of("viper.damage"), {
    where: "Guns: Viper, Damage", gun: "viper", name: "Body", key: "viper.damage",
    value: 16, today: 17, unit: "", code: "src/game/weapons/gun-rules.ts: GUN_RULES.viper.damage",
    becomes: "damage: 16, damageFar: 10",
  });
  assert.equal(of("viper.up").becomes, "recoil: [[0, 0, 0], [2, 0.48, 0], [4, 0.96, -0.12], [27, 4.32, -1.5]]");
  assert.equal(of("lancer.mode").means, "Click");
  assert.equal(of("aimShare.close").becomes, "aimShare: 0.6");
  assert.equal(of("bulletSpeed.far").code, "src/game/weapons/gun-rules.ts: GUN_FAMILIES.far.bulletSpeed");
  assert.equal(of("bulletSpeed.far").becomes, "bulletSpeed: 1200");
});

test("a family's bullet speed is that of its guns without one of their own, and older slots leave it alone", () => {
  assert.deepEqual(["close", "middle", "far"].map((family) => byKey(`bulletSpeed.${family}`).shown()), [true, true, false]);
  for (const [family, id, other] of [["close", "lancer", "grinder"], ["middle", "grinder", "lancer"], ["close", "lancer", "viper"]]) {
    const value = byKey(`bulletSpeed.${family}`);
    assert.deepEqual([value.min, value.max, value.unit], [150, 3000, "m/s"]);
    const speeds = [getBulletSpeed(id), getBulletSpeed(other)];
    book.apply({ [`bulletSpeed.${family}`]: 1000 });
    assert.deepEqual([getBulletSpeed(id), getBulletSpeed(other)], [1000, speeds[1]]);
    book.apply({ "viper.damage": 16 });
    assert.deepEqual([getBulletSpeed(id), getBulletSpeed(other)], speeds);
  }
});

test("a gun's own bullet speed changes that gun alone, and its family's slider leaves it", () => {
  const speeds = () => Object.fromEntries(WEAPON_IDS.map((id) => [id, getBulletSpeed(id)]));
  const today = speeds();
  // The others have none in the rules: they fly at their family's.
  const own = WEAPON_IDS.filter((id) => !["lancer", "grinder"].includes(id));
  assert.deepEqual(own, WEAPON_IDS.filter((id) => getWeapon(id).bulletSpeed !== undefined));
  for (const id of WEAPON_IDS) {
    const { min, max, unit, step } = byKey(`${id}.bulletSpeed`);
    assert.deepEqual([min, max, unit, step], [150, 3000, "m/s", 10]);
    book.apply({ [`${id}.bulletSpeed`]: 620 });
    assert.deepEqual(speeds(), { ...today, [id]: 620 });
    // Whichever of the two was set first.
    const { family } = getWeapon(id);
    for (const changed of [{ [`${id}.bulletSpeed`]: 620, [`bulletSpeed.${family}`]: 1000 }, { [`bulletSpeed.${family}`]: 1000, [`${id}.bulletSpeed`]: 620 }]) {
      book.apply(changed);
      for (const other of WEAPON_IDS) {
        assert.equal(getBulletSpeed(other), other === id ? 620 : getWeapon(other).family === family && !own.includes(other) ? 1000 : today[other], `${other}, ${id} set`);
      }
    }
  }

  const tuner = createTuner(book, null);
  const values = () => tuner.get().slots.A.values;
  tuner.setValue("bulletSpeed.close", 1000);
  // Today's number is a choice of its own now; the one it has by itself is none.
  tuner.setValue("lancer.bulletSpeed", 610);
  tuner.setValue("wren.bulletSpeed", 500);
  assert.deepEqual(values(), { "bulletSpeed.close": 1000, "lancer.bulletSpeed": 610 });
  assert.deepEqual([getBulletSpeed("lancer"), getBulletSpeed("wren")], [610, 500]);
  const save = describeSave(book, tuner.get().slots.A, "", "2026-01-01T00:00:00Z");
  assert.deepEqual([save.all["lancer.bulletSpeed"], save.all["wren.bulletSpeed"]], [610, 500]);
  assert.deepEqual(save.changed.find(({ key }) => key === "lancer.bulletSpeed"), {
    where: "Guns: Lancer, Handling", gun: "lancer", name: "Bullet speed", key: "lancer.bulletSpeed", value: 610, today: 610, unit: "m/s",
    code: "src/game/weapons/gun-rules.ts: GUN_RULES.lancer.bulletSpeed", becomes: "bulletSpeed: 610",
  });
  assert.deepEqual(book.changesFor(numbersOf(JSON.parse(JSON.stringify(save)))), values());
  tuner.reset(["lancer.bulletSpeed"]);
  assert.equal(getBulletSpeed("lancer"), 1000);
  tuner.put(TUNING_TABS[1].presets[0].values);
  assert.deepEqual([values(), speeds()], [{}, today]);
});

test("a save from before a gun had its own bullet speed plays its family's", () => {
  const older = (changed) => {
    const all = { ...book.everyNumber({}), ...changed };
    for (const id of WEAPON_IDS) delete all[`${id}.bulletSpeed`];
    return { changed, all };
  };
  const speeds = (changed) => {
    book.apply(changed);
    return ["kestrel", "pike", "lancer"].map((id) => getBulletSpeed(id));
  };
  const moved = { "bulletSpeed.far": 1000 };
  assert.deepEqual(speeds(moved), [1800, 1500, 610]);
  assert.deepEqual(speeds(book.changesFor(older({}))), [1350, 1350, 610]);
  assert.deepEqual(speeds(book.changesFor(older(moved))), [1000, 1000, 610]);
  // From before the families had one, too.
  const oldest = older({});
  for (const family of Object.keys(GUN_FAMILIES)) delete oldest.all[`bulletSpeed.${family}`];
  assert.deepEqual(speeds(book.changesFor(oldest)), [1350, 1350, 610]);
  assert.deepEqual(speeds({}), [1800, 1500, 610]);
});

test("only the dev server loads the menu", async () => {
  const main = await readFile(new URL("../src/main.tsx", import.meta.url), "utf8");
  assert.match(main, /if \(import\.meta\.env\.DEV\) void import\("\.\/game\/tuning"\);/);
});
