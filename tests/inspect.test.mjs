import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { GunInspect } = await loadModule("/src/game/weapons/inspect.ts");
const { ReloadChoreographer } = await loadModule("/src/game/weapons/reload-choreography.ts");
const { GUN_RELOADS } = await loadModule("/src/game/weapons/reloads/index.ts");

const FREE = { weaponId: "arc", ready: true, busy: false };
const MS = GUN_RELOADS.arc.inspectMs;

function started() {
  const inspect = new GunInspect();
  inspect.ask();
  assert.equal(inspect.step(FREE, 1000).progress, 0);
  return inspect;
}

test("the key starts it, and it ends by itself", () => {
  const inspect = new GunInspect();
  assert.equal(inspect.step(FREE, 0), null);
  inspect.ask();
  const { kind, weaponId, wholeMs } = inspect.step(FREE, 1000);
  assert.deepEqual([kind, weaponId, wholeMs], ["inspect", "arc", MS]);
  assert.equal(inspect.step(FREE, 1000 + MS / 2).progress, 0.5);
  assert.equal(inspect.step(FREE, 1000 + MS), null);
  assert.equal(inspect.step(FREE, 1100 + MS), null);
});

test("it only starts when the gun is ready and nothing else runs, and the key is not kept", () => {
  for (const other of [{ ready: false }, { busy: true }, { weaponId: null }]) {
    const inspect = new GunInspect();
    inspect.ask();
    assert.equal(inspect.step({ ...FREE, ...other }, 0), null);
    assert.equal(inspect.step(FREE, 16), null);
  }
});

test("anything else ends it in the same frame, and it does not come back", () => {
  for (const other of [{ ready: false }, { busy: true }, { weaponId: null }, { weaponId: "wren" }]) {
    const inspect = started();
    assert.equal(inspect.step({ ...FREE, ...other }, 1500), null);
    assert.equal(inspect.step(FREE, 1516), null);
  }
});

test("the key pressed again does not start it over", () => {
  const inspect = started();
  inspect.step(FREE, 1500);
  inspect.ask();
  assert.equal(inspect.step(FREE, 1516).progress, 516 / MS);
});

test("cut short, the gun is back in 0.12 to 0.15 s without a jump", () => {
  const choreographer = new ReloadChoreographer();
  const inspect = started();
  let now = 1000;
  for (; now < 1000 + MS * 0.3; now += 10) choreographer.update(inspect.step(FREE, now), 0, now);
  let { weight } = choreographer.frame;
  assert.equal(weight, 1);
  const from = now;
  while (choreographer.update(inspect.step({ ...FREE, busy: true }, now), 0, now).active) {
    assert.ok(weight - choreographer.frame.weight < 0.13, "a jump");
    ({ weight } = choreographer.frame);
    now += 10;
  }
  assert.ok(now - from >= 110 && now - from <= 150, `${now - from} ms`);
});

test("a reload right after it starts from where the gun is", () => {
  const choreographer = new ReloadChoreographer();
  const inspect = started();
  let now = 1000;
  for (; now < 1000 + MS * 0.3; now += 10) choreographer.update(inspect.step(FREE, now), 0, now);
  let last = { ...choreographer.frame.view };
  const from = now;
  for (; now < from + 1500; now += 10) {
    const reload = { kind: "tactical", weaponId: "arc", roundsToLoad: 5, open: false, wholeMs: 1500, serial: 1, progress: (now - from) / 1500, skip: null };
    const { view } = choreographer.update(reload, 0, now);
    for (const key of ["roll", "pitch", "yaw"]) assert.ok(Math.abs(view[key] - last[key]) < 0.13, `${key} jumps at ${now - from}`);
    last = { ...view };
  }
});
