// A finger on a slider of a phone: it slides the list, or it sets the number, never both.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { FingerSlide, numberAt } = await loadModule("/src/game/settings/finger-slide.ts");

/** What the number does along a way of the finger, from (0, 0). */
function follow(way) {
  const slide = new FingerSlide(0, 0);
  return { slide, asks: way.map(([x, y]) => slide.moveTo(x, y)) };
}

/** From one place to the next in steps of about 4 points, as a finger comes in. */
function along(...places) {
  const way = [];
  let [fromX, fromY] = [0, 0];
  for (const [x, y] of places) {
    const steps = Math.max(1, Math.round(Math.hypot(x - fromX, y - fromY) / 4));
    for (let i = 1; i <= steps; i += 1) way.push([fromX + ((x - fromX) * i) / steps, fromY + ((y - fromY) * i) / steps]);
    [fromX, fromY] = [x, y];
  }
  return way;
}

describe("a finger on a phone's slider", () => {
  test("that goes up or down never touches the number", () => {
    for (const end of [[0, -150], [0, 90], [60, -140], [-60, -140], [100, -140], [6, -40]]) {
      const { slide, asks } = follow(along(end));
      assert.deepEqual([...new Set(asks)], ["nothing"], String(end));
      assert.equal(slide.cancel(), "nothing");
      assert.equal(slide.isTap(80), false);
    }
    // In one jump, as on a busy phone; and coming back sideways does not count any more.
    assert.deepEqual(follow([[3, -80], [90, -80]]).asks, ["nothing", "nothing"]);
  });

  test("that goes sideways sets it all the way, also a little up or down", () => {
    const { slide, asks } = follow(along([120, 8], [40, -34], [-90, -20]));
    const first = asks.indexOf("take");
    assert.ok(first <= 4, `from step ${first} on`);
    assert.ok(asks.slice(first).every((ask) => ask === "take"));
    assert.equal(slide.isTap(80), false);
  });

  test("that turns about the thumb's root is a slide of the list", () => {
    assert.deepEqual([...new Set(follow(along([-12, -5], [-26, -60], [-20, -150])).asks)], ["nothing"]);
  });

  test("that turns up after a little sideways puts the old number back, once", () => {
    const { asks } = follow(along([-22, -7], [-24, -100]));
    assert.ok(asks.includes("take"));
    assert.equal(asks.filter((ask) => ask === "putBack").length, 1);
    assert.equal(asks.at(-1), "nothing");
  });

  test("that the browser takes away puts the old number back", () => {
    const { slide } = follow(along([60, 0]));
    assert.equal(slide.cancel(), "putBack");
    assert.equal(slide.moveTo(90, 0), "nothing");
  });

  test("that hardly moves is a tap, and sets nothing by itself", () => {
    // The first step of the owner's phone is up to 2.75 points long.
    const { slide, asks } = follow([[2.2, -1.65], [2.75, 0], [5, -6]]);
    assert.deepEqual([...new Set(asks)], ["nothing"]);
    assert.equal(slide.isTap(120), true);
    assert.equal(slide.isTap(700), false, "a thumb that rests there");
  });
});

test("the number at a place on the line", () => {
  const line = { left: 100, width: 320.8 };
  const at = (share, scale) => numberAt(100 + 10.4 + share * 300, line, 20.8, scale);
  const tilt = { min: 0.5, max: 10, step: 0.1 };
  assert.deepEqual([0, 0.51, 0.8, 1].map((share) => at(share, tilt)), [0.5, 5.3, 8.1, 10]);
  assert.equal(at(2.5 / 9.5, tilt), 3);
  assert.deepEqual([-1, 2].map((share) => at(share, tilt)), [0.5, 10]);
  assert.deepEqual([0.26, 0.5].map((share) => at(share, { min: 30, max: 300, step: 5 })), [100, 165]);
  assert.equal(at(0.57, { min: 0, max: 1, step: 0.01 }), 0.57);
  // A browser's slider stops at the last whole step.
  assert.equal(at(1, { min: 0, max: 10, step: 4 }), 8);
});
