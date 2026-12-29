// How a phone draws: its preset, the most pixels it draws, and what dynamic resolution does there.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { getPreset, GRAPHICS_PRESET_OPTIONS, DEFAULT_GRAPHICS_PRESET, listPresets, matchGraphicsPreset, DEFAULT_PHONE_FPS } =
  await loadModule("/src/game/settings/graphics-presets.ts");
const { DEFAULT_GAME_SETTINGS, readGraphicsSettings, SAVED_VERSIONS, SETTINGS_VERSIONS, parsePersistedSettings } =
  await loadModule("/src/game/settings/settings-storage.ts");
const { getBasePixelRatio, MOST_PIXELS } = await loadModule("/src/game/settings/view-size.ts");
const { DynamicResolutionController } = await loadModule("/src/game/scene/runtime/dynamic-resolution.ts");

const NAMES = ["low", "medium", "high"];

test("a PC has the three presets it always had", () => {
  assert.equal(DEFAULT_GRAPHICS_PRESET, "medium");
  assert.deepEqual([...listPresets(false)], NAMES);
  assert.deepEqual(GRAPHICS_PRESET_OPTIONS.map(({ value }) => value), [...NAMES, "custom"]);
  assert.deepEqual(NAMES.map((name) => getPreset(name).fpsCap), [60, 0, 0]);
  assert.deepEqual(SAVED_VERSIONS, SETTINGS_VERSIONS);
});

test("a phone's profile on a PC keeps its values, as Custom", () => {
  const { settings } = parsePersistedSettings({ settings: { ...getPreset("phone", true), graphicsPreset: "phone" }, phoneVersion: 1 });
  assert.equal(settings.graphicsPreset, "custom");
  for (const [key, value] of Object.entries(getPreset("phone", true))) assert.equal(settings[key], value, key);
});

test("on a phone only what was picked there counts", () => {
  const onPhone = (saved, version) => readGraphicsSettings(saved, DEFAULT_GAME_SETTINGS, version, true);
  for (const name of listPresets(true)) {
    assert.equal(getPreset(name, true).fpsCap, DEFAULT_PHONE_FPS);
    assert.equal(matchGraphicsPreset(getPreset(name, true), true), name);
    assert.equal(onPhone({ graphicsPreset: name }, 1).graphicsPreset, name);
    // Saved before the phone had one, or a profile from a PC.
    assert.equal(onPhone({ graphicsPreset: name }).graphicsPreset, "phone");
  }
  assert.equal(onPhone({}).graphicsPreset, "phone");
  const custom = onPhone({ ...getPreset("medium", true), graphicsPreset: "custom", shadows: false, fpsCap: 240 }, 1);
  assert.deepEqual([custom.graphicsPreset, custom.shadows, custom.fpsCap], ["custom", false, 0]);
});

test("the frame rate of a phone is a pick of its own, and 60 from before there was one is none", () => {
  const onPhone = (saved, version) => readGraphicsSettings(saved, DEFAULT_GAME_SETTINGS, version, true);
  for (const name of listPresets(true)) {
    const values = getPreset(name, true);
    assert.equal(onPhone({ ...values, graphicsPreset: name, fpsCap: 60 }, 1).fpsCap, 0, "every save from before held 60");
    for (const fpsCap of [60, 90, 120, 0]) {
      const read = onPhone({ ...values, graphicsPreset: name, fpsCap }, 2);
      assert.deepEqual([read.fpsCap, read.graphicsPreset], [fpsCap, name]);
      assert.equal(matchGraphicsPreset({ ...values, fpsCap }, true), name, "it is no part of a preset");
    }
    // Not offered on a phone, or no number at all.
    for (const fpsCap of [240, 144, "120", null]) assert.equal(onPhone({ ...values, graphicsPreset: name, fpsCap }, 2).fpsCap, 0);
  }
  assert.equal(onPhone({ ...getPreset("medium", true), graphicsPreset: "custom", shadows: false, fpsCap: 90 }, 2).fpsCap, 90);
  // A profile from a PC says nothing about this phone.
  assert.equal(onPhone({ graphicsPreset: "custom", fpsCap: 60 }).fpsCap, 0);
});

test("a phone draws at most so many pixels, whatever the preset", () => {
  const ratio = (name, width, height, pixelRatio, phone = true) =>
    getBasePixelRatio(getPreset(name, phone), { width, height, pixelRatio }, phone);
  assert.equal(ratio("phone", 844, 390, 3), 1.5);
  assert.equal(ratio("phone", 640, 320, 1), 0.75, "never sharper than the screen allows");
  for (const [width, height, most] of [[844, 390, MOST_PIXELS.phone], [932, 430, MOST_PIXELS.phone], [1180, 820, MOST_PIXELS.tablet]]) {
    for (const name of listPresets(true)) {
      const drawn = width * height * ratio(name, width, height, 3) ** 2;
      assert.ok(drawn <= most + 1, `${name} at ${width} x ${height}: ${drawn}`);
    }
  }
  assert.ok(Math.abs(1180 * 820 * ratio("high", 1180, 820, 2) ** 2 - MOST_PIXELS.tablet) < 1);
  assert.equal(ratio("high", 3840, 2160, 2, false), 2, "a PC has no such limit");
  assert.equal(ratio("phone", 0, 0, 3), 1.5);
});

/** Runs it with frames this long; `at` gives the length for the scale. */
function run(controller, seconds, at) {
  for (let time = 0; time < seconds;) {
    const delta = at(controller.scale) / 1000;
    controller.update(delta);
    time += delta;
  }
  return controller.scale;
}

test("a browser that gives only 30 frames a second does not make a phone's picture blurry", () => {
  const halved = () => 1000 / 30;
  const phone = new DynamicResolutionController(true);
  phone.setTarget(60, 60);
  assert.equal(run(phone, 4, halved), 1);
  // It has given up on 60: no other try.
  let least = 1;
  run(phone, 200, (scale) => { least = Math.min(least, scale); return halved(); });
  assert.equal(least, 1);
  // Too slow for 30 as well: then it helps again.
  assert.ok(run(phone, 10, (scale) => 30 + 25 * scale * scale) < 1);
  // The next Play tries 60 again.
  phone.reset();
  phone.setTarget(60, 60);
  least = 1;
  run(phone, 4, (scale) => { least = Math.min(least, scale); return halved(); });
  assert.ok(least < 1);
  // On a PC nothing is different: it goes on trying.
  const pc = new DynamicResolutionController();
  pc.setTarget(60, 60);
  run(pc, 4, halved);
  least = 1;
  run(pc, 60, (scale) => { least = Math.min(least, scale); return halved(); });
  assert.ok(least < 1);
});

test("a phone whose graphics are the limit draws fewer pixels until it keeps up", () => {
  const phone = new DynamicResolutionController(true);
  phone.setTarget(60, 60);
  const scale = run(phone, 20, (now) => Math.max(1000 / 60, 28 * now * now));
  assert.ok(scale >= 0.6 && scale <= 0.8, `${scale}`);
});
