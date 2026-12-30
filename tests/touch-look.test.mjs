// The way of a finger becomes a turn of the view (src/sim/input/touch/thumb-look.ts).
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { makeGlass, MM } from "./made-glass.mjs";

const { TOUCH } = await loadModule("/src/game/input/touch/touch-numbers.ts");
const { handSettings, setHandSettings } = await loadModule("/src/game/input/hand-settings.ts");
const { DEFAULT_TOUCH_SETTINGS } = await loadModule("/src/game/settings/touch/touch-settings.ts");
const D = Math.PI / 180;
const near = (value, want, text) => assert.ok(Math.abs(value - want) < 1e-6, `${text}: ${value}, not ${want}`);
const use = (touch) => setHandSettings({ ...handSettings, touch: { ...DEFAULT_TOUCH_SETTINGS, ...touch } });

/** A swipe of so many points to the right and down within so many ms, events every 8 ms. */
function swipe(made, id, [fromX, fromY], right, down, ms = 200) {
  made.down(id, fromX, fromY);
  // A finger that only looks starts to turn after its first half point.
  made.move(id, fromX, fromY + TOUCH.freeFrom);
  for (let t = 8; t <= ms; t += 8) {
    made.move(id, fromX + (right * t) / ms, fromY + TOUCH.freeFrom + (down * t) / ms);
    made.pass(8);
  }
  made.up(id);
  made.pass(40);
}

describe("touch: the view", () => {
  afterEach(() => use({}));

  test("the same swipe turns the same at 30, 60 and 144 frames, slow or quick: 0.35 degrees a point", () => {
    for (const fps of [30, 60, 144]) {
      for (const ms of [80, 400]) {
        const made = makeGlass({ fps });
        swipe(made, 1, [500, 150], 100, -40, ms);
        near(made.turned[0], -35 * D, `${fps} ${ms} right`);
        near(made.turned[1], 14 * D, `${fps} ${ms} up`);
      }
    }
  });

  test("his speed, his percent at the hip, and up and down turned round", () => {
    use({ thumb: 0.5, thumbBy: { ...DEFAULT_TOUCH_SETTINGS.thumbBy, hip: 1.2 }, invert: true });
    const made = makeGlass();
    swipe(made, 1, [500, 150], 100, -40);
    near(made.turned[0], -60 * D, "right");
    near(made.turned[1], -24 * D, "up");
  });

  test("a finger on a button turns after 9 points, without a jump", () => {
    const made = makeGlass();
    made.press(1, "fire");
    const [x, y] = made.at("fire");
    made.move(1, x - 5, y);
    made.pass(20);
    assert.equal(made.turned[0], 0);
    made.move(1, x - 10, y);
    made.pass(20);
    assert.equal(made.turned[0], 0);
    made.move(1, x - 30, y);
    made.pass(20);
    near(made.turned[0], 20 * 0.35 * D, "left");
  });

  test("one finger turns at a time: the free one before the button, the left button last", () => {
    const made = makeGlass();
    const [x, y] = made.at("fire");
    const [lx, ly] = made.at("fireLeft");
    made.press(1, "fire");
    made.move(1, x - 10, y);
    made.move(1, x - 20, y);
    made.press(2, "fireLeft");
    made.move(2, lx + 10, ly);
    made.pass(20);
    made.turned.fill(0);
    // The left one trembles while the right one steers.
    made.move(2, lx + 40, ly);
    made.pass(20);
    assert.equal(made.turned[0], 0);
    // A free finger takes over at once, and where it lands does not matter.
    made.down(3, 420, 60);
    made.move(3, 420, 61);
    made.move(3, 430, 61);
    made.move(1, x - 80, y);
    made.pass(20);
    near(made.turned[0], -3.5 * D, "free");
    // Lifted: the button waits a moment, then goes on from where it is.
    made.up(3);
    made.turned.fill(0);
    made.move(1, x - 90, y);
    made.pass(20);
    assert.equal(made.turned[0], 0);
    made.pass(TOUCH.takeOverMs);
    made.move(1, x - 100, y);
    made.pass(20);
    near(made.turned[0], 3.5 * D, "button");
  });

  test("swiping again and again loses nothing between the thumbs' ways", () => {
    const made = makeGlass();
    for (let i = 0; i < 3; i += 1) swipe(made, i, [500, 150], 100, 0, 80);
    near(made.turned[0], -105 * D, "right");
  });

  test("quick swipes turn further only when he wants it, sideways and from the hip", () => {
    use({ swipeBoost: true });
    const slow = makeGlass();
    swipe(slow, 1, [500, 150], 10 * MM, 0, 400);
    near(slow.turned[0], -10 * MM * 0.35 * D, "slow");
    const quick = makeGlass();
    swipe(quick, 1, [450, 150], 40 * MM, -20 * MM, 80);
    const times = quick.turned[0] / (-40 * MM * 0.35 * D);
    assert.ok(times > 1.4 && times <= TOUCH.boostMost, `${times}`);
    near(quick.turned[1], 20 * MM * 0.35 * D, "up");
    const aimed = makeGlass();
    aimed.hands.seen.raise = 1;
    swipe(aimed, 1, [450, 150], 40 * MM, 0, 80);
    near(aimed.turned[0], -40 * MM * 0.35 * D, "aimed");
  });
});
