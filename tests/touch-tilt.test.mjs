// The tilt of the phone: which way round, at rest, turned to its other side, in a pause, and asking for it.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { Tilt } = await loadModule("/src/sim/input/touch/tilt.ts");
const { TOUCH } = await loadModule("/src/game/input/touch/touch-numbers.ts");
const { TiltReader } = await loadModule("/src/game/input/touch/tilt-reader.ts");
const { askTilt, askTiltForPlay, TILT_TROUBLE } = await loadModule("/src/game/input/touch/tilt-permission.ts");
const { isReadyForPlay } = await loadModule("/src/game/scene/play-readiness.ts");
const { Hands } = await loadModule("/src/game/input/hands.ts");
const { handSettings, setHandSettings } = await loadModule("/src/game/input/hand-settings.ts");
const { DEFAULT_TOUCH_SETTINGS, readTouchSettings } = await loadModule("/src/game/settings/touch/touch-settings.ts");

const DEG = Math.PI / 180;
const HZ = 1000 / 60;
const near = (actual, expected, by, what = "") => assert.ok(Math.abs(actual - expected) <= by, `${what} ${actual} instead of ${expected}`);
const use = (saved) => setHandSettings({ ...handSettings, touch: readTouchSettings(saved) });

/**
 * What the sensor of a phone says while its holder turns it: `left` about the upright line, `up` about the line
 * from his left to his right, `lean` like a steering wheel to the left. `angle`: how the picture lies on the glass,
 * `back`: how far the glass is tipped back. Worked out with vectors, not with the sums under test.
 */
function sensorOf({ left = 0, up = 0, lean = 0 }, angle, back = 0) {
  const [s, c] = [Math.sin(angle * DEG), Math.cos(angle * DEG)];
  const [bs, bc] = [Math.sin(back * DEG), Math.cos(back * DEG)];
  // The holder's right, up and toward him; the glass's own right, top and outward in them.
  const tip = ([x, y, z]) => [x, y * bc + z * bs, -y * bs + z * bc];
  const axes = [tip([c, s, 0]), tip([-s, c, 0]), tip([0, 0, 1])];
  const out = tip([0, 0, 1]);
  const speed = [up + lean * out[0], left + lean * out[1], lean * out[2]];
  return axes.map((axis) => axis.reduce((sum, value, i) => sum + value * speed[i], 0));
}

/** Holds a turn for so long; what the view went, in degrees. */
function play(tilt, turn, { angle = 90, ms = 500, from = 0, fps = 60, back = 0 } = {}) {
  const went = { yaw: 0, pitch: 0 };
  let read = from;
  for (let at = from + 1000 / fps; at <= from + ms + 1e-6; at += 1000 / fps) {
    for (; read <= at; read += HZ) tilt.read(...sensorOf(turn, angle, back), read);
    tilt.step(at, angle);
    went.yaw += tilt.yaw / fps;
    went.pitch += tilt.pitch / fps;
  }
  return went;
}

describe("tilt: the sums", () => {
  test("right way round however the picture lies: left is left, up is up, and neither mixes in", () => {
    for (const angle of [0, 90, 180, 270, -90]) {
      const left = play(new Tilt(TOUCH), { left: 20 }, { angle });
      near(left.yaw, 10, 0.4, `left at ${angle}`);
      near(left.pitch, 0, 1e-6, `left at ${angle}`);
      const up = play(new Tilt(TOUCH), { up: 20 }, { angle });
      near(up.pitch, 10, 0.4, `up at ${angle}`);
      near(up.yaw, 0, 1e-6, `up at ${angle}`);
      near(play(new Tilt(TOUCH), { lean: 20 }, { angle }).yaw, 5, 0.2, `lean at ${angle}`);
    }
  });

  test("a phone held flatter turns the view about as far", () => {
    for (const angle of [90, 270]) {
      for (const [back, share] of [[0, 1], [30, 1.12], [45, 1.06], [60, 0.93]]) {
        near(play(new Tilt(TOUCH), { left: 20 }, { angle, back }).yaw / 10, share, 0.05, `tipped back by ${back}`);
        near(play(new Tilt(TOUCH), { up: 20 }, { angle, back }).pitch / 10, 1, 0.05, `tipped back by ${back}`);
      }
    }
  });

  test("the same turn at 30, 60, 90 and 144 pictures a second", () => {
    const turns = [30, 60, 90, 144].map((fps) => play(new Tilt(TOUCH), { left: 30 }, { fps, ms: 1000 }).yaw);
    for (const turn of turns) near(turn, 30, 1, turns.join(" "));
  });

  test("no news, no turn; and readings without values are none", () => {
    const tilt = new Tilt(TOUCH);
    play(tilt, { left: 30 }, { ms: 100 });
    assert.ok(tilt.yaw > 0);
    tilt.step(100 + TOUCH.tiltOldMs + HZ + 1, 90);
    assert.deepEqual([tilt.yaw, tilt.pitch], [0, 0]);
    for (const values of [[null, null, null], [Number.NaN, 1, 1], [1, undefined, 1]]) {
      tilt.read(...values, 200);
      tilt.step(200, 90);
      assert.deepEqual([tilt.yaw, tilt.pitch], [0, 0], String(values));
    }
    // Only the turn out of the glass is missing: the others count.
    tilt.read(30, 0, null, 300);
    tilt.step(300, 90);
    near(tilt.yaw, 30, 1e-9);
  });

  test("slower than the band counts less, faster all of it", () => {
    for (const [speed, share] of [[0.1, 0.2], [0.25, 0.5], [0.5, 1], [3, 1]]) {
      const tilt = new Tilt(TOUCH);
      tilt.read(speed, 0, 0, 0);
      tilt.step(1, 90);
      near(tilt.yaw, speed * share, 1e-9, `${speed}`);
    }
  });

  test("lying on a table the view creeps less than 0.1 degrees a minute, also with a poor sensor", () => {
    let seed = 7;
    const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };
    for (const rest of [0.03, 0.3, 0.8]) {
      const tilt = new Tilt(TOUCH);
      tilt.handsOff = true;
      let yaw = 0;
      for (let i = 0; i < 60 * 62; i += 1) {
        tilt.read(rest + noise() * 0.2, -rest + noise() * 0.2, noise() * 0.2, i * HZ);
        tilt.step(i * HZ, 90);
        if (i > 120) yaw += tilt.yaw / 60;
      }
      near(yaw, 0, 0.1, `${rest} at rest:`);
    }
  });

  test("it learns nothing from a hand: with a finger down, trembling, or slowly aiming", () => {
    const tremble = (i) => 0.5 + 0.4 * Math.sin(i / 3);
    for (const [handsOff, speed] of [[false, () => 0.6], [true, tremble], [true, (i) => 1.2 + 0.001 * i]]) {
      const tilt = new Tilt(TOUCH);
      tilt.handsOff = handsOff;
      for (let i = 0; i < 300; i += 1) tilt.read(speed(i), 0, 0, i * HZ);
      tilt.read(20, 0, 0, 300 * HZ);
      tilt.step(300 * HZ, 90);
      near(tilt.yaw, 20, 1e-9);
    }
  });

  test("turned to its other side the phone does not spin the view, and aims the right way again", () => {
    const tilt = new Tilt(TOUCH);
    let yaw = 0;
    // Half a turn in half a second; the picture follows late, as Android does it.
    for (let i = 0; i < 60; i += 1) {
      const at = i * HZ;
      const angle = i < 38 ? 90 : 270;
      tilt.read(0, 0, i < 30 ? 360 : 0, at);
      tilt.step(at, angle);
      yaw += tilt.yaw / 60;
    }
    assert.ok(yaw < TOUCH.tiltTurnFrom * TOUCH.tiltRoll * 1.35, `${yaw} degrees`);
    assert.equal(tilt.yaw, 0);
    near(play(tilt, { left: 20 }, { angle: 270, from: 1100 }).yaw, 10, 0.5);
    near(play(tilt, { up: 20 }, { angle: 270, from: 1700 }).pitch, 10, 0.5);
    // Leaning to and fro is aiming.
    const leaning = new Tilt(TOUCH);
    let most = 0;
    for (let i = 0; i < 300; i += 1) {
      leaning.read(0, 0, 150 * Math.cos(i / 10), i * HZ);
      leaning.step(i * HZ, 90);
      most = Math.max(most, Math.abs(leaning.yaw));
      if (i % 31 === 0) assert.ok(Math.abs(leaning.yaw) > 0, `frame ${i}`);
    }
    assert.ok(most > 70);
  });
});

/** A window that carries the readings, and its clock. */
function madeWindow({ secure = true, request, sensor = true } = {}) {
  const page = new EventTarget();
  const saved = { window: globalThis.window, performance: globalThis.performance, DeviceMotionEvent: globalThis.DeviceMotionEvent };
  let nowMs = 1000;
  Object.assign(page, { isSecureContext: secure, setTimeout, clearTimeout });
  page.heard = 0;
  const { addEventListener, removeEventListener } = page;
  page.addEventListener = (...all) => { page.heard += 1; addEventListener.apply(page, all); };
  page.removeEventListener = (...all) => { page.heard -= 1; removeEventListener.apply(page, all); };
  globalThis.window = page;
  Object.defineProperty(globalThis, "performance", { configurable: true, writable: true, value: { now: () => nowMs } });
  globalThis.DeviceMotionEvent = sensor ? class { static requestPermission = request; } : undefined;
  return {
    page,
    get nowMs() { return nowMs; },
    pass: (ms) => { nowMs += ms; },
    tell: (rotationRate) => page.dispatchEvent(Object.assign(new Event("devicemotion"), { rotationRate })),
    putBack: () => {
      globalThis.window = saved.window;
      globalThis.DeviceMotionEvent = saved.DeviceMotionEvent;
      Object.defineProperty(globalThis, "performance", { configurable: true, writable: true, value: saved.performance });
    },
  };
}

describe("tilt: in play", () => {
  let made = null;
  afterEach(() => {
    made?.putBack();
    made = null;
    use(DEFAULT_TOUCH_SETTINGS);
  });

  /** Turns to the left with 20 degrees a second; what the hands were asked for in each frame. */
  function run(reader, hands, frames, { open = true, angle, tells = true } = {}) {
    const asked = [];
    for (let i = 0; i < frames; i += 1) {
      made.pass(HZ);
      if (tells) made.tell({ alpha: angle() === 270 ? -20 : 20, beta: 0, gamma: 0 });
      reader.step(made.nowMs, open, true);
      asked.push(hands.frame.tiltYaw / DEG);
    }
    return asked;
  }

  test("off: nobody listens and nothing turns; on: 3 degrees for one, with his percent and up and down his way", () => {
    made = madeWindow();
    const hands = new Hands();
    const reader = new TiltReader(hands, () => 90);
    assert.deepEqual(run(reader, hands, 5, { angle: () => 90 }), [0, 0, 0, 0, 0]);
    assert.equal(made.page.heard, 0);
    use({ tilt: "always" });
    near(run(reader, hands, 5, { angle: () => 90 }).at(-1), 60, 1e-9);
    assert.equal(made.page.heard, 1);
    use({ tilt: "always", tiltRatio: 5, tiltBy: { hip: 0.5 } });
    near(run(reader, hands, 2, { angle: () => 90 }).at(-1), 50, 1e-9);
    for (const tiltInvert of [false, true]) {
      use({ tilt: "always", tiltInvert });
      made.pass(HZ);
      // Up, with the picture at 90 degrees.
      made.tell({ alpha: 0, beta: -20, gamma: 0 });
      reader.step(made.nowMs, true, true);
      near(hands.frame.tiltPitch / DEG, tiltInvert ? -60 : 60, 1e-9);
    }
    reader.stop();
    assert.deepEqual([made.page.heard, hands.frame.tiltYaw, hands.frame.tiltPitch], [0, 0, 0]);
  });

  test("a pause, a hidden page, readings that stop: the view stands, and goes on without a jump", () => {
    made = madeWindow();
    use({ tilt: "always" });
    const hands = new Hands();
    const angle = () => 90;
    const reader = new TiltReader(hands, angle);
    run(reader, hands, 5, { angle });
    assert.ok(run(reader, hands, 20, { open: false, angle }).every((turn) => turn === 0), "in the pause");
    near(run(reader, hands, 1, { angle })[0], 60, 1e-9, "after it, as fast as the hand now");
    const silent = run(reader, hands, 10, { angle, tells: false });
    assert.ok(silent.slice(4).every((turn) => turn === 0), silent.join(" "));
    // Hidden for a minute: no readings, no frames.
    made.pass(60_000);
    assert.deepEqual(run(reader, hands, 1, { angle, tells: false }), [0]);
    near(run(reader, hands, 1, { angle })[0], 60, 1e-9);
  });

  test("turned to its other side in a pause, too, it goes on the right way round", () => {
    made = madeWindow();
    use({ tilt: "always" });
    const hands = new Hands();
    let now = 90;
    const angle = () => now;
    const reader = new TiltReader(hands, angle);
    run(reader, hands, 5, { angle });
    now = 270;
    const turned = run(reader, hands, 40, { angle });
    assert.equal(turned[0], 0);
    near(turned.at(-1), 60, 1e-9);
    run(reader, hands, 5, { open: false, angle });
    now = 90;
    run(reader, hands, 30, { open: false, angle });
    near(run(reader, hands, 1, { angle })[0], 60, 1e-9);
  });
});

describe("tilt: asking for it", () => {
  let made = null;
  afterEach(() => {
    made?.putBack();
    made = null;
    use(DEFAULT_TOUCH_SETTINGS);
  });
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });

  // Comes first: whoever has said yes is not asked again until the page is loaded anew.
  test("Play asks inside the tap and waits for the answer; only a real no switches the tilt off", async () => {
    let [asked, refused] = [0, 0];
    const play = async (answer) => {
      made?.putBack();
      made = madeWindow({ request: () => { asked += 1; return answer(); } });
      askTiltForPlay(() => { refused += 1; });
      const held = !isReadyForPlay();
      await settle();
      assert.ok(isReadyForPlay(), "play goes on");
      return held;
    };
    assert.equal(await play(async () => "granted"), false);
    assert.equal(asked, 0, "switched off, nobody asks");
    use({ tilt: "aiming" });
    assert.equal(await play(async () => "denied"), true);
    assert.deepEqual([asked, refused], [1, 1]);
    assert.equal(await play(() => Promise.reject(new Error("NotAllowedError"))), true);
    assert.deepEqual([asked, refused], [2, 1], "no tap, no question: not his no");
    assert.equal(await play(async () => "granted"), true);
    assert.equal(await play(async () => "granted"), false);
    assert.deepEqual([asked, refused], [3, 1]);
  });

  test("the answers, and that the question comes in the tap itself", async () => {
    let asked = 0;
    const answers = (answer) => ({ request: () => { asked += 1; return answer(); } });
    made = madeWindow({ secure: false });
    assert.equal(await askTilt(), "unsafe");
    made.putBack();
    made = madeWindow({ sensor: false });
    assert.equal(await askTilt(), "none");
    made.putBack();
    for (const answer of [async () => "denied", () => Promise.reject(new Error("NotAllowedError"))]) {
      made = madeWindow(answers(answer));
      const before = asked;
      const answered = askTilt();
      assert.equal(asked, before + 1, "asked before anything was waited for");
      assert.equal(await answered, "refused");
      made.putBack();
    }
    made = madeWindow(answers(async () => "granted"));
    const waits = askTilt();
    await settle();
    made.tell({ alpha: null, beta: null, gamma: null });
    made.tell({ alpha: 0, beta: 0, gamma: 0 });
    assert.equal(await waits, "on");
    assert.equal(made.page.heard, 0, "it stops listening");
    // Without the question, as in Firefox, and without a sensor behind it.
    made.putBack();
    made = madeWindow();
    assert.equal(await askTilt(), "none");
    for (const word of Object.values(TILT_TROUBLE)) assert.ok(word.length < 90 && word.endsWith("."));
  });
});
