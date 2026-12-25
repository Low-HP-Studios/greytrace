// MovementSim: keys with a time, frames of any length, the place between ticks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { loadModule } from "../scripts/load-module.mjs";
import { at, box, worldOf } from "./movement-lab-sweeps.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const { MAX_TICKS, MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { getLabStation, LAB_WORLD } = await loadModule("/src/sim/movement/lab.ts");
const { LabPilot, play } = await loadModule("/src/sim/movement/lab-run.ts");

const TICK = 1000 / 120;
const START = 50_000;
const WALL = worldOf([box(-9, 9, -1, 0, 6)]);
const HOLD_RUN = [{ key: "forward", down: true, at: 0 }, { key: "sprint", down: true, at: 0 }];
/** `at`: the real time in ms; `held`: how long the page keeps it back. */
const tap = (key, time, held = 0, length = 50) =>
  [{ key, down: true, at: time, held }, { key, down: false, at: time + length, held }];

/** Plays a list of keys with frames at the times `frame(i)`; collects events and ticks. */
function drive(world, start, list, { frame = (i) => (i * 1000) / 120, until = 4000, yaw = () => 0, each } = {}) {
  const sim = new MovementSim(world);
  sim.reset(start.x, start.y, start.z, 0);
  sim.advance(START, yaw(0));
  const waiting = list.map((entry) => ({ held: 0, ...entry }));
  const events = [];
  for (let i = 1; frame(i) <= until; i += 1) {
    const now = frame(i);
    for (const entry of waiting) {
      if (entry.sent || entry.at + entry.held > now) continue;
      entry.sent = true;
      sim.button(entry.key, entry.down, START + entry.at, START + now);
    }
    sim.advance(START + now, yaw(now));
    for (let e = 0; e < sim.events.count; e += 1) events.push({ ...sim.events.items[e] });
    each?.(sim, now);
  }
  return { sim, events };
}
const numbers = ({ x, y, z, vx, vy, vz, mode, tick }) => [x, y, z, vx, vy, vz, mode, tick];

test("the same keys give the same run at every frame rate", () => {
  const list = [
    ...HOLD_RUN, ...tap("crouch", 1201.3, 0, 300), ...tap("jump", 1403.7), ...tap("jump", 1701.1),
    ...tap("crouch", 2313, 0, 210), ...tap("jump", 2502.1),
  ];
  const frames = [
    (i) => i * TICK, (i) => (i * 1000) / 30, (i) => (i * 1000) / 60, (i) => (i * 1000) / 144, (i) => i * 4, (i) => i,
    (i) => i * 11 + Math.sin(i * 7) * 4,
  ];
  const runs = frames.map((frame) => {
    const { events } = drive(WALL, at(0, 14), list, { frame, until: 3950 });
    return events.map(({ type, t, x, y, z, speed }) => [type, t, x, y, z, speed]);
  });
  assert.ok(runs[0].length > 6);
  for (const run of runs.slice(1)) assert.deepEqual(run, runs[0]);
});

test("the turn in the air and the throw off a ledge are the same at every frame rate", () => {
  const ledge = worldOf([box(-9, 9, -3, 0, 2)]);
  const lists = [
    [worldOf(), at(0, 14), [...HOLD_RUN, ...tap("jump", 1203.7), { key: "forward", down: false, at: 1251.3 }, ...tap("right", 1263.9, 0, 600), ...tap("left", 1395.2, 0, 90)], "airTurned"],
    [ledge, at(0, 9), [...HOLD_RUN, ...tap("jump", 800), ...tap("jump", 1255.5)], "jumped"],
  ];
  const frames = [(i) => i * TICK, (i) => (i * 1000) / 30, (i) => (i * 1000) / 60, (i) => (i * 1000) / 144, (i) => (i * 1000) / 240];
  for (const [world, start, list, wanted] of lists) {
    const runs = frames.map((frame) => drive(world, start, list, { frame, until: 2950 }).events
      .map(({ type, t, x, y, z, speed, boosted, turned }) => [type, t, x, y, z, speed, boosted, turned]));
    assert.ok(runs[0].some((event) => event[0] === wanted && (wanted === "airTurned" || event[6])), JSON.stringify(runs[0]));
    for (const run of runs.slice(1)) assert.deepEqual(run, runs[0]);
  }
});

const touch = drive(WALL, at(0, 10), [...HOLD_RUN, ...tap("jump", 970)]).events.find(({ type }) => type === "wallTouched").t * 1000;
const kick = (time, held) =>
  drive(WALL, at(0, 10), [...HOLD_RUN, ...tap("jump", 970), ...tap("jump", time, held)]).events.find(({ type }) => type === "kicked");

test("a press counts from the time it was made, not from the time it came in", () => {
  assert.equal(kick(touch + 20, 60).quality, 1);
  const late = kick(touch + 140, 70);
  assert.equal(late.quality, 1);
  assert.ok(late.t * 1000 > touch + 200 && Math.abs(late.late - 0.14) < 1e-6);
  assert.ok(kick(touch + 240, 0).quality < 1);
});

test("no press is lost, but one far too old is dropped", () => {
  const jumps = (list, options) => drive(worldOf(), at(0, 0), list, options).events.filter(({ type }) => type === "jumped").length;
  assert.equal(jumps(tap("jump", 1000, 200)), 1);
  assert.equal(jumps(tap("jump", 1000, 400)), 0);
  assert.equal(jumps(tap("jump", 1001.1, 0, 2)), 1);
  const random = createRandom(5);
  for (let i = 0; i < 300; i += 1) {
    const step = 1000 / (20 + random() * 220);
    assert.equal(jumps(tap("jump", 200 + random() * 300, random() * 120, 10 + random() * 100), { frame: (k) => k * step, until: 1100 }), 1, `${i}`);
  }
});

test("the picture is smooth between ticks and one tick behind at most", () => {
  let before = null;
  drive(worldOf(), at(0, 0), HOLD_RUN, {
    frame: (i) => (i * 1000) / 144, until: 3000,
    each: ({ view, state }, now) => {
      if (before && now > 1000) {
        assert.ok(Math.abs((before.z - view.z) / (now - before.now) - 0.0086) < 1e-6, `${now}`);
        assert.ok(Math.abs(view.drawnVz + 8.6) < 1e-3);
      }
      assert.ok(view.z >= state.z - 1e-9 && view.z - state.z <= 8.6 / 120 + 1e-9);
      before = { z: view.z, now };
    },
  });
});

test("a turn is spread over the ticks of a frame", () => {
  const { sim } = drive(worldOf(), at(0, 0), HOLD_RUN, { frame: (i) => i * 50, until: 2000, yaw: (now) => now / 1000 });
  const fine = drive(worldOf(), at(0, 0), HOLD_RUN, { until: 2000, yaw: (now) => now / 1000 }).sim;
  assert.ok(Math.hypot(sim.view.x - fine.view.x, sim.view.z - fine.view.z) < 1e-6);
});

test("a long stop drops time, and a pause none of the state", () => {
  const { sim } = drive(worldOf(), at(0, 0), HOLD_RUN, { until: 1500 });
  const { tick } = sim.state;
  sim.advance(START + 1500 + 900, 0);
  assert.equal(sim.state.tick, tick + MAX_TICKS);
  const z = sim.view.z;
  sim.restartClock(START + 9000);
  sim.advance(START + 9000, 0);
  assert.ok(Math.abs(sim.view.z - z) < 1e-9);
  sim.advance(START + 9000 + 2 * TICK, 0);
  assert.equal(sim.state.tick, tick + MAX_TICKS + 2);
  assert.ok(Math.abs(sim.view.speed - 8.6) < 1e-9);
});

test("a teleport is no speed, keeps the held keys when asked, and a spawn lets them go", () => {
  const { sim } = drive(worldOf(), at(0, 0), HOLD_RUN, { until: 1500 });
  sim.reset(30, 0, 30, 0, true);
  sim.advance(START + 1504, 0);
  assert.ok(Math.hypot(sim.view.drawnVx, sim.view.drawnVz) < 1 && sim.view.z > 29.9);
  sim.advance(START + 2000, 0);
  assert.ok(sim.view.speed > 1);
  sim.reset(0, 0, 0, 0);
  for (let i = 1; i < 30; i += 1) sim.advance(START + 2000 + i * 10, 0);
  assert.equal(sim.view.speed, 0);
});

test("the wait for the next push runs on the game clock", () => {
  const list = [...HOLD_RUN, ...tap("crouch", 1200, 0, 200), ...tap("crouch", 2200, 0, 200)];
  const seen = [];
  drive(worldOf(), at(0, 0), list, { until: 4500, each: ({ view }, now) => seen.push({ now, ...view.slideReady }) });
  const { ready, startedAtMs, durationMs, remainingMs } = seen.find(({ now }) => now >= 1500);
  assert.equal(ready, false);
  assert.ok(Math.abs(startedAtMs - START - 1200) < 2 * TICK && Math.abs(durationMs - 1900) < 1e-6);
  assert.ok(Math.abs(remainingMs - 1600) < 2 * TICK + 10);
  // The early one at 2.2 s moves the end to 1.5 s after itself.
  const longer = seen.find(({ now }) => now >= 2300);
  assert.ok(Math.abs(longer.startedAtMs - startedAtMs) < 1e-6 && Math.abs(longer.durationMs - 2500) < 2 * TICK);
  assert.ok(Math.abs(seen.find((entry) => entry.now > 3000 && entry.ready).now - 3700) < 3 * TICK);
});

test("a coming wall and the left hand are in the view", () => {
  let least = Infinity;
  let touched = false;
  drive(WALL, at(0, 10), [...HOLD_RUN, ...tap("jump", 970)], {
    until: 1500,
    each: ({ view }) => {
      if (view.wall.comingS >= 0 && !touched) least = Math.min(least, view.wall.comingS);
      if (view.wall.touching) {
        touched = true;
        assert.ok(view.leftHandBusy && view.wall.nz === 1 && Math.abs(view.wall.z) < 1e-9);
      }
    },
  });
  assert.ok(touched && least < 0.02);
});

test("the lab's script plays the same through MovementSim, also late in a session", () => {
  for (const id of ["F1", "P2", "R10", "G3", "W6"]) {
    for (const waited of [0, 20, 1800]) {
      const [entry] = getLabStation(id).tries;
      const { rows } = play(LAB_WORLD, entry);
      const sim = new MovementSim(LAB_WORLD);
      const pilot = new LabPilot(entry.drive, entry.maxS);
      // What the player has set and holds must not matter.
      sim.settings.sprintScale = 0.5;
      sim.settings.crouchToggle = true;
      sim.advance(START, 0);
      for (let i = 1; i <= waited * 20; i += 1) sim.advance(START + i * 50, 0);
      const from = START + waited * 1000;
      const first = sim.state.tick;
      sim.autopilot = (state, input) => pilot.fill(state, input, (dz) => sim.shift(0, dz));
      sim.reset(entry.start.x, entry.start.y, entry.start.z, 0);
      sim.button("back", true, from, from);
      for (let i = 1; sim.state.tick - first < rows.length - 1; i += 1) sim.advance(from + i * 7, 0);
      const end = rows[sim.state.tick - first - 1];
      assert.ok(sim.autopilot, id);
      assert.ok(Math.hypot(sim.state.x - end.x, sim.state.y - end.y, sim.state.z - end.z) < 0.001, `${id} after ${waited} s`);
    }
  }
});

test("a hundred thousand frames leave nothing behind", () => {
  const sim = new MovementSim(LAB_WORLD);
  const run = (frames, from) => {
    for (let i = 0; i < frames; i += 1) {
      const now = from + i * TICK;
      if (i % 90 === 0) sim.button("crouch", true, now, now);
      if (i % 90 === 30) sim.button("crouch", false, now, now);
      if (i % 90 === 40) sim.button("jump", true, now, now);
      if (i % 90 === 50) sim.button("jump", false, now, now);
      if (sim.state.z < 18) sim.shift(0, 40);
      sim.advance(now, 0);
    }
  };
  sim.reset(-43, 0, 62, 0);
  sim.button("forward", true, START, START);
  sim.button("sprint", true, START, START);
  run(20_000, START);
  setFlagsFromString("--expose-gc");
  const collect = runInNewContext("gc");
  const tidy = () => {
    collect();
    return process.memoryUsage().heapUsed;
  };
  const before = tidy();
  run(100_000, START + 20_000 * TICK);
  const grown = tidy() - before;
  assert.equal(numbers(sim.state).slice(0, 6).every(Number.isFinite), true);
  assert.ok(grown < 500_000, `${(grown / 100_000).toFixed(1)} bytes a frame`);
});
