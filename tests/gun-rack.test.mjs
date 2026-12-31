import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { getWeapon, resolveWeaponDamage, WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { kickAt } = await loadModule("/src/game/weapons/gun-rules.ts");
const { WEAPON_FINISHES } = await loadModule("/src/game/weapons/finishes/catalog.ts");
const { describeGun, getHitsPerBurst, getHitsToKill, getKick, getTestDistance } = await loadModule("/src/game/hud/rack/gun-facts.ts");
const { getPictureLayers, getRackPictureUrls } = await loadModule("/src/game/hud/rack/gun-pictures.ts");
const { GUN_BY_KEY, getSlotKeys, RACK_BAYS } = await loadModule("/src/game/hud/rack/rack-places.ts");
const { WalkingGuard } = await loadModule("/src/game/hud/rack/walking-guard.ts");
const { getShownGun, RACK_LOOK_START, stepRackLook } = await loadModule("/src/game/hud/rack/rack-look.ts");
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

test("a shotgun's hits are counted with the pellets that land", () => {
  // One shot kills to 10 m; past that the pellets do a third of it.
  const hits = Object.fromEntries([3, 8, 10, 13, 15, 20, 45].map((metres) => [metres, getHitsToKill("breach", metres).body]));
  assert.deepEqual(hits, { 3: 1, 8: 1, 10: 1, 13: 4, 15: 4, 20: null, 45: null });
  assert.equal(getHitsToKill("breach", 3).head, null);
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

test("a burst gun says so, and its hits come burst by burst", () => {
  assert.equal(describeGun("arc"), "Rifle, bursts of 4");
  assert.equal(describeGun("lancer"), "Sidearm, bursts of 3");
  assert.deepEqual(WEAPON_IDS.filter((id) => getHitsPerBurst(id) !== null).sort(), ["arc", "lancer"]);
  assert.equal(getHitsPerBurst("arc"), 4);
  // One burst to the head, two to the body: its job says so.
  assert.deepEqual(getHitsToKill("arc", getTestDistance("arc")), { body: 6, head: 3 });
  // So do the jobs of these.
  const hits = (id) => Object.values(getHitsToKill(id, getTestDistance(id)));
  assert.deepEqual(["anvil", "forge", "tally", "pike", "kestrel"].map(hits), [[2, 1], [4, 1], [2, 1], [2, 1], [1, 1]]);
  for (const [id, rounds] of [["grinder", "60 rounds"], ["kestrel", "Two rounds"]]) {
    assert.ok(getWeapon(id).job.includes(rounds), id);
  }
  assert.deepEqual([getWeapon("grinder").magazine, getWeapon("kestrel").magazine], [60, 2]);
  // The Viper's names the line past which it gets weaker.
  assert.ok(getWeapon("viper").job.includes(`${getWeapon("viper").farFrom} m`));
  assert.deepEqual(getHitsToKill("kestrel", 70), { body: 1, head: 1 });
});

test("the kick has one word a gun, and a small jump is not worth one", () => {
  const words = (word) => WEAPON_IDS.filter((id) => getKick(id).word === word).sort();
  assert.deepEqual(words("light"), ["arc", "grinder", "hush", "lancer", "pike", "wren"]);
  assert.deepEqual(words("medium"), ["anvil", "forge", "hornet", "kestrel", "tally", "viper"]);
  assert.deepEqual(words("strong"), ["breach"]);
  assert.deepEqual(WEAPON_IDS.filter((id) => getKick(id).jumps), []);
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
  assert.deepEqual(keys(["Digit1"], ["Digit2"]), { primary: ["Digit1"], sidearm: ["Digit2"] });
  assert.deepEqual(keys(["Digit8"], ["KeyM"]), { primary: ["Digit8"], sidearm: ["KeyM"] });
  assert.deepEqual(keys(["KeyQ"], []), { primary: ["Digit1"], sidearm: ["Digit2"] });
  // Both places of a gun count, but no wheel and no mouse button: they have their own work there.
  assert.deepEqual(keys(["Digit1", "Digit8"], ["WheelUp", "Digit2"]), { primary: ["Digit1", "Digit8"], sidearm: ["Digit2"] });
  assert.deepEqual(keys(["MouseBack", "KeyQ"], ["Digit1"]), { primary: ["Digit2"], sidearm: ["Digit1"] });
  // The key that takes over is never the other gun's own.
  assert.deepEqual(keys(["Digit2"], ["KeyQ"]), { primary: ["Digit2"], sidearm: ["Digit1"] });
  assert.deepEqual(keys(["KeyQ"], ["Digit1"]), { primary: ["Digit2"], sidearm: ["Digit1"] });
});

/** The gun V means after these events, with the Kestrel (once taken) and the Wren carried. */
const shownAfter = (...events) => {
  const look = events.reduce(stepRackLook, stepRackLook(RACK_LOOK_START, { type: "open", slot: "slotA" }));
  return getShownGun(look, { primary: "kestrel", sidearm: "wren" });
};
const enter = { type: "mouseEnter" };
const move = (gun) => ({ type: "mouseMove", gun });
const takeSlot = (slot) => ({ type: "showSlot", slot });

test("V means the gun just picked by key, also when the mouse moves on in another gun's cell", () => {
  const picked = [enter, move("tally"), takeSlot("slotA")];
  assert.equal(shownAfter(enter, move("tally")), "tally");
  assert.equal(shownAfter(...picked), "kestrel");
  assert.equal(shownAfter(...picked, move("tally"), move("tally")), "kestrel");
  // Also when the mouse had only rested there before the pick, and for key 2.
  assert.equal(shownAfter(enter, takeSlot("slotA"), move("tally")), "kestrel");
  assert.equal(shownAfter(enter, move("tally"), takeSlot("slotB"), move("tally")), "wren");
  // The mouse has a say again in the next cell, or back in this one.
  assert.equal(shownAfter(...picked, move("tally"), enter, move("pike")), "pike");
  assert.equal(shownAfter(...picked, { type: "mouseLeaveWall" }, enter, move("tally")), "tally");
});

test("V right after B means the gun in the hand, until the mouse really moves", () => {
  assert.equal(shownAfter(enter), "kestrel");
  assert.equal(shownAfter(enter, move("tally")), "tally");
  // A second V changes the same gun back.
  assert.equal(shownAfter(enter, { type: "key" }, move("tally")), "kestrel");
  assert.equal(shownAfter(enter, move("tally"), { type: "key" }, move("tally")), "tally");
  // Opening the rack again forgets the keys of the last time.
  assert.equal(shownAfter(takeSlot("slotA"), { type: "open", slot: "slotB" }), "wren");
  assert.equal(shownAfter(takeSlot("slotA"), { type: "open", slot: "slotB" }, move("tally")), "tally");
});

test("a gun chosen with the arrow keys or a click stays looked at under a resting hand", () => {
  assert.equal(shownAfter(enter, move("tally"), { type: "look", gun: "pike" }, move("tally")), "pike");
  assert.equal(shownAfter(enter, { type: "look", gun: "tally" }, { type: "mouseLeaveWall" }), "kestrel");
});
