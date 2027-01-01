import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { DEFAULT_CROSSHAIR_SETTINGS } = await loadModule("/src/game/types.ts");
const { parsePersistedSettings, readSettingsProfile, SETTINGS_VERSIONS } = await loadModule("/src/game/settings/settings-storage.ts");
const { findReadyCrosshair, GREEN_LINES } = await loadModule("/src/game/settings/ready-crosshairs.ts");
const { getGunCrosshair } = await loadModule("/src/game/hud/gun-crosshairs.ts");
const { publishSpread, setSpreadElement, showCrosshairAhead } = await loadModule("/src/game/hud/spread-readout.ts");
const { Crosshair, GunCrosshair } = await loadModule("/src/game/hud/Crosshair.tsx");
const { WeaponSystem } = await loadModule("/src/game/Weapon.ts");
const { GUN_RULES } = await loadModule("/src/game/weapons/gun-rules.ts");
const { WEAPON_CATALOG } = await loadModule("/src/game/weapons/catalog.ts");

/** As it was saved before the dot: without a shape of the center and without the switch for the guns. */
const oldSave = (change = {}) => {
  const { special: _special, centerDot: { shape: _shape, ...centerDot }, ...rest } = structuredClone(GREEN_LINES);
  const crosshair = { ...rest, centerDot };
  for (const [key, value] of Object.entries(change)) crosshair[key] = typeof value === "object" ? { ...crosshair[key], ...value } : value;
  return crosshair;
};
const read = (crosshair, crosshairVersion) => parsePersistedSettings({ crosshairVersion, settings: { crosshair } }).settings.crosshair;

describe("saved crosshairs", () => {
  test("who never changed it gets the dot, once", () => {
    assert.equal(SETTINGS_VERSIONS.crosshairVersion, 2);
    assert.deepEqual(read(oldSave(), 1), DEFAULT_CROSSHAIR_SETTINGS);
    // Before the first version the real spread was off by default, beside numbers that are gone.
    assert.deepEqual(read(oldSave({ dynamic: { enabled: false, idleSpread: 0.6 } }), undefined), DEFAULT_CROSSHAIR_SETTINGS);
    assert.deepEqual(read(undefined, 1), DEFAULT_CROSSHAIR_SETTINGS);
    assert.deepEqual(read(undefined, 2), DEFAULT_CROSSHAIR_SETTINGS);
    // He takes the green one again afterwards: it stays.
    assert.deepEqual(read(GREEN_LINES, 2), GREEN_LINES);
    assert.deepEqual(read(JSON.parse(JSON.stringify(read(GREEN_LINES, 2))), 2), GREEN_LINES);
  });

  test("who made his own keeps every value of it, with the center of two bars", () => {
    for (const change of [
      { color: "cyan" },
      { centerDot: { size: 4 } },
      { centerDot: { enabled: false } },
      { innerLines: { gap: 4 } },
      { outerLines: { enabled: true } },
      { outline: { thickness: 1.1 } },
      { dynamic: { enabled: false } },
    ]) {
      const saved = oldSave(change);
      const now = read(saved, 1);
      assert.deepEqual(now, { ...saved, centerDot: { ...saved.centerDot, shape: "bars" }, special: true }, JSON.stringify(change));
      assert.deepEqual(read(now, 2), now);
    }
    // A save that names only a color had the green one's lines.
    assert.deepEqual(read({ color: "cyan" }, 1), { ...GREEN_LINES, color: "cyan" });
  });

  test("a tab that still runs the old game does not turn the dot into bars", () => {
    const { special: _special, centerDot: { shape: _shape, ...centerDot }, ...rest } = DEFAULT_CROSSHAIR_SETTINGS;
    assert.deepEqual(read({ ...rest, centerDot }, 1), DEFAULT_CROSSHAIR_SETTINGS);
    assert.equal(read({ ...rest, centerDot: { ...centerDot, size: 6 } }, 1).centerDot.shape, "bars");
  });

  test("a pasted profile goes the same way", () => {
    const paste = (value) => readSettingsProfile(JSON.stringify(value)).settings.crosshair;
    assert.deepEqual(paste({ crosshairVersion: 1, settings: { crosshair: oldSave() } }), DEFAULT_CROSSHAIR_SETTINGS);
    assert.deepEqual(paste({ crosshair: oldSave() }), DEFAULT_CROSSHAIR_SETTINGS);
    assert.equal(paste({ crosshair: oldSave({ color: "red" }) }).color, "red");
    assert.deepEqual(paste({ crosshairVersion: 2, settings: { crosshair: GREEN_LINES } }), GREEN_LINES);
  });

  test("who had turned every part off gets no crosshair with the shotgun and the snipers either", () => {
    const off = { enabled: false };
    const bare = oldSave({ centerDot: off, innerLines: off, outerLines: off });
    for (const version of [undefined, 1, 2]) {
      const now = read(bare, version);
      assert.deepEqual([now.special, now.centerDot.enabled, now.innerLines.enabled, now.outerLines.enabled], [false, false, false, false], version);
      // It is saved like this and stays, and so does the switch once he turns it on.
      assert.deepEqual(read(JSON.parse(JSON.stringify(now)), 2), now);
      assert.equal(read({ ...now, special: true }, 2).special, true);
    }
    // One part is enough to keep them on, and so is a part the save does not name.
    for (const part of ["centerDot", "innerLines", "outerLines"]) assert.equal(read({ ...bare, [part]: { ...bare[part], enabled: true } }, 1).special, true, part);
    assert.equal(read({ innerLines: off }, 1).special, true);
    const paste = (value) => readSettingsProfile(JSON.stringify(value)).settings.crosshair.special;
    assert.equal(paste({ crosshairVersion: 1, settings: { crosshair: bare } }), false);
    assert.equal(paste({ crosshair: bare }), false);
    assert.equal(paste({ crosshair: { ...bare, special: true } }), true);
    assert.equal(paste({ settings: { fov: 60 } }), true);
  });

  test("the switch for the guns is kept, and is no part of a ready crosshair", () => {
    const off = { ...DEFAULT_CROSSHAIR_SETTINGS, special: false };
    assert.deepEqual(read(off, 2), off);
    assert.equal(findReadyCrosshair(off), "dot");
    assert.equal(findReadyCrosshair({ ...GREEN_LINES, special: false }), "green");
    assert.equal(findReadyCrosshair({ ...GREEN_LINES, color: "red" }), null);
  });
});

/** Stands in for the element round the crosshair. */
function made({ special = true } = {}) {
  const vars = {};
  const attributes = {};
  const around = new Set();
  return {
    vars,
    get shape() { return attributes["data-shape"] ?? null; },
    get radius() { return Number(vars["--ch-spread"]); },
    style: { setProperty: (name, value) => { vars[name] = value; } },
    setAttribute: (name, value) => { attributes[name] = value; },
    removeAttribute: (name) => { delete attributes[name]; },
    classList: { contains: (name) => special && name === "has-special" },
    /** What stands on the element around it, which stays when this one goes. */
    around,
    parentElement: {
      toggleAttribute: (name, on) => { if (on) around.add(name); else around.delete(name); },
      removeAttribute: (name) => { around.delete(name); },
    },
  };
}

const FRAME_S = 1 / 60;
/** A camera that looks down -Z, and where a shot of it goes on a screen of this height. */
function look(fov, height) {
  const camera = new THREE.PerspectiveCamera(fov, 16 / 9);
  camera.updateMatrixWorld();
  const perTan = height / 2 / Math.tan((fov * Math.PI) / 360);
  return { camera, onScreen: ({ x, y, z }) => Math.hypot(x / -z, y / -z) * perTan };
}

describe("the crosshair of a gun", () => {
  test("the shotgun and the two snipers have one, everything else is the player's", () => {
    const shapes = Object.fromEntries(Object.keys(GUN_RULES).map((id) => [id, getGunCrosshair(id)]).filter(([, shape]) => shape));
    assert.deepEqual(shapes, { breach: "shotgun", pike: "sniper", kestrel: "sniper" });
    assert.equal(getGunCrosshair(null), null);
    // Whatever gets pellets one day needs a shape that shows them.
    for (const [id, { pellets }] of Object.entries(GUN_RULES)) assert.equal(!!pellets, getGunCrosshair(id) === "shotgun", id);
  });

  test("it is as wide as the shots really go, for every gun, field of view and screen", () => {
    for (const id of Object.keys(GUN_RULES)) {
      for (const [fov, height] of [[50, 1080], [79, 1440], [50, 420]]) {
        const { camera, onScreen } = look(fov, height);
        const weapon = new WeaponSystem();
        const slot = WEAPON_CATALOG[id].slot === "primary" ? "slotA" : "slotB";
        weapon.equipSlotWithWeapon(slot, id, { infiniteReserveAmmo: true });
        let now = 10_050_000;
        weapon.setActiveSlot(slot, now);
        const element = made();
        setSpreadElement(element);
        let shots = 0;
        let furthest = 0;
        for (let frame = 0; frame < 3600; frame += 1) {
          now += FRAME_S * 1000;
          if (frame % 6 === 0) weapon.pressTrigger(now);
          if (frame % 6 === 3) weapon.releaseTrigger(now);
          const ring = weapon.getCurrentSpreadDegrees(now);
          const fired = weapon.update(FRAME_S, now, camera);
          const reach = Math.tan((ring * Math.PI) / 180) * (height / 2 / Math.tan((fov * Math.PI) / 360));
          for (const { direction } of fired) {
            shots += 1;
            furthest = Math.max(furthest, onScreen(direction) - reach);
          }
          publishSpread(weapon.getRaisedWeaponId(), ring, 0, fov, height, FRAME_S);
        }
        assert.ok(shots > 3, `${id}: ${shots} shots`);
        assert.ok(furthest < 0.05, `${id}: a shot ${furthest} px outside`);
        // The pellets lie always the same, so the ring touches the outer ones.
        if (id === "breach") assert.ok(furthest > -0.05, `the ring is ${-furthest} px too wide`);
        // At rest again.
        for (let frame = 0; frame < 120; frame += 1) publishSpread(id, weapon.getCurrentSpreadDegrees(now + 9000), 0, fov, height, FRAME_S);
        const rest = Math.tan((weapon.getCurrentSpreadDegrees(now + 9000) * Math.PI) / 180) * (height / 2 / Math.tan((fov * Math.PI) / 360));
        assert.ok(Math.abs(element.radius - rest) < 0.4, `${id}: ${element.radius}, ${rest}`);
        assert.equal(element.shape, getGunCrosshair(id));
      }
    }
    setSpreadElement(null);
  });

  test("shape and size change in the same frame as the gun, and a new element finds both", () => {
    const element = made();
    setSpreadElement(element);
    const show = (gun, degrees, raised = 0) => publishSpread(gun, degrees, raised, 50, 1080, FRAME_S);
    show("breach", 1.6);
    assert.deepEqual([element.shape, element.vars["--ch-spread"]], ["shotgun", "32.3"]);
    show("forge", 0);
    assert.deepEqual([element.shape, element.vars["--ch-spread"]], [null, "0.0"]);
    show("kestrel", 2);
    assert.deepEqual([element.shape, element.vars["--ch-spread"]], ["sniper", "40.4"]);
    // The player's own one still opens softly, as it did.
    show("wren", 0);
    show("grinder", 2);
    assert.ok(element.radius > 1 && element.radius < 39, `${element.radius}`);
    // Behind the gun rack nothing is mounted: what is picked there counts all the same.
    setSpreadElement(null);
    show("breach", 1.6);
    const next = made();
    setSpreadElement(next);
    assert.deepEqual([next.shape, next.vars], ["shotgun", { "--ch-spread": "32.3", "--ch-shown": "1" }]);
    // With the sight up it is away.
    show("breach", 1.6, 1);
    assert.equal(next.vars["--ch-shown"], "0");
    showCrosshairAhead("pike");
    assert.deepEqual([next.shape, next.vars["--ch-shown"]], ["sniper", "0"], "unseen until its size is known");
    show("pike", 0.6);
    assert.deepEqual([next.vars["--ch-spread"], next.vars["--ch-shown"]], ["12.1", "1"]);
    show(null, 0);
    assert.equal(next.shape, null);
    setSpreadElement(null);
  });

  test("with the guns' own ones off the player's lines still open and close softly", () => {
    const element = made({ special: false });
    setSpreadElement(element);
    showCrosshairAhead("breach");
    const show = (gun, degrees) => publishSpread(gun, degrees, 0, 50, 1080, FRAME_S);
    show("breach", 1.6);
    assert.equal(element.radius, 32.3);
    show("forge", 0);
    assert.ok(element.radius > 5 && element.radius < 32, `${element.radius}`);
    setSpreadElement(null);
  });

  test("the hit marks come back when the gun rack opened while he looked round", () => {
    const element = made();
    const show = (away) => publishSpread("forge", 0, 0, 50, 1080, FRAME_S, away);
    setSpreadElement(element);
    show(0.5);
    assert.ok(element.around.has("data-away"));
    setSpreadElement(null);
    show(0);
    setSpreadElement(element);
    show(0);
    assert.ok(!element.around.has("data-away"));
    setSpreadElement(null);
  });
});

describe("how it is drawn", () => {
  const draw = (crosshair) => renderToStaticMarkup(createElement(Crosshair, { crosshair }));

  test("the default is one circle in the middle with its edge outside, and nothing else", () => {
    const html = draw(DEFAULT_CROSSHAIR_SETTINGS);
    assert.match(html, /<svg x="50%" y="50%" overflow="visible"><circle r="2.5"[^>]*stroke-width="3"/);
    assert.doesNotMatch(html, /class="crosshair |<span/);
  });

  test("the green one is drawn as before", () => {
    const html = draw(GREEN_LINES);
    assert.doesNotMatch(html, /<svg/);
    assert.equal(html.match(/crosshair-center-line/g).length, 2);
    assert.equal(html.match(/class="line /g).length, 4);
    assert.match(html, /--ch-color:#57f287;--ch-outline-enabled:1;--ch-outline-thickness:1;--ch-outline-opacity:0.85;--ch-center-size:3.5;--ch-center-thickness:3;--ch-inner-length:6.5;--ch-inner-thickness:1.5;--ch-inner-gap:max\(3.5, var\(--ch-spread, 0\)\)/);
  });

  test("the guns' own take color and outline from the player", () => {
    for (const shape of ["shotgun", "sniper"]) {
      const crosshair = { ...GREEN_LINES, color: "cyan", outline: { enabled: true, thickness: 2, opacity: 0.5 } };
      const html = renderToStaticMarkup(createElement(GunCrosshair, { shape, crosshair }));
      assert.match(html, /#53dfff/);
      assert.match(html, /rgba\(0, 0, 0, 0.5\)/);
      assert.match(html, /--ch-edge:2/);
      const bare = renderToStaticMarkup(createElement(GunCrosshair, { shape, crosshair: { ...crosshair, outline: { ...crosshair.outline, enabled: false } } }));
      assert.match(bare, /--ch-edge:0/);
      // Nothing to aim with inside a sniper's ring.
      assert.equal(/<circle/.test(html), shape === "shotgun");
    }
  });
});
