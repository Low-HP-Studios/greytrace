// Two keys for every action, the wheel as a key, the crouch that is held beside
// the one that is switched, and the quick turn with notches of the wheel.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { bindKey, getActionKeys, getShownKeys } = await loadModule("/src/game/settings/bindings.ts");
const { WheelNotches } = await loadModule("/src/game/input/wheel-notches.ts");
const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { formatKeyCode } = await loadModule("/src/game/settings-labels.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");

const D = Math.PI / 180;
const FRESH = { keybinds: DEFAULT_CONTROL_BINDINGS, secondKeys: DEFAULT_SECOND_KEYS };
const withKeys = (first, second = {}) =>
  ({ keybinds: { ...DEFAULT_CONTROL_BINDINGS, ...first }, secondKeys: { ...DEFAULT_SECOND_KEYS, ...second } });
/** As the owner plays. */
const HIS = getActionKeys(withKeys({ crouchToggle: "ControlLeft" }));

describe("binding", () => {
  const bind = (key, place, code, keys = FRESH) => bindKey(keys, { key, place }, code);

  test("a free key takes its place and changes nothing else", () => {
    const { keys, moved } = bind("jump", "second", "KeyL");
    assert.deepEqual(keys, withKeys({}, { jump: "KeyL" }));
    assert.equal(moved, null);
    assert.deepEqual(getActionKeys(keys).jump, ["Space", "KeyL"]);
    assert.equal(DEFAULT_SECOND_KEYS.jump, "WheelDown", "the defaults stay");
  });

  test("a new player has the wheel: up walks on, down jumps", () => {
    const { moveForward, jump } = getActionKeys(FRESH);
    assert.deepEqual([moveForward, jump], [["KeyW", "WheelUp"], ["Space", "WheelDown"]]);
  });

  test("a key in use swaps, and says with whom", () => {
    const swapped = bind("jump", "first", "KeyC");
    assert.deepEqual(swapped.keys, withKeys({ jump: "KeyC", crouch: "Space" }));
    assert.deepEqual(swapped.moved, { key: "jump", code: "KeyC", from: "crouch", left: "Space" });
    // Onto an empty place it goes, and the other one has none left.
    const taken = bind("crouchToggle", "first", "KeyC");
    assert.deepEqual(taken.keys, withKeys({ crouchToggle: "KeyC", crouch: "" }));
    assert.equal(taken.moved.left, "");
    // Its second key is still there then.
    assert.equal(bind("reload", "second", "Digit3").moved.left, "KeyX");
  });

  test("the two places of one action change sides, without a word", () => {
    const { keys, moved } = bind("unarm", "first", "KeyX");
    assert.deepEqual([keys.keybinds.unarm, keys.secondKeys.unarm, moved], ["KeyX", "Digit3", null]);
  });

  test("a cleared key is no key, and the signs show the first there is", () => {
    const { keys, moved } = bind("unarm", "first", "");
    assert.equal(moved, null);
    assert.deepEqual(getActionKeys(keys).unarm, ["KeyX"]);
    assert.equal(getShownKeys(keys).unarm, "KeyX");
    assert.equal(getShownKeys(withKeys({ crouch: "", crouchToggle: "KeyC" })).crouch, "KeyC", "whoever only switches");
    assert.equal(getShownKeys(withKeys({ crouch: "" }, { crouch: "KeyL" })).crouch, "KeyL");
  });

  test("the mouse has names", () => {
    assert.deepEqual(["WheelUp", "WheelDown", "MouseMiddle", "MouseBack", "MouseForward", ""].map(formatKeyCode).slice(0, 5),
      ["Wheel up", "Wheel down", "Mouse 3", "Mouse 4", "Mouse 5"]);
  });
});

describe("notches of the wheel", () => {
  const event = (more) => ({ deltaX: 0, deltaY: 0, deltaMode: 0, shiftKey: false, ...more });
  const wheel = () => new WheelNotches();

  test("one notch is one, however far Windows scrolls by it, up is minus", () => {
    assert.equal(wheel().step(event({ deltaY: 100, wheelDeltaY: -120 }), 0), 1);
    assert.equal(wheel().step(event({ deltaY: -33, wheelDeltaY: 120 }), 0), -1);
    assert.equal(wheel().step(event({ deltaY: 3, deltaMode: 1 }), 0), 1, "lines, no exact number");
  });

  test("with Shift down, his sprint, the browser gives it sideways", () => {
    assert.equal(wheel().step(event({ deltaX: -100, wheelDeltaX: 120, shiftKey: true }), 0), -1);
    assert.equal(wheel().step(event({ deltaX: -100, wheelDeltaX: 120 }), 0), 0, "a tilted wheel is no notch");
  });

  test("several at once are counted, and small steps add up", () => {
    assert.equal(wheel().step(event({ deltaY: 300, wheelDeltaY: -360 }), 0), 3);
    const fine = wheel();
    const steps = Array.from({ length: 8 }, (_, i) => fine.step(event({ deltaY: 25, wheelDeltaY: -30 }), i * 10));
    assert.deepEqual(steps, [0, 0, 0, 1, 0, 0, 0, 1]);
    // What was begun is forgotten after a while, and on the way back.
    fine.step(event({ deltaY: 75, wheelDeltaY: -90 }), 100);
    assert.equal(fine.step(event({ deltaY: 25, wheelDeltaY: -30 }), 1000), 0);
    fine.step(event({ deltaY: 50, wheelDeltaY: -60 }), 1010);
    assert.equal(fine.step(event({ deltaY: -25, wheelDeltaY: 30 }), 1020), 0);
  });
});

const wide = { minX: -400, maxX: 400, minZ: -400, maxZ: 400 };

/** Plays keys and notches at their times (s): [t, code] a notch, [t, code, down] a key. */
function play(events, { keys = HIS, seconds = 3, fps = 60, yaw = () => 0 } = {}) {
  const driver = new MovementDriver(createMoveWorld({ walkableSurfaces: [{ kind: "slab", ...wide, y: 0 }], bounds: wide }));
  const START = 50_000;
  const held = {};
  driver.place(0, 0, 0, 0, false);
  driver.advance(START, 0);
  const order = [...events].sort((a, b) => a[0] - b[0]);
  const seen = [];
  const frames = [];
  let next = 0;
  for (let now = START; now < START + seconds * 1000;) {
    now += 1000 / fps;
    for (; next < order.length && START + order[next][0] * 1000 <= now; next += 1) {
      const [t, code, down] = order[next];
      if (down === undefined) driver.tap(code, keys, START + t * 1000, now);
      else {
        held[code] = down;
        driver.key(code, down, keys, held, START + t * 1000, now);
      }
    }
    driver.advance(now, yaw((now - START) / 1000));
    const { vx, vz, speed, crouched, y } = driver.view;
    for (let i = 0; i < driver.sim.events.count; i += 1) seen.push({ ...driver.sim.events.items[i], now: (now - START) / 1000 });
    frames.push({ t: (now - START) / 1000, vx, vz, speed, crouched, y });
  }
  const at = (t) => frames.find((frame) => frame.t >= t - 1e-6);
  return { driver, frames, at, of: (type) => seen.filter((event) => event.type === type) };
}
const train = (code, from, count, every = 0.03) => Array.from({ length: count }, (_, i) => [from + i * every, code]);

describe("two keys for one action", () => {
  const two = getActionKeys(withKeys({}, { moveForward: "ArrowUp", jump: "KeyL" }));

  test("held is held while either is down", () => {
    const { at } = play([[0.1, "KeyW", true], [0.5, "ArrowUp", true], [1, "KeyW", false], [2, "ArrowUp", false]], { keys: two });
    assert.ok(at(1.9).speed > MOVE.jog - 0.01, `${at(1.9).speed}`);
    assert.equal(at(2.8).speed, 0);
  });

  test("each press of either is a jump", () => {
    const { of } = play([[0.1, "Space", true], [1.2, "KeyL", true], [2, "KeyL", false]], { keys: two });
    assert.equal(of("jumped").length, 2);
  });
});

describe("the wheel", () => {
  test("a notch down is one jump", () => {
    assert.equal(play([[0.5, "WheelDown"]]).of("jumped").length, 1);
  });

  test("many notches do not wait for later", () => {
    // Twelve of them in the rise and the first half of the fall.
    const { of } = play(train("WheelDown", 0.5, 12));
    assert.equal(of("jumped").length, 1);
    // Scrolled on over the landing he jumps again, once.
    assert.equal(play(train("WheelDown", 0.5, 24), { seconds: 2.5 }).of("jumped").length, 2);
  });

  test("on foot the notches keep him going, and he stops after them", () => {
    const { at } = play(train("WheelUp", 0.5, 20, 0.04), { seconds: 2 });
    assert.ok(at(1.2).speed > MOVE.jog * 0.7);
    assert.equal(at(1.9).speed, 0);
  });
});

describe("crouch to hold beside crouch to switch", () => {
  const HOLD = "KeyC";
  const SWITCH = "ControlLeft";
  const press = (code, t, end = t + 0.05) => [[t, code, true], [end, code, false]];
  const low = (events) => {
    const { at } = play(events);
    return [0.4, 1.4, 2.4].map((t) => at(t).crouched);
  };

  test("each does its own", () => {
    assert.deepEqual(low(press(HOLD, 0.1, 1.5)), [true, true, false]);
    assert.deepEqual(low([...press(SWITCH, 0.1), ...press(SWITCH, 1.6)]), [true, true, false]);
  });

  test("a hold while switched low stands him up when it ends", () => {
    assert.deepEqual(low([...press(SWITCH, 0.1), ...press(HOLD, 1, 1.6)]), [true, true, false]);
  });

  test("switched while held he stays low after it, until the next switch", () => {
    assert.deepEqual(low([[0.1, HOLD, true], ...press(SWITCH, 0.6), [1, HOLD, false], ...press(SWITCH, 1.8)]), [true, true, false]);
  });

  test("a jump out of it stands him up for good", () => {
    const { at, of } = play([...press(SWITCH, 0.1), ...press("Space", 0.8)]);
    assert.equal(of("jumped").length, 1);
    assert.equal(at(2.4).crouched, false);
  });

  test("both slide out of a sprint", () => {
    for (const code of [HOLD, SWITCH]) {
      const { of } = play([[0.1, "KeyW", true], [0.1, "ShiftLeft", true], ...press(code, 1.2)]);
      assert.equal(of("slideStarted").length, 1, code);
    }
  });
});

describe("the about-turn with the wheel", () => {
  /** Slide, jump, W off, the view round, notches, a side key: all at the times a hand has them. */
  const turn = ({ mouse = 180, notches = [], fps = 60, side = true, slide = true }) => {
    const run = play([
      [0.01, "KeyW", true], [0.02, "ShiftLeft", true], ...(slide ? [[1.35, "KeyC", true]] : []), [1.5, "Space", true], [1.55, "Space", false], [1.53, "KeyW", false],
      ...(side ? [[1.54, "KeyD", true]] : []), ...notches,
    ], { fps, seconds: 2.6, yaw: (t) => -mouse * D * Math.min(1, Math.max(0, (t - 1.53) / 0.35)) });
    const [jumped] = run.of("jumped");
    const landed = run.of("landed").find(({ now }) => now > 1.6);
    const air = run.frames.filter(({ t }) => t > 1.52 && t < landed.now - 1 / fps);
    const degrees = ({ vx, vz }) => { const way = Math.atan2(vx, -vz) / D; return way < -60 ? way + 360 : way; };
    return {
      end: degrees(air.at(-1)), speed: air.at(-1).speed, before: jumped.speed,
      most: Math.max(...air.map(({ speed }) => speed)),
    };
  };
  const notches = train("WheelUp", 1.55, 10, 0.04);

  test("with a few notches all of his speed goes to where he looks, all the way round", () => {
    for (const fps of [60, 144, 240]) {
      for (const slide of [true, false]) {
        for (const side of [true, false]) {
          const { end, speed, before } = turn({ notches, fps, slide, side });
          assert.ok(end > 165 && end < 215, `${fps}, slide ${slide}, side key ${side}: ${end}`);
          assert.ok(speed > before * 0.98, `${fps}, slide ${slide}, side key ${side}: ${speed} of ${before}`);
        }
      }
    }
  });

  test("it is a skill: one notch is not enough, and without the wheel the keys do less", () => {
    const one = turn({ notches: train("WheelUp", 1.6, 1), side: false });
    assert.ok(one.end < 75, `${one.end}`);
    const keys = turn({});
    assert.ok(keys.end < 130 && keys.speed < keys.before * 0.97, `${keys.end} at ${keys.speed} of ${keys.before}`);
  });

  test("never faster than he jumped", () => {
    for (const mouse of [0, 60, 90, 120, 180]) {
      for (const every of [0.008, 0.016, 0.04, 0.09]) {
        const { most, before } = turn({ mouse, notches: train("WheelUp", 1.51, 40, every) });
        assert.ok(most <= before + 1e-6, `${mouse}, ${every}: ${most} of ${before}`);
      }
    }
  });

  test("a notch never turns him back from where the side key has turned him", () => {
    const keys = turn({ mouse: 40 });
    const both = turn({ mouse: 40, notches });
    assert.ok(both.end > keys.end - 20, `${both.end}, with keys alone ${keys.end}`);
  });

  test("late in the jump a notch turns him less, and then not at all", () => {
    const end = (from) => turn({ notches: train("WheelUp", from, 1), side: false }).end;
    const late = [1.9, 2.0, 2.1].map(end);
    late.forEach((way, i) => assert.ok(i === 0 || way <= late[i - 1] + 1e-6, `${late}`));
    assert.ok(Math.abs(end(1.5 + MOVE.swingS + 0.02) - turn({ side: false }).end) < 1);
  });

  test("the same on every screen", () => {
    const ends = [60, 144, 240].map((fps) => turn({ notches, fps }));
    for (const { end, speed } of ends) {
      assert.ok(Math.abs(end - ends[0].end) < 4, `${end}, ${ends[0].end}`);
      assert.ok(Math.abs(speed - ends[0].speed) < 0.15);
    }
  });

  test("with W down the wheel does nothing new", () => {
    const keys = [[0.01, "KeyW", true], [0.02, "ShiftLeft", true], [1.5, "Space", true], [1.6, "KeyD", true]];
    const yaw = (t) => -1.5 * Math.min(1, Math.max(0, t - 1.5));
    const plain = play(keys, { yaw, seconds: 2.4 }).frames;
    assert.deepEqual(play([...keys, ...notches], { yaw, seconds: 2.4 }).frames, plain);
  });
});
