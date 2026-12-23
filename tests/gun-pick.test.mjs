import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { WeaponSystem } = await loadModule("/src/game/Weapon.ts");
const { getWeapon, WEAPON_IDS, PRIMARY_WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");

const OPTIONS = { infiniteReserveAmmo: true };
const FRAME_MS = 1000 / 60;
const camera = new THREE.PerspectiveCamera();
camera.updateMatrixWorld();

const slotOf = (id) => PRIMARY_WEAPON_IDS.includes(id) ? "slotA" : "slotB";

/** The Arc and the Wren, with the Arc up. */
function carry() {
  const weapon = new WeaponSystem();
  weapon.equipSlotWithWeapon("slotA", "arc", OPTIONS);
  weapon.equipSlotWithWeapon("slotB", "wren", OPTIONS);
  const range = {
    weapon,
    now: 100_000,
    shots: [],
    run(ms) {
      for (const end = range.now + ms; range.now < end;) {
        range.now += FRAME_MS;
        range.shots.push(...weapon.update(FRAME_MS / 1000, range.now, camera));
      }
    },
    pick: (id) => weapon.takeInHand(slotOf(id), id, range.now, OPTIONS),
    state: () => weapon.getSwitchState(range.now),
    /** Runs until the gun is up; returns how long that took. */
    untilUp() {
      const start = range.now;
      while (range.state().active) {
        range.run(FRAME_MS);
        assert.ok(range.now - start < 2000, "never up");
      }
      return range.now - start;
    },
    holds(id) {
      const { active, shownSlot } = range.state();
      const loadout = weapon.getLoadoutState();
      assert.equal(active, false, `${id}: still switching`);
      assert.equal(shownSlot, slotOf(id), `${id}: slot in hand`);
      assert.equal(loadout[slotOf(id)].weaponId, id);
      assert.equal(loadout.activeSlot, slotOf(id));
      assert.equal(weapon.getFireState(range.now).reason, "none", `${id}: can fire`);
    },
  };
  return range;
}

test("a pick for the slot in hand is drawn over the gun's own time and cannot fire before", () => {
  for (const id of WEAPON_IDS) {
    const range = carry();
    if (slotOf(id) === "slotB") {
      range.weapon.setActiveSlot("slotB", range.now);
      range.untilUp();
    }
    if (id === "arc" || id === "wren") {
      assert.equal(range.pick(id), false, `${id} is already in the hands`);
      continue;
    }
    assert.equal(range.pick(id), true);
    const { shownSlot, lowered } = range.state();
    assert.equal(shownSlot, slotOf(id));
    assert.equal(lowered, 1, "starts from the holster");
    range.weapon.pressTrigger(range.now);
    range.run(getWeapon(id).equipMs - 2 * FRAME_MS);
    assert.equal(range.shots.length, 0, `${id} fired while it came up`);
    assert.ok(range.state().active);
    range.weapon.cancelTrigger();
    range.untilUp();
    range.holds(id);
  }
});

test("a pick for the other slot puts the gun in the hands away first", () => {
  const range = carry();
  range.pick("hornet");
  assert.equal(range.state().shownSlot, "slotA");
  const took = range.untilUp();
  assert.ok(Math.abs(took - (200 + getWeapon("hornet").equipMs)) < 2 * FRAME_MS, `${took} ms`);
  range.holds("hornet");
  // Taking up the Arc again: it kept its rounds and is not a new gun.
  range.weapon.setActiveSlot("slotA", range.now);
  range.untilUp();
  range.holds("arc");
});

test("a pick at any moment of a switch ends with the picked gun up", () => {
  for (const [key, id] of [["slotB", "viper"], ["slotB", "anvil"], [null, "grinder"], [null, "lancer"]]) {
    for (let at = 0; at <= 700; at += 20) {
      const range = carry();
      if (key) range.weapon.setActiveSlot(key, range.now);
      else range.weapon.unarm(range.now);
      range.run(at);
      range.pick(id);
      const took = range.untilUp();
      assert.ok(took <= 200 + getWeapon(id).equipMs + 2 * FRAME_MS, `${id} at ${at} ms: ${took} ms`);
      range.holds(id);
    }
  }
});

test("of several quick picks the last one is in the hands", () => {
  const range = carry();
  for (const id of ["viper", "hornet", "kestrel", "forge", "anvil", "lancer", "arc"]) {
    range.pick(id);
    range.run(60);
  }
  range.untilUp();
  range.holds("arc");
  assert.equal(range.weapon.getLoadoutState().slotB.weaponId, "lancer");
});

test("a pick cuts a reload and a bolt cycle", () => {
  const range = carry();
  range.pick("pike");
  range.untilUp();
  range.weapon.pressTrigger(range.now);
  range.weapon.releaseTrigger();
  range.run(50);
  assert.equal(range.shots.length, 1);
  assert.ok(range.weapon.getSniperRechamberState(range.now).active);
  range.pick("arc");
  assert.equal(range.weapon.getSniperRechamberState(range.now).active, false);
  range.untilUp();
  range.holds("arc");
  range.weapon.pressTrigger(range.now);
  range.run(200);
  range.weapon.releaseTrigger();
  range.weapon.beginReload(range.now);
  range.pick("forge");
  assert.equal(range.weapon.getReloadState(range.now).active, false);
  range.untilUp();
  range.holds("forge");
  assert.equal(range.weapon.getLoadoutState().slotA.magAmmo, getWeapon("forge").magazine);
});

test("a gun stays down until its model is there", () => {
  const range = carry();
  range.pick("tally");
  range.weapon.pressTrigger(range.now);
  for (let frame = 0; frame < 120; frame += 1) {
    range.weapon.waitForModel("slotA", null, range.now);
    range.run(FRAME_MS);
    assert.ok(range.state().lowered > 0.9);
  }
  assert.equal(range.shots.length, 0);
  range.weapon.cancelTrigger();
  range.weapon.waitForModel("slotA", "tally", range.now);
  const took = range.untilUp();
  assert.ok(Math.abs(took - getWeapon("tally").equipMs) <= 2 * FRAME_MS, `${took} ms`);
  range.holds("tally");
});

test("the missing model of the other gun does not hold up a switch", () => {
  const range = carry();
  range.pick("hornet");
  range.weapon.setActiveSlot("slotA", range.now);
  for (let frame = 0; frame < 30; frame += 1) {
    range.weapon.waitForModel("slotA", "arc", range.now);
    range.weapon.waitForModel("slotB", null, range.now);
    range.run(FRAME_MS);
  }
  range.holds("arc");
});
