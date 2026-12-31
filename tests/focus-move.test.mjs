// The menus by controller: which control comes next, layers over each other, and what a press does.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { makePage } from "./made-page.mjs";

const { padMenus } = await loadModule("/src/game/input/pad/pad-menus.ts");
const simpleMenus = padMenus.current;
const { PadFocus, padFocus } = await loadModule("/src/game/input/focus/focus-move.ts");
const inGame = padMenus.current;
// All test files share one process, and the tests of the controller have no page to walk over.
padMenus.current = simpleMenus;
const { findNext } = await loadModule("/src/game/input/focus/find-neighbour.ts");
const { createPadState, PAD_BUTTON_INDEX } = await loadModule("/src/game/input/pad/pad-state.ts");
const { PAD } = await loadModule("/src/game/input/pad/pad-numbers.ts");
const { whoAsks } = await loadModule("/src/game/input/who-asks.ts");
const { getPadPicture, padName } = await loadModule("/src/game/input/pad/pad-names.ts");
const { DEFAULT_PAD_SETTINGS, PAD_LAYOUTS } = await loadModule("/src/game/input/pad/pad-settings.ts");

describe("menus by controller", () => {
  let made;
  let focus;
  let device;
  let now;
  beforeEach(() => {
    made = makePage();
    device = "pad";
    now = 1000;
    focus = new PadFocus(() => device);
  });
  afterEach(() => made.takeDown());

  /** One reading with these buttons down. */
  const read = (held = [], after = 8, sticks = {}) => {
    const state = createPadState();
    for (const name of held) state.values[PAD_BUTTON_INDEX[name]] = 1;
    now += after;
    focus.step(Object.assign(state, sticks), now);
  };
  const tap = (name) => {
    read();
    read([name]);
    read();
  };
  const layer = (root, more = {}) => ({ id: "page", level: 0, root: () => root, start: "*", ...more });
  /** Two rows of three. */
  const grid = () => made.box("div", "grid").add(
    ...["a", "b", "c", "d", "e", "f"].map((name, i) => made.button(name, [(i % 3) * 100, Math.floor(i / 3) * 50, 90, 40])),
  );

  test("the game's menus get the controller", () => {
    assert.equal(inGame, padFocus);
  });

  test("opening goes to the start, and the d-pad from there", () => {
    const root = grid();
    root.children[1].classes.push("first");
    focus.add(layer(root, { start: ".first" }));
    read();
    assert.equal(made.at(), "b");
    const way = [];
    for (const direction of ["right", "right", "down", "left", "left", "up"]) {
      tap(direction);
      way.push(made.at());
    }
    assert.equal(way.join(""), "ccfeda");
  });

  test("the buttons that are held are named by the button they lie on", () => {
    const { standard } = PAD_LAYOUTS;
    const own = { ...DEFAULT_PAD_SETTINGS, layout: "own", buttons: { ...standard, melee: "r3", zoomOrView: "left", botLevel: "up", inspect: "right" } };
    for (const [settings, melee, level] of [[DEFAULT_PAD_SETTINGS, "left", "right"], [own, "r3", "up"]]) {
      assert.deepEqual(["melee", "botLevel", "help"].map((action) => getPadPicture(action, settings)), [melee, level, level]);
    }
  });

  test("with the mouse nobody touches the focus", () => {
    device = "mouse";
    focus.add(layer(grid()));
    tap("right");
    focus.press("south");
    assert.equal(made.page.activeElement, made.page.body);
  });

  test("whoever goes on with the controller stays on the control he clicked", () => {
    const root = grid();
    focus.add(layer(root));
    root.children[4].focus();
    read();
    assert.equal(made.at(), "e");
  });

  test("a press is a real click, and it is said whose", () => {
    const root = grid();
    let asked = null;
    root.children[0].onclick = () => { asked = whoAsks(); };
    focus.add(layer(root));
    focus.press("south");
    assert.equal(root.children[0].clicks, 1);
    assert.equal(asked, "pad");
    focus.press("north");
    assert.equal(root.children[0].clicks, 1);
  });

  test("the highest layer gets every button, and closing goes back to the same control", () => {
    const below = grid();
    const above = made.box("div", "window").add(made.button("resume", [0, 0, 50, 20]), made.button("quit", [0, 30, 50, 20]));
    let closed = 0;
    focus.add(layer(below, { buttons: { east: () => assert.fail("the page below heard it") } }));
    read();
    tap("right");
    const top = focus.add(layer(above, { id: "settings", level: 3, buttons: { east: () => { closed += 1; } } }));
    read();
    assert.equal(made.at(), "resume");
    tap("right");
    assert.equal(made.at(), "resume", "nothing behind it can be reached");
    focus.press("east");
    assert.equal(closed, 1);
    focus.remove(top);
    read();
    assert.equal(made.at(), "b");
  });

  test("a direction held while something opens does not count there", () => {
    focus.add(layer(grid()));
    read();
    read(["right"]);
    assert.equal(made.at(), "b");
    const window = made.box("div", "window").add(...[0, 1, 2].map((i) => made.button(`w${i}`, [i * 100, 0, 90, 40])));
    focus.add(layer(window, { level: 3 }));
    for (let i = 0; i < 300; i += 1) read(["right"]);
    assert.equal(made.at(), "w0");
    tap("right");
    assert.equal(made.at(), "w1");
  });

  test("a page remembers its control while the menu is open, and forgets it after", () => {
    const first = focus.add(layer(grid(), { id: "guns" }));
    read();
    tap("down");
    tap("right");
    assert.equal(made.at(), "e");
    focus.remove(first);
    const second = focus.add(layer(grid(), { id: "guns" }));
    read();
    assert.equal(made.at(), "e", "built anew, the same name");
    focus.remove(second);
    focus.forgetPages();
    focus.add(layer(grid(), { id: "guns" }));
    read();
    assert.equal(made.at(), "a");
  });

  test("a control that vanishes gives the focus to the start", () => {
    const root = grid();
    focus.add(layer(root));
    read();
    tap("right");
    root.children[1].remove();
    read();
    assert.equal(made.at(), "a");
  });

  test("a start with nothing to stand on: the first control there is", () => {
    focus.add(layer(grid(), { start: ".empty" }));
    read();
    assert.equal(made.at(), "a");
  });

  test("a question starts at its harmless answer, and back is that answer", () => {
    const root = grid();
    focus.add(layer(root, { buttons: { east: () => assert.fail("the page went back") } }));
    read();
    const yes = made.button("Delete", [0, 200, 90, 40]);
    const no = made.button("Keep them", [100, 200, 90, 40]);
    const question = made.box("div", "", [0, 200, 300, 40], { role: "alertdialog" }).add(yes, no);
    root.add(question);
    read();
    assert.equal(made.at(), "Keep them");
    tap("up");
    assert.equal(made.at(), "Keep them");
    focus.press("east");
    assert.deepEqual([yes.clicks, no.clicks], [0, 1]);
    question.remove();
    read();
    assert.equal(made.at(), "a");
    yes.attributes["data-safe"] = "";
    root.add(question);
    read();
    assert.equal(made.at(), "Delete", "data-safe says which one it is");
  });

  test("a held direction: one step, a wait, then a steady run", () => {
    const row = made.box("div", "").add(...Array.from({ length: 30 }, (_, i) => made.button(String(i), [i * 100, 0, 90, 40])));
    focus.add(layer(row));
    read();
    read(["right"]);
    assert.equal(made.at(), "1");
    read(["right"], PAD.repeatFirstMs - 10);
    assert.equal(made.at(), "1");
    read(["right"], 10);
    assert.equal(made.at(), "2");
    read(["right"], PAD.repeatMs);
    read(["right"], PAD.repeatMs);
    assert.equal(made.at(), "4");
  });

  test("the stick is an arrow, too, and near the corner it does not go to and fro", () => {
    focus.add(layer(grid()));
    read();
    read([], 8, { leftX: 0.7, leftY: -0.1 });
    assert.equal(made.at(), "b");
    read([], 8, { leftX: 0.6, leftY: -0.65 });
    read([], 8, { leftX: 0.65, leftY: -0.6 });
    assert.equal(made.at(), "b");
    read([], 8, { leftX: 0.3, leftY: -0.9 });
    assert.equal(made.at(), "e");
  });

  test("on the card of a challenge both sticks are still the player's", () => {
    focus.add(layer(grid(), { level: 1 }));
    read();
    read([], 8, { leftX: 1 });
    assert.equal(made.at(), "a");
    tap("right");
    assert.equal(made.at(), "b");
  });

  test("a slider steps to the side, faster after a while, and the page hears of it", () => {
    const slider = made.slider("volume", [0, 0, 300, 20]);
    const beside = made.button("beside", [310, 0, 40, 20], { class: "range-step-btn" });
    const under = made.button("under", [250, 40, 40, 20]);
    let heard = 0;
    slider.addEventListener("input", () => { heard += 1; });
    focus.add(layer(made.box("div", "").add(slider, beside, under)));
    read();
    tap("right");
    tap("right");
    tap("left");
    assert.deepEqual([slider.value, heard], ["51", 3]);
    read();
    read(["right"]);
    read(["right"], PAD.sliderFastAfterMs);
    assert.equal(slider.value, String(52 + PAD.sliderFast));
    slider.value = "100";
    heard = 0;
    tap("right");
    assert.equal(heard, 0, "at its end nothing changes");
    tap("down");
    assert.equal(made.at(), "under", "the small buttons beside a slider are left out");
  });

  test("what cannot be used is left out", () => {
    const root = grid();
    root.children[1].disabled = true;
    root.children[2].shown = false;
    root.children[4].attributes.inert = "";
    root.children[5].attributes["data-needs-mouse"] = "";
    focus.add(layer(root));
    read();
    tap("right");
    assert.equal(made.at(), "a");
    tap("down");
    assert.equal(made.at(), "d");
    tap("right");
    assert.equal(made.at(), "d");
  });

  test("the right stick scrolls the page", () => {
    const root = grid();
    root.scrolls = true;
    Object.assign(root, { scrollHeight: 900, clientHeight: 300 });
    focus.add(layer(root));
    read();
    for (let i = 0; i < 100; i += 1) read([], 10, { rightY: -1 });
    assert.ok(Math.abs(root.scrolled - PAD.scrollSpeed) < PAD.scrollSpeed * 0.02, `${root.scrolled}`);
  });
});

test("next control: by the edges, in the same scrolled part first, the same row before a nearer one beside it", () => {
  const box = (name, left, top, width, height) => ({ name, getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height }) });
  const wide = box("wide", 0, 0, 800, 40);
  const small = box("small", 760, 60, 40, 20);
  const far = box("far", 0, 300, 40, 20);
  const beside = box("beside", 300, 45, 40, 20);
  const next = (from, direction, all, isNear) => findNext(all, from.getBoundingClientRect(), direction, isNear)?.name;
  assert.equal(next(wide, "down", [small, far]), "small");
  assert.equal(next(small, "down", [far]), "far", "nothing right below: what is off to the side");
  assert.equal(next(far, "up", [wide, beside]), "wide");
  assert.equal(next(wide, "down", [beside, small], (one) => one === small), "small");
  assert.equal(next(wide, "up", [small, far]), undefined);
});

test("next control in the settings: up and down go from line to line, and pass no button at the end of one", () => {
  const box = (name, left, top, width, height, row) => ({ name, row, getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height }) });
  const line = (left = 0, width = 800) => ({ left, right: left + width, top: 0, bottom: 0 });
  const slider = box("slider", 0, 0, 500, 40, line());
  const measure = box("measure", 700, 80, 100, 30, line());
  const chips = [box("one", 400, 150, 60, 30, line()), box("two", 560, 150, 60, 30, line())];
  const list = [box("left", 200, 220, 150, 40, line(0, 390)), box("right", 600, 220, 150, 40, line(410, 390))];
  const all = [slider, measure, ...chips, ...list];
  const next = (from, direction) =>
    findNext(all.filter((one) => one !== from), from.getBoundingClientRect(), direction, undefined, { row: from.row, rowOf: ({ row }) => row })?.name;
  const [one, two] = chips;
  assert.deepEqual(["down", "up"].map((way) => next(measure, way)), ["two", "slider"]);
  assert.deepEqual(["down", "up"].map((way) => next(one, way)), ["left", "measure"]);
  assert.equal(next(two, "down"), "right");
  assert.equal(next(slider, "down"), "measure");
  assert.equal(next(one, "right"), "two");
});

test("pictures: the button that does it, with own buttons, swapped sticks and sprint by push", () => {
  const own = { ...DEFAULT_PAD_SETTINGS, layout: "own", buttons: { ...DEFAULT_PAD_SETTINGS.buttons, jump: "r3" } };
  assert.equal(getPadPicture("jump", DEFAULT_PAD_SETTINGS), "south");
  assert.equal(getPadPicture("jump", own), "r3");
  assert.equal(getPadPicture("sprint", DEFAULT_PAD_SETTINGS), "l3");
  assert.equal(getPadPicture("sprint", { ...DEFAULT_PAD_SETTINGS, sprint: "push", swapSticks: true }), "rightStick");
  assert.equal(getPadPicture("pause", own), "menu");
  for (const set of ["letters", "shapes", "dots"]) {
    for (const picture of [...Object.keys(PAD_BUTTON_INDEX), "leftStick", "rightStick", "dpad"]) assert.ok(padName(picture, set), `${set} ${picture}`);
  }
});
