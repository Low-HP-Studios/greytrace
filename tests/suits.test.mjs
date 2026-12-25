import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { OUTFITS, SUIT_COLORS, SUIT_PATTERNS, readSuit } = await loadModule("/src/game/suits/catalog.ts");
const { TARGET_PALETTES } = await loadModule("/src/game/settings/target-colors.ts");
const { parsePersistedSettings } = await loadModule("/src/game/settings/settings-storage.ts");

const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
/** Hue in degrees and how strong the colour is (0 grey, 1 pure). */
function hueOf(hex) {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (range === 0) return { hue: 0, strength: 0 };
  const turn = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { hue: turn * 60, strength: range / max };
}

describe("suits", () => {
  test("no suit comes near a target's colour", () => {
    for (const { name, id: _id, ...colors } of SUIT_COLORS) {
      for (const [use, hex] of Object.entries(colors)) {
        const { hue, strength } = hueOf(hex);
        if (strength < 0.15) continue;
        for (const palette of Object.values(TARGET_PALETTES)) {
          for (const target of [palette.top, palette.bottom]) {
            const apart = Math.abs(((hueOf(target).hue - hue + 540) % 360) - 180);
            assert.ok(apart >= 20, `${name} ${use} ${hex} is ${apart.toFixed(0)} degrees from ${target}`);
          }
        }
        // Nothing from blue through purple to red at all.
        assert.ok(hue >= 15 && hue <= 170, `${name} ${use} ${hex} has hue ${hue.toFixed(0)}`);
      }
    }
  });

  test("names and shader branches are not used twice", () => {
    for (const list of [OUTFITS, SUIT_COLORS, SUIT_PATTERNS]) {
      for (const key of ["id", "name"]) assert.equal(new Set(list.map((entry) => entry[key])).size, list.length);
    }
    assert.equal(new Set(SUIT_PATTERNS.map(({ shader }) => shader)).size, SUIT_PATTERNS.length);
  });

  const plain = { outfit: "none", pattern: "drill", color: "graphite", hat: true };

  test("a save from before there were outfits keeps its clothes", () => {
    assert.deepEqual(parsePersistedSettings({ settings: { fov: 60 } }).settings.suit, plain);
    assert.deepEqual(readSuit({ pattern: "none", color: "bottle" }), { ...plain, color: "bottle" });
    assert.deepEqual(readSuit({ pattern: "dazzle", color: "dune", extra: 1 }), { outfit: "fitted", pattern: "dazzle", color: "dune", hat: true });
  });

  test("a broken choice does no harm", () => {
    for (const rubbish of [undefined, null, 7, "watch", [], {}]) assert.deepEqual(readSuit(rubbish), plain);
    // Without a known outfit the pattern decides, as in an old save.
    assert.deepEqual(readSuit({ outfit: "tuxedo", pattern: "tartan", color: "bottle" }), { ...plain, color: "bottle" });
    assert.equal(readSuit({ outfit: "tuxedo", pattern: "pennant" }).outfit, "fitted");
    // With one it stays on, and only what is unknown goes back to the default.
    assert.deepEqual(readSuit({ outfit: "watch", pattern: "none", color: "pink", hat: 0 }), { ...plain, outfit: "watch" });
  });

  test("a choice is read back as it was saved", () => {
    for (const { id: outfit } of OUTFITS) {
      const suit = { outfit, pattern: "soundings", color: "celadon", hat: false };
      const saved = JSON.parse(JSON.stringify({ settings: { suit } }));
      assert.deepEqual(parsePersistedSettings(saved).settings.suit, suit);
    }
  });

  test("only an outfit with a shape of its own makes room on the back", () => {
    for (const { files, backRoom, coversTo } of OUTFITS) {
      assert.equal(backRoom > 0, files !== null);
      assert.equal(coversTo > 0, files !== null);
    }
  });
});
