import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { WeaponSystem } = await loadModule("/src/game/Weapon.ts");
const { getWeapon, WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");

const START_MS = 100_000;
const camera = new THREE.PerspectiveCamera();
camera.updateMatrixWorld();

/** A gun in hand, stepped at a fixed frame rate. */
function hold(id, fps = 60) {
  const weapon = new WeaponSystem();
  weapon.equipSlotWithWeapon("slotA", id, { infiniteReserveAmmo: true });
  const range = {
    weapon,
    now: START_MS,
    /** Every shot so far, one per trigger shot (pellets left out). */
    shots: [],
    dryFires: 0,
    run(ms) {
      const frames = Math.round((ms / 1000) * fps);
      for (let frame = 0; frame < frames; frame += 1) {
        range.now += 1000 / fps;
        const events = weapon.update(1 / fps, range.now, camera);
        range.shots.push(...events.filter((event) => event.pelletIndex === 0));
        range.dryFires += weapon.getDryFireEvents().length;
      }
    },
    ammo: () => weapon.getLoadoutState().slotA.magAmmo,
  };
  return range;
}

test("automatic fire keeps its rate at every frame rate", () => {
  for (const id of WEAPON_IDS.filter((id) => getWeapon(id).fireMode === "auto")) {
    const { fireIntervalMs } = getWeapon(id);
    for (const fps of [20, 30, 60, 144]) {
      const range = hold(id, fps);
      weaponPress(range);
      range.run(1000);
      const expected = 1 + Math.floor(1000 / fireIntervalMs);
      assert.ok(Math.abs(range.shots.length - expected) <= 1, `${id} at ${fps} fps: ${range.shots.length} / ${expected}`);
    }
  }
});

function weaponPress(range) {
  range.weapon.pressTrigger(range.now);
}

function click(range) {
  weaponPress(range);
  range.weapon.releaseTrigger();
}

test("each shot carries its exact time, also when frames are slow", () => {
  for (const id of WEAPON_IDS.filter((id) => getWeapon(id).fireMode === "auto")) {
    const { fireIntervalMs, magazine } = getWeapon(id);
    for (const fps of [20, 60, 144]) {
      const range = hold(id, fps);
      weaponPress(range);
      const pressedAt = range.now;
      range.run(Math.min(1500, (magazine - 1) * fireIntervalMs));
      assert.equal(range.shots[0].firedAtMs, pressedAt, `${id}: the first shot is fired when it was clicked`);
      for (const [i, shot] of range.shots.entries()) {
        assert.ok(shot.firedAtMs <= shot.timestamp && shot.timestamp - shot.firedAtMs <= 1000 / fps + 1e-6, `${id} at ${fps} fps, shot ${i}`);
        if (i === 0) continue;
        const gap = shot.firedAtMs - range.shots[i - 1].firedAtMs;
        assert.ok(Math.abs(gap - fireIntervalMs) < 1e-6, `${id} at ${fps} fps: gap ${gap}`);
      }
    }
  }
});

test("a burst keeps its exact times too", () => {
  const { burst } = getWeapon("lancer");
  const range = hold("lancer", 20);
  click(range);
  range.run(400);
  const gaps = range.shots.slice(1).map((shot, i) => shot.firedAtMs - range.shots[i].firedAtMs);
  assert.deepEqual(gaps, new Array(burst.count - 1).fill(burst.intervalMs));
});

test("a click that is over before the next frame still fires once", () => {
  for (const id of ["wren", "arc", "kestrel", "breach"]) {
    const range = hold(id);
    click(range);
    range.run(400);
    assert.equal(range.shots.length, 1, id);
  }
});

test("a click shortly before the gun is ready waits, an early one is lost", () => {
  const { fireIntervalMs } = getWeapon("anvil");
  const buffered = hold("anvil");
  click(buffered);
  buffered.run(fireIntervalMs - 100);
  click(buffered);
  buffered.run(400);
  assert.equal(buffered.shots.length, 2);

  const early = hold("anvil");
  click(early);
  early.run(fireIntervalMs - 300);
  click(early);
  early.run(600);
  assert.equal(early.shots.length, 1);
});

test("one click fires a whole burst, holding the trigger does not start another", () => {
  const { burst } = getWeapon("lancer");
  const clicked = hold("lancer");
  click(clicked);
  clicked.run(300);
  assert.equal(clicked.shots.length, burst.count);

  const held = hold("lancer");
  weaponPress(held);
  held.run(2000);
  assert.equal(held.shots.length, burst.count);
});

test("a bolt gun fires once per cycle", () => {
  const range = hold("kestrel");
  weaponPress(range);
  range.run(100);
  assert.equal(range.weapon.getSniperRechamberState(range.now).active, true);
  range.weapon.releaseTrigger();
  range.run(500);
  click(range);
  range.run(400);
  assert.equal(range.shots.length, 1);
});

test("a reload takes its time, fills the magazine and blocks shots", () => {
  const { reloadMs, magazine } = getWeapon("arc");
  const range = hold("arc");
  weaponPress(range);
  range.run(500);
  range.weapon.releaseTrigger();
  const fired = range.shots.length;
  assert.equal(range.ammo(), magazine - fired);

  assert.equal(range.weapon.beginReload(range.now), true);
  range.run(reloadMs / 2);
  click(range);
  range.run(reloadMs / 2 - 50);
  assert.equal(range.dryFires, 1);
  assert.equal(range.ammo(), magazine - fired);
  range.run(100);
  assert.equal(range.ammo(), magazine);
  assert.equal(range.shots.length, fired);
  assert.equal(range.weapon.getCompletedReloadSerial(), 1);
});

test("an empty magazine reloads by itself", () => {
  const { magazine, reloadMs } = getWeapon("hornet");
  const range = hold("hornet");
  weaponPress(range);
  range.run(magazine * 56 + 200);
  range.weapon.releaseTrigger();
  assert.equal(range.shots.length, magazine);
  assert.equal(range.weapon.getReloadState(range.now).kind, "empty");
  range.run(reloadMs);
  assert.equal(range.ammo(), magazine);
});
