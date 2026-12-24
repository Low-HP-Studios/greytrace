import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { TargetStore } = await loadModule("/src/game/targets/target-store.ts");

const target = (id, more = {}) => ({
  id,
  position: [Number(id.slice(1)) * 10, 0, -20],
  facingYaw: 0,
  radius: 0.4,
  hitUntil: 0,
  disabled: false,
  hp: 100,
  maxHp: 100,
  ...more,
});
const SPAWNED = [
  target("t1"),
  target("t2"),
  target("b1", { kind: "bot", respawnMs: 1200 }),
  target("d1", { kind: "drone", hp: 1, maxHp: 1, respawnMs: 900 }),
];
const ALL_ON = { range: true, bots: true, drones: true };

describe("target store", () => {
  let store;
  let changes;
  const find = (id, list = store.getAll()) => list.find((entry) => entry.id === id);

  beforeEach(() => {
    mock.timers.enable({ apis: ["setTimeout"] });
    store = new TargetStore(SPAWNED);
    changes = 0;
    store.subscribe(() => { changes += 1; });
  });
  afterEach(() => mock.timers.reset());

  test("targets: a hit makes a new list and leaves the others alone", () => {
    assert.deepEqual(store.hit("t1", 30, 5000), { hpBefore: 100, hpAfter: 70, killed: false, kind: undefined });
    assert.equal(changes, 1);
    assert.notEqual(store.getAll(), SPAWNED);
    assert.deepEqual([find("t1").hp, find("t1").disabled, find("t1").hitUntil], [70, false, 5130]);
    assert.equal(find("t2"), SPAWNED[1]);
    assert.equal(SPAWNED[0].hp, 100);
  });

  test("targets: pellets of one shot add up, and only one of them kills", () => {
    const results = Array.from({ length: 8 }, () => store.hit("t1", 30, 5000));
    assert.deepEqual(results.map((result) => result && [result.hpBefore, result.hpAfter, result.killed]), [
      [100, 70, false],
      [70, 40, false],
      [40, 10, false],
      [10, 0, true],
      null, null, null, null,
    ]);
    mock.timers.tick(1999);
    assert.equal(find("t1").disabled, true);
    mock.timers.tick(1);
    assert.deepEqual([find("t1").disabled, find("t1").hp], [false, 100]);
    assert.equal(changes, 5);
  });

  test("targets: bots and drones come back after their own time", () => {
    assert.equal(store.hit("b1", 500, 0).kind, "bot");
    assert.equal(store.hit("d1", 25, 0).killed, true);
    mock.timers.tick(900);
    assert.deepEqual([find("b1").disabled, find("d1").disabled], [true, false]);
    mock.timers.tick(300);
    assert.equal(find("b1").disabled, false);
  });

  test("targets: a reset gives full health and drops the waiting respawns", () => {
    store.hit("t1", 500, 0);
    mock.timers.tick(1500);
    store.reset();
    assert.deepEqual(store.getAll(), SPAWNED);
    store.hit("t1", 500, 0);
    mock.timers.tick(600); // the first respawn would have been due
    assert.equal(find("t1").disabled, true);
  });

  test("targets: another full health keeps the share of the hurt ones and leaves small drones alone", () => {
    store.setFullHealth(100);
    assert.deepEqual(store.getAll(), SPAWNED);
    store.hit("b1", 40, 0);
    store.hit("t1", 500, 0);
    store.setFullHealth(150);
    assert.deepEqual([find("b1").hp, find("b1").maxHp], [90, 150]);
    assert.deepEqual([find("d1").hp, find("d1").maxHp], [SPAWNED.find(({ id }) => id === "d1").hp, SPAWNED.find(({ id }) => id === "d1").maxHp]);
    mock.timers.tick(5000);
    assert.equal(find("t1").hp, 150);
    store.reset();
    assert.equal(find("b1").hp, 150);
    store.setFullHealth(100);
    assert.deepEqual(store.getAll(), SPAWNED);
  });

  test("targets: an off section cannot be hit, but keeps its health", () => {
    store.hit("b1", 40, 0);
    store.setSections({ ...ALL_ON, bots: false });
    assert.equal(find("b1", store.getShootable()).disabled, true);
    assert.equal(find("b1").disabled, false);
    assert.equal(store.hit("b1", 40, 0), null);
    store.setSections(ALL_ON);
    assert.equal(store.hit("b1", 40, 0).hpBefore, 60);
  });

  test("targets: the blockers change only when a standing dummy comes or goes", () => {
    const all = store.getBlockers();
    assert.deepEqual(all, [{ x: 10, z: -20, radius: 0.4 }, { x: 20, z: -20, radius: 0.4 }]);
    store.hit("t1", 30, 0);
    store.hit("b1", 500, 0);
    store.hit("d1", 500, 0);
    mock.timers.tick(1200);
    store.setSections({ ...ALL_ON, bots: false, drones: false });
    assert.equal(store.getBlockers(), all);

    store.hit("t1", 500, 0);
    const without = store.getBlockers();
    assert.deepEqual(without, [all[1]]);
    store.hit("t2", 10, 0);
    assert.equal(store.getBlockers(), without);
    mock.timers.tick(2000);
    assert.deepEqual(store.getBlockers(), all);

    store.setSections({ ...ALL_ON, range: false });
    assert.deepEqual(store.getBlockers(), []);
  });
});
