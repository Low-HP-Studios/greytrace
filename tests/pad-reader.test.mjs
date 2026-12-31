// A made-up controller goes through the whole way: reading, buttons, play, the session.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { makePad, makePads } from "./made-pad.mjs";

const { PadReader } = await loadModule("/src/game/input/pad/pad-reader.ts");
const { PadPlay } = await loadModule("/src/game/input/pad/pad-play.ts");
const { PadButtons } = await loadModule("/src/game/input/pad/pad-buttons.ts");
const { createPadState, readPad } = await loadModule("/src/game/input/pad/pad-state.ts");
const { DEFAULT_PAD_SETTINGS, PAD_LAYOUTS } = await loadModule("/src/game/input/pad/pad-settings.ts");
const { getPadInfo } = await loadModule("/src/game/input/pad/pad-info.ts");
const { handSettings, setHandSettings } = await loadModule("/src/game/input/hand-settings.ts");
const { Hands, hands } = await loadModule("/src/game/input/hands.ts");
const { attachHands, padReader, pollHands, setTouchLayer } = await loadModule("/src/game/input/poll.ts");
const { PAD } = await loadModule("/src/game/input/pad/pad-numbers.ts");
const { DoubleInput } = await loadModule("/src/game/input/double-input.ts");
const { beginPlay, getSession, openGunRack, pauseSession, quitToMenu, resumeWith, subscribeSession } = await loadModule("/src/game/session.ts");
const { dispatchRun } = await loadModule("/src/game/challenges/run-store.ts");
const { gameNow, setGameFrozen } = await loadModule("/src/game/game-clock.ts");

const near = (actual, expected, within = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= within, `${actual} instead of ${expected}`);

test("pad reader: nobody asks the browser without a controller", () => {
  const list = makePads();
  const reader = new PadReader(list.getGamepads);
  for (let i = 0; i < 100; i += 1) assert.equal(reader.read(i), "none");
  assert.equal(list.calls, 0);
  const pad = makePad();
  list.pads.push(pad);
  reader.connect(pad);
  reader.read(1);
  reader.disconnect(0);
  reader.read(2);
  assert.equal(list.calls, 1);
});

test("pad reader: what is held at the first reading was not done now", () => {
  const pad = makePad();
  const reader = new PadReader(makePads(pad).getGamepads);
  reader.connect(pad);
  pad.set("r2");
  pad.stick("left", 1, 0);
  assert.deepEqual([reader.read(1), reader.acted], ["new", false]);
  assert.deepEqual([reader.read(2), reader.acted], ["same", false]);
  pad.set("south");
  reader.read(3);
  assert.equal(reader.acted, true);
  reader.gap();
  assert.deepEqual([reader.read(4), reader.acted], ["new", false]);
});

test("pad reader: a stick that drifts does nothing, a real move does, once", () => {
  const pad = makePad();
  const reader = new PadReader(makePads(pad).getGamepads);
  reader.connect(pad);
  reader.read(0);
  let acts = 0;
  for (let i = 1; i < 500; i += 1) {
    pad.stick("left", 0.06 * Math.sin(i), 0.06 * Math.cos(i));
    pad.stick("right", 0.06 * Math.cos(i / 3), 0.06);
    reader.read(i);
    if (reader.acted) acts += 1;
  }
  assert.equal(acts, 0);
  assert.equal(reader.sticksOutAt, Number.NEGATIVE_INFINITY);
  for (const x of [0.5, 0.6, 0.15, 0.6, 0.02, 0.5]) {
    pad.stick("right", x, 0);
    reader.read(600);
    if (reader.acted) acts += 1;
  }
  assert.equal(acts, 2);
  assert.equal(reader.sticksOutAt, 600);
});

test("pad reader: of two the last one used counts, and they never add up", () => {
  const first = makePad();
  const second = makePad({ index: 2, id: "054c-0ce6-Wireless Controller" });
  const list = makePads(first, second);
  const reader = new PadReader(list.getGamepads);
  reader.connect(first);
  reader.connect(second);
  // It lies on its stick: nobody did that.
  first.stick("left", 0.9, 0);
  reader.read(0);
  assert.equal(reader.pad.id, first.id);
  second.stick("left", 0, 1);
  assert.equal(reader.read(1), "same");
  assert.equal(reader.read(1 + PAD.takeWaitMs), "new");
  assert.deepEqual([reader.pad.id, reader.pad.state.leftX, reader.pad.state.leftY], [second.id, 0, 1]);
  assert.equal(reader.disconnect(0), false);
  list.pads = [second];
  reader.connect(first);
  assert.equal(reader.disconnect(2), true);
  assert.equal(reader.pad.id, first.id);
});

/** Two controllers read every 4 ms until `endMs`; `hands(nowMs)` moves them. Gives how often the game changed hands. */
function readBoth(reader, endMs, hands) {
  let changes = 0;
  let { id } = reader.pad;
  for (let nowMs = 0; nowMs < endMs; nowMs += 4) {
    hands(nowMs);
    reader.read(nowMs);
    if (reader.pad.id !== id) changes += 1;
    ({ id } = reader.pad);
  }
  return changes;
}

test("pad reader: one controller that is listed twice stays one, however late the copy is", () => {
  // Buttons and stick of somebody who plays: [from, to, button or push].
  const deeds = [];
  for (let i = 0; i < 40; i += 1) deeds.push([1000 + i * 370, 1090 + i * 370, i % 3 === 0 ? "south" : "r2"]);
  deeds.push([1200, 4000, 1], [5200, 5500, 0.9], [9000, 9900, 0.7], [16_500, 16_600, "south"], [19_000, 19_500, 1]);
  const show = (pad, nowMs) => {
    pad.rest();
    for (const [from, to, what] of deeds) {
      if (nowMs < from || nowMs >= to) continue;
      if (typeof what === "string") pad.set(what);
      else pad.stick("left", 0, what);
    }
  };
  // The copy may also be seen first now and then.
  for (const lateness of [() => 0, () => 8, () => 20, () => 60, (i) => (i % 5 === 0 ? -12 : 12)]) {
    for (const realFirst of [true, false]) {
      const real = makePad({ index: realFirst ? 0 : 1, id: "real" });
      const copy = makePad({ index: realFirst ? 1 : 0, id: "copy" });
      const reader = new PadReader(makePads(real, copy).getGamepads);
      reader.connect(real);
      reader.connect(copy);
      let acts = 0;
      const changes = readBoth(reader, 21_000, (nowMs) => {
        if (reader.acted) acts += 1;
        show(real, nowMs);
        show(copy, nowMs - lateness(Math.floor(nowMs / 1500)));
      });
      assert.deepEqual([changes, reader.pad.id], [0, "real"], `${lateness} ${realFirst}`);
      assert.ok(acts >= 43, `${acts}`);
    }
  }
});

test("pad reader: a loose stick takes nothing, neither from one that plays nor from one that rests", () => {
  const his = makePad({ id: "his" });
  const loose = makePad({ index: 1, id: "loose" });
  const reader = new PadReader(makePads(his, loose).getGamepads);
  reader.connect(his);
  reader.connect(loose);
  const changes = readBoth(reader, 10_000, (nowMs) => {
    loose.stick("right", 0.15 + 0.1 * Math.sin(nowMs / 60), 0);
    his.stick("left", 0, nowMs % 3000 < 1500 ? 1 : 0);
  });
  assert.equal(changes, 0);
  // And when it was the first one there, one press is enough to leave it for good.
  reader.disconnect(0);
  assert.equal(reader.pad.id, "loose");
  reader.connect(his);
  const taken = readBoth(reader, 5000, (nowMs) => {
    loose.stick("right", 0.15 + 0.1 * Math.sin(nowMs / 60), 0);
    his.rest();
    if (nowMs > 1000 && nowMs < 1200) his.set("south");
  });
  assert.deepEqual([taken, reader.pad.id], [1, "his"]);
});

test("pad reader: another one takes over after a rest, not in the middle of what he does", () => {
  const first = makePad({ id: "first" });
  const second = makePad({ index: 1, id: "second" });
  const reader = new PadReader(makePads(first, second).getGamepads);
  reader.connect(first);
  reader.connect(second);
  let tookAt = null;
  readBoth(reader, 4000, (nowMs) => {
    first.stick("left", 0, nowMs > 100 && nowMs < 2000 ? 1 : 0);
    second.set("south", nowMs % 200 < 100 ? 1 : 0);
    if (tookAt === null && reader.pad.id === "second") tookAt = nowMs;
  });
  const earliest = 2000 + PAD.takeRestMs + PAD.takeWaitMs;
  assert.ok(tookAt >= earliest && tookAt < earliest + 250, `${tookAt}`);
});

test("pad reader: how long ago he really held it, for a worn stick beside a mouse", () => {
  const pad = makePad();
  const reader = new PadReader(makePads(pad).getGamepads);
  reader.connect(pad);
  reader.read(0);
  pad.stick("right", 0.12, 0);
  for (let nowMs = 1; nowMs < 50; nowMs += 1) reader.read(nowMs);
  assert.equal(reader.inHandAt, Number.NEGATIVE_INFINITY);
  pad.set("l1");
  reader.read(50);
  pad.set("l1", 0);
  reader.read(60);
  assert.equal(reader.inHandAt, 50);
});

test("pad reader: a controller in an order nobody knows is named and never read", () => {
  const pad = makePad({ mapping: "" });
  const reader = new PadReader(makePads(pad).getGamepads);
  reader.connect(pad);
  pad.set("south");
  assert.deepEqual([reader.read(1), reader.pad, reader.unknownPad], ["none", null, pad.id]);
});

/** Plays readings into a store of its own. */
function player(settings = {}) {
  const before = { ...handSettings };
  setHandSettings({ ...before, pad: { ...DEFAULT_PAD_SETTINGS, ...settings } });
  const store = new Hands();
  const events = [];
  store.onAction((action, down) => events.push(`${action}${down ? "+" : "-"}`));
  const pad = makePad();
  const state = createPadState();
  const buttons = new PadButtons();
  const play = new PadPlay(store);
  let now = 0;
  const step = (ms = 16) => {
    now += ms;
    readPad(pad.read(), state);
    play.walk(state);
    buttons.step(state, (button, down) => play.button(button, down, now, now));
    play.sticks(state, now, now);
  };
  return { pad, store, events, step, play, buttons, end: () => setHandSettings(before) };
}

test("pad play: both layouts bring every button to its action", () => {
  for (const [layout, pairs] of [
    ["standard", { r2: "fire", l2: "aim", south: "jump", east: "crouch", west: "reload", north: "otherGun", l1: "peekLeft", r1: "peekRight", r3: "zoomOrView", up: "inspect", down: "reset", left: "melee", right: "botLevel", view: "guns", menu: "pause" }],
    ["thumbs", { south: "peekLeft", east: "peekRight", l1: "jump", r1: "zoomOrView", r3: "crouch", menu: "pause" }],
  ]) {
    const { pad, events, step, end } = player({ layout });
    for (const [button, action] of Object.entries(pairs)) {
      events.length = 0;
      pad.set(button);
      step();
      step();
      pad.set(button, 0);
      step();
      assert.deepEqual(events, [`${action}+`, `${action}-`], `${layout}: ${button}`);
    }
    end();
  }
});

test("pad play: the triggers go by their way, and do not flutter", () => {
  const { pad, events, step, end } = player();
  for (const value of [0.2, 0.24, 0.26, 0.2, 0.16, 0.3, 0.14, 0.24]) {
    pad.set("r2", value);
    step();
  }
  assert.deepEqual(events, ["fire+", "fire-"]);
  end();
});

test("pad play: the button for the other gun changes at once and empties the hands when held", () => {
  const { pad, events, step, end } = player();
  pad.set("north");
  step();
  assert.deepEqual(events, ["otherGun+"]);
  for (let i = 0; i < 25; i += 1) step();
  assert.deepEqual(events, ["otherGun+", "unarm+", "unarm-"]);
  pad.set("north", 0);
  step();
  pad.set("north");
  step(100);
  pad.set("north", 0);
  step(400);
  assert.deepEqual(events.slice(3), ["otherGun-", "otherGun+", "otherGun-"]);
  end();
});

test("pad play: the button for the bot level steps it on a tap, and opens the help when held", () => {
  const { pad, store, events, step, play, buttons, end } = player();
  const down = (ms) => { pad.set("right"); step(); assert.deepEqual(events, [], "nobody knows yet which it is"); step(ms); };
  const up = () => { pad.set("right", 0); step(); };
  const took = () => events.splice(0);
  down(100);
  up();
  assert.deepEqual(took(), ["botLevel+", "botLevel-"]);
  down(PAD.helpHoldMs - 16);
  assert.deepEqual(took(), [], "a moment before");
  step(20);
  assert.deepEqual(took(), ["help+", "help-"]);
  for (let i = 0; i < 100; i += 1) step();
  up();
  assert.deepEqual(took(), [], "once, and letting go is no tap");
  // No reading between the press and a late release: it was held all the same.
  pad.set("right");
  step();
  pad.set("right", 0);
  step(900);
  assert.deepEqual(took(), ["help+", "help-"]);
  // Whatever covers the game meanwhile: neither comes later.
  for (const ms of [50, 900]) {
    down(50);
    buttons.arm();
    play.stop();
    step(ms);
    up();
    step(900);
    assert.deepEqual(took(), []);
  }
  assert.equal(store.held("help") || store.held("botLevel"), false);
  end();
});

test("pad play: melee is one press, however long it is held, and goes where it was moved", () => {
  const { pad, events, step, end } = player();
  pad.set("left");
  for (let i = 0; i < 60; i += 1) step();
  assert.deepEqual(events, ["melee+"]);
  pad.set("left", 0);
  step();
  end();
  const moved = player({ layout: "own", buttons: { ...PAD_LAYOUTS.standard, melee: "r3", zoomOrView: "left" } });
  moved.pad.set("r3");
  moved.step();
  assert.deepEqual(moved.events, ["melee+"]);
  moved.end();
});

test("pad play: one press sprints until the stick, the sight or a second press ends it", () => {
  const { pad, store, step, end } = player();
  const press = () => { pad.set("l3"); step(); pad.set("l3", 0); step(); };
  press();
  assert.equal(store.held("sprint"), false, "not from the middle");
  pad.stick("left", 0, 1);
  step();
  press();
  assert.equal(store.held("sprint"), true);
  press();
  assert.equal(store.held("sprint"), false);
  press();
  pad.set("l2");
  step();
  assert.equal(store.held("sprint"), true, "with nothing in his hands, or in a reload, he aims at nothing");
  store.seen.aims = true;
  step();
  assert.equal(store.held("sprint"), false);
  pad.set("l2", 0);
  step();
  assert.equal(store.held("sprint"), false, "it does not come back by itself");
  press();
  pad.stick("left", 0, 0);
  for (let i = 0; i < 9; i += 1) step();
  assert.equal(store.held("sprint"), false);
  end();
  const byPush = player({ sprint: "push" });
  byPush.pad.stick("left", 0.1, 1);
  byPush.step();
  assert.equal(byPush.store.held("sprint"), true);
  byPush.end();
});

test("pad play: the sums of both sticks, swapped sticks and inverted looking", () => {
  const { pad, store, step, end } = player();
  pad.stick("right", 1, 0);
  pad.stick("left", 0, 1);
  step();
  near(store.frame.turnYaw, -240 * Math.PI / 180);
  assert.deepEqual([store.frame.moveX, store.frame.moveY, store.frame.push], [0, 1, 1]);
  pad.stick("right", 0, 1);
  step();
  near(store.frame.turnPitch, 0.7 * 240 * Math.PI / 180);
  end();
  const other = player({ swapSticks: true, invert: true });
  other.pad.stick("left", 0, 1);
  other.pad.stick("right", 0.5, 0);
  other.step();
  near(other.store.frame.turnPitch, -0.7 * 240 * Math.PI / 180);
  assert.deepEqual([other.store.frame.moveX, other.store.frame.moveY], [1, 0]);
  other.end();
});

test("double input: of one press that comes twice the second is dropped, whichever it is", () => {
  const double = new DoubleInput(() => undefined);
  // Keys alone, and the first press of a controller after a long time, are never dropped.
  assert.equal(double.isSecond(0), false);
  assert.equal(double.padPressed("south", 50), true);
  assert.equal(double.isSecond(120), true);
  assert.equal(double.isSecond(400), false);
  assert.equal(double.padPressed("south", 450), false);
  assert.equal(double.padPressed("south", 1000), true);
  // Buttons Steam does not turn into those keys.
  assert.equal(double.isSecond(1300), false);
  assert.equal(double.padPressed("l1", 1310), true);
  assert.equal(double.isSecond(1390), false);
});

test("double input: a mouse in the hand, a knock on the desk, and both together", () => {
  let told = 0;
  const double = new DoubleInput(() => { told += 1; });
  const move = (count, pixels, stepMs, from, sticksOutAt) => {
    let took = false;
    for (let i = 0; i < count; i += 1) took ||= double.mouseMoved(pixels, sticksOutAt ?? from + i * stepMs, from + i * stepMs);
    return took;
  };
  assert.equal(move(3, 3, 8, 0, -1000), false, "a knock of 9 pixels");
  assert.equal(move(20, 1, 100, 1000, -1000), false, "1 pixel now and then");
  assert.equal(move(6, 3, 8, 5000, -1000), true);
  assert.equal(move(50, 5, 16, 6000), false, "the sticks are in use");
  assert.equal(told, 0);
  assert.equal(move(200, 5, 16, 10_000), false);
  move(200, 5, 16, 20_000);
  assert.equal(told, 1, "said once");
});

class Element {
  closest() { return null; }
}

describe("a controller with the page", () => {
  const saved = {};
  let pad;
  let list;
  let stop;
  let frames;
  let clicks;
  /** How far the game's clock is behind the real one when a test begins. */
  let behindMs;
  const playing = () => getSession().phase === "playing" && getSession().overlay === "none";
  const event = (type, gamepad) => {
    const made = new Event(type);
    Object.defineProperty(made, "gamepad", { value: gamepad.read() });
    window.dispatchEvent(made);
  };
  const press = (name) => {
    pad.set(name);
    pollHands();
    pad.set(name, 0);
    pollHands();
  };

  beforeEach(() => {
    // The clock stands, so that no pause here takes time from the game's clock, which all files share. A test may move it.
    mock.method(performance, "now", () => 50_000);
    for (const key of ["window", "document", "Element", "requestAnimationFrame", "cancelAnimationFrame"]) saved[key] = globalThis[key];
    saved.navigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    pad = makePad();
    list = makePads(pad);
    clicks = 0;
    frames = [];
    globalThis.window = Object.assign(new EventTarget(), { focus: () => undefined, setTimeout });
    const play = { closest: () => null, click: () => { clicks += 1; beginPlay(); resumeWith("pad"); } };
    globalThis.document = Object.assign(new EventTarget(), {
      pointerLockElement: null, fullscreenElement: null, visibilityState: "visible", focused: true,
      loading: false,
      hasFocus: () => document.focused,
      querySelector: (what) => {
        if (what === ".loading-screen") return document.loading ? {} : null;
        return getSession().phase === "menu" ? play : null;
      },
    });
    globalThis.Element = Element;
    globalThis.requestAnimationFrame = (callback) => frames.push(callback);
    // For the message about sound, which comes when he plays for longer.
    globalThis.cancelAnimationFrame = () => undefined;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { getGamepads: list.getGamepads } });
    stop = new AbortController();
    quitToMenu();
    behindMs = performance.now() - gameNow();
    attachHands(stop.signal, { pads: true, touches: true });
  });
  afterEach(() => {
    setTouchLayer(null);
    dispatchRun({ type: "end" });
    for (const index of [0, 1, 2]) padReader.disconnect(index);
    for (const frame of frames.splice(0)) frame();
    quitToMenu();
    // A test that lets time go by in a pause gives it back, or the files after this one play that much late.
    const shownMs = gameNow();
    setGameFrozen(true);
    performance.now.mock.mockImplementation(() => shownMs + behindMs);
    setGameFrozen(false);
    stop.abort();
    hands.used("mouse");
    hands.letGo(0);
    for (const key of ["window", "document", "Element", "requestAnimationFrame", "cancelAnimationFrame"]) globalThis[key] = saved[key];
    if (saved.navigator) Object.defineProperty(globalThis, "navigator", saved.navigator);
    else delete globalThis.navigator;
    mock.restoreAll();
  });

  /** Connected, with play begun by the bottom button. */
  function play() {
    event("gamepadconnected", pad);
    pollHands();
    press("south");
    assert.ok(playing());
  }

  test("pad: without one the browser is asked once at load and never again", () => {
    assert.equal(list.calls, 1);
    // That one time finds a controller that was in use before a reload.
    assert.ok(padReader.connected);
    padReader.disconnect(0);
    list.calls = 0;
    for (let i = 0; i < 50; i += 1) pollHands();
    assert.equal(list.calls, 0);
  });

  test("pad: the bottom button plays, Menu pauses and goes on, and the mouse is asked for nothing", () => {
    play();
    assert.equal(clicks, 1);
    assert.deepEqual([getSession().by, hands.device], ["pad", "pad"]);
    assert.match(getPadInfo().id, /Xbox/);
    hands.onAction((action, down) => { if (action === "pause" && down) pauseSession(); });
    press("menu");
    assert.equal(getSession().overlay, "pause");
    press("menu");
    assert.ok(playing());
    openGunRack();
    press("view");
    assert.ok(playing());
  });

  test("pad: under the loading screen nothing can be pressed", () => {
    event("gamepadconnected", pad);
    pollHands();
    document.loading = true;
    press("south");
    pad.set("south");
    pollHands();
    document.loading = false;
    pollHands();
    assert.equal(clicks, 0);
    pad.set("south", 0);
    pollHands();
    press("south");
    assert.ok(playing());
  });

  test("pad: pulled out while another one lies on its button: the game stays paused until a real press", () => {
    play();
    const other = makePad({ index: 1 });
    list.pads = [pad, other];
    event("gamepadconnected", other);
    pollHands();
    other.set("south");
    list.pads = [other];
    event("gamepaddisconnected", pad);
    for (let i = 0; i < 5; i += 1) pollHands();
    assert.equal(getSession().overlay, "pause");
    assert.equal(hands.device, "pad");
    other.set("south", 0);
    pollHands();
    other.set("south");
    pollHands();
    assert.ok(playing());
  });

  test("pad: the only one pulled out: paused, and the page is one for mouse and keys", () => {
    play();
    list.pads = [];
    let at = null;
    const stopHearing = subscribeSession(() => { at = hands.device; });
    event("gamepaddisconnected", pad);
    stopHearing();
    assert.equal(getSession().overlay, "pause");
    assert.equal(at, "pad", "what is counted at the pause is still the controller's");
    assert.equal(hands.device, "mouse");
  });

  test("pad: while the mouse plays, a worn stick turns nothing; one that is used does", () => {
    event("gamepadconnected", pad);
    beginPlay();
    document.pointerLockElement = {};
    let nowMs = 50_000;
    performance.now.mock.mockImplementation(() => nowMs);
    const turns = (x, ms) => {
      pad.stick("right", x, 0);
      nowMs += ms;
      pollHands();
      return hands.frame.turnYaw !== 0;
    };
    assert.equal(turns(0.12, 0), false);
    assert.equal(turns(0.12, 5000), false);
    assert.equal(turns(0.6, 16), true);
    assert.equal(turns(0.12, 500), true, "a small turn right after it is his, too");
    assert.equal(turns(0.12, 600), false);
    // The controller holds the game: there is nobody else.
    pauseSession();
    resumeWith("pad");
    assert.equal(turns(0.12, 5000), true);
  });

  test("pad: the press that starts play does not jump, and a trigger held through a pause does not fire", () => {
    event("gamepadconnected", pad);
    pollHands();
    pad.set("south");
    for (let i = 0; i < 5; i += 1) pollHands();
    assert.ok(playing());
    assert.equal(hands.held("jump"), false);
    pad.set("south", 0);
    pad.set("r2");
    pollHands();
    assert.equal(hands.held("fire"), true);
    for (const cover of [pauseSession, openGunRack]) {
      cover();
      assert.equal(hands.held("fire"), false);
      pollHands();
      resumeWith("pad");
      for (let i = 0; i < 5; i += 1) pollHands();
      assert.equal(hands.held("fire"), false);
      pad.set("r2", 0);
      pollHands();
      pad.set("r2");
      pollHands();
      assert.equal(hands.held("fire"), true);
    }
  });

  test("pad: at Go the sight stays up, the trigger does not, and the card takes both", () => {
    play();
    pad.set("l2");
    pad.set("r2");
    pad.stick("left", 0, 1);
    dispatchRun({ type: "start", challenge: "strafers", gun: "arc", seed: 1 });
    pollHands();
    dispatchRun({ type: "gunUp", nowMs: 1 });
    dispatchRun({ type: "go", nowMs: 2 });
    assert.deepEqual([hands.held("aim"), hands.held("fire"), hands.frame.push], [true, false, 1]);
    pollHands();
    pollHands();
    assert.deepEqual([hands.held("aim"), hands.held("fire")], [true, false]);
    dispatchRun({ type: "timeUp" });
    dispatchRun({ type: "finish", nowMs: 3, result: null });
    pollHands();
    assert.deepEqual([hands.held("aim"), hands.held("fire"), hands.frame.push], [false, false, 1]);
    assert.ok(playing(), "the card stands over a range that runs on");
  });

  test("pad: pulled out in a spray: the trigger is up and the game paused; a mouse player notices nothing", () => {
    play();
    pad.set("r2");
    pollHands();
    list.pads = [];
    event("gamepaddisconnected", pad);
    assert.deepEqual([hands.held("fire"), getSession().overlay], [false, "pause"]);
    list.pads = [pad];
    pad.rest();
    event("gamepadconnected", pad);
    pollHands();
    press("south");
    assert.ok(playing());
    // The mouse takes over; now the controller is only a thing on the desk.
    resumeWith("pad");
    quitToMenu();
    beginPlay();
    document.pointerLockElement = {};
    event("gamepaddisconnected", pad);
    assert.equal(getSession().overlay, "none");
  });

  test("pad: without focus nothing is read, and what is held on the way back is old", () => {
    play();
    pad.set("r2");
    document.focused = false;
    const { calls } = list;
    pollHands();
    assert.equal(list.calls, calls);
    document.focused = true;
    pollHands();
    pollHands();
    assert.equal(hands.held("fire"), false);
    pad.set("r2", 0);
    pollHands();
    pad.set("r2");
    pollHands();
    assert.equal(hands.held("fire"), true);
  });

  test("pad: one of an unknown kind is named and does nothing", () => {
    padReader.disconnect(0);
    pad = makePad({ index: 1, mapping: "" });
    list.pads = [pad];
    event("gamepadconnected", pad);
    press("south");
    assert.equal(getSession().phase, "menu");
    assert.deepEqual([getPadInfo().id, getPadInfo().unknown], [null, true]);
  });

  test("pad: the button for the help held into a pause, a lost window or an unplugged controller does nothing later", () => {
    play();
    let nowMs = 60_000;
    performance.now.mock.mockImplementation(() => nowMs);
    const heard = [];
    const stopHearing = hands.onAction((action, down) => { if (down) heard.push(action); });
    const goOn = (ms) => { nowMs += ms; pollHands(); };
    const covers = {
      pause: [pauseSession, () => resumeWith("pad")],
      rack: [openGunRack, () => resumeWith("pad")],
      "lost window": [() => { document.focused = false; pollHands(); }, () => { document.focused = true; }],
      unplugged: [
        () => { list.pads = []; event("gamepaddisconnected", pad); },
        () => { list.pads = [pad]; event("gamepadconnected", pad); pollHands(); resumeWith("pad"); },
      ],
    };
    for (const [name, [cover, back]] of Object.entries(covers)) {
      pad.set("right");
      pollHands();
      cover();
      goOn(2000);
      back();
      goOn(100);
      pad.set("right", 0);
      goOn(100);
      assert.deepEqual(heard, [], name);
      assert.ok(playing(), name);
      press("right");
      assert.deepEqual(heard.splice(0), ["botLevel"], `${name}: and then it works again`);
    }
    stopHearing();
  });

  test("pad: a loop of its own runs only in the menu and while the range stands", () => {
    event("gamepadconnected", pad);
    assert.equal(frames.length, 1);
    const turn = () => { for (const frame of frames.splice(0)) frame(); };
    turn();
    assert.equal(frames.length, 1);
    press("south");
    turn();
    turn();
    assert.equal(frames.length, 0);
    pauseSession();
    assert.equal(frames.length, 1);
  });

  test("pad: a key or a finger takes the pictures over, and the next press takes them back", () => {
    play();
    const pointer = (type, pointerType) => window.dispatchEvent(Object.assign(new Event(type), { pointerType, movementX: 9, movementY: 9 }));
    pointer("pointerdown", "touch");
    assert.equal(hands.device, "touch");
    press("l1");
    assert.equal(hands.device, "pad");
    pointer("pointermove", "touch");
    assert.equal(hands.device, "pad");
    pointer("pointermove", "mouse");
    assert.equal(hands.device, "mouse");
  });

  test("touch: its layer is stepped in the same place, and its button goes through the same store", () => {
    const steps = [];
    setTouchLayer({ step: (nowMs) => steps.push(nowMs) });
    beginPlay();
    resumeWith("touch");
    pollHands();
    pollHands();
    assert.ok(steps.length === 2 && steps[1] >= steps[0]);
    hands.press("touch", "fire", 0);
    const before = hands.letGoes;
    document.pointerLockElement = null;
    pauseSession();
    assert.equal(hands.held("fire"), false);
    // The layer sees by this that a finger still on the button does not count any more.
    assert.ok(hands.letGoes > before);
  });
});
