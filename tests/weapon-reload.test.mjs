import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

import * as THREE from "three";
const { WeaponSystem } = await loadModule("/src/game/Weapon.ts");
const { getWeapon } = await loadModule("/src/game/weapons/catalog.ts");
const { getPlan } = await loadModule("/src/game/weapons/reloads/index.ts");

const FRAME_MS = 1000 / 60;
const GUNS = ["wren", "hornet", "lancer", "anvil", "viper", "hush", "arc", "forge", "breach", "grinder", "tally", "pike", "kestrel"];

/** `id` up and full, the Wren (or the Forge) in the other slot. */
function hold(id, frameMs = FRAME_MS) {
  const weapon = new WeaponSystem(() => 0.5);
  const camera = new THREE.PerspectiveCamera();
  const range = {
    weapon,
    now: 10_000,
    shots: [],
    dry: 0,
    frame() {
      range.now += frameMs;
      const shots = weapon.update(frameMs / 1000, range.now, camera).filter(({ pelletIndex }) => pelletIndex === 0);
      range.shots.push(...shots);
      range.dry += weapon.getDryFireEvents().length;
    },
    run(ms) {
      for (const end = range.now + ms; range.now < end - 1e-6;) range.frame();
    },
    /** Frames until `done` says so. Returns the time it took. */
    until(done, limitMs = 6000) {
      const from = range.now;
      while (!done()) {
        assert.ok(range.now - from < limitMs, "never happened");
        range.frame();
      }
      return range.now - from;
    },
    ammo: () => weapon.getLoadoutState().slotA.magAmmo,
    reload: () => weapon.getReloadState(range.now),
    ready: () => !weapon.getFireState(range.now).blocked,
    click() {
      weapon.pressTrigger(range.now);
      weapon.releaseTrigger();
    },
    /** Shoots until `left` rounds are in it. */
    shootTo(left) {
      while (range.ammo() > left) {
        const before = range.ammo();
        weapon.pressTrigger(range.now);
        range.until(() => range.ammo() < before);
        weapon.releaseTrigger();
      }
    },
    away() {
      weapon.setActiveSlot("slotB", range.now);
      range.run(1000);
    },
    back() {
      weapon.setActiveSlot("slotA", range.now);
      range.until(() => !weapon.getSwitchState(range.now).active);
    },
  };
  weapon.equipSlotWithWeapon("slotA", id, { infiniteReserveAmmo: true });
  weapon.equipSlotWithWeapon("slotB", id === "wren" ? "forge" : "wren", { infiniteReserveAmmo: true });
  weapon.setActiveSlot("slotA", range.now);
  range.run(1500);
  return range;
}

const wholeMs = (id, rounds) => getWeapon(id).reloadMs + (getWeapon(id).reloadRoundMs ?? 0) * rounds;
const planOf = (id, kind, rounds) => getPlan(id, kind, { ms: wholeMs(id, rounds), rounds, open: false });

test("the rounds count when the magazine is in, and the gun fires at the end", () => {
  for (const id of GUNS.filter((gun) => gun !== "breach")) {
    for (const [kind, left] of [["empty", 0], ["tactical", 1]]) {
      const range = hold(id);
      const { magazine } = getWeapon(id);
      range.shootTo(left);
      if (left > 0) {
        range.until(range.ready);
        range.weapon.beginReload(range.now);
      } else range.until(() => range.reload().active);
      assert.equal(range.reload().kind, kind);
      const startedAt = range.now;
      const whole = wholeMs(id, magazine - left);
      const [seat] = planOf(id, kind, magazine - left).seats;
      assert.ok(seat >= 0.5 && seat <= 0.75, `${id} ${kind}: seated at ${seat}`);
      range.until(() => range.ammo() === magazine);
      assert.ok(Math.abs(range.now - startedAt - seat * whole) <= FRAME_MS + 1e-6, `${id} ${kind}: in after ${range.now - startedAt}`);
      assert.equal(range.ready(), false);
      assert.equal(range.weapon.getFireState(range.now).reason, "reloading");
      range.until(range.ready);
      assert.ok(Math.abs(range.now - startedAt - whole) <= FRAME_MS + 1e-6, `${id} ${kind}: ready after ${range.now - startedAt} of ${whole}`);
    }
  }
});

test("a reload stopped before the magazine is in begins again", () => {
  const range = hold("arc");
  range.shootTo(0);
  range.until(() => range.reload().progress > 0.5);
  range.away();
  assert.equal(range.ammo(), 0);
  range.back();
  range.frame();
  assert.equal(range.reload().kind, "empty");
  assert.ok(range.reload().remainingMs > wholeMs("arc", 26) - 3 * FRAME_MS);
});

test("stopped with rounds left and the magazine in, nothing is left to do", () => {
  const range = hold("arc");
  range.shootTo(10);
  range.until(range.ready);
  range.weapon.beginReload(range.now);
  range.until(() => range.reload().progress > 0.7);
  range.away();
  range.back();
  assert.equal(range.ammo(), getWeapon("arc").magazine);
  assert.equal(range.ready(), true);
});

test("an empty gun stopped with the magazine in only needs its action, and cannot fire before that", () => {
  for (const id of GUNS) {
    const range = hold(id);
    range.shootTo(0);
    range.until(() => range.ammo() > 0);
    const full = range.ammo();
    range.away();
    assert.equal(range.ammo(), full, id);
    range.back();
    range.click();
    const before = range.shots.length;
    if (!range.reload().active) range.frame();
    assert.equal(range.reload().kind, "action", id);
    assert.equal(range.reload().empty, true);
    assert.equal(range.ready(), false);
    const rest = planOf(id, "action", getWeapon(id).magazine).ms;
    const took = range.until(range.ready);
    assert.ok(Math.abs(took - rest) <= 3 * FRAME_MS, `${id}: ${took} of ${rest}`);
    assert.equal(range.shots.length, before, `${id}: no shot before its action`);
    assert.equal(range.ammo(), full, id);
    range.click();
    range.frame();
    assert.equal(range.shots.length, before + 1, id);
  }
});

test("the action stopped again is still left to do, and R starts it too", () => {
  const range = hold("forge");
  range.shootTo(0);
  range.until(() => range.ammo() > 0);
  range.away();
  range.back();
  range.run(100);
  range.away();
  range.back();
  if (!range.reload().active) assert.equal(range.weapon.beginReload(range.now), true);
  assert.equal(range.reload().kind, "action");
  range.until(range.ready);
  assert.equal(range.weapon.beginReload(range.now), false, "full and ready");
});

test("a bolt that was opened stands open for the next reload", () => {
  for (const id of ["kestrel", "pike"]) {
    const range = hold(id);
    range.shootTo(0);
    const { opensAt } = planOf(id, "empty", getWeapon(id).magazine);
    range.until(() => range.reload().progress > opensAt / 2);
    range.away();
    range.back();
    range.frame();
    assert.equal(range.reload().open, false, `${id}: it was not open yet`);
    range.until(() => range.reload().progress > opensAt + 0.05);
    range.away();
    assert.equal(range.weapon.getNeed("slotA").open, true, id);
    range.back();
    range.frame();
    assert.equal(range.reload().kind, "empty");
    assert.equal(range.reload().open, true, id);
    range.until(range.ready);
    range.shootTo(0);
    range.until(() => range.reload().active);
    assert.equal(range.reload().open, false, `${id}: forgotten once it was closed`);
  }
});

test("a Breach whose pump is closed again needs nothing, however many shells are still to come", () => {
  const range = hold("breach");
  range.shootTo(0);
  range.until(() => range.ammo() === 2);
  range.away();
  assert.equal(range.weapon.getNeed("slotA"), null);
  range.back();
  assert.equal(range.reload().active, false);
  assert.equal(range.ready(), true);
});

test("the Breach counts shell by shell", () => {
  for (const left of [0, 2]) {
    const range = hold("breach");
    range.shootTo(left);
    if (left > 0) {
      range.until(range.ready);
      range.weapon.beginReload(range.now);
    } else range.until(() => range.reload().active);
    const startedAt = range.now;
    const rounds = 5 - left;
    const whole = wholeMs("breach", rounds);
    planOf("breach", left ? "tactical" : "empty", rounds).seats.forEach((seat, i) => {
      range.until(() => range.ammo() === left + i + 1);
      assert.ok(Math.abs(range.now - startedAt - seat * whole) <= FRAME_MS + 1e-6, `shell ${i + 1}`);
    });
    range.until(range.ready);
    assert.ok(Math.abs(range.now - startedAt - whole) <= FRAME_MS + 1e-6);
  }
});

test("a click stops the Breach after the shell in the hand", () => {
  for (const left of [0, 1]) {
    for (let at = 40; at < 1700; at += 90) {
      const range = hold("breach");
      range.shootTo(left);
      if (left > 0) {
        range.until(range.ready);
        range.weapon.beginReload(range.now);
      } else range.until(() => range.reload().active);
      const { wholeMs: whole, progress } = range.reload();
      range.run(at);
      const inBefore = range.ammo();
      const wouldTake = range.reload().remainingMs;
      const shots = range.shots.length;
      const dry = range.dry;
      range.click();
      range.frame();
      assert.equal(range.dry, dry, "no dry click");
      const last = range.until(range.ready);
      const note = `${left} left, click after ${at}: ${inBefore} then ${range.ammo()}`;
      assert.ok(range.ammo() - inBefore <= 1, note);
      assert.ok(range.ammo() > left, note);
      assert.ok(last <= wouldTake + FRAME_MS, note);
      // At most a shell and the way back up; from empty the pump too.
      assert.ok(last < (left ? 800 : 1000), `${note}, ready ${last} later`);
      assert.equal(range.shots.length, shots, `${note}: the click that stopped it is no shot`);
      assert.ok(whole > 0 && progress >= 0);
    }
  }
});

test("after the click that stopped the Breach the next one is a click like any other", () => {
  for (let early = 20; early <= 260; early += 20) {
    const range = hold("breach", 5);
    range.shootTo(0);
    range.until(() => range.reload().active);
    range.run(300);
    range.click();
    range.until(() => range.reload().remainingMs <= early);
    const shots = range.shots.length;
    const dry = range.dry;
    range.weapon.pressTrigger(range.now);
    range.run(50);
    range.weapon.releaseTrigger();
    range.until(range.ready);
    range.run(50);
    const soon = early < 150;
    assert.equal(range.shots.length - shots, soon ? 1 : 0, `a shot, clicked ${early} ms early`);
    assert.equal(range.dry - dry, soon ? 0 : 1, `a dry click, clicked ${early} ms early`);
  }
});

test("a trigger held through a stopped reload fires when the Breach is ready", () => {
  const range = hold("breach");
  range.shootTo(0);
  range.until(() => range.reload().active);
  range.run(500);
  const shots = range.shots.length;
  range.weapon.pressTrigger(range.now);
  range.until(() => range.shots.length > shots, 1500);
  assert.ok(range.ammo() < 4);
});

test("a stopped reload leaves its plan where it looks the same", () => {
  const range = hold("breach");
  range.shootTo(0);
  range.until(() => range.reload().active);
  range.run(300);
  range.click();
  let last = range.reload().progress;
  const { skip } = range.reload();
  assert.ok(skip.from < skip.to);
  while (range.reload().active) {
    range.frame();
    if (!range.reload().active) break;
    const { progress } = range.reload();
    assert.ok(progress <= skip.from + 1e-9 || progress >= skip.to - 1e-9, `in the part that is left out: ${progress}`);
    assert.ok(progress >= last);
    last = progress;
  }
  assert.ok(last > 0.97);
});

test("a long frame loses no round and no time", () => {
  for (const [id, magazine] of [["breach", 5], ["wren", 12]]) {
    const range = hold(id, 1000);
    range.shootTo(0);
    range.until(() => range.ammo() === magazine, 20_000);
    range.until(range.ready, 20_000);
    range.click();
    range.frame();
    assert.equal(range.ammo(), magazine - 1);
  }
});

test("an automatic gun goes on by itself after a whole reload, also with a click just before its end", () => {
  const range = hold("viper");
  range.weapon.pressTrigger(range.now);
  range.until(() => range.ammo() === 0);
  range.until(() => range.reload().active);
  const shots = range.shots.length;
  range.until(range.ready);
  range.run(50);
  assert.ok(range.shots.length > shots);

  const semi = hold("forge");
  semi.shootTo(0);
  semi.until(() => semi.reload().active);
  semi.until(() => semi.reload().remainingMs < 100);
  const before = semi.shots.length;
  semi.click();
  semi.until(semi.ready);
  semi.run(2 * FRAME_MS);
  assert.equal(semi.shots.length, before + 1);
});

test("a new gun in the slot needs nothing", () => {
  const range = hold("forge");
  range.shootTo(0);
  range.until(() => range.ammo() > 0);
  range.away();
  assert.equal(range.weapon.getNeed("slotA").kind, "action");
  range.weapon.takeInHand("slotA", "arc", range.now, { infiniteReserveAmmo: true });
  range.run(1500);
  assert.equal(range.weapon.getNeed("slotA"), null);
  assert.equal(range.ready(), true);
});
