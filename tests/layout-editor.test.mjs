// The player's own button layouts: what is saved, what each change does, and the fingers of the editor. No page.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { PHONE } from "./made-glass.mjs";

const { coveredShare, placeSpot, spotAt } = await loadModule("/src/sim/input/touch/layout.ts");
const touch = await loadModule("/src/game/settings/touch/touch-settings.ts");
const { DEFAULT_TOUCH_SETTINGS, getLayoutName, readTouchSettings, TOUCH_PLACES } = touch;
const edits = await loadModule("/src/game/settings/touch/layout-edit.ts");
const { canRemove, getMissing, getPlaceName, LayoutEdit, opacityFromShown, partsOf, shownOpacity } = edits;
const { getMoreButtons, getSeenShare, getTouchLayout, placePlates, READY_LAYOUTS, splitPlates } = await loadModule("/src/game/input/touch/layouts.ts");
const { EditHand } = await loadModule("/src/game/phone/editor/edit-hand.ts");
const { isClear, placePanel } = await loadModule("/src/game/phone/editor/panel-place.ts");
const { handSettings } = await loadModule("/src/game/input/hand-settings.ts");
const { TouchPlay } = await loadModule("/src/game/input/touch/touch-play.ts");
const { TOUCH } = await loadModule("/src/game/input/touch/touch-numbers.ts");
const { Hands } = await loadModule("/src/game/input/hands.ts");
const { readSettingsProfile } = await loadModule("/src/game/settings/settings-storage.ts");

const start = (parts = {}, area = PHONE) => {
  const edit = new LayoutEdit({ ...partsOf(DEFAULT_TOUCH_SETTINGS), ...parts });
  edit.lay(area);
  return edit;
};
const at = (edit, place) => edit.view.placed.find((one) => one.place === place);
const near = (value, wanted, by, text) => assert.ok(Math.abs(value - wanted) <= by, `${text ?? ""} ${value}, not ${wanted}`);

describe("saved layouts", () => {
  test("a save from before the editor plays as it did", () => {
    const read = readTouchSettings({ layout: "three", size: 1.2, opacity: 0.5 });
    assert.equal(read.layout, "three");
    assert.deepEqual(read.ownAbout.own1, { name: "", from: "two" });
    assert.equal(getSeenShare(read, "fire"), 0.5);
    assert.equal(getSeenShare(read, "plates"), 1);
  });

  test("whatever stands there becomes something one can play with", () => {
    const broken = [
      null, 7, "own1", [], { layout: "own1" }, { layout: "own2", own: { own2: { fire: {} } } }, { own: 4, ownAbout: "x" },
      { ownAbout: { own1: { name: 5, from: "five" }, own2: null } },
    ];
    for (const raw of broken) {
      const read = readTouchSettings(raw);
      assert.equal(read.layout, "two", JSON.stringify(raw));
      for (const place of ["stick", "fire", "aim", "pause"]) assert.ok(getTouchLayout(read)[place], place);
      assert.equal(read.ownAbout.own1.from, "two");
      assert.equal(read.ownAbout.own1.name, "");
    }
  });

  test("numbers out of bounds, unknown places and long names are put right", () => {
    const own1 = {
      ...READY_LAYOUTS.two, plates: { fromX: "left", x: 9999, fromY: "top", y: -4, size: 900, opacity: "much", look: 1, press: "never" }, rocket: READY_LAYOUTS.two.fire,
    };
    const read = readTouchSettings({ layout: "own1", own: { own1 }, ownAbout: { own1: { name: "  my \n very   long layout name ", from: "four" } } });
    const { plates } = read.own.own1;
    assert.equal(read.layout, "own1");
    assert.equal(plates.size, 12);
    assert.equal(plates.x, 170);
    assert.equal(plates.y, 6);
    assert.equal(plates.opacity, 1);
    assert.equal("rocket" in read.own.own1, false);
    assert.equal(read.ownAbout.own1.name, "my very long l");
    assert.equal(read.ownAbout.own1.from, "four");
  });

  test("goes through the profile text whole", () => {
    const edit = start();
    edit.put("fire", 500, 200, 15);
    edit.put("plates", 300, 60);
    edit.setButton("aim", { look: false, press: "hold", opacity: 1.3 });
    edit.add("unarm");
    edit.rename("own1", "Claw");
    const settings = { ...DEFAULT_TOUCH_SETTINGS, ...edit.view.parts };
    const profile = readSettingsProfile(JSON.stringify({ settings: { touch: settings } }));
    assert.ok(profile);
    assert.deepEqual(readTouchSettings(JSON.parse(JSON.stringify(settings))), settings);
    assert.equal(getLayoutName(settings, "own1"), "Claw");
    assert.equal(getLayoutName(settings, "own2"), "My layout 2");
  });
});

describe("places on the glass", () => {
  test("a point becomes a place, and the place that point again, on both sides", () => {
    for (const mirror of [false, true]) {
      for (const perMm of [4.23, 6.04, 8.46]) {
        for (let x = 60; x < 790; x += 73) {
          for (let y = 14; y < 360; y += 49) {
            const size = 2;
            const spot = { ...spotAt(x, y, PHONE, perMm, mirror), size };
            const back = placeSpot("fire", spot, PHONE, perMm, mirror);
            const half = (size * perMm) / 2;
            near(back.x, Math.min(PHONE.right - half, Math.max(PHONE.left + half, x)), perMm * 0.051, `x ${x}`);
            near(back.y, Math.min(PHONE.bottom - half, Math.max(PHONE.top + half, y)), perMm * 0.051, `y ${y}`);
          }
        }
      }
    }
  });

  test("how much of the smaller one is covered", () => {
    const circle = (x, y, half) => ({ place: "a", x, y, halfW: half, halfH: half, round: true });
    assert.equal(coveredShare(circle(0, 0, 20), circle(41, 0, 20)), 0);
    // The corners of two boxes would touch here, the circles do not.
    assert.equal(coveredShare(circle(0, 0, 20), circle(30, 30, 20)), 0);
    assert.equal(coveredShare(circle(0, 0, 10), circle(5, 0, 40)), 1);
    near(coveredShare(circle(0, 0, 20), circle(16.2, 0, 20)), 0.5, 0.05);
    const plate = { place: "b", x: 0, y: 0, halfW: 60, halfH: 20, round: false };
    near(coveredShare(circle(60, 0, 20), plate), 0.5, 0.05);
  });

  test("the plates of the guns stay where they were until he moves them, and keep their form", () => {
    for (const mirror of [false, true]) {
      const parts = { ...partsOf(DEFAULT_TOUCH_SETTINGS), mirror };
      const plates = placePlates(PHONE, TOUCH.perMm, parts);
      for (const isShort of [false, true]) {
        const [long, short] = splitPlates(plates, isShort);
        near(long.x + long.halfW + TOUCH.perMm, short.x - short.halfW, 0.01);
        near(short.x + short.halfW, plates.x + plates.halfW, 0.01);
      }
    }
    const edit = start();
    const before = at(edit, "plates");
    edit.setButton("plates", { look: false, opacity: 0.5 });
    near(at(edit, "plates").x, before.x, 0.4);
    near(at(edit, "plates").y, before.y, 0.4);
    // Over the edge it stays whole on the glass.
    edit.put("plates", 0, 0);
    near(at(edit, "plates").x - at(edit, "plates").halfW, PHONE.left, 0.01);
  });
});

describe("changing a layout", () => {
  test("a ready one stays, the change is in a copy in the first free place", () => {
    const edit = start({ layout: "three" });
    const ready = structuredClone(READY_LAYOUTS.three);
    edit.put("fire", 400, 200);
    const { parts } = edit.view;
    assert.equal(parts.layout, "own1");
    assert.equal(parts.ownAbout.own1.from, "three");
    assert.deepEqual(READY_LAYOUTS.three, ready);
    near(at(edit, "fire").x, 400, 0.4);
    assert.deepEqual(Object.keys(parts.own.own1).sort(), Object.keys(ready).sort());
    edit.pick("four");
    edit.put("fire", 400, 200);
    assert.equal(edit.view.parts.layout, "own2");
  });

  test("with all three places taken it asks, and changes nothing", () => {
    const own = { own1: READY_LAYOUTS.two, own2: READY_LAYOUTS.two, own3: READY_LAYOUTS.four };
    const edit = start({ own });
    const { parts } = edit.view;
    assert.equal(edit.put("fire", 400, 200), false);
    assert.equal(edit.view.parts, parts);
    assert.equal(edit.view.page, "layouts");
    assert.equal(edit.view.isFull, true);
    edit.add("unarm");
    assert.equal(edit.view.parts, parts);
    edit.pick("own2");
    assert.equal(edit.view.isFull, false);
    assert.equal(edit.put("fire", 400, 200), true);
  });

  test("a slider is one step back, two sliders are two", () => {
    const edit = start();
    for (const size of [10, 11, 12, 13]) edit.setButton("fire", { size }, "size");
    edit.setButton("fire", { opacity: 0.5 }, "opacity");
    edit.settle();
    edit.setButton("fire", { opacity: 0.4 }, "opacity");
    edit.undo();
    assert.equal(edit.layout.fire.opacity, 0.5);
    edit.undo();
    assert.equal(edit.layout.fire.size, 13);
    edit.undo();
    assert.equal(edit.view.parts.layout, "two");
    assert.equal(edit.view.parts.own.own1, null);
    assert.equal(edit.view.canUndo, false);
    edit.undo();
  });

  test("reset gives back the layout it began with, and can be undone", () => {
    const edit = start({ layout: "four", size: 1.3, opacity: 0.4 });
    edit.put("jump", 300, 100);
    edit.remove("crouch");
    edit.reset();
    assert.deepEqual(edit.layout, READY_LAYOUTS.four);
    assert.equal(edit.view.parts.size, 1);
    assert.equal(edit.view.parts.opacity, 0.7);
    edit.undo();
    assert.equal(edit.layout.crouch, undefined);
    assert.equal(edit.view.parts.size, 1.3);
  });

  test("what play needs cannot be taken away, anything else can and comes back", () => {
    const edit = start();
    for (const place of ["stick", "fire", "aim", "pause", "plates"]) {
      assert.equal(canRemove(place), false, place);
      edit.remove(place);
    }
    assert.equal(edit.view.parts.layout, "two");
    edit.select("jump");
    edit.remove("jump");
    assert.equal(edit.view.selected, null);
    assert.ok(getMissing(edit.layout).includes("jump"));
    edit.add("jump");
    assert.deepEqual(edit.layout.jump, READY_LAYOUTS.two.jump);
    assert.equal(edit.view.selected, "jump");
  });

  test("every place is offered by itself, with a name, and finds room", () => {
    const never = ["sprint", "primary", "sidearm", "zoomOrView", "help"];
    for (const layout of ["two", "three", "four"]) {
      const edit = start({ layout });
      const all = new Set([...getMissing(edit.layout), ...Object.keys(edit.layout)]);
      assert.deepEqual(TOUCH_PLACES.filter((place) => !all.has(place) && place !== "plates").sort(), [...never].sort());
      for (const place of TOUCH_PLACES) assert.notEqual(getPlaceName(place), place);
      for (const place of getMissing(edit.layout)) {
        edit.add(place);
        assert.deepEqual(edit.view.covered, [], `${layout} ${place}`);
      }
      assert.equal(getMissing(edit.layout).length, 0);
      // All of it can be saved.
      assert.deepEqual(readTouchSettings({ ...DEFAULT_TOUCH_SETTINGS, ...edit.view.parts }).own, edit.view.parts.own);
    }
  });

  test("two buttons on each other by half are named, ready layouts have none", () => {
    for (const layout of ["two", "three", "four"]) assert.deepEqual(start({ layout }).view.covered, []);
    const edit = start();
    const fire = at(edit, "fire");
    edit.put("reload", fire.x + 4, fire.y);
    assert.ok(edit.view.covered.some((pair) => pair.includes("fire") && pair.includes("reload")));
  });

  test("the eye button is moved, faded, taken off and put back like any other, and saved", () => {
    for (const layout of ["two", "three", "four"]) {
      const edit = start({ layout });
      assert.equal(edits.canTurnView("lookAround"), false, "its finger turns the view as it is");
      edit.put("lookAround", 500, 150, 10);
      edit.setButton("lookAround", { opacity: 0.5 });
      near(at(edit, "lookAround").x, 500, 0.4);
      const read = readTouchSettings(JSON.parse(JSON.stringify({ ...DEFAULT_TOUCH_SETTINGS, ...edit.view.parts })));
      assert.deepEqual(read.own.own1.lookAround, { ...READY_LAYOUTS[layout].lookAround, ...edit.layout.lookAround, size: 10, opacity: 0.5, press: "hold" });
      const play = new TouchPlay(new Hands(), () => null);
      const before = handSettings.touch;
      handSettings.touch = read;
      play.lay(PHONE, []);
      handSettings.touch = before;
      near(play.placed.find(({ place }) => place === "lookAround").x, 500, 0.4);
      assert.ok(play.placed.find(({ place }) => place === "lookAround").round);
      edit.remove("lookAround");
      assert.equal(edit.layout.lookAround, undefined);
      edit.add("lookAround");
      const { size, ...spot } = READY_LAYOUTS[layout].lookAround;
      assert.deepEqual({ ...edit.layout.lookAround, size }, { ...spot, size }, layout);
    }
  });

  test("melee comes first among what a layout from before it can add, and goes where the ready one has it", () => {
    for (const from of ["two", "three", "four"]) {
      const { melee, ...before } = READY_LAYOUTS[from];
      const edit = start({ layout: "own1", own: { own1: before, own2: null, own3: null }, ownAbout: { ...DEFAULT_TOUCH_SETTINGS.ownAbout, own1: { name: "", from } } });
      assert.equal(getMissing(edit.layout)[0], "melee");
      assert.equal(getPlaceName("melee"), "Melee");
      edit.add("melee");
      assert.deepEqual(edit.layout, { ...before, melee });
      assert.ok(edits.canTurnView("melee"));
      edit.setButton("melee", { size: 10 });
      edit.put("melee", 420, 250);
      near(at(edit, "melee").x, 420, 0.4);
      const read = readTouchSettings(JSON.parse(JSON.stringify({ ...DEFAULT_TOUCH_SETTINGS, ...edit.view.parts })));
      assert.deepEqual(read.own.own1, edit.layout);
      edit.remove("melee");
      assert.deepEqual(edit.layout, before);
    }
  });

  test("on a low glass a copy has the eye where it was seen, and it may lie on the zoom", () => {
    const low = { left: 0, top: 0, right: 879, bottom: 242 };
    for (const layout of ["two", "three", "four"]) {
      const edit = start({ layout }, low);
      const { x, y } = at(edit, "lookAround");
      assert.notDeepEqual(edit.layout.lookAround, READY_LAYOUTS[layout].lookAround);
      edit.setButton("fire", { opacity: 0.8 });
      assert.deepEqual([at(edit, "lookAround").x, at(edit, "lookAround").y], [x, y]);
      const zoom = at(edit, "zoom");
      edit.put("lookAround", zoom.x, zoom.y);
      assert.ok(!edit.view.covered.some((pair) => pair.includes("lookAround") && pair.includes("zoom")));
    }
  });

  test("names, deleting, and an empty place", () => {
    const edit = start();
    edit.pick("own2");
    assert.deepEqual(edit.view.parts.own.own2, READY_LAYOUTS.two);
    edit.rename("own2", "  Four   fingers and more ");
    assert.equal(edit.view.parts.ownAbout.own2.name, "Four fingers a");
    edit.erase("own2");
    assert.equal(edit.view.parts.layout, "two");
    assert.equal(edit.view.parts.own.own2, null);
    edit.undo();
    assert.equal(edit.view.parts.layout, "own2");
  });

  test("the slider of one button shows what one sees, whatever all have", () => {
    const edit = start({ opacity: 0.4 });
    const { parts } = edit.view;
    edit.setButton("fire", { opacity: opacityFromShown(100, "fire", parts) });
    assert.equal(shownOpacity("fire", edit.view.parts), 100);
    assert.equal(shownOpacity("jump", edit.view.parts), 40);
    edit.setAll({ opacity: 0.2 });
    assert.equal(shownOpacity("fire", edit.view.parts), 50);
    edit.setButton("plates", { opacity: opacityFromShown(30, "plates", parts) });
    assert.equal(shownOpacity("plates", edit.view.parts), 30);
  });
});

describe("own layouts in play", () => {
  test("the sheet under More holds what is not on the glass, beside its button", () => {
    const edit = start();
    edit.add("guns");
    edit.put("more", 200, 200);
    const sheet = getMoreButtons(edit.view.parts);
    assert.equal("guns" in sheet, false);
    assert.deepEqual(Object.keys(sheet).sort(), Object.keys(getMoreButtons({ layout: "two" })).filter((place) => place !== "guns").sort());
    edit.remove("more");
    assert.deepEqual(getMoreButtons(edit.view.parts), {});
    // The ready ones are as they were.
    assert.ok("guns" in getMoreButtons({ layout: "four" }));
  });

  test("play takes the places of the editor, to the point, and the open sheet is on top", () => {
    const before = handSettings.touch;
    try {
      const edit = start({ size: 1.15 });
      edit.put("jump", 420, 180, 14);
      edit.put("more", 300, 300);
      handSettings.touch = { ...DEFAULT_TOUCH_SETTINGS, ...edit.view.parts };
      const play = new TouchPlay(new Hands(), () => null);
      const plates = splitPlates(placePlates(PHONE, play.perMm, handSettings.touch), false);
      play.lay(PHONE, plates);
      for (const button of edit.view.placed) {
        if (button.place === "plates") continue;
        assert.deepEqual(play.placed.find(({ place }) => place === button.place), button);
      }
      assert.equal(play.placed.some(({ place }) => place === "plates"), false);
      assert.ok(play.sheet.length > 0 && play.sheet.every(({ y }) => y < 300));
    } finally {
      handSettings.touch = before;
    }
  });
});

describe("the fingers of the editor", () => {
  const made = () => {
    const edit = start();
    const shown = [];
    let done = "nothing";
    const hand = new EditHand({
      placed: () => edit.view.placed, selected: () => edit.view.selected, area: () => edit.glass, perMm: () => edit.perMm,
      select: (place) => edit.select(place), show: (now) => shown.push(now), done: (now) => { done = now; },
    });
    return { edit, hand, shown, get done() { return done; } };
  };

  test("a tap picks, moves nothing, and one beside picks nothing", () => {
    const it = made();
    const { x, y } = at(it.edit, "jump");
    it.hand.down(1, x + 5, y);
    it.hand.move(1, x + 7.5, y);
    it.hand.up(1);
    assert.equal(it.edit.view.selected, "jump");
    assert.equal(it.done, null);
    assert.equal(it.shown.length, 0);
    it.hand.down(1, 400, 180);
    it.hand.up(1);
    assert.equal(it.edit.view.selected, null);
    assert.equal(it.edit.view.canUndo, false);
  });

  test("a drag follows with every message and never jumps", () => {
    const it = made();
    const { x, y } = at(it.edit, "jump");
    it.hand.down(1, x, y);
    let last = null;
    for (let way = 1; way <= 150; way += 3) {
      it.hand.move(1, x - way, y - way / 2);
      const now = it.shown.at(-1);
      if (now && last) assert.ok(Math.abs(now.x - last.x) <= 3 + 8.1, "a step is the finger's own, and the snap");
      last = now ?? last;
    }
    assert.ok(it.shown.length > 45);
    it.hand.up(1);
    near(it.done.x, x - 148, 8.1);
  });

  test("it lies down level with a neighbor and tells the line", () => {
    const it = made();
    const [jump, fire] = [at(it.edit, "jump"), at(it.edit, "fire")];
    it.hand.down(1, jump.x, jump.y);
    it.hand.move(1, jump.x - 60, jump.y);
    it.hand.move(1, jump.x - 100, fire.y - 3 + (jump.y - jump.y));
    const { lineY, y } = it.shown.at(-1);
    assert.equal(lineY, y);
    near(y, fire.y - 3, 4.1);
  });

  test("two fingers change the size within its limits, also beside the button", () => {
    const it = made();
    it.edit.select("fire");
    const { halfW } = at(it.edit, "fire");
    const mm = (halfW * 2) / it.edit.perMm;
    it.hand.down(1, 350, 180);
    it.hand.down(2, 450, 180);
    it.hand.move(2, 480, 180);
    near(it.shown.at(-1).scale, 1.3, 0.001);
    it.hand.move(2, 780, 180);
    near(it.shown.at(-1).scale * mm, 24, 0.01);
    it.hand.move(2, 360, 180);
    near(it.shown.at(-1).scale * mm, 5, 0.01);
    it.hand.up(1);
    assert.equal(it.done, "nothing");
    it.hand.up(2);
    assert.equal(it.done.place, "fire");
    assert.equal(it.edit.view.selected, "fire");
  });

  test("a gesture of the phone puts everything back, and it stays on the glass", () => {
    const it = made();
    const { x, y } = at(it.edit, "jump");
    it.hand.down(1, x, y);
    it.hand.move(1, 5000, 5000);
    const now = it.shown.at(-1);
    const { halfW, halfH } = at(it.edit, "jump");
    // Or on the line of a neighbor that lies there, too.
    near(now.x, PHONE.right - halfW, 4);
    near(now.y, PHONE.bottom - halfH, 4);
    assert.ok(now.x <= PHONE.right - halfW && now.y <= PHONE.bottom - halfH);
    it.hand.cancel();
    assert.equal(it.done, null);
    assert.equal(it.hand.busy, false);
  });
});

test("the panel is never on the button in his hand, on the smallest phone", () => {
  for (const area of [{ left: 20, top: 0, right: 647, bottom: 331 }, { left: 69, top: 0, right: 859, bottom: 257 }]) {
    const edit = start({}, area);
    for (const height of [120, 170, 205]) {
      const size = { width: 376, height };
      let from = null;
      for (const held of edit.view.placed) {
        const others = edit.view.placed.filter((one) => one !== held);
        from = placePanel(size, area, others, held, from);
        assert.ok(from.x >= area.left && from.x + size.width <= area.right && from.y >= area.top && from.y + height <= area.bottom);
        if (held.place !== "plates") assert.ok(isClear(from, size, held), `${held.place} at ${area.bottom} points, panel ${height}`);
      }
    }
  }
});
