// Which finger does what on the glass, and that nothing of it is left when it ends (src/game/input/touch/touch-play.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { makeGlass, MM, PHONE } from "./made-glass.mjs";

const { getMoreButtons, getTouchLayout, placePlates, READY_LAYOUTS } = await loadModule("/src/game/input/touch/layouts.ts");
const { TOUCH } = await loadModule("/src/game/input/touch/touch-numbers.ts");
const { placeAt, placeSign, placeSpot } = await loadModule("/src/sim/input/touch/layout.ts");
const { handSettings, setHandSettings } = await loadModule("/src/game/input/hand-settings.ts");
const { GO_KEEPS } = await loadModule("/src/game/input/hands.ts");

const nothingHeld = ({ hands }) =>
  ["fire", "aim", "jump", "crouch", "sprint", "peekLeft", "peekRight"].every((action) => !hands.held(action)) &&
  hands.frame.push === 0;

test("fingers: a tap between two frames fires, and says so once", () => {
  const made = makeGlass();
  made.press(1, "fire");
  made.up(1);
  assert.deepEqual(made.heard, ["fire down", "fire up"]);
});

test("fingers: one that slides off its button keeps it until it lifts", () => {
  const made = makeGlass();
  made.press(1, "fire");
  made.move(1, 300, 100);
  made.pass(400);
  assert.ok(made.hands.held("fire"));
  made.up(1);
  assert.ok(!made.hands.held("fire"));
});

test("fingers: two fire buttons are one trigger", () => {
  const made = makeGlass();
  made.press(1, "fire");
  made.press(2, "fireLeft");
  made.up(1);
  assert.ok(made.hands.held("fire"));
  made.up(2);
  assert.deepEqual(made.heard, ["fire down", "fire up"]);
});

test("fingers: an end that nobody told ends with the next event", () => {
  const made = makeGlass();
  made.press(1, "fire");
  made.down(2, 150, 270);
  made.down(3, 500, 150);
  made.keep(2, 3);
  assert.ok(!made.hands.held("fire"));
  made.keep();
  made.pass(300);
  assert.ok(nothingHeld(made));
});

test("fingers: five count, the sixth is nothing", () => {
  const made = makeGlass();
  for (let id = 1; id <= 5; id += 1) made.down(id, 420 + id * 10, 120);
  made.press(6, "fire");
  assert.ok(!made.hands.held("fire"));
  made.up(6);
  made.up(1);
  made.press(7, "fire");
  assert.ok(made.hands.held("fire"));
});

test("fingers: letting go ends everything, and what still touches counts only after it was lifted", () => {
  for (const kept of [[], ["reload"]]) {
    const made = makeGlass();
    made.down(1, 150, 270);
    made.move(1, 150, 270 - 16 * MM);
    made.press(2, "fire");
    made.press(3, "aim");
    made.pass(400);
    assert.ok(made.hands.held("sprint") || made.hands.held("aim"));
    made.hands.letGo(1, kept);
    made.pass(100);
    assert.ok(nothingHeld(made));
    // The fingers go on as if nothing was: no walk, no shot, no turn.
    made.heard.length = 0;
    made.turned.fill(0);
    made.move(1, 150, 150);
    made.move(2, 500, 100);
    made.pass(300);
    for (const id of [1, 2, 3]) made.up(id);
    made.pass(100);
    assert.deepEqual([made.heard, made.turned], [[], [0, 0]]);
    made.press(2, "fire");
    assert.ok(made.hands.held("fire"));
  }
});

test("fingers: a pause that nobody told the hands of ends everything, too", () => {
  const made = makeGlass();
  made.press(1, "fire");
  made.down(2, 150, 270);
  made.move(2, 150, 200);
  made.pass(50);
  made.setOpen(false);
  assert.ok(nothingHeld(made));
  made.press(3, "jump");
  made.setOpen(true);
  made.pass(50);
  assert.ok(nothingHeld(made));
});

test("fingers: at Go the way, the view and the sight stay; a held trigger does not fire but still turns", () => {
  const made = makeGlass();
  made.down(1, 150, 270);
  made.move(1, 150, 270 - 8 * MM);
  made.press(2, "fire");
  made.move(2, made.at("fire")[0] - 30, 200);
  made.press(3, "aim");
  made.pass(100);
  made.hands.letGo(made.ms, GO_KEEPS, true);
  made.heard.length = 0;
  made.pass(100);
  assert.ok(made.hands.frame.push === 1 && made.hands.held("aim") && !made.hands.held("fire"));
  made.turned.fill(0);
  made.move(2, made.at("fire")[0] - 50, 200);
  made.pass(20);
  assert.ok(made.turned[0] > 0.1);
  made.up(2);
  assert.deepEqual(made.heard, []);
  made.press(2, "fire");
  assert.deepEqual(made.heard, ["fire down"]);
  made.pass(100);
  // The sight was held, not tapped: it goes down with the finger.
  made.up(3);
  assert.ok(!made.hands.held("aim"));
});

test("fingers: a short touch of the sight stays, the next one ends it, a long one holds", () => {
  const made = makeGlass();
  made.press(1, "aim");
  made.pass(100);
  made.up(1);
  made.pass(500);
  assert.ok(made.hands.held("aim"));
  made.press(1, "aim");
  assert.ok(!made.hands.held("aim"));
  made.pass(50);
  made.up(1);
  assert.ok(!made.hands.held("aim"));
  made.press(1, "aim");
  made.pass(TOUCH.tapMs + 20);
  made.up(1);
  assert.ok(!made.hands.held("aim"));
});

test("fingers: one peek ends the other, and a sprint ends both", () => {
  const made = makeGlass();
  const tap = (place) => { made.press(1, place); made.pass(60); made.up(1); made.pass(60); };
  tap("peekLeft");
  assert.ok(made.hands.held("peekLeft"));
  tap("peekRight");
  assert.ok(!made.hands.held("peekLeft") && made.hands.held("peekRight"));
  made.down(2, 150, 270);
  made.move(2, 150, 270 - 13 * MM);
  made.pass(60);
  assert.ok(made.hands.held("sprint") && !made.hands.held("peekRight"));
});

/** Lands on a button, moves a little and lifts. What it asked for. */
function tapOn(made, place, { ms = 80, slip = 0 } = {}) {
  made.heard.length = 0;
  made.press(1, place);
  const [x, y] = made.at(place);
  made.move(1, x + slip, y);
  made.pass(ms);
  made.up(1);
  return made.heard.filter((word) => word.endsWith("down"));
}

test("plates: a tap takes the gun that is not in the hands, and puts the other one away", () => {
  const made = makeGlass();
  assert.deepEqual(tapOn(made, "shortGun"), ["sidearm down"]);
  made.setPlate("shortGun");
  made.pass(TOUCH.awayAfterTakeMs);
  assert.deepEqual(tapOn(made, "shortGun"), ["unarm down"]);
  made.setPlate(null);
  // At once: nothing to wait for with empty hands, and either gun comes.
  assert.deepEqual(tapOn(made, "shortGun"), ["sidearm down"]);
  assert.deepEqual(tapOn(made, "longGun"), ["primary down"]);
});

test("plates: a gun that comes into the hands under the finger stays there, and so it does after a hasty second tap", () => {
  const made = makeGlass();
  made.press(1, "shortGun");
  made.setPlate("shortGun");
  made.pass(80);
  made.up(1);
  made.pass(100);
  assert.deepEqual(tapOn(made, "shortGun"), []);
  made.pass(TOUCH.awayAfterTakeMs);
  assert.deepEqual(tapOn(made, "shortGun"), ["unarm down"]);
});

test("plates: in a fight no finger puts the gun away, nor one that rests or slides there", () => {
  const made = makeGlass();
  made.press(2, "fire");
  assert.deepEqual(tapOn(made, "longGun"), []);
  made.up(2);
  assert.deepEqual(tapOn(made, "longGun"), []);
  made.pass(TOUCH.awayAfterShotMs);
  made.press(2, "aim");
  made.pass(50);
  made.up(2);
  assert.deepEqual(tapOn(made, "longGun"), []);
  made.press(2, "aim");
  made.up(2);
  assert.deepEqual(tapOn(made, "longGun", { ms: TOUCH.tapMs + 30 }), []);
  assert.deepEqual(tapOn(made, "longGun", { slip: 20 }), []);
  // The first step after a landing on his phone is 2.75 points long.
  assert.deepEqual(tapOn(made, "longGun", { slip: 2.75 }), ["unarm down"]);
  // Shooting begins while the finger is on the plate.
  made.press(1, "longGun");
  made.press(2, "fire");
  made.heard.length = 0;
  made.up(1);
  assert.deepEqual(made.heard, []);
});

/** From the middle of a button, as a finger does it: one that began on a button turns the view only after some points. */
const slideLeft = (made, x, y) => {
  for (let way = 6; way <= 60; way += 6) made.move(1, x - way, y);
};

test("melee: it strikes as the finger comes down, once a press, and the same finger turns the view", () => {
  const made = makeGlass();
  made.press(1, "melee");
  assert.deepEqual(made.heard, ["melee down", "melee up"]);
  assert.ok(made.glass.isDown("melee"));
  made.pass(600);
  const [x, y] = made.at("melee");
  slideLeft(made, x, y);
  made.pass(50);
  assert.ok(made.turned[0] > 0.2, `${made.turned[0]}`);
  made.up(1);
  assert.equal(made.heard.length, 2);
  assert.ok(!made.glass.isDown("melee"));
  made.press(1, "melee");
  assert.equal(made.heard.length, 4);
});

test("melee: a finger left there through a pause or at Go strikes nobody, and after Go it still turns the view", () => {
  const made = makeGlass();
  made.press(1, "melee");
  made.hands.letGo(made.ms);
  made.pass(200);
  const [x, y] = made.at("melee");
  slideLeft(made, x, y);
  made.pass(50);
  made.up(1);
  assert.deepEqual([made.heard, made.turned[0]], [["melee down", "melee up"], 0]);
  made.press(1, "melee");
  made.hands.letGo(made.ms, GO_KEEPS, true);
  made.pass(50);
  assert.ok(!made.glass.isDown("melee"));
  slideLeft(made, x, y);
  made.pass(50);
  assert.ok(made.turned[0] > 0.2);
  assert.equal(made.heard.length, 4);
});

test("melee: until the strike is over a tap on the gun in the hands does nothing, one on the other gun takes it", () => {
  const made = makeGlass();
  made.press(2, "melee");
  made.up(2);
  made.pass(80);
  assert.deepEqual(tapOn(made, "longGun"), []);
  assert.deepEqual(tapOn(made, "shortGun"), ["sidearm down"]);
  made.pass(TOUCH.awayAfterMeleeMs);
  assert.deepEqual(tapOn(made, "longGun"), ["unarm down"]);
  // The strike begins while the finger is on the plate.
  made.press(1, "longGun");
  made.press(2, "melee");
  made.heard.length = 0;
  made.up(1);
  assert.deepEqual(made.heard, []);
});

test("melee: every ready layout has it, 44 points and more, clear of the guns with small and large buttons", () => {
  const glasses = { "844x331": { left: 59, top: 0, right: 785, bottom: 310 }, "933x420": { left: 54, top: 0, right: 913, bottom: 420 }, "879x257": { left: 20, top: 0, right: 859, bottom: 242 }, ...SMALL_PHONES };
  for (const layout of Object.keys(READY_LAYOUTS)) {
    assert.ok(READY_LAYOUTS[layout].melee.size * MM >= 44 && READY_LAYOUTS[layout].melee.look, layout);
    for (const [glass, area] of Object.entries(glasses)) {
      for (const size of [0.7, 1, 1.3, 1.6]) {
        for (const mirror of [false, true]) {
          const perMm = MM * size;
          const plates = placePlates(area, perMm, { layout, own: {}, mirror });
          const fist = placeSpot("melee", READY_LAYOUTS[layout].melee, area, perMm, mirror);
          assert.ok(apartOf(fist, plates) > 0, `${layout} ${glass} ${size}: ${apartOf(fist, plates).toFixed(1)}`);
        }
      }
    }
  }
});

test("fingers: a reload ends a tapped sight, a held one and one tapped during the reload stay", () => {
  const made = makeGlass();
  const { seen } = made.hands;
  const reload = (reloads) => {
    seen.reloads = reloads;
    made.pass(30);
  };
  const tap = () => {
    made.press(1, "aim");
    made.pass(60);
    made.up(1);
  };
  tap();
  made.pass(400);
  assert.ok(made.hands.held("aim"));
  reload(true);
  assert.ok(!made.hands.held("aim"));
  reload(false);
  made.pass(400);
  assert.ok(!made.hands.held("aim"));
  // The next tap brings it up again.
  tap();
  assert.ok(made.hands.held("aim"));
  reload(true);
  // Asked for during the reload: it comes up after it.
  tap();
  made.pass(400);
  reload(false);
  assert.ok(made.hands.held("aim"));
  tap();
  assert.ok(!made.hands.held("aim"));
  made.press(1, "aim");
  made.pass(TOUCH.tapMs + 200);
  reload(true);
  made.pass(400);
  reload(false);
  assert.ok(made.hands.held("aim"));
  made.up(1);
  assert.ok(!made.hands.held("aim"));
});

test("buttons are circles for the finger as for the eye, small ones count for more, and the nearer wins", () => {
  const button = (place, x, y, half, round = true) => ({ place, x, y, halfW: half, halfH: half, round });
  const all = () => true;
  const big = button("big", 100, 100, 40);
  const hit = (x, y, placed = [big]) => placeAt(placed, x, y, 56, all)?.place ?? null;
  assert.equal(hit(139, 100), "big");
  // In the corner of the square round it.
  assert.equal(hit(131, 131), null);
  assert.equal(hit(127, 127), "big");
  const small = [button("small", 100, 100, 20)];
  assert.equal(hit(127, 100, small), "small");
  assert.equal(hit(120, 120, small), null);
  const two = [button("left", 100, 100, 20), button("right", 148, 100, 20)];
  assert.deepEqual([hit(122, 100, two), hit(126, 100, two)], ["left", "right"]);
  // A small one laid onto a large one: its own circle is its own, whichever comes first in the list.
  const onTop = button("onTop", 110, 100, 12);
  for (const list of [[big, onTop], [onTop, big]]) {
    assert.deepEqual([hit(110, 100, list), hit(120, 100, list), hit(124, 100, list), hit(80, 100, list)], ["onTop", "onTop", "big", "big"]);
  }
  // A plate keeps its corners.
  assert.equal(hit(139, 139, [{ ...big, round: false }]), "big");
});

test("fingers: what is under More can be hit only while it is open, and any finger closes it", () => {
  const made = makeGlass();
  made.press(1, "view");
  made.up(1);
  assert.deepEqual(made.heard, []);
  const tap = (place) => { made.press(1, place); made.up(1); };
  tap("more");
  assert.ok(made.glass.moreOpen);
  tap("view");
  assert.deepEqual([made.heard.splice(0), made.glass.moreOpen], [["view down", "view up"], false]);
  tap("more");
  made.press(1, "fire");
  assert.deepEqual([made.heard, made.glass.moreOpen], [["fire down"], false]);
});

test("fingers: the zoom is there only while a sight with more than one is up", () => {
  const made = makeGlass();
  made.press(1, "zoom");
  made.up(1);
  made.hands.seen.aims = true;
  made.hands.seen.zoomSteps = 2;
  made.press(1, "zoom");
  made.up(1);
  assert.deepEqual(made.heard, ["zoom down", "zoom up"]);
});

/** iPhone mini with and without the bar of Safari, two Androids, an iPhone SE: without the safe edges. */
const SMALL_PHONES = {
  "812x375": { left: 50, top: 0, right: 762, bottom: 354 },
  "812x325": { left: 50, top: 0, right: 762, bottom: 304 },
  "800x360": { left: 34, top: 0, right: 780, bottom: 360 },
  "740x360": { left: 20, top: 0, right: 720, bottom: 360 },
  "667x375": { left: 20, top: 0, right: 647, bottom: 375 },
  "667x331": { left: 20, top: 0, right: 647, bottom: 331 },
};
const apartOf = (a, b) => Math.max(Math.abs(a.x - b.x) - a.halfW - b.halfW, Math.abs(a.y - b.y) - a.halfH - b.halfH);

test("the sheet under More lies on no other button, on every phone", () => {
  const glasses = { "844x331": { left: 47, top: 0, right: 797, bottom: 310 }, "933x420": { left: 54, top: 0, right: 913, bottom: 420 }, ...SMALL_PHONES };
  for (const [name, layout] of Object.entries(READY_LAYOUTS)) {
    for (const [size, area] of Object.entries(glasses)) {
      for (const mirror of [false, true]) {
        const place = (buttons) => Object.entries(buttons).map(([at, spot]) => placeSpot(at, spot, area, MM, mirror));
        for (const sheet of place(getMoreButtons({ layout: name }))) {
          // The zoom and the eye go for as long as the sheet is there (TouchPlay.zooms, canLookAround).
          for (const button of place(layout).filter(({ place: at }) => at !== "zoom" && at !== "lookAround")) {
            assert.ok(apartOf(sheet, button) > 0, `${name} ${size} ${sheet.place} and ${button.place}: ${apartOf(sheet, button).toFixed(1)}`);
          }
        }
      }
    }
  }
});

test("the sign for the sprint covers no button, wherever the stick stands", () => {
  const glasses = { "844x331": { left: 47, top: 0, right: 797, bottom: 310 }, "933x420": { left: 54, top: 0, right: 913, bottom: 420 }, "1180x820": { left: 20, top: 24, right: 1160, bottom: 800 }, ...SMALL_PHONES };
  const sign = { half: 13, gap: 13 };
  for (const [name, layout] of Object.entries(READY_LAYOUTS)) {
    for (const [size, area] of Object.entries(glasses)) {
      for (const mirror of [false, true]) {
        const placed = Object.entries(layout).map(([place, spot]) => placeSpot(place, spot, area, MM, mirror));
        const rest = placed.find(({ place }) => place === "stick");
        const out = { way: 0, x: 0, y: 0 };
        const look = (x, y) => {
          const isFree = placeSign(out, { x, y, half: rest.halfW }, sign, placed, (place) => place !== "stick", area, mirror);
          const text = `${name} ${size}${mirror ? " mirrored" : ""} at ${x.toFixed(0)},${y.toFixed(0)}`;
          assert.ok(isFree, text);
          for (const button of placed) {
            if (button.place !== "stick") assert.ok(apartOf({ ...out, halfW: 13, halfH: 13 }, button) > 0, `${text} on ${button.place}`);
          }
        };
        look(rest.x, rest.y);
        assert.equal(out.way, name === "two" ? 90 : 0, `${name} ${size}: up, or beside the ring where the peek buttons are over it`);
        // Its middle is where the thumb lands: everywhere on its share of the glass that is no button.
        const wide = (area.right - area.left) * 0.42;
        for (let across = 1; across < wide; across += 9) {
          for (let y = area.top + 1; y < area.bottom; y += 9) look(mirror ? area.right - across : area.left + across, y);
        }
      }
    }
  }
});

test("layouts: no two buttons touch, all are on the glass, on every phone, and nothing small is hard to hit", () => {
  const glasses = {
    "844x390": PHONE,
    "844x331": { left: 47, top: 0, right: 797, bottom: 310 },
    "932x430": { left: 59, top: 0, right: 873, bottom: 409 },
    "1180x820": { left: 20, top: 24, right: 1160, bottom: 800 },
    ...SMALL_PHONES,
  };
  for (const name of Object.keys(READY_LAYOUTS)) {
    for (const [size, area] of Object.entries(glasses)) {
      const layout = getTouchLayout({ ...handSettings.touch, layout: name }, (area.bottom - area.top) / MM);
      for (const mirror of [false, true]) {
        const placed = Object.entries(layout).map(([place, spot]) => placeSpot(place, spot, area, MM, mirror));
        for (const [i, a] of placed.entries()) {
          const text = `${name} ${size} ${a.place}`;
          assert.ok(a.x - a.halfW >= area.left - 1e-6 && a.x + a.halfW <= area.right + 1e-6 && a.y - a.halfH >= area.top - 1e-6 && a.y + a.halfH <= area.bottom + 1e-6, text);
          for (const b of placed.slice(i + 1)) {
            // One is there only with the sight up, the other only without it.
            if ([a.place, b.place].sort().join() === "lookAround,zoom") continue;
            const apart = Math.max(Math.abs(a.x - b.x) - a.halfW - b.halfW, Math.abs(a.y - b.y) - a.halfH - b.halfH);
            assert.ok(apart > 0, `${text} and ${b.place}: ${apart.toFixed(1)}`);
          }
        }
      }
    }
  }
});

test("layouts: mirrored, stick and fire change sides, and so does the half of the glass that walks", () => {
  const { touch } = handSettings;
  setHandSettings({ ...handSettings, touch: { ...touch, mirror: true } });
  try {
    const made = makeGlass();
    assert.ok(made.at("fire")[0] < 422 && made.at("stick")[0] > 422);
    made.down(1, 690, 270);
    made.move(1, 690, 270 - 8 * MM);
    made.pass(200);
    assert.ok(made.sim.view.vz < -5);
  } finally {
    setHandSettings({ ...handSettings, touch });
  }
});
