import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { getWeapon, WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { IRON_SIGHTS } = await loadModule("/src/game/weapons/iron-sights.ts");
const { OPTICS, opticOfModel, opticUrl } = await loadModule("/src/game/weapons/optics.ts");
const {
  getDefaultSight, getLoadoutSight, getNextSight, getOpticsOf, getSightChoices, getSightView, SIGHT_NAMES, withLoadoutSight,
} = await loadModule("/src/game/weapons/sight-choice.ts");
const { buildGunRig, findOptic, showSight } = await loadModule("/src/game/weapons/gun-rig.ts");
const { getPictureLayers, getPictureUrls } = await loadModule("/src/game/hud/rack/gun-pictures.ts");
const { PickHistory } = await loadModule("/src/game/hud/rack/pick-history.ts");
const { getSlotKeys, GUN_BY_KEY, RACK_KEY, SIGHT_KEY, UNDO_KEY } = await loadModule("/src/game/hud/rack/rack-places.ts");
const { parsePersistedSettings } = await loadModule("/src/game/settings/settings-storage.ts");
const guns = JSON.parse(readFileSync(new URL("../public/assets/weapons/weapons.json", import.meta.url), "utf8"));

const CARRIED = { primary: "forge", sidearm: "wren" };
const withChoice = WEAPON_IDS.filter((id) => getSightChoices(id).length > 0);

describe("the sights a gun can wear", () => {
  test("a gun starts with the sight it ships with, and only those with an optic have a choice", () => {
    for (const id of WEAPON_IDS) {
      const { optic } = guns[id];
      assert.equal(getDefaultSight(id), optic ? opticOfModel(optic) : "irons", id);
      assert.equal(getSightChoices(id).length > 0, optic !== null, id);
      for (const sight of getSightChoices(id)) assert.ok(SIGHT_NAMES[sight], sight);
      for (const sight of getOpticsOf(id)) assert.ok(existsSync(new URL(`../public${opticUrl(sight)}`, import.meta.url)), sight);
    }
    assert.deepEqual([...withChoice].sort(), ["forge", "kestrel", "pike", "tally", "viper"]);
  });

  test("a choice brings no magnification that the gun does not have", () => {
    for (const id of withChoice) {
      const optics = getOpticsOf(id);
      assert.ok(getSightChoices(id).includes("irons"), id);
      if (optics.length === 1) continue;
      for (const optic of optics) assert.equal(OPTICS[optic].scope, false, `${id}: ${optic}`);
    }
  });

  test("the view goes by the sight: with irons one step, below that of a scope", () => {
    for (const id of WEAPON_IDS) {
      const weapon = getWeapon(id);
      for (const optic of getOpticsOf(id)) assert.equal(getSightView(weapon, optic), weapon, id);
      const irons = getSightView(weapon, "irons");
      assert.equal(irons, IRON_SIGHTS[id].view ?? weapon, id);
      assert.equal(irons.adsZoom.length, 1, id);
      assert.ok(irons.adsZoom[0] < 2, id);
    }
    // The dot and the irons of a gun are the same view of the range.
    for (const id of ["forge", "viper"]) {
      assert.deepEqual(getSightView(getWeapon(id), "irons").adsZoom, getWeapon(id).adsZoom, id);
    }
  });
});

describe("the sight in the loadout", () => {
  test("it is kept per gun, and the default is not written down", () => {
    let loadout = withLoadoutSight(CARRIED, "kestrel", "irons");
    loadout = withLoadoutSight(loadout, "forge", "holo");
    assert.deepEqual(loadout.sights, { kestrel: "irons", forge: "holo" });
    assert.equal(getLoadoutSight(loadout, "kestrel"), "irons");
    assert.equal(getLoadoutSight(loadout, "viper"), "holo");
    assert.deepEqual(withLoadoutSight(loadout, "forge", "dot").sights, { kestrel: "irons" });
    assert.equal(CARRIED.sights, undefined);
  });

  test("V goes round all of them, and does nothing on a gun without a choice", () => {
    for (const id of withChoice) {
      const seen = [getDefaultSight(id)];
      for (let next = getNextSight(id, seen[0]); next !== seen[0]; next = getNextSight(id, next)) seen.push(next);
      assert.deepEqual(seen, getSightChoices(id), id);
    }
    assert.equal(getNextSight("arc", "irons"), null);
  });

  test("a save keeps what fits and drops the rest", () => {
    const read = (sights) => parsePersistedSettings({ settings: { loadout: { sights } } }).settings.loadout.sights;
    assert.deepEqual(
      read({ pike: "irons", viper: "dot", forge: "dot", tally: "8x", kestrel: "gone", arc: "irons", wren: "dot", ghost: "irons" }),
      { pike: "irons", viper: "dot" },
    );
    for (const junk of [undefined, null, 4, "irons", ["irons"]]) assert.deepEqual(read(junk), {});
    // What is in memory may be anything too.
    assert.equal(getLoadoutSight({ ...CARRIED, sights: { pike: "2x" } }, "pike"), "3x");
  });
});

describe("the sight in the rack", () => {
  test("its key is no other key of the rack, also when the player has a gun on it", () => {
    assert.ok(!GUN_BY_KEY.has(SIGHT_KEY) && SIGHT_KEY !== UNDO_KEY && SIGHT_KEY !== RACK_KEY);
    assert.deepEqual(getSlotKeys({ equipRifle: [SIGHT_KEY], equipSniper: ["Digit2"] }), { primary: ["Digit1"], sidearm: ["Digit2"] });
  });

  test("undo takes sights and guns back in turn", () => {
    const history = new PickHistory();
    let loadout = withLoadoutSight(CARRIED, "forge", "irons");
    history.add({ gun: "forge", from: "dot", to: "irons" });
    loadout = { ...loadout, primary: "kestrel" };
    history.add({ slot: "slotA", from: "forge", to: "kestrel", hand: "slotA" });
    assert.equal(history.last(loadout).to, "kestrel");
    history.drop();
    loadout = { ...loadout, primary: "forge" };
    assert.deepEqual(history.last(loadout), { gun: "forge", from: "dot", to: "irons" });
    // The menu has changed it since: nothing to take back.
    assert.equal(history.last(withLoadoutSight(loadout, "forge", "holo")), null);
    history.drop();
    assert.equal(history.last(loadout), null);
  });

  test("the picture has the chosen sight on it, and all others are ready", () => {
    const names = (layers) => layers.map(({ url }) => /([^/]+)\.webp/.exec(url)[1]);
    assert.deepEqual(names(getPictureLayers("forge", "factory", "irons")), ["forge.irons", "forge.factory"]);
    assert.deepEqual(names(getPictureLayers("forge", "factory", "holo")), ["opt_holo.factory", "forge.factory"]);
    assert.deepEqual(getPictureLayers("forge", "factory"), getPictureLayers("forge", "factory", "dot"));
    for (const id of WEAPON_IDS) {
      const ready = getPictureUrls(id, "regatta");
      for (const sight of getSightChoices(id)) {
        for (const { url } of getPictureLayers(id, "regatta", sight)) assert.ok(ready.includes(url), url);
      }
      for (const url of ready) assert.ok(existsSync(new URL(`../public${url.split("?")[0]}`, import.meta.url)), url);
    }
  });
});

describe("the sights on the model", () => {
  const node = (name, y, z, children = []) => {
    const object = new THREE.Object3D();
    object.name = name;
    object.position.set(0, y, z);
    if (children.length > 0) object.add(...children);
    return object;
  };
  const optic = (height, eyeAt) => new THREE.Group().add(
    new THREE.Mesh(new THREE.BoxGeometry(0.02, height, 0.02)),
    node("sight_eye", 0.02, eyeAt),
  );
  const gun = () => new THREE.Group().add(
    new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.5)),
    node("socket_optic", 0.1, 0.05), node("part_sight_rear", 0, 0), node("part_sight_front", 0, 0), node("sight_eye_iron", 0.12, 0),
  );
  const shown = (root) => Object.fromEntries([
    ["irons", root.getObjectByName("part_sight_rear").visible && root.getObjectByName("part_sight_front").visible],
    ["first", findOptic(root, 0).visible],
    ["second", findOptic(root, 1).visible],
  ]);

  test("one at a time, on the gun and on its copies, each with its own eye", () => {
    const { root, eye, eyes } = buildGunRig(gun(), optic(0.04, -0.09), 0.08, [optic(0.05, -0.1)]);
    assert.deepEqual(shown(root), { irons: false, first: true, second: false });
    const back = root.clone(true);
    for (const each of [root, back]) {
      showSight(each, null);
      assert.deepEqual(shown(each), { irons: true, first: false, second: false });
      showSight(each, 1);
      assert.deepEqual(shown(each), { irons: false, first: false, second: true });
    }
    const near = (point, y, z) => assert.ok(Math.hypot(point.y - y, point.z - z) < 1e-9, `${point.toArray()}`);
    near(eye, 0.12, -0.04);
    near(eyes.get(0), 0.12, -0.04);
    near(eyes.get(1), 0.12, -0.05);
    near(eyes.get(null), 0.12, -0.08);
  });

  test("a second optic does not move the gun on the back", () => {
    const alone = buildGunRig(gun(), optic(0.04, -0.09));
    const both = buildGunRig(gun(), optic(0.04, -0.09), undefined, [optic(0.2, -0.1)]);
    assert.deepEqual(both.center.toArray(), alone.center.toArray());
    assert.equal(both.length, alone.length);
  });
});
