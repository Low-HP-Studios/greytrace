// What the game tells the feel, down to a made-up controller: who feels it, and everything that must stop it.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { makePad, makePads } from "./made-pad.mjs";

const { attachFeel, feel, feltPad, tryOut } = await loadModule("/src/game/feel/feel.ts");
const { ps5Code } = await loadModule("/src/game/feel/outlets.ts");
const { FEEL } = await loadModule("/src/game/feel/feel-data.ts");
const { attachHands, padReader, pollHands } = await loadModule("/src/game/input/poll.ts");
const { DEFAULT_PAD_SETTINGS } = await loadModule("/src/game/input/pad/pad-settings.ts");
const { handSettings, setHandSettings } = await loadModule("/src/game/input/hand-settings.ts");
const { hands } = await loadModule("/src/game/input/hands.ts");
const { attachSessionListeners, beginPlay, getSession, openGunRack, pauseSession, quitToMenu, resumeWith } =
  await loadModule("/src/game/session.ts");
const { dispatchRun } = await loadModule("/src/game/challenges/run-store.ts");
const { getWeapon } = await loadModule("/src/game/weapons/catalog.ts");
const { gameNow } = await loadModule("/src/game/game-clock.ts");

const PS5 = "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)";
const settle = () => new Promise((resolve) => { setImmediate(resolve); });
const FELT = { gun: "forge", blockedBy: "none", firing: false, raise: 0 };

class Element {
  closest() { return null; }
}

describe("the feel in the game", () => {
  const saved = {};
  let now;
  let pads;
  let calls;
  let sent;
  let hid;
  let frames;
  let stop;
  let removeSession;

  const say = (type, index) => {
    const event = new Event(type);
    Object.defineProperty(event, "gamepad", { value: { index, id: pads.pads.find((pad) => pad.index === index).id, mapping: "standard" } });
    window.dispatchEvent(event);
  };
  /** Live frames of 10 ms. */
  const step = (ms = 10, felt = FELT) => {
    for (let gone = 0; gone < ms; gone += 10) {
      now += 10;
      feel.step(gameNow(), felt);
    }
  };
  const play = () => {
    beginPlay();
    resumeWith("pad");
    assert.equal(getSession().overlay, "none");
  };
  const use = (index = 0) => {
    const pad = pads.pads.find((one) => one.index === index);
    // One reading for what is held already, then a press.
    pollHands();
    pad.set("l1");
    pollHands();
    now += 200;
    pollHands();
    pad.set("l1", 0);
    pollHands();
    assert.equal(hands.device, "pad");
  };
  const lastSent = () => sent.at(-1);
  const isAllOff = (report) => (report[1] & 0x0f) === 0x0f && report[3] === 0 && report[4] === 0 && report[11] === 5 && report[22] === 5;

  beforeEach(() => {
    now = 50_000;
    mock.method(performance, "now", () => now);
    for (const key of ["window", "document", "Element", "requestAnimationFrame", "cancelAnimationFrame"]) saved[key] = globalThis[key];
    saved.navigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    calls = [];
    sent = [];
    frames = [];
    pads = makePads(makePad());
    const device = {
      opened: false, vendorId: 0x054c, productId: 0x0ce6, collections: [{ outputReports: [{ reportId: 0x02 }] }],
      open: async () => { device.opened = true; },
      close: async () => { device.opened = false; },
      forget: async () => { hid.allowed = []; },
      sendReport: async (id, data) => { sent.push([id, ...data]); },
    };
    hid = Object.assign(new EventTarget(), {
      device, allowed: [],
      getDevices: async () => hid.allowed,
      requestDevice: async () => (hid.allowed = [device]),
    });
    const vibrationActuator = {
      effects: ["dual-rumble"],
      playEffect: async (kind, effect) => { calls.push([now, effect.strongMagnitude, effect.weakMagnitude]); return "complete"; },
      reset: async () => { calls.push([now, 0, 0]); return "complete"; },
    };
    // As in Chrome on Windows: a PS5 controller has none.
    const getGamepads = () => pads.getGamepads().map((pad) => pad && { ...pad, vibrationActuator: pad.id === PS5 ? null : vibrationActuator });
    globalThis.window = Object.assign(new EventTarget(), { focus: () => undefined, setTimeout });
    globalThis.document = Object.assign(new EventTarget(), {
      pointerLockElement: null, fullscreenElement: null, visibilityState: "visible", focused: true,
      hasFocus: () => document.focused, querySelector: () => null,
    });
    globalThis.Element = Element;
    globalThis.requestAnimationFrame = (callback) => frames.push(callback);
    globalThis.cancelAnimationFrame = () => undefined;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { getGamepads, hid } });
    stop = new AbortController();
    quitToMenu();
    attachFeel(stop.signal);
    attachHands(stop.signal, { pads: true, touches: false });
    removeSession = attachSessionListeners();
  });
  afterEach(async () => {
    dispatchRun({ type: "end" });
    await feltPad.forget();
    for (const index of [0, 1]) padReader.disconnect(index);
    window.dispatchEvent(new Event("pagehide"));
    for (const frame of frames.splice(0)) frame();
    quitToMenu();
    removeSession();
    stop.abort();
    hands.used("mouse");
    hands.letGo(0);
    setHandSettings({ ...handSettings, pad: DEFAULT_PAD_SETTINGS });
    for (const key of ["window", "document", "Element", "requestAnimationFrame", "cancelAnimationFrame"]) globalThis[key] = saved[key];
    if (saved.navigator) Object.defineProperty(globalThis, "navigator", saved.navigator);
    else delete globalThis.navigator;
    mock.restoreAll();
  });

  const everything = () => {
    feel.shot("breach", false);
    feel.dryFire("breach");
    feel.cue({ t: 0, cue: "magIn", gain: 1, rate: 1, leadMs: 0 });
    feel.moved({ type: "padLaunched" });
    feel.hit(true);
    feel.kill(true);
    feel.count(3);
    feel.go();
  };

  test("a controller that lies beside a mouse player never moves", () => {
    play();
    hands.used("mouse");
    everything();
    step(500);
    assert.deepEqual(calls, []);
  });

  test("a shot is felt at the strength of the settings, and is over by itself", () => {
    play();
    use();
    step(50);
    assert.deepEqual(calls, []);
    feel.shot("forge", false);
    const at = now;
    step(200);
    assert.equal(calls.length, 2);
    assert.ok(Math.abs(calls[0][1] - 0.6 * 0.55) < 0.01, `${calls[0][1]}`);
    assert.ok(calls[0][0] - at <= 10 && calls[1][1] === 0 && calls[1][0] - at < 90);
    setHandSettings({ ...handSettings, pad: { ...DEFAULT_PAD_SETTINGS, vibration: 0 } });
    everything();
    step(300);
    assert.equal(calls.length, 2);
  });

  test("everything that takes the player out of play stops it at once, and nothing goes on afterwards", () => {
    const ways = {
      pause: pauseSession,
      quit: quitToMenu,
      "another window": () => window.dispatchEvent(new Event("blur")),
      "a hidden page": () => { document.visibilityState = "hidden"; document.dispatchEvent(new Event("visibilitychange")); },
      "a closed page": () => window.dispatchEvent(new Event("pagehide")),
      "pulled out": () => { say("gamepaddisconnected", 0); },
      "the mouse": () => hands.used("mouse"),
    };
    for (const [name, leave] of Object.entries(ways)) {
      document.visibilityState = "visible";
      if (!padReader.connected) say("gamepadconnected", 0);
      if (getSession().phase === "menu") beginPlay();
      resumeWith("pad");
      use();
      calls.length = 0;
      feel.shot("breach", false);
      feel.kill(true);
      feel.kill(true);
      step(20);
      assert.ok(calls.length > 0 && calls.at(-1)[1] > 0, name);
      leave();
      assert.deepEqual(calls.at(-1), [now, 0, 0], name);
      const { length } = calls;
      if (!padReader.connected) say("gamepadconnected", 0);
      document.visibilityState = "visible";
      if (getSession().phase === "menu") beginPlay();
      resumeWith("pad");
      use();
      step(300);
      assert.equal(calls.length, length, `${name}: something came afterwards`);
    }
  });

  test("a PS5 controller is asked for by a click, and known again without one", async () => {
    pads.pads = [makePad({ id: PS5 })];
    padReader.disconnect(0);
    say("gamepadconnected", 0);
    await settle();
    assert.deepEqual([feltPad.get().motors, feltPad.get().isPs5, sent.length], [false, true, 0]);
    await feltPad.connect(true);
    assert.equal(feltPad.get().ps5, "on");
    assert.ok(isAllOff(sent[0]));
    hid.dispatchEvent(Object.assign(new Event("disconnect"), { device: hid.device }));
    assert.equal(feltPad.get().ps5, "lost");
    hid.device.opened = false;
    say("gamepaddisconnected", 0);
    say("gamepadconnected", 0);
    await settle();
    await settle();
    assert.equal(feltPad.get().ps5, "on");
    await feltPad.forget();
    assert.deepEqual([feltPad.get().ps5, hid.allowed.length, hid.device.opened], ["off", 0, false]);
  });

  test("when its code does not load he is told, and can try again", async () => {
    pads.pads = [makePad({ id: PS5 })];
    padReader.disconnect(0);
    const loading = mock.method(ps5Code, "load", () => Promise.reject(new TypeError("Failed to fetch dynamically imported module")));
    // The silent way first: this one was allowed before.
    hid.allowed = [hid.device];
    say("gamepadconnected", 0);
    await settle();
    assert.equal(feltPad.get().ps5, "load");
    await feltPad.connect(true);
    assert.equal(feltPad.get().ps5, "load");
    loading.mock.restore();
    await feltPad.connect(true);
    assert.equal(feltPad.get().ps5, "on");
  });

  test("the trigger pushes back only while a pull would fire at something", async () => {
    const [WALL, LOOSE, BEAT] = [0x25, 5, 0x26];
    const xbox = makePad({ index: 1 });
    pads.pads = [makePad({ id: PS5 })];
    padReader.disconnect(0);
    say("gamepadconnected", 0);
    await settle();
    await feltPad.connect(true);
    play();
    use();
    /** The right trigger as it was told last. */
    const right = async (felt = FELT) => {
      step(10, felt);
      await settle();
      step(10, felt);
      await settle();
      return sent.findLast((report) => report[1] & 4)[11];
    };
    assert.equal(await right(), WALL);
    feel.shot("forge", false);
    assert.equal(await right({ ...FELT, firing: true }), BEAT);
    assert.equal(await right(), WALL);
    for (const blockedBy of ["empty", "reloading", "switching", "sniperRechamber"]) {
      assert.equal(await right({ ...FELT, blockedBy }), LOOSE, blockedBy);
      assert.equal(await right(), WALL);
    }
    assert.equal(await right({ ...FELT, gun: null, blockedBy: "noWeapon" }), LOOSE);
    await right();
    openGunRack();
    assert.equal(await right(), LOOSE, "behind the rack");
    resumeWith("pad");
    assert.equal(await right(), WALL);
    pauseSession();
    assert.ok(isAllOff(lastSent()), "a pause");
    resumeWith("pad");
    assert.equal(await right(), WALL);
    hands.used("mouse");
    assert.ok(isAllOff(lastSent()), "the mouse");
    use();
    assert.equal(await right(), WALL);

    // Fire on another button: the trigger has nothing to say.
    setHandSettings({ ...handSettings, pad: { ...DEFAULT_PAD_SETTINGS, layout: "own", buttons: { ...DEFAULT_PAD_SETTINGS.buttons, fire: "r1", peekRight: "r2" } } });
    assert.equal(await right(), LOOSE);
    setHandSettings({ ...handSettings, pad: { ...DEFAULT_PAD_SETTINGS, layout: "own", buttons: { ...DEFAULT_PAD_SETTINGS.buttons, fire: "l2", aim: "r2" } } });
    assert.equal(await right(), LOOSE);
    assert.equal(sent.findLast((report) => report[1] & 8)[22], WALL);
    setHandSettings({ ...handSettings, pad: DEFAULT_PAD_SETTINGS });
    assert.equal(await right(), WALL);

    // He takes another controller: this one is left loose.
    pads.pads.push(xbox);
    say("gamepadconnected", 1);
    now += 1000;
    use(1);
    assert.equal(feltPad.get().isPs5, false);
    assert.ok(isAllOff(lastSent()));
    const { length } = sent;
    feel.shot("forge", false);
    step(100);
    assert.equal(sent.length, length);
    assert.ok(calls.length > 0);
  });

  test("before Go the trigger is loose, and the count is felt", async () => {
    pads.pads = [makePad({ id: PS5 })];
    padReader.disconnect(0);
    say("gamepadconnected", 0);
    await settle();
    await feltPad.connect(true);
    play();
    use();
    const { CHALLENGES } = await loadModule("/src/game/challenges/challenges.ts");
    dispatchRun({ type: "start", challenge: CHALLENGES[0].id, gun: "forge", seed: 1 });
    step();
    await settle();
    assert.equal(sent.findLast((report) => report[1] & 4)[11], 5);
    feel.count(3);
    step();
    assert.ok(lastSent()[3] > 0);
  });

  test("Try it runs in the menu, for a mouse player too, and ends by itself or with the window", async () => {
    const run = (ms) => {
      for (let gone = 0; gone < ms; gone += 10) {
        now += 10;
        for (const frame of frames.splice(0)) frame();
      }
    };
    assert.equal(hands.device, "mouse");
    tryOut.start(getWeapon("breach"));
    run(5000);
    assert.equal(tryOut.isOn(), false);
    // One shot, three in a row, a kill: each with its end.
    assert.deepEqual(calls.map(([, strong]) => strong > 0), [true, false, true, false, true, false, true, false, true, false]);

    calls.length = 0;
    tryOut.start(getWeapon("viper"));
    run(20);
    assert.ok(calls.at(-1)[1] > 0);
    window.dispatchEvent(new Event("blur"));
    assert.deepEqual([tryOut.isOn(), calls.at(-1)[1]], [false, 0]);
    const { length } = calls;
    run(3000);
    assert.equal(calls.length, length);
    assert.ok(FEEL.tryOut.wallMs > 1000);
  });
});
