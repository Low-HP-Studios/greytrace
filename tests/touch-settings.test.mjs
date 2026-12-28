// What the saved settings of touch make of the glass. How they are read is also in pad-settings.test.mjs.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { makeGlass, PHONE } from "./made-glass.mjs";

const { getTouchLayout, READY_LAYOUTS } = await loadModule("/src/game/input/touch/layouts.ts");
const { handSettings, setHandSettings } = await loadModule("/src/game/input/hand-settings.ts");
const { DEFAULT_TOUCH_SETTINGS, readTouchSettings } = await loadModule("/src/game/settings/touch/touch-settings.ts");
const plain = (value) => JSON.parse(JSON.stringify(value));
const use = (saved) => setHandSettings({ ...handSettings, touch: readTouchSettings(saved) });

describe("touch settings", () => {
  afterEach(() => use(DEFAULT_TOUCH_SETTINGS));

  test("an old save and a broken one play with two thumbs, and a held jump kicks", () => {
    for (const saved of [undefined, null, 7, "x", [], {}, { layout: "seven", size: "big", thumb: Number.NaN, own: 3 }, { layout: "own1", own: { own1: { stick: 1 } } }]) {
      const read = readTouchSettings(saved);
      assert.deepEqual(plain(read), plain(DEFAULT_TOUCH_SETTINGS), JSON.stringify(saved));
      assert.equal(getTouchLayout(read), READY_LAYOUTS.two);
      assert.ok(read.holdJumpKicks && !read.vibration && !read.playWhenSilent);
    }
  });

  test("every ready layout is one that could be saved as his own, there and back", () => {
    for (const [name, layout] of Object.entries(READY_LAYOUTS)) {
      const read = readTouchSettings(plain({ layout: "own2", own: { own2: layout } }));
      assert.deepEqual(plain(read.own.own2), plain(layout), name);
      assert.equal(getTouchLayout(read), read.own.own2);
    }
  });

  test("a button saved outside of the glass can still be hit", () => {
    const own1 = plain(READY_LAYOUTS.two);
    own1.reload.x = 9999;
    own1.reload.y = -50;
    use({ layout: "own1", own: { own1 } });
    const made = makeGlass();
    const [x, y] = made.at("reload");
    assert.ok(x >= PHONE.left && x <= PHONE.right && y >= PHONE.top && y <= PHONE.bottom);
    made.press(1, "reload");
    assert.deepEqual(made.heard, ["reload down", "reload up"]);
  });

  test("all buttons larger or smaller stay on the glass", () => {
    for (const size of [0.7, 1.6]) {
      use({ size });
      for (const { place, x, y, halfW, halfH } of makeGlass().glass.placed) {
        assert.ok(x - halfW >= PHONE.left - 1e-6 && x + halfW <= PHONE.right + 1e-6 && y - halfH >= PHONE.top - 1e-6 && y + halfH <= PHONE.bottom + 1e-6, `${size} ${place}`);
      }
    }
  });

  test("a button set to hold does not stay after a tap, one set to tap always does", () => {
    const own1 = plain(READY_LAYOUTS.two);
    own1.aim.press = "hold";
    own1.crouch.press = "tap";
    use({ layout: "own1", own: { own1 } });
    const made = makeGlass();
    made.press(1, "aim");
    made.pass(50);
    made.up(1);
    assert.ok(!made.hands.held("aim"));
    made.press(1, "crouch");
    made.pass(900);
    made.up(1);
    assert.ok(made.hands.held("crouch"));
  });
});
