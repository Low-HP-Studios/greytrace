import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { WeaponSystem } = await loadModule("/src/game/Weapon.ts");
const { getWeapon, WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { kickAt } = await loadModule("/src/game/weapons/gun-rules.ts");

const DEG = Math.PI / 180;
/** Any direction but a straight one, so that a mix-up of axes shows. */
const camera = new THREE.PerspectiveCamera();
camera.rotation.set(-0.3, 1.1, 0.12, "YXZ");
camera.updateMatrixWorld();

/** Where a shot goes, in degrees [right, up] of the middle of the screen. */
function offset(event) {
  const local = event.direction.clone().transformDirection(camera.matrixWorldInverse.copy(camera.matrixWorld).invert());
  return [Math.atan(local.x / -local.z) / DEG, Math.atan(local.y / -local.z) / DEG];
}

/** Fires `shots` shots as fast as the gun goes. Returns every event, a pellet each. */
function fire(id, shots, { raised = 0, random = Math.random, fps = 60 } = {}) {
  const weapon = new WeaponSystem(random);
  weapon.equipSlotWithWeapon("slotA", id, { infiniteReserveAmmo: true });
  weapon.setAiming(raised);
  const events = [];
  let now = 100_000;
  const single = getWeapon(id).fireMode !== "auto";
  if (!single) weapon.pressTrigger(now);
  while (events.filter((event) => event.kick).length < shots) {
    now += 1000 / fps;
    if (single) {
      weapon.pressTrigger(now);
      weapon.releaseTrigger();
    }
    events.push(...weapon.update(1 / fps, now, camera));
    assert.ok(now < 400_000, id);
  }
  return { weapon, events, now: () => now, wait: (ms) => {
    const end = now + ms;
    while (now < end) {
      now += 1000 / fps;
      events.push(...weapon.update(1 / fps, now, camera));
    }
  } };
}

test("with the sight in place a whole magazine goes exactly where it points", () => {
  for (const id of WEAPON_IDS.filter((id) => !getWeapon(id).pellets)) {
    const { events } = fire(id, getWeapon(id).magazine, { raised: 1, random: () => assert.fail("drew a random number") });
    for (const event of events) {
      const [right, up] = offset(event);
      assert.ok(Math.hypot(right, up) < 1e-6, `${id}: ${right}, ${up}`);
    }
  }
});

test("the kick is the gun's path, the same for every spray, with right to the right", () => {
  for (const id of WEAPON_IDS) {
    const definition = getWeapon(id);
    const shots = definition.fireMode === "auto" ? definition.magazine : 1;
    const kicks = fire(id, shots).events.filter((event) => event.kick).map((event) => event.kick);
    kicks.slice(0, shots).forEach((kick, shot) => {
      const [up, right] = kickAt(definition, shot);
      assert.ok(Math.abs(kick.pitch - up * DEG) < 1e-12, `${id} up, shot ${shot}`);
      assert.ok(Math.abs(kick.yaw + right * DEG) < 1e-12, `${id} right, shot ${shot}`);
      assert.equal(kick.hop, (definition.hopUp ?? 0) * DEG);
      assert.equal(kick.ownReturn, ["wren", "lancer", "viper", "hush", "breach", "arc", "forge", "tally"].includes(id));
    });
  }
});

test("every hip shot lands inside the ring the HUD draws, and they fill it", () => {
  for (const id of WEAPON_IDS.filter((id) => !getWeapon(id).pellets && id !== "grinder")) {
    // The Tally's is as good as the same from the first shot to the last.
    const ring = getWeapon(id).hipSettle?.ring ?? getWeapon(id).hipRing ?? { close: 1.8, middle: 3, far: 7 }[getWeapon(id).family];
    for (const raised of [0, 0.5]) {
      let widest = 0;
      for (let shots = 0; shots < 500; shots += getWeapon(id).magazine) {
        const range = fire(id, getWeapon(id).magazine, { raised });
        const drawn = range.weapon.getCurrentSpreadDegrees(range.now());
        assert.ok(Math.abs(drawn - ring * (1 - raised)) < 1e-9, `${id} draws ${drawn}`);
        for (const event of range.events) widest = Math.max(widest, event.direction.angleTo(camera.getWorldDirection(new THREE.Vector3())) / DEG);
      }
      assert.ok(widest <= (getWeapon(id).hipRing ?? ring) * (1 - raised) + 1e-6, `${id}: ${widest}`);
      assert.ok(widest > ring * (1 - raised) * 0.9, `${id}: ${widest}`);
    }
  }
});

test("the Grinder's ring closes from 4.5 to 1.5 degrees over 15 shots", () => {
  const weapon = (shots) => {
    const range = fire("grinder", shots);
    return range.weapon.getCurrentSpreadDegrees(range.now());
  };
  assert.ok(Math.abs(weapon(5) - 3.5) < 1e-9);
  assert.ok(Math.abs(weapon(15) - 1.5) < 1e-9);
  assert.ok(Math.abs(weapon(40) - 1.5) < 1e-9);
});

test("the Breach's nine pellets always make the same picture, aimed or not", () => {
  const { pellets } = getWeapon("breach");
  for (const raised of [0, 1]) {
    const { events, weapon, now } = fire("breach", 3, { raised });
    assert.equal(events.length, 27);
    events.forEach((event) => {
      const [right, up] = offset(event);
      const [wantRight, wantUp] = pellets[event.pelletIndex];
      assert.ok(Math.hypot(right - wantRight, up - wantUp) < 1e-6, `pellet ${event.pelletIndex}`);
      assert.equal(event.kick !== null, event.pelletIndex === 0);
    });
    const drawn = weapon.getCurrentSpreadDegrees(now());
    assert.ok(Math.abs(drawn - 1.6) < 0.01, `${drawn}`);
  }
});

test("the automatic reload leaves 200 ms to see the last hit; a reload by hand does not wait", () => {
  for (const id of WEAPON_IDS) {
    const byItself = fire(id, getWeapon(id).magazine, { fps: 144 });
    const last = byItself.events.at(-1);
    assert.equal(last.lastRound, true, id);
    assert.equal(byItself.events[0].lastRound, false, id);
    const gone = byItself.now() - last.firedAtMs;
    byItself.wait(185 - gone);
    assert.equal(byItself.weapon.isReloading(byItself.now()), false, id);
    byItself.wait(25);
    assert.equal(byItself.weapon.isReloading(byItself.now()), true, id);
    // The reload works the bolt, so the shot does not.
    assert.equal(byItself.weapon.getBoltElapsedMs(byItself.now()), Infinity, id);

    const byHand = fire(id, getWeapon(id).magazine);
    assert.equal(byHand.weapon.beginReload(byHand.now()), true, id);
  }
});

test("the Breach's reload takes as long as the shells that are missing", () => {
  for (const shells of [1, getWeapon("breach").magazine]) {
    const range = fire("breach", shells);
    range.weapon.beginReload(range.now());
    assert.ok(Math.abs(range.weapon.getReloadState(range.now()).remainingMs - (560 + 340 * shells)) < 1e-6);
  }
});
