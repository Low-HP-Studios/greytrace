import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { WeaponSystem } = await loadModule("/src/game/Weapon.ts");
const { getLoadoutHud, publishLoadoutHud, subscribeLoadoutHud } = await loadModule(
  "/src/game/hud/loadout-hud-store.ts",
);

const camera = new THREE.PerspectiveCamera();
camera.updateMatrixWorld();
const FRAME_MS = 1000 / 60;
let now = 100_000;
let writes = 0;
subscribeLoadoutHud(() => { writes += 1; });

/** Primary in hand, sidearm holstered, published once per frame as the game does. */
function carry(primary = "arc", sidearm = "wren") {
  const weapon = new WeaponSystem();
  weapon.equipSlotWithWeapon("slotA", primary, { infiniteReserveAmmo: true });
  weapon.equipSlotWithWeapon("slotB", sidearm, { infiniteReserveAmmo: true });
  const range = {
    weapon,
    stance: "stand",
    frame() {
      now += FRAME_MS;
      const switching = weapon.getSwitchState(now);
      weapon.update(FRAME_MS / 1000, now, camera);
      publishLoadoutHud(
        weapon.getLoadoutState(), switching, weapon.getReloadState(now), range.stance, now,
      );
      return getLoadoutHud();
    },
    run(ms) {
      for (let left = ms; left > 0; left -= FRAME_MS) range.frame();
    },
  };
  range.run(500);
  return range;
}

test("the wanted gun is marked in the first frame, and the wait ends when it can fire", () => {
  const { weapon, frame } = carry("kestrel");
  for (const [take, wanted] of [
    [() => weapon.setActiveSlot("slotB", now), "slotB"],
    [() => weapon.setActiveSlot("slotA", now), "slotA"],
    [() => weapon.unarm(now), null],
    [() => weapon.setActiveSlot("slotB", now), "slotB"],
    [() => weapon.unarm(now), null],
    [() => weapon.setActiveSlot("slotA", now), "slotA"],
  ]) {
    take();
    let hud = frame();
    assert.equal(hud.wanted, wanted);
    const { wait } = hud;
    assert.equal(wait === null, wanted === null);
    for (let i = 0; i < 60; i += 1) {
      hud = frame();
      assert.equal(hud.wanted, wanted);
      if (wanted === null) continue;
      assert.equal(hud.wait === null, !weapon.getFireState(now).blocked);
      // One line from start to end, never a new one half way.
      if (hud.wait) assert.equal(hud.wait, wait);
    }
    if (wait) assert.equal(hud.wait, null);
  }
});

test("fast presses mark the last one, each with its own wait", () => {
  const { weapon, frame } = carry();
  weapon.setActiveSlot("slotB", now);
  frame();
  frame();
  const { wait } = frame();
  weapon.setActiveSlot("slotA", now);
  const back = frame();
  assert.equal(back.wanted, "slotA");
  assert.notEqual(back.wait, wait);
  // Only on its way down: back as fast as it left.
  assert.ok(back.wait.durationMs < 3 * FRAME_MS, `${back.wait.durationMs} ms`);
});

test("a reload is a wait, a cut one is over, and the rounds count when they are in", () => {
  const { weapon, frame, run } = carry();
  weapon.pressTrigger(now);
  weapon.releaseTrigger();
  run(300);
  assert.equal(getLoadoutHud().slotA.rounds, 29);
  weapon.beginReload(now);
  assert.ok(frame().wait.durationMs > 2000);
  assert.equal(getLoadoutHud().slotA.rounds, 29);
  run(2400);
  assert.equal(getLoadoutHud().wait, null);
  assert.equal(getLoadoutHud().slotA.rounds, 30);
});

test("a bolt cycle is not a wait: it has its own ring", () => {
  const { weapon, frame } = carry("pike");
  weapon.pressTrigger(now);
  weapon.releaseTrigger();
  const hud = frame();
  assert.equal(hud.slotA.rounds, 4);
  assert.ok(weapon.getSniperRechamberState(now).active);
  assert.equal(hud.wait, null);
});

test("nothing is written while nothing changes", () => {
  const range = carry();
  writes = 0;
  range.run(1000);
  assert.equal(writes, 0);
  range.stance = "crouch";
  range.run(1000);
  assert.equal(writes, 1);
  // Through a whole switch: its start and its end.
  range.weapon.setActiveSlot("slotB", now);
  range.run(1000);
  assert.equal(writes, 3);
});

test("a pick in the slot in the hand shows at once and waits for its own draw, undo too", () => {
  const { weapon, frame } = carry("arc", "wren");
  for (const gun of ["tally", "arc"]) {
    weapon.takeInHand("slotA", gun, now);
    let hud = frame();
    assert.equal(hud.wanted, "slotA");
    assert.equal(hud.slotA.gun, gun);
    assert.ok(hud.wait);
    const { wait } = hud;
    while (!weapon.isEquipped()) {
      assert.equal(hud.wait, wait);
      hud = frame();
    }
    assert.equal(frame().wait, null);
  }
});

test("a gun that waits for its model shows an empty line, written once", () => {
  const { weapon, frame } = carry("arc", "wren");
  weapon.takeInHand("slotA", "kestrel", now);
  const held = () => {
    weapon.waitForModel("slotA", null, now + FRAME_MS);
    return frame();
  };
  held();
  assert.equal(held().wait.startedAt, null);
  writes = 0;
  for (let i = 0; i < 100; i += 1) held();
  assert.equal(writes, 0);
  // The model is there: the line runs from here on.
  const { wait } = frame();
  assert.equal(wait.startedAt, now);
  while (!weapon.isEquipped()) {
    assert.equal(getLoadoutHud().wait, wait);
    frame();
  }
  assert.equal(frame().wait, null);
  assert.equal(writes, 2);
});
