import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { HZ, playMap, worldOf } from "./moves-player.mjs";
import { INLET_ROUTE, STANDPIPE_ROUTE } from "./moves-routes.mjs";
import { playParts, searchLeg } from "./moves-search.mjs";
import { FAIR_MS, OWN_MOVES, playAtRandom, playHands, pressWindows } from "./moves-sweeps.mjs";

const { MOVEMENT_MAPS, getMovementMap } = await loadModule("/src/sim/maps/moves/index.ts");
const { medalFor, nextMedal } = await loadModule("/src/sim/maps/moves/movement-map.ts");
const { FALL_WAIT_S, MovesRun } = await loadModule("/src/sim/maps/moves/moves-run.ts");
const { createPathSample } = await loadModule("/src/sim/maps/moves/run-path.ts");
const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { canStand, gapTo, groundAt, isFree } = await loadModule("/src/sim/movement/world.ts");

const INLET = getMovementMap("inlet");
const STANDPIPE = getMovementMap("standpipe");
const ROUTES = { inlet: INLET_ROUTE, standpipe: STANDPIPE_ROUTE };
const DEG = Math.PI / 180;

/** The game's own way: frames of any length, keys by the time they were pressed. `script`: [second, button or "yaw", value]. */
function playFrames(map, script, { fps, seconds, gate = 0, asks = [] }) {
  const sim = new MovementSim(worldOf(map));
  const run = new MovesRun(map);
  sim.rules = run;
  sim.settings.freeHands = true;
  const { back } = map.gates[gate];
  sim.reset(back.x, back.y, back.z, back.yaw * DEG);
  run.gate = gate;
  const events = [];
  let next = 0;
  let yaw = back.yaw * DEG;
  sim.advance(0, yaw);
  for (let frame = 1; frame <= seconds * fps; frame += 1) {
    const now = (frame * 1000) / fps;
    while (next < script.length && script[next][0] * 1000 <= now) {
      const [at, what, value] = script[next];
      if (what === "yaw") yaw = value * DEG;
      else sim.button(what, value, at * 1000, now);
      next += 1;
    }
    for (const ask of asks) if (!ask.done && ask.at * 1000 <= now) { run[ask.what](); ask.done = true; }
    sim.advance(now, yaw);
    events.push(...run.events);
    run.events.length = 0;
  }
  return { sim, run, events };
}

describe("movement maps", () => {
  for (const map of MOVEMENT_MAPS) {
    test(`${map.name}: every checkpoint can be stood at, and nobody has fallen there`, () => {
      const world = worldOf(map);
      assert.ok(map.version >= 1);
      map.gates.forEach((gate, i) => {
        const { x, y, z } = gate.back;
        assert.ok(gapTo(gate, x, z) < 0, `${gate.name}: one stands in it again`);
        assert.ok(Math.abs(groundAt(world, x, z, y, 0.1) - y) < 1e-6, `${gate.name}: on the ground`);
        assert.ok(isFree(world, x, z, y, MOVE.stand), `${gate.name}: free`);
        assert.ok(canStand(world, x, z, y));
        assert.ok(y >= gate.minY && gate.fallY < gate.minY && gate.fallY > map.waterY, gate.name);
        assert.ok(gapTo(map.hall, x, z) < -MOVE.radius, `${gate.name}: in the hall`);
        if (i > 0) assert.notEqual(gate.name, map.gates[i - 1].name);
      });
      const { gold, silver, bronze } = map.medalsS;
      assert.ok(gold < silver && silver < bronze);
    });

    test(`${map.name}: a clean run is a gold one`, () => {
      const { done, falls, timeS, splits } = playMap(map, ROUTES[map.id], { maxS: 60 });
      assert.ok(done);
      assert.equal(falls, 0);
      assert.equal(medalFor(map, timeS), "gold", `${timeS.toFixed(2)} s`);
      assert.equal(splits.length, map.gates.length - 1);
      assert.ok(splits.every((at, i) => at > (splits[i - 1] ?? 0)));
    });

    test(`${map.name}: every press has room`, () => {
      for (const { leg, early, late } of pressWindows(map)) {
        assert.ok(early >= FAIR_MS.oneWay && late >= FAIR_MS.oneWay && early + late >= FAIR_MS.all, `${leg}: ${early} to ${late} ms`);
      }
    });

    test(`${map.name}: everybody gets there, a beginner with a medal`, () => {
      const beginner = playHands(map, "beginner", 12);
      const good = playHands(map, "good", 12);
      assert.equal(beginner.done, 12);
      assert.equal(good.done, 12);
      assert.ok(beginner.half <= map.medalsS.bronze, `a beginner ${beginner.half} s`);
      assert.ok(good.best <= map.medalsS.gold && good.half <= map.medalsS.silver, `a good one ${good.best} to ${good.half} s`);
    });

    test(`${map.name}: nobody gets out of the hall`, () => {
      assert.deepEqual(playAtRandom(map, 120, 7).bad.slice(0, 3), []);
    });
  }

  test("Standpipe: no leg without its own move", () => {
    for (const { leg, ...how } of OWN_MOVES) {
      const { done, nearest } = searchLeg(STANDPIPE, leg - 1, { ...how, tries: 300, rounds: 6, seed: leg });
      assert.equal(done, 0, `leg ${leg} without ${how.without.join(" or ")}`);
      assert.ok(nearest > 0.3);
    }
  });
});

describe("the last leg of Standpipe", () => {
  // Found by the search on the first form of its yellow wall: a slide-jump over the thin wall and two kicks, no boost.
  const part = ([s, yaw, side, crouch, jump]) => ({ s, yaw, w: true, side, crouch: crouch === 1, jump: jump === 1, wheel: false });
  const WITHOUT_BOOST = [
    [0.555, -146.5, 0, 0, 0], [1.176, -173.2, 0, 1, 1], [0.02, -132.9, 0, 0, 1], [0.31, -206.5, 1, 1, 0], [0.072, -27, 0, 0, 0],
    [0.79, -127.8, 0, 1, 1], [0.086, -143.1, 0, 1, 1], [0.02, -124.8, -1, 1, 1], [0.474, -190.5, 0, 0, 1],
  ].map(part);

  test("its wall is out of reach without the boost", () => {
    const isWall = ({ minX, maxY }) => minX === 15.6 && maxY === 17;
    assert.equal(STANDPIPE.blocks.filter(isWall).length, 1);
    const before = { ...STANDPIPE, blocks: STANDPIPE.blocks.map((block) => (isWall(block) ? { ...block, minZ: -3.6, minY: 11.5 } : block)) };
    assert.ok(playParts(before, 7, WITHOUT_BOOST, ["boost"]).done, "these keys got there once, so they say something");
    assert.ok(!playParts(STANDPIPE, 7, WITHOUT_BOOST, ["boost"]).done);
  });
});

describe("a run on a movement map", () => {
  // Straight on over the first gap of Inlet without a sprint, and off the next edge into the water.
  const SCRIPT = [[0.2, "forward", true], [1.9, "jump", true], [2.0, "jump", false]];

  test("is the same at any frame rate, to the last digit", () => {
    const runs = [30, 60, 144, 240].map((fps) => playFrames(INLET, SCRIPT, { fps, seconds: 8 }));
    const [first, ...rest] = runs.map(({ events }) => events.filter(({ type }) => type !== "restarted"));
    assert.ok(first.some(({ type }) => type === "started") && first.some(({ type, fell }) => type === "back" && fell));
    for (const events of rest) assert.deepEqual(events.slice(0, first.length), first.slice(0, events.length));
  });

  test("starts as he leaves the start, and the time lies inside the tick", () => {
    const { run, sim } = playFrames(INLET, SCRIPT, { fps: 60, seconds: 1.6 });
    assert.equal(run.phase, "running");
    const gone = INLET.gates[0].minZ - sim.state.z;
    // At a jog since then: where he is tells how long ago it was, far finer than a tick.
    assert.ok(Math.abs(run.timeAt(sim.state.t) - gone / -sim.state.vz) < 0.1 / HZ, `${run.timeAt(sim.state.t)} ${gone / -sim.state.vz}`);
  });

  test("a fall costs 0.3 s at the last checkpoint, and the clock runs on", () => {
    const { run, events, sim } = playFrames(INLET, [[0.1, "forward", true]], { fps: 60, seconds: 4 });
    const fell = events.find(({ type }) => type === "back");
    assert.ok(fell.fell);
    assert.equal(fell.gate, 0);
    assert.ok(run.falls >= 1);
    assert.ok(run.timeAt(sim.state.t) > fell.timeS);
    assert.equal(run.phase, "running");
    // Forward is still held: he stands for the wait, and goes on by himself after it.
    const again = new MovesRun(INLET);
    again.phase = "running";
    const state = { ...sim.state, x: 0, y: -5, z: 0, t: 10 };
    const input = { moveX: 0, moveY: 1, sprint: true, jumpPresses: 1 };
    state.y = -5;
    again.beforeTick(state, input);
    assert.equal(again.afterTick(state, 1 / HZ), INLET.gates[0].back.yaw * DEG, "and it says where he looks");
    again.beforeTick(state, input);
    assert.deepEqual([input.moveY, input.sprint, input.jumpPresses], [0, false, 0]);
    const later = { moveX: 0, moveY: 1, sprint: true, jumpPresses: 1 };
    state.t += FALL_WAIT_S + 1e-3;
    again.beforeTick(state, later);
    assert.deepEqual([later.moveY, later.sprint, later.jumpPresses], [1, true, 1]);
  });

  test("nobody is faster than another", () => {
    const run = new MovesRun(INLET);
    const input = { sprintScale: 1.4, jogScale: 1.2, walkScale: 1, crouchScale: 0.5 };
    run.beforeTick({ t: 0 }, input);
    assert.deepEqual(input, { sprintScale: 1, jogScale: 1, walkScale: 1, crouchScale: 1 });
  });

  test("back keeps the clock, again puts it to 0", () => {
    const back = playFrames(INLET, SCRIPT, { fps: 60, seconds: 1.7, asks: [{ at: 1.5, what: "askBack" }] });
    assert.deepEqual(back.events.map(({ type }) => type), ["started", "back"]);
    assert.equal(back.events[1].fell, false);
    assert.equal(back.run.falls, 0);
    assert.ok(back.run.timeAt(back.sim.state.t) > 0.3);
    const again = playFrames(INLET, SCRIPT, { fps: 60, seconds: 1.55, asks: [{ at: 1.5, what: "askRestart" }] });
    assert.equal(again.events.at(-1).type, "restarted");
    assert.equal(playFrames(INLET, SCRIPT, { fps: 60, seconds: 1.5, asks: [{ at: 1.5, what: "askRestart" }] }).sim.placedYaw, 0);
    assert.equal(again.run.phase, "ready");
    assert.equal(again.run.timeAt(again.sim.state.t), 0);
    assert.ok(Math.abs(again.sim.view.z - INLET.gates[0].back.z) < 0.6, "the picture jumps there at once");
  });

  test("the way of a run begins where he leaves the start, also after another one", () => {
    const edge = INLET.gates[0].minZ;
    const first = createPathSample();
    for (const asks of [[], [{ at: 1.5, what: "askRestart" }], [{ at: 0.3, what: "askBack" }]]) {
      const { run } = playFrames(INLET, [[0.1, "forward", true]], { fps: 60, seconds: 3, asks });
      assert.equal(run.phase, "running");
      assert.ok(run.path.at(0, first));
      assert.ok(first.z <= edge && first.z > edge - 0.1, `${first.z}`);
      assert.equal(first.placed, false);
    }
  });

  test("checkpoints count in their order only, and standing", () => {
    const { run } = playFrames(STANDPIPE, [], { fps: 60, seconds: 0.2 });
    const state = { ...playFrames(STANDPIPE, [], { fps: 60, seconds: 0.1 }).sim.state };
    const at = ({ x, y, z }, mode = "ground") => {
      Object.assign(state, { x, y, z, mode, t: state.t + 1 / HZ });
      run.afterTick(state, 1 / HZ);
      run.beforeTick(state, {});
      return run.gate;
    };
    run.phase = "running";
    assert.equal(at(STANDPIPE.gates[3].back), 0, "not the third one first");
    assert.equal(at(STANDPIPE.gates[1].back, "air"), 0, "not in the air");
    assert.equal(at(STANDPIPE.gates[1].back), 1);
    assert.equal(at(STANDPIPE.gates[2].back), 2);
  });

  test("medals", () => {
    const { gold, silver, bronze } = INLET.medalsS;
    assert.equal(medalFor(INLET, gold), "gold");
    assert.equal(medalFor(INLET, gold + 0.01), "silver");
    assert.equal(medalFor(INLET, silver + 0.01), "bronze");
    assert.equal(medalFor(INLET, bronze + 0.01), null);
    assert.equal(nextMedal(INLET, null), "bronze");
    assert.equal(nextMedal(INLET, bronze + 5), "bronze");
    assert.equal(nextMedal(INLET, bronze), "silver");
    assert.equal(nextMedal(INLET, gold), null);
  });
});
