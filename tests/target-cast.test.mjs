import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { TargetStore } = await loadModule("/src/game/targets/target-store.ts");

const target = (id, more = {}) => ({
  id, position: [0, 0, -20], facingYaw: 0, radius: 0.4, hitUntil: 0, disabled: false, hp: 100, maxHp: 100, ...more,
});
const cast = (ids, more = {}) => ({ ids: new Set(ids), respawnMs: 500, play: null, ...more });

describe("the targets of a challenge", () => {
  let store;
  const find = (id, list = store.getAll()) => list.find((entry) => entry.id === id);
  beforeEach(() => {
    store = new TargetStore([target("t1"), target("t2"), target("t3"), target("b1", { kind: "bot", respawnMs: 1200 })]);
  });

  test("the others cannot be shot and block nobody", () => {
    store.setCast(cast(["t2"]), "all");
    assert.deepEqual(store.getShootable().filter((entry) => !entry.disabled).map(({ id }) => id), ["t2"]);
    assert.equal(store.getBlockers().length, 1);
    assert.equal(store.hit("t1", 30, 1000), null);
    assert.ok(store.hit("t2", 30, 1000));
    assert.equal(find("t1").disabled, false, "they are not dead");
  });

  test("their own time to come back, or none at all", () => {
    store.setCast(cast(["b1"]), "all");
    store.hit("b1", 100, 1000);
    store.step(1499);
    assert.equal(find("b1").disabled, true);
    store.step(1500);
    assert.equal(find("b1").disabled, false);
    store.setCast(cast(["t1"], { respawnMs: null }), []);
    store.hit("t1", 100, 2000);
    store.step(90_000);
    assert.equal(find("t1").disabled, true);
  });

  test("fresh ones stand at full health and no old respawn reaches them", () => {
    store.hit("t1", 100, 1000);
    store.hit("t2", 40, 1000);
    store.hit("t3", 40, 1000);
    store.setCast(cast(["t1", "t2"]), ["t1", "t2"]);
    assert.deepEqual([find("t1").disabled, find("t1").hp, find("t2").hp, find("t3").hp], [false, 100, 100, 60]);
    store.hit("t1", 100, 1100);
    store.step(1599);
    assert.equal(find("t1").disabled, true);
  });

  test("React hears of every change, and afterwards all is as before", () => {
    const start = store.getAll();
    let told = 0;
    store.subscribe(() => { told += 1; });
    store.setCast(cast(["t1"]), []);
    assert.notEqual(store.getAll(), start);
    store.setCast(null, "all");
    assert.equal(told, 2);
    assert.deepEqual(store.getAll(), start);
    assert.equal(store.getShootable(), store.getAll());
    store.hit("b1", 100, 1000);
    store.step(2199);
    assert.equal(find("b1").disabled, true, "its own 1.2 s again");
  });

  test("a reset keeps the cast", () => {
    store.setCast(cast(["t1"]), "all");
    store.reset();
    assert.equal(store.hit("t2", 10, 0), null);
  });
});
