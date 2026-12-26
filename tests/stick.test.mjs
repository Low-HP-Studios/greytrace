// The rules of sticks, buttons and held directions, without a browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { shapeLook, shapeMove } = await loadModule("/src/sim/input/stick.ts");
const { FreshDirection } = await loadModule("/src/sim/input/fresh-direction.ts");
const { LetGoGuard, PressEdge } = await loadModule("/src/sim/input/press.ts");
const { SprintLatch, holdInSprint } = await loadModule("/src/sim/input/sprint-latch.ts");
const { Repeat } = await loadModule("/src/sim/input/repeat.ts");
const { PAD } = await loadModule("/src/game/input/pad/pad-numbers.ts");

const LOOK = { inner: 0.08, outer: 0.04, power: 2, turn: 4, upDown: 0.7 };
const MOVE = { inner: 0.12, full: 0.9, from: 0.18 };
const D = Math.PI / 180;
const at = (degrees, push = 1) => [Math.sin(degrees * D) * push, Math.cos(degrees * D) * push];
const look = (x, y, more) => ({ ...shapeLook(x, y, { ...LOOK, ...more }, {}) });
const move = (x, y) => ({ ...shapeMove(x, y, MOVE, {}) });
const near = (value, want, off = 1e-9, text = "") => assert.ok(Math.abs(value - want) <= off, `${text} ${value}, not ${want}`);

test("stick: nothing inside the dead zone, full at the rim, no jump at the edges", () => {
  for (const [x, y] of [[0, 0], [0.08, 0], [0, -0.079], [0.05, 0.05]]) assert.deepEqual(look(x, y), { yaw: 0, pitch: 0 });
  assert.deepEqual(move(0.1, 0.05), { x: 0, y: 0, push: 0 });
  near(look(-1, 0).yaw, 4);
  near(look(-0.96, 0).yaw, 4);
  near(look(0, 1).pitch, 2.8);
  assert.ok(look(1, 0).yaw < 0 && look(0, -1).pitch < 0, "right turns right, down looks down");
  near(look(0, 1, { upDown: -0.7 }).pitch, -2.8);
  assert.ok(Math.abs(look(0.081, 0).yaw) < 0.01);
  near(move(0, 0.9).push, 1);
  near(move(0, 0.1201).push, 0.18, 0.001);
  let last = 0;
  for (let length = 0; length <= 1.0001; length += 0.01) {
    const { yaw } = look(-length, 0);
    assert.ok(yaw >= last && yaw - last < 0.1, `${length}`);
    last = yaw;
  }
});

test("stick: the way has length 1 and the corners of the square ask for no more than the rim", () => {
  for (let degrees = 0; degrees < 360; degrees += 7) {
    for (const push of [0.2, 0.5, 0.95, 1, 1.4]) {
      const [x, y] = at(degrees, push);
      const way = move(x, y);
      near(Math.hypot(way.x, way.y), 1);
      assert.ok(way.push >= 0.18 && way.push <= 1);
      near(Math.atan2(way.x, way.y), Math.atan2(x, y), 1e-9);
      const turn = look(x, y, { upDown: 1 });
      assert.ok(Math.hypot(turn.yaw, turn.pitch) <= 4 + 1e-9);
    }
  }
});

test("stick: a new direction counts once, at rest, and not for a thumb that trembles", () => {
  for (const fps of [30, 60, 144, 240]) {
    const fresh = new FreshDirection(PAD);
    const counted = [];
    const play = (from, to, degrees) => {
      for (let now = from; now < to; now += 1000 / fps) {
        const [x, y] = at(degrees(now));
        if (fresh.step(x, y, true, now)) counted.push(Math.round(degrees(now)));
      }
    };
    play(0, 300, () => 0);
    play(300, 380, (now) => ((now - 300) / 80) * 90);
    play(380, 600, () => 90);
    play(600, 1200, (now) => 90 + 8 * Math.sin(now * 0.037));
    play(1200, 1500, () => 119);
    play(1500, 1800, () => 121);
    assert.deepEqual(counted, [0, 90, 121], `${fps} frames`);
    assert.equal(fresh.step(0, 0, false, 1900), false);
    const [x, y] = at(121);
    let again = 0;
    for (let now = 2000; now < 2200; now += 1000 / fps) again += fresh.step(x, y, true, now) ? 1 : 0;
    assert.equal(again, 1, "out of the middle the same way is new again");
  }
});

test("stick: a direction that was held at a change is not new", () => {
  const fresh = new FreshDirection(PAD);
  fresh.take(...at(10), true);
  for (let now = 0; now < 200; now += 10) assert.equal(fresh.step(...at(10), true, now), false);
  let turned = 0;
  for (let now = 200; now < 400; now += 10) turned += fresh.step(...at(-80), true, now) ? 1 : 0;
  assert.equal(turned, 1);
});

test("press: a trigger does not flutter between its two values", () => {
  const edge = new PressEdge();
  const seen = [0, 0.24, 0.25, 0.2, 0.16, 0.15, 0.2, 0.24, 0.3].map((value) => [edge.step(value, 0.25, 0.15), edge.down]);
  assert.deepEqual(seen, [
    [false, false], [false, false], [true, true], [false, true], [false, true], [true, false], [false, false], [false, false], [true, true],
  ]);
});

test("press: what was held at a change counts only after it was up once", () => {
  const guard = new LetGoGuard(2);
  assert.equal(guard.step(0, true), true);
  guard.arm(0);
  assert.deepEqual([guard.step(0, true), guard.step(0, true), guard.step(1, true)], [false, false, true]);
  assert.equal(guard.step(0, false), false);
  assert.equal(guard.isArmed(0), false);
  assert.equal(guard.step(0, true), true);
});

test("sprint: one press switches it on, the way of the stick ends it", () => {
  const latch = new SprintLatch(PAD);
  const run = (degrees, push, from, ms, aiming = false) => {
    let on = false;
    for (let now = from; now <= from + ms; now += 10) on = latch.step(...at(degrees), push, aiming, false, now);
    return on;
  };
  latch.press(...at(0), 1);
  assert.equal(run(0, 1, 0, 300), true);
  assert.equal(run(58, 1, 300, 500), true, "58 degrees go on");
  assert.equal(run(70, 1, 800, 80), true, "a moment past it is forgiven");
  assert.equal(run(0, 1, 890, 200), true);
  assert.equal(run(70, 1, 1100, 120), false);
  latch.press(...at(0), 1);
  assert.equal(run(0, 0.4, 2000, 120), false, "half a push ends it");
  latch.press(...at(0), 1);
  assert.equal(run(0, 1, 3000, 10, true), false, "so does the aim");
  latch.press(0, 0, 0);
  assert.equal(run(0, 1, 4000, 50), false, "a press at rest is none");
  latch.press(...at(0), 1);
  latch.press(...at(0), 1);
  assert.equal(run(0, 1, 5000, 50), false, "the second press ends it");
});

test("sprint: at full push it starts by itself, if the player wants that", () => {
  const latch = new SprintLatch(PAD);
  assert.equal(latch.step(...at(0), 0.9, false, true, 0), false);
  assert.equal(latch.step(...at(55), 1, false, true, 10), false);
  assert.equal(latch.step(...at(30), 1, false, true, 20), true);
  assert.equal(new SprintLatch(PAD).step(...at(0), 1, false, false, 0), false);
});

test("sprint: between the two limits the way is held at the first", () => {
  for (const [from, to] of [[0, 0], [45, 45], [50, 50], [55, 50], [60, 50], [-57, -50], [65, 65], [180, 180]]) {
    const [x, y] = at(from);
    const way = { x, y };
    holdInSprint(way, PAD);
    near(Math.atan2(way.x, way.y) / D, to, 1e-6, `${from}:`);
  }
});

test("repeat: one step at once, a wait, then a step at a time; a late picture does not catch up", () => {
  const repeat = new Repeat();
  const steps = [];
  for (let now = 0; now <= 800; now += 10) if (repeat.step("down", now, 350, 110)) steps.push(now);
  assert.deepEqual(steps, [0, 350, 460, 570, 680, 790]);
  assert.equal(repeat.heldFor(800), 800);
  assert.equal(repeat.step("down", 3000, 350, 110), 1);
  assert.equal(repeat.step("down", 3010, 350, 110), 0);
  assert.equal(repeat.step("up", 3020, 350, 110), 1);
  assert.equal(repeat.step(null, 3030, 350, 110), 0);
  assert.equal(repeat.step("up", 3040, 350, 110), 1);
});
