import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const {
  DEFAULT_FOV, FOV_ACROSS, FOV_LIMITS, PICTURE_SHAPES,
  fovAcross, fovFromAcross, getDrawnSize, getStretchedPicture,
} = await loadModule("/src/game/settings/view-size.ts");
const { DEFAULT_GAME_SETTINGS, SETTINGS_VERSIONS, parsePersistedSettings } = await loadModule("/src/game/settings/settings-storage.ts");

const parse = (settings) => parsePersistedSettings({ settings }).settings;
const full = { maxPixelRatio: 1.5, pixelRatioScale: 1 };
const at = (width, height, pixelRatio = 1) => ({ width, height, pixelRatio });

test("the slider shows degrees across, and its default is exactly the view the game always had", () => {
  assert.equal(DEFAULT_GAME_SETTINGS.fov, 50);
  assert.equal(DEFAULT_FOV, 50);
  assert.equal(fovAcross(50), 79);
  assert.equal(fovFromAcross(79), 50);
  assert.equal(fovAcross(58.72), 90);
});

test("every whole number the slider can show comes back as itself", () => {
  for (let across = fovAcross(FOV_LIMITS.min); across <= fovAcross(FOV_LIMITS.max); across += 1) {
    const fov = fovFromAcross(across);
    assert.equal(fovAcross(fov), across);
    assert.ok(fov >= FOV_LIMITS.min - 0.5 && fov <= FOV_LIMITS.max, `${across}: ${fov}`);
  }
  // What it offers by itself is never cut down when it is loaded again.
  for (const across of [FOV_ACROSS.min, FOV_ACROSS.max]) {
    assert.equal(parse({ fov: fovFromAcross(across) }).fov, fovFromAcross(across));
  }
});

test("an old save keeps its field of view, also one the slider does not offer", () => {
  for (const fov of [45, 50, 63.7, 100, 120]) assert.equal(parse({ fov }).fov, fov);
  assert.ok(fovAcross(100) > FOV_ACROSS.max);
  assert.equal(parse({ fov: 500 }).fov, 120);
  assert.equal(parse({ fov: "wide" }).fov, 50);
  assert.equal(parse({}).fov, 50);
});

test("a save without a picture shape fills the window as before, and a profile brings its shape along", () => {
  assert.equal(parse({}).pictureShape, "screen");
  assert.equal(parse({ graphicsPreset: "high" }).pictureShape, "screen");
  for (const unknown of ["toString", "3:2", 4 / 3, null]) assert.equal(parse({ pictureShape: unknown }).pictureShape, "screen");
  for (const pictureShape of ["screen", ...Object.keys(PICTURE_SHAPES)]) {
    const copied = JSON.parse(JSON.stringify(parse({ pictureShape, fov: 60, graphicsPreset: "low" })));
    assert.equal(copied.pictureShape, pictureShape);
    assert.deepEqual(parsePersistedSettings({ ...SETTINGS_VERSIONS, settings: copied }).settings, copied);
    // It is no part of a preset.
    assert.equal(copied.graphicsPreset, "low");
  }
});

test("the size that is drawn", () => {
  const drawn = (pictureShape, window, change) => {
    const { width, height } = getDrawnSize({ ...full, ...change, pictureShape }, window);
    return `${width} x ${height}`;
  };
  assert.equal(drawn("screen", at(1920, 1080)), "1920 x 1080");
  assert.equal(drawn("16:10", at(1920, 1080)), "1728 x 1080");
  assert.equal(drawn("4:3", at(1920, 1080)), "1440 x 1080");
  assert.equal(drawn("5:4", at(1920, 1080)), "1350 x 1080");
  assert.equal(drawn("4:3", at(1366, 768)), "1024 x 768");
  assert.equal(drawn("4:3", at(3440, 1440)), "1920 x 1440");
  // Render scale and the pixels of a scaled screen count, up to the limit.
  assert.equal(drawn("4:3", at(1920, 1080), { pixelRatioScale: 0.75 }), "1080 x 810");
  assert.equal(drawn("4:3", at(1536, 864, 1.25)), "1440 x 1080");
  assert.equal(drawn("4:3", at(1280, 720, 2)), "1440 x 1080");
  assert.equal(drawn("4:3", at(1280, 720, 2), { maxPixelRatio: 2 }), "1920 x 1440");
  assert.equal(drawn("screen", at(1280, 720, 2), { maxPixelRatio: 1, pixelRatioScale: 0.5 }), "640 x 360");
});

test("a picture is only ever stretched wider, and then fills the window", () => {
  for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 720], [3440, 1440], [1706.67, 960], [1000, 1000], [1280, 960], [600, 900]]) {
    assert.equal(getStretchedPicture("screen", at(width, height)), null);
    for (const [shape, ratio] of Object.entries(PICTURE_SHAPES)) {
      const picture = getStretchedPicture(shape, at(width, height));
      if (width <= Math.round(height * ratio)) {
        assert.equal(picture, null, `${shape} in ${width} x ${height}`);
        continue;
      }
      assert.ok(picture.stretch > 1);
      assert.ok(Math.abs(picture.width * picture.stretch - width) < 1e-9);
      assert.ok(Math.abs(picture.width / height - ratio) < 0.001);
    }
  }
  // Before the page has a size.
  assert.equal(getStretchedPicture("4:3", at(0, 0)), null);
});
