import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { getSwitchMs, WeaponSystem } = await loadModule("/src/game/Weapon.ts");
const { holdGameTime } = await loadModule("/src/game/game-clock.ts");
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
    const { fireIntervalMs, magazine } = getWeapon(id);
    for (const fps of [20, 30, 60, 144]) {
      const range = hold(id, fps);
      weaponPress(range);
      range.run(1000);
      const expected = Math.min(magazine, 1 + Math.floor(1000 / fireIntervalMs));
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
  for (const id of ["lancer", "arc"]) {
    const { burst } = getWeapon(id);
    const range = hold(id, 20);
    click(range);
    range.run(400);
    const gaps = range.shots.slice(1).map((shot, i) => shot.firedAtMs - range.shots[i].firedAtMs);
    assert.deepEqual(gaps, new Array(burst.count - 1).fill(burst.intervalMs), id);
  }
});

test("a click that is over before the next frame still fires once", () => {
  for (const id of ["wren", "forge", "kestrel", "breach"]) {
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
  assert.equal(range.ammo(), magazine - fired);
  range.run(reloadMs / 2 - 50);
  assert.equal(range.dryFires, 1);
  // The rounds are in, but the gun is not up again (tests/weapon-reload.test.mjs).
  assert.equal(range.ammo(), magazine);
  assert.equal(range.weapon.getFireState(range.now).reason, "reloading");
  range.run(100);
  assert.equal(range.weapon.getFireState(range.now).blocked, false);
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

/** The Forge (or another gun) and the Wren, with the Forge up. */
function holdTwo(primary = "forge", fps = 60) {
  const range = hold(primary, fps);
  const { weapon } = range;
  weapon.equipSlotWithWeapon("slotB", "wren", { infiniteReserveAmmo: true });
  const press = {
    1: () => weapon.setActiveSlot("slotA", range.now),
    2: () => weapon.setActiveSlot("slotB", range.now),
    3: () => weapon.unarm(range.now),
  };
  const slots = { 1: "slotA", 2: "slotB", 3: null };
  return {
    ...range,
    get now() { return range.now; },
    run: range.run,
    press: (key) => press[key](),
    state: () => weapon.getSwitchState(range.now),
    /** Everything that tells which gun is up agrees on `key`. */
    settledOn(key, note = "") {
      const state = weapon.getSwitchState(range.now);
      const loadout = weapon.getLoadoutState();
      assert.equal(state.active, false, `${note}: still switching`);
      assert.equal(state.shownSlot, slots[key], `${note}: held gun`);
      assert.equal(weapon.getRaisedSlot(), slots[key], `${note}: raised gun`);
      assert.equal(loadout.weaponRaised, slots[key] !== null, `${note}: HUD shows a gun`);
      if (slots[key]) assert.equal(loadout.activeSlot, slots[key], `${note}: HUD's gun`);
      assert.equal(weapon.getFireState(range.now).reason, slots[key] ? "none" : "noWeapon", `${note}: fire block`);
    },
  };
}

const LONGEST_SWITCH_MS = 900;

test("the last gun key wins, whatever the time between the presses", () => {
  for (const first of [1, 2, 3]) {
    for (const second of [1, 2, 3]) {
      for (const third of [1, 2, 3]) {
        for (let gapMs = 0; gapMs <= 700; gapMs += 50) {
          const range = holdTwo();
          range.press(first);
          range.run(gapMs);
          range.press(second);
          range.run(gapMs);
          range.press(third);
          range.run(LONGEST_SWITCH_MS);
          range.settledOn(third, `${first} ${second} ${third}, ${gapMs} ms apart`);
        }
      }
    }
  }
});

test("the gun in the hands never jumps, and is only swapped when it is down", () => {
  const FPS = 240;
  const fastest = 1000 / FPS / 180;
  for (const keys of [[2, 1], [2, 3], [3, 1], [3, 2], [2, 1, 2], [3, 1, 3], [2, 3, 1], [2, 1, 3, 2]]) {
    for (let gapMs = 25; gapMs <= 600; gapMs += 25) {
      const range = holdTwo("forge", FPS);
      let last = range.state();
      const watch = (ms) => {
        for (let t = 0; t < ms; t += 1000 / FPS) {
          range.run(1000 / FPS);
          const state = range.state();
          const note = `${keys} every ${gapMs} ms, at ${t.toFixed(0)}`;
          if (state.shownSlot === last.shownSlot && state.shownSlot !== null) {
            assert.ok(Math.abs(state.lowered - last.lowered) <= fastest + 1e-6, `${note}: ${last.lowered} to ${state.lowered}`);
          } else if (state.shownSlot !== last.shownSlot) {
            if (last.shownSlot) assert.ok(last.lowered >= 1 - fastest - 1e-6, `${note}: gone at ${last.lowered}`);
            if (state.shownSlot) assert.ok(state.lowered >= 1 - fastest - 1e-6, `${note}: there at ${state.lowered}`);
          }
          last = state;
        }
      };
      for (const key of keys) {
        range.press(key);
        const { shownSlot, lowered } = range.state();
        if (last.shownSlot) {
          assert.equal(shownSlot, last.shownSlot);
          assert.ok(Math.abs(lowered - last.lowered) < 1e-6, `${keys}: a key moves nothing by itself`);
        }
        watch(gapMs);
      }
      watch(LONGEST_SWITCH_MS);
    }
  }
});

test("a gun that was only on its way down is back as fast as it left", () => {
  for (const away of [2, 3]) {
    const range = holdTwo();
    range.press(away);
    range.run(100);
    range.press(1);
    assert.ok(Math.abs(range.state().remainingMs - 100) < 1e-6, `${range.state().remainingMs} ms`);
    range.run(117);
    range.settledOn(1);
  }
});

test("a whole switch takes the time to put one gun away and draw the other", () => {
  const range = holdTwo();
  range.press(2);
  assert.equal(range.state().remainingMs, getSwitchMs("forge", "wren"));
  range.run(LONGEST_SWITCH_MS);
  range.press(3);
  assert.equal(range.state().remainingMs, getSwitchMs("wren", null));
  range.run(LONGEST_SWITCH_MS);
  range.press(1);
  assert.equal(range.state().remainingMs, getSwitchMs(null, "forge"));
});

test("what a switch takes: the hand goes to the gun's place on the body and back", () => {
  const times = {
    "forge wren": ["forge", "wren", 470], "wren forge": ["wren", "forge", 660], "hands forge": [null, "forge", 540],
    "forge hands": ["forge", null, 240], "hands wren": [null, "wren", 290], "wren hands": ["wren", null, 180],
  };
  for (const [name, [from, to, ms]] of Object.entries(times)) assert.equal(getSwitchMs(from, to), ms, name);
});

test("the key of the gun already in hand changes nothing, also in a reload", () => {
  const range = holdTwo();
  assert.equal(range.press(1), false);
  click(range);
  range.run(100);
  range.weapon.beginReload(range.now);
  range.run(300);
  assert.equal(range.press(1), false);
  assert.equal(range.weapon.isReloading(range.now), true);
});

test("a switch cuts a reload, and none starts before it is over", () => {
  const range = holdTwo();
  const { magazine } = getWeapon("forge");
  click(range);
  range.run(100);
  range.weapon.beginReload(range.now);
  range.run(1000);
  range.press(2);
  assert.equal(range.weapon.isReloading(range.now), false);
  assert.equal(range.weapon.beginReload(range.now), false);
  range.run(100);
  range.press(1);
  range.run(200);
  range.settledOn(1);
  assert.equal(range.ammo(), magazine - 1);
});

test("a bolt cycle cut by a switch goes on when the gun is back", () => {
  const { fireIntervalMs } = getWeapon("kestrel");
  for (const gapMs of [100, 1500]) {
    const range = holdTwo("kestrel");
    const { weapon } = range;
    click(range);
    range.run(500);
    const done = weapon.getBoltElapsedMs(range.now);
    range.press(2);
    assert.equal(weapon.getSniperRechamberState(range.now).active, false);
    range.run(50);
    assert.equal(weapon.getBoltElapsedMs(range.now), done, "the bolt stands still on the way down");
    range.run(gapMs);
    range.press(1);
    range.run(Math.ceil(range.state().remainingMs / (1000 / 60)) * (1000 / 60));
    assert.equal(weapon.getFireState(range.now).reason, "sniperRechamber");
    const left = weapon.getSniperRechamberState(range.now).remainingMs;
    assert.ok(Math.abs(left - (fireIntervalMs - done)) < 17, `${left} ms left of ${fireIntervalMs - done}`);
    range.run(left + 20);
    range.settledOn(1);
    click(range);
    range.run(50);
    assert.equal(range.shots.length, 2);
  }
});

test("after the last shot a cut bolt cycle is not picked up again: the reload works the bolt", () => {
  for (const id of ["pike", "kestrel"]) {
    const range = hold(id);
    const { weapon } = range;
    weapon.equipSlotWithWeapon("slotB", "wren", { infiniteReserveAmmo: true });
    while (range.ammo() > 0) {
      click(range);
      range.run(20);
    }
    range.run(100);
    weapon.setActiveSlot("slotB", range.now);
    range.run(50);
    weapon.setActiveSlot("slotA", range.now);
    range.run(50);
    assert.equal(weapon.getBoltElapsedMs(range.now), Infinity, id);
    range.run(50);
    assert.ok(weapon.isReloading(range.now), id);
    assert.equal(weapon.getSniperRechamberState(range.now).active, false, id);
  }
});

test("a gun just drawn is not held up by the other gun's last shot", () => {
  const range = holdTwo("kestrel");
  click(range);
  range.run(50);
  range.press(2);
  range.run(getSwitchMs("kestrel", "wren") + 20);
  range.settledOn(2);
  click(range);
  range.run(20);
  assert.equal(range.shots.length, 2);
});

test("a quick switch and back neither fires nor forgets the spray", () => {
  const range = holdTwo();
  weaponPress(range);
  range.run(1000);
  const fired = range.shots.length;
  range.press(2);
  range.run(50);
  range.press(1);
  range.run(40);
  assert.equal(range.shots.length, fired);
  range.run(100);
  assert.ok(range.shots.length > fired, "the held trigger goes on");
  assert.ok(range.shots[fired].shotIndex > 5, `spray at ${range.shots[fired].shotIndex}`);
});

test("picking another gun in the middle of a switch ends it on the wanted one", () => {
  const range = holdTwo();
  range.press(2);
  range.run(50);
  range.weapon.equipSlotWithWeapon("slotA", "arc", { infiniteReserveAmmo: true });
  range.settledOn(2);
});

test("the hands count as armed until the gun is away, and again once one is drawn", () => {
  const range = holdTwo();
  const armed = () => {
    range.state();
    // It asks the game's own clock, which in a long run of all tests is past this one.
    holdGameTime(range.now);
    try { return range.weapon.isArmed(); } finally { holdGameTime(null); }
  };
  range.press(3);
  range.run(100);
  assert.equal(armed(), true);
  range.press(1);
  range.run(50);
  assert.equal(armed(), true);
  range.press(3);
  range.run(LONGEST_SWITCH_MS);
  assert.equal(armed(), false);
  range.press(2);
  range.run(100);
  assert.equal(armed(), false);
  range.run(LONGEST_SWITCH_MS);
  assert.equal(armed(), true);
});
