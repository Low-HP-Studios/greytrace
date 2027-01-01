import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

// The owner's numbers. If a test here fails, the game is wrong, not the test: only he changes them.
const require = createRequire(import.meta.url);
const settled = require("./settled/guns.cjs");
// What he saved, the newest last.
const ownerChanges = ["owner-changes", "owner-changes-2", "owner-changes-3", "owner-changes-4"].map((name) => require(`./settled/${name}.json`).changed);
const rules = await loadModule("/src/game/weapons/gun-rules.ts");
const { getBulletSpeed, WEAPON_CATALOG } = await loadModule("/src/game/weapons/catalog.ts");
const { ownShape, shapedPath } = await loadModule("/src/game/tuning/recoil-shapes.ts");
const { GUN_FAMILIES, GUN_RULES } = rules;
const IDS = Object.keys(GUN_RULES);

const near = (actual, expected, note) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${note}: ${actual}, settled ${expected}`);

test("what he saved is the game's, exactly", () => {
  assert.deepEqual(ownerChanges.map((changes) => changes.length), [64, 64, 57, 17]);
  const saved = {};
  for (const { key, rules: wanted } of ownerChanges.flat()) {
    const [first, second] = key.split(".");
    const id = first === "aimShare" || first === "bulletSpeed" ? second : first;
    saved[id] = { ...saved[id], ...wanted };
  }
  // The ring is gone, and with it what it closed to.
  delete saved.tally.hipSettle;
  for (const [id, wanted] of Object.entries(saved)) {
    const gun = GUN_RULES[id] ?? GUN_FAMILIES[id];
    // What a gun does not name because it is so by itself.
    const meant = { ...gun, damageFar: gun.damageFar ?? gun.damage, returnWaitMs: gun.returnWaitMs ?? (gun.burst ? 40 : undefined), ownReturn: gun.ownReturn ?? false };
    for (const [entry, value] of Object.entries(wanted)) assert.deepEqual(meant[entry], value, `${id}: ${entry}`);
  }
});

test("a gun's path is the one its recoil sliders stand for", () => {
  for (const id of IDS) assert.deepEqual(shapedPath(id, ownShape(id)), GUN_RULES[id].recoil, id);
});

test("the families are the settled ones", () => {
  assert.deepEqual(Object.keys(GUN_FAMILIES), Object.keys(settled.FAMILY));
  for (const [name, family] of Object.entries(GUN_FAMILIES)) {
    const { speed, fall, hip, aimWalk } = settled.FAMILY[name];
    assert.deepEqual(family, { bulletSpeed: speed, farFrom: fall ?? Infinity, hipRing: hip, aimShare: aimWalk }, name);
  }
  assert.equal(rules.HEAD_FACTOR, settled.HEAD);
});

test("every number of every gun is the settled one", () => {
  assert.deepEqual([...IDS].sort(), [...settled.IDS].sort());
  for (const id of IDS) {
    const gun = GUN_RULES[id];
    const want = settled.GUNS[id];
    assert.deepEqual(
      {
        family: gun.family,
        mode: gun.fireMode,
        gap: gun.fireIntervalMs,
        burst: gun.burst?.count,
        burstGap: gun.burst?.intervalMs,
        magazine: gun.magazine,
        reload: rules.reloadDurationMs(gun, gun.magazine),
        draw: gun.equipMs,
        raise: gun.raiseMs,
        lower: gun.lowerMs,
        damage: gun.damage,
        far: gun.damageFar ?? gun.damage,
        fall: rules.farDistance(gun),
        head: gun.headFactor ?? rules.HEAD_FACTOR,
        ease: gun.kickEaseMs,
        back: gun.returnMs,
        ownReturn: Boolean(gun.ownReturn),
        hopUp: gun.hopUp,
        speed: getBulletSpeed(id),
        pellets: gun.pellets,
        slot: WEAPON_CATALOG[id].slot,
        zoom: WEAPON_CATALOG[id].adsZoom.at(-1),
      },
      {
        family: want.fam,
        mode: want.mode,
        gap: want.gap,
        burst: want.burst,
        burstGap: want.burstGap,
        magazine: want.mag,
        reload: want.reload,
        draw: want.equip,
        raise: want.raise,
        lower: want.lower,
        damage: want.dmg,
        far: want.far,
        fall: want.fall ?? Infinity,
        head: want.head ?? settled.HEAD,
        ease: want.ease,
        back: want.back,
        ownReturn: Boolean(want.ownReturn),
        hopUp: want.hopUp,
        // Its own, or its family's.
        speed: want.speed,
        pellets: want.pellets,
        slot: want.slot,
        zoom: want.zoom,
      },
      id,
    );
    assert.equal(rules.returnDelayMs(gun), settled.settle(want), `${id}: start of the return`);
  }
});

test("path, hip ring and damage are the settled ones for every shot and distance", () => {
  for (const id of IDS) {
    const gun = GUN_RULES[id];
    const want = settled.GUNS[id];
    for (let shot = 0; shot <= gun.magazine; shot += 1) {
      for (const [name, mine, theirs] of [["aim", rules.recoilAt, settled.at], ["kick", rules.kickAt, settled.kick]]) {
        const [up, right] = mine(gun, shot);
        const [wantUp, wantRight] = theirs(want, shot);
        near(up, wantUp, `${id}, ${name} up at shot ${shot}`);
        near(right, wantRight, `${id}, ${name} right at shot ${shot}`);
      }
      const ring = want.hipEnd ? Math.max(want.hipEnd, want.hip - (want.hip - want.hipEnd) * shot / want.hipShots) : want.hip;
      near(rules.hipRingAt(gun, shot), ring, `${id}, hip ring at shot ${shot}`);
    }
    for (const distance of [0.5, 5, 10, 10.1, 15, 15.1, 22, 30, 30.1, 40, 40.1, 70]) {
      for (const zone of ["head", "body"]) {
        assert.equal(rules.damageAt(gun, zone, distance), settled.dmg(want, distance, zone), `${id}, ${zone} at ${distance} m`);
      }
      assert.equal(rules.damageAt(gun, "leg", distance), rules.damageAt(gun, "body", distance), `${id}, leg`);
    }
  }
});

test("a gun's job fits on its card", () => {
  for (const id of IDS) {
    const { job, bestRange: [from, to] } = GUN_RULES[id];
    assert.ok(job.length <= 40, `${id}: ${job.length} letters`);
    assert.ok(from < to, id);
  }
});
