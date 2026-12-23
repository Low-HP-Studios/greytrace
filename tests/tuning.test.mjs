import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { MOVEMENT_TUNING: numbers } = await loadModule("/src/game/movement.ts");
const { TuningBook } = await loadModule("/src/game/tuning/values.ts");
const { TUNING_TABS } = await loadModule("/src/game/tuning/tabs.ts");
const { createTuner } = await loadModule("/src/game/tuning/tuner-store.ts");
const { describeSave } = await loadModule("/src/game/tuning/saves.ts");

const before = structuredClone(numbers);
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
  for (const { key, min, max, step, get } of values) {
    for (const wanted of [min, max]) {
      const cleaned = book.clean(key, wanted);
      if (cleaned === null) continue;
      book.apply({ [key]: cleaned });
      near(get(), cleaned, step / 1000, key);
      for (const number of Object.values(numbers)) assert.ok(Number.isFinite(number) && number >= 0, key);
    }
    book.apply({});
    assert.deepEqual(numbers, before, key);
  }
});

test("all lowest and all highest values at once keep every number sound", () => {
  for (const end of ["min", "max"]) {
    book.apply(book.cleanAll(Object.fromEntries(values.map((value) => [value.key, value[end]]))));
    for (const number of Object.values(numbers)) assert.ok(Number.isFinite(number) && number >= 0);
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
  const { min, max } = byKey("sprintSpeed");
  assert.equal(book.clean("sprintSpeed", 500), max);
  assert.equal(book.clean("sprintSpeed", -5), min);
  assert.equal(book.clean("sprintSpeed", 9.13), 9.1);
  assert.equal(book.clean("sprintSpeed", book.todayOf("sprintSpeed")), null);
  for (const junk of [NaN, Infinity, "9", null, undefined, {}]) assert.equal(book.clean("sprintSpeed", junk), null);
  assert.deepEqual(book.cleanAll({ sprintSpeed: 9, gone: 4, jogSpeed: "x" }), { sprintSpeed: 9 });
  for (const junk of [null, "x", 4]) assert.deepEqual(book.cleanAll(junk), {});
});

test("a jump keeps its height when only the pull changes", () => {
  book.apply({ gravityUp: 40 });
  near(byKey("jumpHeight").get(), book.todayOf("jumpHeight"), 1e-9, "height");
  assert.ok(numbers.jumpSpeed > before.jumpSpeed);
});

test("the new design changes what it should and nothing by accident", () => {
  const [design] = TUNING_TABS[0].presets;
  for (const key of Object.keys(design.values)) assert.ok(byKey(key), key);
  assert.deepEqual(Object.keys(book.cleanAll(design.values)).sort(), [
    "hopLoss", "hopLossMost", "jumpAfterEdge", "jumpBuffer", "jumpRecoverS",
    "slideEarlyPush", "slideEarlyWait", "slideFrom", "slideWait", "sprintRunUpS",
  ]);
});

const memory = (text = null) => ({
  text,
  getItem() { return this.text; },
  setItem(_key, value) { this.text = value; },
});

test("the two slots keep their own values, over a reload too", () => {
  const storage = memory();
  const tuner = createTuner(book, storage);
  tuner.setValue("jogSpeed", 6);
  tuner.swap();
  assert.equal(numbers.jogSpeed, before.jogSpeed);
  tuner.setValue("sprintSpeed", 9);
  const again = createTuner(book, storage).get();
  assert.equal(again.active, "B");
  assert.deepEqual(again.slots.A.values, { jogSpeed: 6 });
  assert.deepEqual(again.slots.B.values, { sprintSpeed: 9 });
  near(byKey("sprintSpeed").get(), 9, 1e-9, "sprint after a reload");
});

test("broken storage starts as today", () => {
  for (const text of ["{", "null", "[]", '{"A":4,"B":{"values":{"jogSpeed":"x"}}}']) {
    const { slots } = createTuner(book, memory(text)).get();
    assert.deepEqual([slots.A.values, slots.B.values], [{}, {}], text);
    assert.deepEqual(numbers, before);
  }
});

test("today's number, a reset and an undo", () => {
  const tuner = createTuner(book, null);
  tuner.setValue("jogSpeed", 6);
  tuner.setValue("jogSpeed", NaN);
  assert.deepEqual(tuner.get().slots.A.values, { jogSpeed: 6 });
  tuner.setValue("jogSpeed", book.todayOf("jogSpeed"));
  assert.deepEqual(tuner.get().slots.A, { values: {}, name: "Today" });
  tuner.setValue("jogSpeed", 6);
  tuner.load("New design", TUNING_TABS[0].presets[0].values);
  assert.equal(tuner.get().slots.A.name, "New design");
  tuner.undo();
  assert.deepEqual(tuner.get().slots.A.values, { jogSpeed: 6 });
  tuner.reset(["jogSpeed"]);
  assert.deepEqual(numbers, before);
});

test("a saved file says what changed, from what, and what it becomes", () => {
  const save = describeSave(book, { name: "Your own", values: { sprintSpeed: 9 } }, " quick ", "2026-01-01T00:00:00Z");
  assert.equal(save.note, "quick");
  assert.deepEqual(save.changed, [{
    where: "Movement: Speed on foot", name: "Sprint", key: "sprintSpeed",
    value: 9, today: 8.588, unit: "m/s", newCore: "sprint",
  }]);
  assert.equal(Object.keys(save.all).length, values.length);
});

test("only the dev server loads the menu", async () => {
  const main = await readFile(new URL("../src/main.tsx", import.meta.url), "utf8");
  assert.match(main, /if \(import\.meta\.env\.DEV\) void import\("\.\/game\/tuning"\);/);
});
