// settings.pad and settings.touch: old saves, broken ones, and a profile there and back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const {
  ASSIST_STRENGTHS, DEFAULT_PAD_SETTINGS, getPadLayout, PAD_ACTIONS, PAD_LAYOUTS, PAD_LIMITS, readPadSettings,
  strongerAssist,
} = await loadModule("/src/game/input/pad/pad-settings.ts");
const { PAD_BUTTONS } = await loadModule("/src/game/input/pad/pad-state.ts");
const { HAND_ACTIONS } = await loadModule("/src/game/input/actions.ts");
const { DEFAULT_TOUCH_SETTINGS, readTouchSettings, TOUCH_LIMITS } = await loadModule("/src/game/settings/touch/touch-settings.ts");
const {
  createDefaultPersistedSettings, parsePersistedSettings, readSettingsProfile, SETTINGS_VERSIONS,
} = await loadModule("/src/game/settings/settings-storage.ts");
const { brandOf } = await loadModule("/src/game/input/pad/brand.ts");

/** The start values as a save gives them back. */
const freshSave = () => parsePersistedSettings({ ...SETTINGS_VERSIONS, ...createDefaultPersistedSettings() });
const plain = (value) => JSON.parse(JSON.stringify(value));

test("pad settings: the stronger of two aim assists", () => {
  for (const [i, one] of ASSIST_STRENGTHS.entries()) {
    for (const [j, other] of ASSIST_STRENGTHS.entries()) {
      assert.equal(strongerAssist(one, other), ASSIST_STRENGTHS[Math.max(i, j)]);
    }
  }
});

test("pad settings: every layout gives every action a button of its own, and none the pause button", () => {
  for (const layout of Object.values(PAD_LAYOUTS)) {
    assert.deepEqual(Object.keys(layout).sort(), [...PAD_ACTIONS].sort());
    const buttons = Object.values(layout);
    assert.equal(new Set(buttons).size, buttons.length);
    assert.ok(buttons.every((button) => PAD_BUTTONS.includes(button) && button !== "menu"));
  }
  assert.ok(PAD_ACTIONS.every((action) => HAND_ACTIONS[action].name));
  assert.equal(PAD_ACTIONS.length, PAD_BUTTONS.length - 1, "every button but Menu has a job");
});

test("pad settings: a save from before controllers gets the start values, and nothing else changes", () => {
  const old = plain(freshSave());
  delete old.settings.pad;
  delete old.settings.touch;
  old.settings.secondKeys.jump = "WheelDown";
  old.settings.sensitivity.look = 0.71;
  const read = parsePersistedSettings({ ...SETTINGS_VERSIONS, padVersion: undefined, touchVersion: undefined, ...old });
  assert.deepEqual(plain(read.settings.pad), plain(DEFAULT_PAD_SETTINGS));
  assert.deepEqual(plain(read.settings.touch), plain(DEFAULT_TOUCH_SETTINGS));
  const { pad: _, touch: __, ...rest } = plain(read.settings);
  assert.deepEqual(rest, old.settings);
});

test("pad settings: broken blocks, unknown words and wild numbers", () => {
  for (const raw of [undefined, null, 7, "x", [], {}, { buttons: 3, felt: "all" }]) {
    assert.deepEqual(readPadSettings(raw), readPadSettings(undefined));
    assert.deepEqual(readTouchSettings(raw), readTouchSettings(undefined));
  }
  const wild = readPadSettings({
    turn: 1e9, upDown: -3, aimed: NaN, scoped: "2", deadLeft: 0, deadRight: 1, vibration: 4, pictures: "xbox", feel: "linear",
    assist: "max", sprint: 1, crouch: "toggle", layout: "mine", invert: "yes", triggers: null, felt: { shots: 0, hits: true },
  });
  for (const [key, [least, most]] of Object.entries(PAD_LIMITS)) assert.ok(wild[key] >= least && wild[key] <= most, key);
  assert.deepEqual([wild.turn, wild.upDown, wild.aimed, wild.scoped], [500, 0.3, 0.55, 1]);
  assert.deepEqual([wild.pictures, wild.feel, wild.assist, wild.sprint, wild.crouch, wild.layout], ["auto", "normal", "standard", "press", "tap", "standard"]);
  assert.deepEqual([wild.invert, wild.triggers, wild.felt.shots, wild.felt.hits], [false, "full", true, true]);
});

test("pad settings: own buttons are whole or not at all", () => {
  const own = (buttons) => readPadSettings({ layout: "own", buttons });
  const swapped = { ...PAD_LAYOUTS.standard, jump: "l1", peekLeft: "south" };
  assert.equal(getPadLayout(own(swapped)).jump, "l1");
  // The ready layouts go on whatever lies in the list.
  assert.equal(getPadLayout({ ...own(swapped), layout: "thumbs" }).jump, PAD_LAYOUTS.thumbs.jump);
  for (const broken of [{ ...swapped, jump: "r2" }, { ...swapped, guns: "menu" }, { ...swapped, fire: "home" }, {}, null]) {
    const read = own(broken);
    assert.equal(read.layout, "standard");
    assert.deepEqual({ ...read.buttons }, { ...PAD_LAYOUTS.standard });
  }
  // An action from a later version comes in with its own button, or with the one that is free.
  const { help: _, ...withoutHelp } = swapped;
  assert.equal(own(withoutHelp).buttons.help, "left");
  assert.equal(own({ ...withoutHelp, reload: "left" }).buttons.help, "west");
});

const button = (more) => ({ fromX: "left", x: 15, fromY: "bottom", y: 17, size: 10, opacity: 0.7, look: false, press: "hold", ...more });

test("touch settings: an own layout needs stick, fire, sight and pause, and stays on the glass", () => {
  const layout = { stick: button(), fire: button({ x: 400, y: -5 }), aim: button({ size: 90 }), pause: button({ press: "sideways", opacity: 0 }) };
  const read = readTouchSettings({ layout: "own2", own: { own2: { ...layout, dance: button(), jump: { x: "3" } } } });
  assert.equal(read.layout, "own2");
  const { fire, aim, pause } = read.own.own2;
  assert.deepEqual([fire.x, fire.y], [TOUCH_LIMITS.buttonX, 5]);
  assert.deepEqual([aim.size, aim.y], [24, 17]);
  assert.deepEqual([pause.press, pause.opacity], ["hold", 0.15]);
  assert.deepEqual(Object.keys(read.own.own2).sort(), ["aim", "fire", "pause", "stick"]);
  const { pause: _, ...caught } = layout;
  const without = readTouchSettings({ layout: "own1", own: { own1: caught } });
  assert.deepEqual([without.layout, without.own.own1], ["two", null]);
});

test("settings: a profile with controller and touch comes back as it went", () => {
  const profile = freshSave();
  profile.settings.pad = readPadSettings({
    ...DEFAULT_PAD_SETTINGS, turn: 310, layout: "own", buttons: PAD_LAYOUTS.thumbs, assist: "light", invert: true, felt: { shots: false },
  });
  profile.settings.touch = readTouchSettings({
    layout: "own3", own: { own3: { stick: button(), fire: button(), aim: button(), pause: button(), jump: button({ look: true }) } },
    tilt: "aiming", tiltBy: { x3: 1.4 }, thumb: 0.42, asked: true,
  });
  const text = JSON.stringify({ ...SETTINGS_VERSIONS, ...profile });
  assert.deepEqual(plain(readSettingsProfile(text)), plain(profile));
  assert.deepEqual([SETTINGS_VERSIONS.padVersion, SETTINGS_VERSIONS.touchVersion], [1, 1]);
  // The very old kind of profile: the settings alone.
  assert.equal(readSettingsProfile(JSON.stringify(profile.settings)).settings.pad.turn, 310);
});

test("brand: which pictures the buttons get", () => {
  for (const [id, set] of [
    ["Xbox 360 Controller (XInput STANDARD GAMEPAD)", "letters"],
    ["Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)", "letters"],
    ["045e-0b13-Xbox Wireless Controller", "letters"],
    ["DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)", "shapes"],
    ["054c-0ce6-Wireless Controller", "shapes"],
    ["Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)", "dots"],
    ["Some Pad (Vendor: 2dc8 Product: 6001)", "dots"],
    ["", "dots"],
  ]) assert.equal(brandOf(id), set, id);
});
