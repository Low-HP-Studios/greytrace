// The two helps for the thumb, with the real movement: a slide on a tap, and a held jump that kicks off a wall.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { makeGlass, MM } from "./made-glass.mjs";

const { handSettings, setHandSettings } = await loadModule("/src/game/input/hand-settings.ts");
const { DEFAULT_TOUCH_SETTINGS } = await loadModule("/src/game/settings/touch/touch-settings.ts");
const { TOUCH } = await loadModule("/src/game/input/touch/touch-numbers.ts");
const use = (touch) => setHandSettings({ ...handSettings, touch: { ...DEFAULT_TOUCH_SETTINGS, ...touch } });

/** Straight ahead is -z. */
const wall = (noClimb, atZ = -14) => ({ center: [0, 3, atZ], size: [12, 6, 1], noClimb });
const X = 150;
const Y = 270;
/** Up to a full sprint, the thumb still on the stick. */
function sprint(made, ms = 600) {
  made.down(1, X, Y);
  made.move(1, X, Y - 13 * MM);
  made.pass(ms);
}
const tap = (made, place, ms = 70) => {
  made.press(2, place);
  made.pass(ms);
  made.up(2);
};
const count = (made, type) => made.kinds().filter((kind) => kind === type).length;

describe("touch: helps", () => {
  afterEach(() => use({}));

  for (const fps of [30, 60, 144]) {
    test(`a tap on crouch slides to the end, then he runs on, at ${fps} frames`, () => {
      const made = makeGlass({ fps });
      sprint(made);
      tap(made, "crouch");
      let slid = 0;
      made.pass(4000, (view) => { slid += view.mode === "slide" ? 1000 / fps : 0; });
      assert.equal(count(made, "slideStarted"), 1);
      assert.ok(slid > 900, `${slid} ms`);
      assert.ok(!made.hands.held("crouch") && made.sim.view.speed > 8.5, `${made.sim.view.speed}`);
    });

    test(`a held jump pushes off the wall at the touch, at ${fps} frames`, () => {
      const made = makeGlass({ fps, blocks: [wall(true)] });
      sprint(made, 1150);
      made.press(2, "jump");
      made.pass(900);
      const kick = made.moves.find(({ type }) => type === "kicked");
      assert.ok(kick, made.kinds().join(" "));
      assert.equal(kick.quality, 1);
      assert.equal(count(made, "kicked"), 1);
      assert.ok(made.sim.view.vz > 3 || made.sim.view.grounded);
    });
  }

  test("a tap on crouch with the thumb off the stick stays down, and the next one stands up", () => {
    const made = makeGlass();
    sprint(made);
    made.press(2, "crouch");
    made.up(1);
    made.pass(70);
    made.up(2);
    made.pass(3500);
    assert.ok(made.sim.view.crouched);
    tap(made, "crouch");
    made.pass(300);
    assert.ok(!made.sim.view.crouched);
  });

  test("a sprint gets him up from a tapped crouch", () => {
    const made = makeGlass();
    tap(made, "crouch");
    made.pass(400);
    assert.ok(made.sim.view.crouched);
    sprint(made);
    assert.ok(!made.sim.view.crouched && made.sim.view.speed > 8, `${made.sim.view.speed}`);
  });

  test("a second tap ends the slide early", () => {
    const made = makeGlass();
    sprint(made);
    tap(made, "crouch");
    made.pass(300);
    tap(made, "crouch");
    made.pass(60);
    assert.ok(made.sim.view.mode !== "slide" && !made.hands.held("crouch"));
  });

  test("a jump out of the slide is a slide jump, and he does not land crouched", () => {
    const made = makeGlass();
    sprint(made);
    tap(made, "crouch");
    made.pass(200);
    tap(made, "jump", 60);
    made.pass(1200);
    const jump = made.moves.find(({ type }) => type === "jumped");
    assert.ok(jump.flag, "out of a slide");
    assert.ok(!made.hands.held("crouch") && !made.sim.view.crouched);
    assert.equal(count(made, "slideStarted"), 1);
  });

  test("crouch and jump together off a wall is still the high kick", () => {
    const made = makeGlass({ blocks: [wall(true)] });
    sprint(made, 1150);
    tap(made, "jump", 60);
    while (!made.sim.view.wall.touching && made.ms < 4000) made.pass(8);
    made.press(2, "crouch");
    made.press(3, "jump");
    made.pass(100);
    assert.ok(made.moves.find(({ type }) => type === "kicked")?.crouched);
    assert.ok(!TOUCH.crouchAfterJumpMs || made.hands.held("crouch"), "the finger still holds it");
  });

  test("no push while he climbs, on a wall that lets him", () => {
    const made = makeGlass({ blocks: [wall(false)] });
    sprint(made, 1150);
    made.press(2, "jump");
    made.pass(900);
    assert.equal(count(made, "kicked"), 0);
    assert.equal(count(made, "climbStarted"), 1);
  });

  test("switched off, a held jump is one jump", () => {
    use({ holdJumpKicks: false });
    const made = makeGlass({ blocks: [wall(true)] });
    sprint(made, 1150);
    made.press(2, "jump");
    made.pass(900);
    assert.equal(count(made, "kicked"), 0);
    assert.equal(count(made, "jumped"), 1);
  });

  test("a jump that was only tapped does not kick", () => {
    const made = makeGlass({ blocks: [wall(true)] });
    sprint(made, 1150);
    tap(made, "jump", 60);
    made.pass(900);
    assert.ok(count(made, "wallTouched") === 1 && count(made, "kicked") === 0);
  });

  test("held on the ground beside a wall it does nothing", () => {
    const made = makeGlass();
    made.press(2, "jump");
    made.pass(3000);
    assert.equal(count(made, "jumped"), 1);
  });
});
