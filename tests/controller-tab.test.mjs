// The rules behind the Controller tab: buttons that trade places, how a stick rests, the words.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { giveButton } = await loadModule("/src/game/settings/pad/own-buttons.ts");
const { RestMeasure } = await loadModule("/src/game/settings/pad/measure-rest.ts");
const { controllerName } = await loadModule("/src/game/settings/pad/pad-words.ts");
const { padName } = await loadModule("/src/game/input/pad/pad-names.ts");
const { catchButton } = await loadModule("/src/game/settings/pad/catch-button.ts");
const { padMenus } = await loadModule("/src/game/input/pad/pad-menus.ts");
const {
  DEFAULT_PAD_SETTINGS, getPadLayout, PAD_ACTIONS, PAD_LAYOUTS, PAUSE_BUTTON, readPadSettings,
} = await loadModule("/src/game/input/pad/pad-settings.ts");
const { PAD_BUTTONS } = await loadModule("/src/game/input/pad/pad-state.ts");
const { createRandom } = await loadModule("/src/sim/random.ts");
const { assistNote } = await loadModule("/src/game/input/device-words.ts");

const rest = (over = {}) => ({ values: PAD_BUTTONS.map(() => 0), leftX: 0, leftY: 0, rightX: 0, rightY: 0, ...over });

describe("Controller tab", () => {
  const before = padMenus.current;
  afterEach(() => { padMenus.current = before; });

  test("a button that is taken trades places, and the layout is the player's own", () => {
    const next = giveButton(DEFAULT_PAD_SETTINGS, "jump", "east");
    const was = PAD_LAYOUTS.standard;
    const loser = PAD_ACTIONS.find((action) => was[action] === "east");
    assert.equal(next.layout, "own");
    assert.equal(getPadLayout(next).jump, "east");
    assert.equal(getPadLayout(next)[loser], was.jump);
    assert.equal(DEFAULT_PAD_SETTINGS.layout, "standard");
    assert.equal(giveButton(DEFAULT_PAD_SETTINGS, "jump", was.jump), DEFAULT_PAD_SETTINGS);
    assert.equal(giveButton(DEFAULT_PAD_SETTINGS, "jump", PAUSE_BUTTON), DEFAULT_PAD_SETTINGS);
  });

  test("from Thumbs stay it goes on with that layout", () => {
    const next = getPadLayout(giveButton({ ...DEFAULT_PAD_SETTINGS, layout: "thumbs" }, "fire", "l2"));
    for (const action of PAD_ACTIONS) {
      if (!["r2", "l2"].includes(PAD_LAYOUTS.thumbs[action])) assert.equal(next[action], PAD_LAYOUTS.thumbs[action]);
    }
  });

  test("random picks: every action keeps a button of its own, and a save brings the same back", () => {
    const random = createRandom(5);
    let pad = DEFAULT_PAD_SETTINGS;
    for (let i = 0; i < 2000; i += 1) {
      pad = giveButton(pad, PAD_ACTIONS[Math.floor(random() * PAD_ACTIONS.length)], PAD_BUTTONS[Math.floor(random() * PAD_BUTTONS.length)]);
      const used = PAD_ACTIONS.map((action) => getPadLayout(pad)[action]);
      assert.equal(new Set(used).size, PAD_ACTIONS.length);
      assert.ok(!used.includes(PAUSE_BUTTON));
    }
    assert.deepEqual(getPadLayout(readPadSettings(JSON.parse(JSON.stringify(pad)))), getPadLayout(pad));
  });

  const measured = (...states) => {
    const measure = new RestMeasure();
    for (const state of states) measure.see(rest(state));
    return measure.result();
  };

  test("Measure: twice the largest rest, never under the start values, never over 25%", () => {
    const { deadLeft, deadRight } = DEFAULT_PAD_SETTINGS;
    assert.deepEqual(measured({}), { state: "done", deadLeft, deadRight, loose: null });
    assert.deepEqual(measured({ leftX: 0.07 }, { rightX: 0.03, rightY: 0.04 }, {}), { state: "done", deadLeft: 0.14, deadRight: 0.1, loose: null });
    assert.deepEqual(measured({ leftX: 0.2, rightY: -0.2 }), { state: "done", deadLeft: 0.25, deadRight: 0.25, loose: "both" });
    assert.equal(measured({ rightY: -0.2 }).loose, "right");
    assert.deepEqual(measured({ leftY: 0.9 }), { state: "held" });
  });

  test("a row that waits gets the press, the menu does not; it has the controller back when all is let go", () => {
    const menu = [];
    const own = { open: () => "all", press: (button) => menu.push(button), step: () => menu.push("step") };
    padMenus.current = own;
    const got = [];
    const letGo = catchButton((button) => got.push(button));
    padMenus.current.press("south", 0);
    padMenus.current.step(rest(), 0);
    assert.equal(padMenus.current.open(), "all");
    letGo();
    padMenus.current.press("south", 0);
    const held = rest();
    held.values[0] = 1;
    padMenus.current.step(held, 0);
    padMenus.current.step(rest({ leftX: 0.9 }), 0);
    assert.notEqual(padMenus.current, own);
    padMenus.current.step(rest(), 0);
    assert.equal(padMenus.current, own);
    assert.deepEqual([got, menu], [["south"], []]);
  });

  test("two rows one after the other: the menu still comes back", () => {
    padMenus.current = before;
    const first = catchButton(() => undefined);
    first();
    const second = catchButton(() => undefined);
    second();
    for (let i = 0; i < 3; i += 1) padMenus.current.step(rest(), 0);
    assert.equal(padMenus.current, before);
  });

  test("every button has a word of its own with all three pictures", () => {
    for (const pictures of ["letters", "shapes", "dots"]) {
      const words = PAD_BUTTONS.map((button) => padName(button, pictures));
      assert.ok(words.every(Boolean));
      assert.equal(new Set(words).size, PAD_BUTTONS.length);
    }
  });

  test("the controller's name", () => {
    const names = {
      "Xbox 360 Controller (XInput STANDARD GAMEPAD)": "Xbox controller",
      "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)": "PS5 controller",
      "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)": "PS4 controller",
      "USB Gamepad (Vendor: 1234 Product: 5678)": "Controller",
    };
    for (const [id, name] of Object.entries(names)) assert.equal(controllerName(id), name);
  });

  test("what stands behind a best score", () => {
    assert.deepEqual([undefined, "off", "light", "strong"].map(assistNote), ["", ", no assist", ", Light", ", Strong"]);
  });
});
