// The movement with a stick, and the keys beside it: number for number as before there was one.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { FRAMES, playKeys, RUNS } from "./movement-keys-run.mjs";

const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { FreshDirection } = await loadModule("/src/sim/input/fresh-direction.ts");
const { PAD } = await loadModule("/src/game/input/pad/pad-numbers.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS: keybinds, DEFAULT_SECOND_KEYS: secondKeys } = await loadModule("/src/game/types.ts");
const KEYS = getActionKeys({ keybinds, secondKeys });

const SAVED = JSON.parse(readFileSync(new URL("./settled/movement-keys.json", import.meta.url), "utf8"));
const FLAT = createMoveWorld({
  blockingVolumes: [], walkableSurfaces: [], collisionRects: [], jumpPads: [],
  bounds: { minX: -900, maxX: 900, minZ: -900, maxZ: 900 }, groundLevelY: 0,
});
const D = Math.PI / 180;
const START = 50000;
const near = (value, want, off, text) => assert.ok(Math.abs(value - want) <= off, `${text}: ${value}, not ${want}`);

/** `stick(s)`: [degrees from ahead, push] or null in the middle. `keys`: [seconds, button, down]. */
function play({ fps = 60, seconds, stick, keys = [], settings, onFrame }) {
  const sim = new MovementSim(FLAT);
  Object.assign(sim.settings, settings);
  sim.reset(0, 0, 0, 0);
  sim.advance(START, 0);
  const fresh = new FreshDirection(PAD);
  const events = [];
  let next = 0;
  for (let now = START; now < START + seconds * 1000 - 1e-6;) {
    now += 1000 / fps;
    const s = (now - START) / 1000;
    for (; next < keys.length && keys[next][0] <= s; next += 1) {
      sim.button(keys[next][1], keys[next][2], START + keys[next][0] * 1000, now);
    }
    if (stick) {
      const at = stick(s);
      const x = at ? Math.sin(at[0] * D) : 0;
      const y = at ? Math.cos(at[0] * D) : 0;
      sim.stick(x, y, at ? at[1] : 0, fresh.step(x, y, Boolean(at), now));
    }
    sim.advance(now, 0);
    for (let i = 0; i < sim.events.count; i += 1) events.push({ ...sim.events.items[i] });
    onFrame?.(sim, s);
  }
  return { sim, events, speed: sim.view.speed };
}

test(`movement: ${RUNS * FRAMES} frames of random keys give the numbers from before there was a stick`, () => {
  assert.equal(SAVED.length, RUNS);
  for (let run = 0; run < RUNS; run += 1) assert.equal(playKeys(run).hash, SAVED[run], `run ${run}`);
});

test("movement: a stick beside a held key changes nothing", () => {
  const keys = [[0.01, "forward", true], [0.02, "sprint", true], [0.5, "left", true], [0.6, "jump", true], [0.7, "jump", false], [1.2, "crouch", true], [1.6, "left", false]];
  const way = (stick) => {
    const places = [];
    play({ seconds: 2.5, keys, stick, onFrame: ({ view }) => places.push([view.x, view.y, view.z, view.vx, view.vz]) });
    return places;
  };
  // From the second frame on: before that no key is down and the stick moves him, as it should.
  assert.deepEqual(way((s) => (s > 0.03 ? [(s * 400) % 360, 0.7] : null)), way(null));
});

test("movement: the push scales the jog and nothing else", () => {
  for (const push of [0.1, 0.33, 0.5, 0.9, 1]) {
    near(play({ seconds: 2, stick: () => [0, push] }).speed, MOVE.jog * push, 0.001, `jog at ${push}`);
    near(play({ seconds: 2, stick: () => [0, push], keys: [[0.01, "sprint", true]] }).speed, MOVE.sprint, 0.001, "sprint");
    near(play({ seconds: 2, stick: () => [0, push], keys: [[0.01, "crouch", true]] }).speed, MOVE.crouch, 0.001, "crouch");
    near(play({ seconds: 2, stick: () => [0, push], settings: { walk: true } }).speed, MOVE.walk, 0.001, "walk");
  }
  near(play({ seconds: 2, stick: () => [0, 1], settings: { aim: true, aimShare: 0.6 } }).speed, MOVE.jog * 0.6, 0.001, "aim");
  near(play({ seconds: 2, stick: () => [0, 0.3], settings: { aim: true, aimShare: 0.6 } }).speed, MOVE.jog * 0.3, 0.001, "aim, slowly");
});

test("movement: a full stick runs, slides and jumps like the keys", () => {
  const rest = [[0.01, "sprint", true], [0.8, "crouch", true], [1.3, "jump", true], [1.35, "jump", false], [1.4, "crouch", false]];
  const seen = (options) => {
    const places = [];
    const { events } = play({ ...options, seconds: 3, onFrame: (sim) => places.push([sim.view.z, sim.view.y, sim.view.runUp]) });
    return { places, events: events.map(({ type, t }) => [type, t]) };
  };
  // The first tick is the difference: a key goes down inside a frame, the stick is read at its end.
  const keys = seen({ keys: [[1 / 60, "forward", true], ...rest].sort((a, b) => a[0] - b[0]) });
  const stick = seen({ stick: (s) => (s >= 1 / 60 ? [0, 1] : null), keys: rest });
  assert.deepEqual(stick.events.map(([type]) => type), keys.events.map(([type]) => type));
  stick.places.forEach(([z], i) => near(z, keys.places[i][0], 0.1, `frame ${i}`));
  // Half a push: the slide is as long, once the sprint is up.
  const half = seen({ stick: (s) => (s >= 1 / 60 ? [0, s < 0.7 ? 1 : 0.5] : null), keys: rest });
  half.places.forEach(([z], i) => near(z, stick.places[i][0], 1e-9, `half a push, frame ${i}`));
});

test("movement: a stick turns a jump like a freshly pressed key, at any frame rate", () => {
  for (const fps of [30, 60, 144, 240]) {
    for (const sweepMs of [0, 40, 80]) {
      const { sim, events } = play({
        fps, seconds: 1.45,
        stick: (s) => [s < 1.05 ? 0 : sweepMs === 0 ? 90 : Math.min(90, ((s - 1.05) * 90000) / sweepMs), 1],
        keys: [[0.01, "sprint", true], [1, "jump", true], [1.05, "jump", false]],
      });
      assert.equal(events.filter(({ type }) => type === "airTurned").length, 1, `${fps}, ${sweepMs}`);
      near(Math.atan2(sim.view.vx, -sim.view.vz) / D, 85, 3, `${fps} frames, ${sweepMs} ms to the side`);
    }
  }
  const wobble = play({ seconds: 1.45, stick: (s) => [8 * Math.sin(s * 37), 1], keys: [[0.01, "sprint", true], [1, "jump", true]] });
  assert.equal(wobble.events.filter(({ type }) => type === "airTurned").length, 0);
});

test("movement: letting go of everything lets go of the stick", () => {
  const { sim } = play({ seconds: 1, stick: () => [0, 1] });
  sim.releaseButtons();
  for (let i = 1; i < 60; i += 1) sim.advance(START + 1000 + i * 16, 0);
  assert.equal(sim.view.speed, 0);
  assert.equal(sim.pushed, 1);
});

test("movement: the driver looks ahead with the pushed speed, and a held key outlives the other device's button", () => {
  const driver = new MovementDriver(FLAT);
  driver.place(0, 0, 0, 0, false);
  driver.advance(START, 0);
  near(driver.wishSpeed(0), MOVE.jog, 1e-9, "keys");
  driver.sim.stick(0, 1, 0.5, true);
  near(driver.wishSpeed(0), MOVE.jog * 0.5, 1e-9, "half a push");
  driver.key(keybinds.crouch, true, KEYS, { [keybinds.crouch]: true }, START, START);
  driver.press("crouch", true, { [keybinds.crouch]: true }, KEYS, START, START);
  driver.press("crouch", false, { [keybinds.crouch]: true }, KEYS, START, START);
  driver.advance(START + 20, 0);
  assert.equal(driver.sim.isHeld("crouch"), true);
  driver.press("crouch", false, {}, KEYS, START + 20, START + 20);
  driver.advance(START + 40, 0);
  assert.equal(driver.sim.isHeld("crouch"), false);
});

test("movement: the sign for the throw off a ledge comes when a press throws, and never at a low block", async () => {
  const { at, box, worldOf } = await import("./movement-lab-sweeps.mjs");
  const { findEvent, play: playLab } = await loadModule("/src/sim/movement/lab-run.ts");
  const { isLedgeOpen } = await loadModule("/src/sim/movement/over.ts");
  /** Runs at the block and up; the second press comes so long after the sign. */
  const run = (block, afterS) => {
    let openAt;
    let up;
    const result = playLab(worldOf([block]), {
      start: at(0, 9),
      maxS: 4,
      drive: (state, t) => {
        if (state.z < 2.4) up ??= t;
        if (isLedgeOpen(state)) openAt ??= t;
        const again = openAt !== undefined && t >= openAt + afterS && t < openAt + afterS + 0.05;
        return { w: true, shift: true, jump: (up !== undefined && t < up + 0.05) || again };
      },
    });
    return { openAt, thrown: Boolean(findEvent(result, "jumped", (event) => event.boosted)) };
  };
  for (const block of [box(-3, 3, -3, 0, 2), box(-3, 3, -6, 0, 1.2), box(-3, 3, -0.6, 0, 1.2)]) {
    const { openAt, thrown } = run(block, 0);
    assert.ok(openAt > 0 && thrown, JSON.stringify([block, openAt, thrown]));
    assert.ok(run(block, 0.05).thrown, "still open a moment later");
  }
  assert.equal(run(box(-3, 3, -3, 0, 0.5), 0).openAt, undefined);
});
