import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { getWeapon, resolveWeaponDamage, WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { kickAt } = await loadModule("/src/game/weapons/gun-rules.ts");
const { WEAPON_FINISHES } = await loadModule("/src/game/weapons/finishes/catalog.ts");
const { getKick, getHitsToKill, getTestDistance } = await loadModule("/src/game/hud/rack/gun-facts.ts");
const { getPictureLayers, getRackPictureUrls } = await loadModule("/src/game/hud/rack/gun-pictures.ts");
const { GUN_BY_KEY, getSlotKeys, RACK_BAYS } = await loadModule("/src/game/hud/rack/rack-places.ts");
const { WalkingGuard } = await loadModule("/src/game/hud/rack/walking-guard.ts");
const { PickHistory } = await loadModule("/src/game/hud/rack/pick-history.ts");

test("every gun has one place, one key and the bay of its slot", () => {
  const places = RACK_BAYS.flatMap((bay) => bay.places.map((place) => ({ ...place, slot: bay.id })));
  assert.deepEqual(places.map(({ gun }) => gun).sort(), [...WEAPON_IDS].sort());
  assert.equal(new Set(places.map(({ code }) => code)).size, places.length);
  for (const { gun, slot } of places) assert.equal(getWeapon(gun).slot, slot, gun);
  assert.equal(GUN_BY_KEY.get("KeyD"), "kestrel");
});

test("the shown hits are the fewest that take all health at the shown distance", () => {
  for (const id of WEAPON_IDS) {
    const distance = getTestDistance(id);
    const [from, to] = getWeapon(id).bestRange;
    assert.ok(distance >= from && distance <= to);
    for (const [zone, hits] of Object.entries(getHitsToKill(id, distance))) {
      if (hits === null) continue;
      const damage = resolveWeaponDamage(id, zone, distance) * (getWeapon(id).pellets?.length ?? 1);
      assert.ok(hits * damage >= 100 && (hits - 1) * damage < 100, `${id} ${zone}: ${hits}`);
    }
  }
});

test("a shotgun promises no kill where its pellets no longer all land", () => {
  // Counted on a dummy's chest: one shot kills at 3 m, two at 8 m, about 20 at 25 m, more beyond.
  const others = WEAPON_IDS.filter((id) => id !== "breach" && getWeapon(id).slot === "primary");
  for (const id of others) {
    const distance = getTestDistance(id);
    assert.ok(distance >= 8, `${id}: count the Breach on a dummy at ${distance} m`);
    assert.deepEqual(getHitsToKill("breach", distance), { body: null, head: null }, `beside ${id}`);
  }
  assert.deepEqual(getHitsToKill("breach", 3), { body: 1, head: null });
  // Beside itself every gun has a number.
  for (const id of WEAPON_IDS) assert.ok(getHitsToKill(id, getTestDistance(id)).body, id);
});

test("the drawn kick is the path of the gun's own rules", () => {
  for (const id of WEAPON_IDS) {
    const { path } = getKick(id);
    const { fireMode, burst, magazine } = getWeapon(id);
    assert.equal(path.length - 1, fireMode === "auto" ? Math.min(20, magazine) : burst ? burst.count : 1);
    let up = 0;
    let right = 0;
    for (let shot = 0; shot + 1 < path.length; shot += 1) {
      const kick = kickAt(getWeapon(id), shot);
      up += kick[0];
      right += kick[1];
      assert.ok(Math.abs(path[shot + 1][0] - right) < 1e-9 && Math.abs(path[shot + 1][1] - up) < 1e-9);
    }
  }
});

test("the kick has one word a gun, and only the Forge jumps", () => {
  const words = (word) => WEAPON_IDS.filter((id) => getKick(id).word === word).sort();
  assert.deepEqual(words("light"), ["hush", "lancer", "tally", "wren"]);
  assert.deepEqual(words("medium"), ["arc", "grinder", "kestrel", "pike"]);
  assert.deepEqual(words("strong"), ["anvil", "breach", "forge", "hornet", "viper"]);
  assert.deepEqual(WEAPON_IDS.filter((id) => getKick(id).jumps), ["forge"]);
});

test("every picture the rack can ask for is a file", () => {
  const urls = new Set(getRackPictureUrls());
  for (const id of WEAPON_IDS) {
    for (const finish of WEAPON_FINISHES) {
      for (const layer of getPictureLayers(id, finish.id)) urls.add(layer.url);
    }
  }
  for (const url of urls) {
    assert.ok(existsSync(new URL(`../public${url.split("?")[0]}`, import.meta.url)), url);
  }
});

const WALK = ["KeyW", "KeyA", "KeyS", "KeyD"];
const newGuard = () => new WalkingGuard((code) => WALK.includes(code));

test("no letter picks a gun in the first 200 ms", () => {
  const guard = newGuard();
  guard.open(1000);
  assert.equal(guard.press("KeyE", 1100), false);
  assert.equal(guard.press("KeyE", 1200), true);
  assert.equal(guard.press("KeyD", 1450), true);
});

test("walking on after opening the rack picks nothing", () => {
  const guard = newGuard();
  guard.press("KeyW", 0);
  guard.open(1000);
  // Strafing left and right with W held, then without a pause.
  for (const at of [1300, 1900, 2500]) {
    assert.equal(guard.press("KeyA", at), false);
    guard.release("KeyA", at + 200);
    assert.equal(guard.press("KeyD", at + 250), false);
    guard.release("KeyD", at + 500);
  }
  guard.release("KeyW", 3100);
  assert.equal(guard.press("KeyA", 3200), false);
  guard.release("KeyA", 3300);
  // He has stopped: now it is a choice.
  assert.equal(guard.press("KeyW", 3600), true);
});

test("a player who was between two steps still counts as walking", () => {
  const guard = newGuard();
  guard.press("KeyA", 0);
  guard.release("KeyA", 900);
  guard.open(1000);
  assert.equal(guard.press("KeyD", 1050), false);
  assert.equal(guard.press("KeyS", 1300), false);
});

test("the letters that do not walk pick a gun also with W held", () => {
  const guard = newGuard();
  guard.press("KeyW", 0);
  guard.open(1000);
  assert.equal(guard.press("KeyE", 1300), true);
  assert.equal(guard.press("KeyR", 1500), true);
});

test("keys that go up unheard while the window is away are forgotten", () => {
  const guard = newGuard();
  guard.press("KeyW", 0);
  guard.forget();
  guard.open(1000);
  assert.equal(guard.press("KeyD", 1500), true);
});

test("undo goes back pick by pick, and forgets picks the menu has replaced", () => {
  const history = new PickHistory();
  const loadout = { primary: "pike", sidearm: "wren" };
  assert.equal(history.last(loadout), null);
  history.add({ slot: "slotA", from: "arc", to: "viper", hand: "slotA" });
  history.add({ slot: "slotA", from: "viper", to: "pike", hand: "slotA" });
  assert.equal(history.last(loadout).from, "viper");
  history.drop();
  assert.equal(history.last({ ...loadout, primary: "viper" }).from, "arc");
  assert.equal(history.last({ ...loadout, primary: "forge" }), null);
});

test("keys 1 and 2 follow the player's own, unless the rack needs them", () => {
  const keys = (equipRifle, equipSniper) => getSlotKeys({ equipRifle, equipSniper });
  assert.deepEqual(keys("Digit1", "Digit2"), { primary: "Digit1", sidearm: "Digit2" });
  assert.deepEqual(keys("Digit8", "KeyM"), { primary: "Digit8", sidearm: "KeyM" });
  assert.deepEqual(keys("KeyQ", ""), { primary: "Digit1", sidearm: "Digit2" });
  // The key that takes over is never the other gun's own.
  assert.deepEqual(keys("Digit2", "KeyQ"), { primary: "Digit2", sidearm: "Digit1" });
  assert.deepEqual(keys("KeyQ", "Digit1"), { primary: "Digit2", sidearm: "Digit1" });
});

