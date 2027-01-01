// What the game needs beyond the stations: roofs, toggle crouch, pads, map
// edges, ramps, dummies, spawns, and random play.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { at, box, worldOf } from "./movement-lab-sweeps.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { MOVEMENT_TAB } = await loadModule("/src/game/tuning/movement-values.ts");
const { TuningBook } = await loadModule("/src/game/tuning/values.ts");
const { LAB_WORLD } = await loadModule("/src/sim/movement/lab.ts");
const { findEvent, highest, last, play, slowest } = await loadModule("/src/sim/movement/lab-run.ts");
const { createInput, createState, placeState } = await loadModule("/src/sim/movement/state.ts");
const { stepMovement } = await loadModule("/src/sim/movement/step.ts");
const { createMoveWorld, groundAt, isFree } = await loadModule("/src/sim/movement/world.ts");
const { PRACTICE_MAPS } = await loadModule("/src/game/scene/practice-maps.ts");

const RUN = { w: true, shift: true };
const near = (value, want, off, text) => assert.ok(Math.abs(value - want) <= off, `${text}: ${value}, not ${want}`);
const go = (world, start, maxS, drive, options) => play(world, { start, maxS, drive }, options);

test("a slide that ends under a low roof stays low, and stands up outside", () => {
  const world = worldOf([box(-3, 3, -8, 0, 1.6, 1.3)]);
  const { rows } = go(world, at(0, 9), 8, (state) => ({ ...RUN, crouch: state.z < 1.5 && state.z > 0.5 }));
  assert.ok(last(rows).z < -9);
  assert.ok(rows.filter(({ z }) => z < 0.3 && z > -8.3).every(({ crouched, y }) => crouched && y === 0));
  assert.equal(last(rows).crouched, false);
});

test("a head under a roof stops the rise and nothing else", () => {
  const run = go(worldOf([box(-3, 3, -9, 3, 2.5, 2.2)]), at(0, 0), 1, (_, t) => ({ jump: t < 0.05 }));
  near(highest(run.rows), 2.2 - MOVE.stand, 1e-6, "feet");
  assert.ok(findEvent(run, "headHit").impact > 0);
  assert.ok(run.rows.every(({ x, z }) => x === 0 && z === 0));
});

test("a step up under something too low is a wall", () => {
  const world = worldOf([box(-3, 3, -5, 0, 0.25), box(-3, 3, -5, 0, 2.2, 1.9)]);
  const { rows } = go(world, at(0, 2), 2, () => ({ w: true }));
  assert.equal(highest(rows), 0);
  assert.ok(last(rows).z > -0.1);
});

test("nobody climbs onto a top without room", () => {
  const world = worldOf([box(-3, 3, -3, 0, 1), box(-3, 3, -3, 0, 4, 1.8)]);
  const run = go(world, at(0, 6), 3, (state) => ({ ...RUN, jump: state.z < 1.4 && state.z > 1.1 }));
  assert.equal(findEvent(run, "overStarted"), undefined);
  assert.ok(last(run.rows).z > 0.3);
  assert.notEqual(last(run.rows).mode, "wall");
});

test("onto a top with little room he arrives crouched", () => {
  const world = worldOf([box(-3, 3, -3, 0, 1), box(-3, 3, -3, 0, 4, 2.4)]);
  const run = go(world, at(0, 6), 1.25, (state) => ({ ...RUN, jump: state.z < 1.6 && state.z > 1.2 }));
  assert.ok(findEvent(run, "overEnded")?.flag);
  assert.ok(run.rows.some(({ y, crouched }) => y === 1 && crouched));
});

test("crouch on toggle: press, press; a jump stands up", () => {
  const input = { crouchToggle: true };
  const press = (t, from) => t >= from && t < from + 0.05;
  const twice = go(worldOf(), at(0, 0), 1.5, (_, t) => ({ crouch: press(t, 0.2) || press(t, 0.8) }), { input });
  assert.equal(twice.rows.find(({ t }) => t > 0.5).crouched, true);
  assert.equal(last(twice.rows).crouched, false);
  const jump = go(worldOf(), at(0, 0), 2, (_, t) => ({ crouch: press(t, 0.2), jump: press(t, 0.6) }), { input });
  assert.ok(findEvent(jump, "jumped"));
  assert.equal(last(jump.rows).crouched, false);
  const slide = go(worldOf(), at(0, 0), 3, (_, t) => ({ ...RUN, crouch: press(t, 1) }), { input });
  assert.ok(findEvent(slide, "slideEnded").t - findEvent(slide, "slideStarted").t > 1.5);
});

test("a pad throws the player the way he looks", () => {
  const pad = { minX: -1, maxX: 1, minZ: -1, maxZ: 1, y: 0, boostVelocity: 14, launchPlanarSpeed: 9 };
  const run = go(worldOf([], { pads: [pad] }), at(0, 3), 2, (_, t) => ({ w: t < 1, yaw: 90 }));
  assert.equal(findEvent(run, "padLaunched"), undefined);
  const hit = go(worldOf([], { pads: [pad] }), at(0, 3), 1.2, () => ({ w: true }));
  near(findEvent(hit, "padLaunched").speed, 9, 1e-9, "speed");
  assert.ok(last(hit.rows).z < -4);
  assert.ok(highest(hit.rows) > 3);
});

test("the edge of the map holds in a run, a slide and a jump", () => {
  const bounds = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
  for (const more of [{}, { d: true }, { jump: true }]) {
    const { rows } = go(worldOf([], { bounds }), at(0, 4), 4, (_, t) => ({ ...RUN, ...more, crouch: t > 0.7 && !more.jump }));
    assert.ok(rows.every(({ x, z }) => Math.abs(x) <= 4.65 + 1e-9 && Math.abs(z) <= 4.65 + 1e-9));
    near(last(rows).z, -4.65, 1e-9, "at the edge");
  }
});

test("ramps: up, down, landing on one, and its side", () => {
  const ramps = [{ minX: -2, maxX: 2, minZ: -10, maxZ: 0, startY: 3, endY: 0, axis: "z" }];
  const world = worldOf([box(-2, 2, -14, -10, 3)], { ramps });
  const up = go(world, at(0, 4), 2.6, () => RUN);
  near(highest(up.rows), 3, 1e-9, "top");
  assert.ok(up.rows.every(({ y, z }) => z > 0 || z < -10 || Math.abs(y + z * 0.3) < 1e-6), "feet on the ramp");
  assert.equal(findEvent(up, "stepped") ?? findEvent(up, "overStarted"), undefined);
  const jump = go(world, at(0, 1), 0.9, (_, t) => ({ ...RUN, jump: t < 0.05 }));
  assert.ok(jump.rows.every(({ y, z }) => z > 0 || y >= -z * 0.3 - 1e-6), "never under the ramp");
  const aside = go(world, at(4, -8), 1.5, () => ({ a: true }));
  assert.ok(last(aside.rows).x >= 2.35 - 1e-6 && highest(aside.rows) === 0);
});

test("a dummy that comes back where the player stands lets him out", () => {
  const circles = [];
  const world = worldOf([], { circles });
  const { rows } = go(world, at(0.1, 0), 1, (_, t) => {
    if (t > 0.3 && circles.length === 0) circles.push({ x: 0, z: 0, radius: 0.35 });
    return {};
  });
  for (let i = 1; i < rows.length; i += 1) assert.ok(Math.abs(rows[i].x - rows[i - 1].x) < 0.03);
  near(last(rows).x, 0.7, 1e-6, "outside");
});

test("nobody hangs on a wall whose top is blocked", () => {
  const world = worldOf([box(-3, 3, -3, 0, 2.5), box(-3, 3, -3, 0, 6, 3)]);
  const run = go(world, at(0, 5), 5, (state) => ({ ...RUN, jump: state.z < 1.6 && state.z > 1.3 }));
  let on = 0;
  let most = 0;
  for (const { mode } of run.rows) most = Math.max(most, (on = mode === "wall" ? on + 1 : 0));
  assert.ok(most / 120 < 1.5, `${most / 120} s`);
});

test("shooting ends the sprint, not the slide", () => {
  const sprint = go(worldOf(), at(0, 0), 2, (_, t) => ({ ...RUN, fire: t > 1 }));
  near(last(sprint.rows).v, MOVE.jog, 0.01, "speed");
  const calm = go(worldOf(), at(0, 0), 2, (_, t) => ({ ...RUN, crouch: t > 1 }));
  const shoots = go(worldOf(), at(0, 0), 2, (_, t) => ({ ...RUN, crouch: t > 1, fire: t > 1.1, aim: t > 1.1 }));
  assert.equal(last(shoots.rows).z, last(calm.rows).z);
});

test("aiming slows by the gun's share, on foot only", () => {
  for (const aimShare of [0.75, 0.6, 0.45]) {
    const { rows } = go(worldOf(), at(0, 0), 1.5, () => ({ w: true, aim: true }), { input: { aimShare } });
    near(last(rows).v, MOVE.jog * aimShare, 0.01, "speed");
  }
});

test("a crouch just after Shift, also from a stand, becomes a slide", () => {
  for (const early of [0, 0.05, 0.1, 0.2]) {
    const run = go(worldOf(), at(0, 0), 1, (_, t) => ({ ...RUN, crouch: t >= early }));
    const slide = findEvent(run, "slideStarted");
    assert.ok(slide && slide.t < early + 0.36, `${early}: ${slide?.t}`);
  }
  const jog = go(worldOf(), at(0, 0), 1, (_, t) => ({ w: true, crouch: t > 0.5 }));
  assert.equal(findEvent(jog, "slideStarted"), undefined);
});

test("a spawn forgets everything", () => {
  const state = createState();
  const input = createInput();
  Object.assign(input, { moveY: 1, sprint: true });
  for (let i = 0; i < 200; i += 1) {
    input.crouch = i > 150;
    input.crouchPresses = i === 151 ? 1 : 0;
    input.crouchAt = state.t;
    stepMovement(worldOf(), state, input, 1 / 120);
  }
  assert.equal(state.mode, "slide");
  placeState(state, 1, 2, 3);
  const fresh = createState();
  placeState(fresh, 1, 2, 3);
  for (const key of ["vx", "vy", "vz", "mode", "crouched", "wantCrouch", "run", "readyAt", "jumpAt", "slideWantAt", "soft"]) {
    assert.equal(state[key], fresh[key], key);
  }
});

/** What gravity adds to a fall from one tick to the next (metres). */
const fallMore = () => -MOVE.gDown / 120 / 120;
/**
 * How much farther the feet went down in a tick than a fall takes them. `fell`: the fall of the tick
 * before; going over a top it is the one the body came with, so the next `fell` is given back too.
 */
function pull(from, to, fell) {
  const falls = Math.max(0, from.y - to.y);
  const onFoot = from.mode === "ground" || from.mode === "slide";
  return { more: onFoot ? 0 : falls - fell - fallMore(), fell: to.mode === "over" ? Math.max(fell, falls) : falls };
}
/** The most of that in a run (metres), and where. */
function pulledDown({ rows }) {
  let most = 0;
  let where = "";
  let fell = 0;
  for (let i = 1; i < rows.length; i += 1) {
    const now = pull(rows[i - 1], rows[i], fell);
    fell = now.fell;
    if (now.more <= most) continue;
    most = now.more;
    where = `${rows[i].t} s, ${rows[i].mode}, feet ${rows[i - 1].y} to ${rows[i].y}`;
  }
  return { most, where };
}

/** Runs off a block at a sprint with a jump at its edge, toward something `away` metres off. */
const jumpOff = (from, away, top, depth) => go(
  worldOf([box(-3, 3, 0, 6, from), box(-3, 3, -away - depth, -away, top)]), at(0, 5.5, from), 2.2,
  (state, t, memory) => {
    if (state.z < 0.25) memory.jumped ??= t;
    return { ...RUN, jump: memory.jumped !== undefined && t < memory.jumped + 0.05 };
  },
);

test("falling toward something low, the feet are never pulled down to its top", () => {
  for (const [from, tops] of [[2.4, [0.8]], [1, [0.3, 0.5, 0.8]]]) {
    for (const top of tops) {
      for (const depth of [0.2, 0.45, 3]) {
        for (let away = 2; away < 8.7; away += 0.05) {
          const { most, where } = pulledDown(jumpOff(from, away, top, depth));
          assert.ok(most < 0.01, `from ${from} m, ${top} m high, ${depth} deep, ${away.toFixed(2)} m away: ${where}`);
        }
      }
    }
  }
});

test("a fall that ends on a thin wall goes over it without losing speed", () => {
  let over = 0;
  for (let away = 5; away < 7; away += 0.02) {
    const run = jumpOff(2.4, away, 0.8, 0.45);
    if (!findEvent(run, "overStarted")) continue;
    over += 1;
    near(slowest(run, 0, -away - 0.8), MOVE.sprint, 0.01, `speed, ${away.toFixed(2)} m away`);
  }
  assert.ok(over > 5, `${over} went over`);
});

test("toes that catch an edge on the way up do not cost the jump its speed", () => {
  const world = worldOf([box(-3, 3, -0.45, 0, 0.8)]);
  let caught = 0;
  // The body meets the face with its feet a hair under the top.
  for (let y = 0.7; y < 0.8; y += 0.002) {
    const state = createState();
    const input = createInput();
    placeState(state, 0, y, 0.36);
    Object.assign(state, { mode: "air", vy: 5, vz: -11, jumped: true, climbs: true, airCap: 11, crouched: true, wantCrouch: true });
    Object.assign(input, { moveY: 1, sprint: true, crouch: true });
    let hit = false;
    for (let tick = 0; tick < 24; tick += 1) {
      stepMovement(world, state, input, 1 / 120);
      if (state.mode === "air" && Math.hypot(state.vx, state.vz) < 8) hit = true;
    }
    if (hit) caught += 1;
    assert.ok(state.z < -0.8, `feet at ${y.toFixed(3)}: only at ${state.z}`);
  }
  assert.ok(caught > 0);
});

test("a jump off a block of the movement map falls as it should", () => {
  const map = PRACTICE_MAPS.lab;
  const world = createMoveWorld({ ...map, bounds: map.playerBounds ?? map.worldBounds });
  const yaw = (4.56 * 180) / Math.PI;
  for (let jump = 0.2; jump < 0.5; jump += 0.01) {
    const run = go(world, at(-13.12, 23.07, 1), 1.5, (_, t) => ({ ...RUN, yaw, jump: t >= jump && t < jump + 0.05 }));
    const { most, where } = pulledDown(run);
    assert.ok(most < 0.01, `jump at ${jump.toFixed(2)}: ${where}`);
  }
});

test("nobody is thrown on over the middle of a thin top", () => {
  const world = worldOf([box(-3, 3, -0.45, 0, 0.8)]);
  for (let z = 0; z > -0.45; z -= 0.01) {
    for (const speed of [2, 6, 9, 11]) {
      const state = createState();
      const input = createInput();
      placeState(state, 0, 0.8, z);
      Object.assign(state, { mode: "air", vz: -speed, jumped: true, airCap: speed, perch: 0 });
      for (let tick = 0; tick < 12; tick += 1) {
        const before = state.z;
        stepMovement(world, state, input, 1 / 120);
        const most = (speed + MOVE.edgePush) / 120 + 1e-9;
        assert.ok(Math.abs(state.z - before) <= most, `from ${z.toFixed(2)} at ${speed} m/s: ${before} to ${state.z}`);
      }
    }
  }
});

test("let out beside a low top, nobody is thrown round its corner", () => {
  const world = worldOf([box(-1.7, 1.7, -0.6, 0, 1.1)]);
  // Just under the edge, with the middle of the body still close to the block.
  for (const [x, z] of [[1.714, -0.112], [1.666, 0.068], [1.72, 0.03], [1.6, 0.01]]) {
    for (let way = 0; way < 360; way += 3) {
      for (const speed of [6, 9, 12.5, 14.3]) {
        const state = createState();
        const input = createInput();
        placeState(state, x, 1.088, z);
        const turn = (way * Math.PI) / 180;
        Object.assign(state, { mode: "air", vx: Math.cos(turn) * speed, vz: Math.sin(turn) * speed, vy: -4, jumped: true, airCap: speed });
        for (let tick = 0; tick < 20; tick += 1) {
          const before = { x: state.x, z: state.z, v: Math.hypot(state.vx, state.vz) };
          stepMovement(world, state, input, 1 / 120);
          const went = Math.hypot(state.x - before.x, state.z - before.z) * 120;
          assert.ok(went <= before.v + MOVE.edgePush + 0.01, `from ${x}, ${z} to ${way} degrees at ${speed} m/s: ${went.toFixed(1)} m/s in tick ${tick}`);
        }
      }
    }
  }
});

/** Keys at random; what may never happen stops the test with the run and the tick. */
function playAtRandom(world, runs, place, { fastest = Math.max(MOVE.slideTop, MOVE.ledgeTop), longestOnWall = 1.6 } = {}) {
  let played = 0;
  for (let run = 0; run < runs; run += 1) {
    const random = createRandom(1000 + run);
    const { x, z } = place(random);
    const y = groundAt(world, x, z, 100, 0);
    if (y === -Infinity || !isFree(world, x, z, y, MOVE.stand, -1)) continue;
    played += 1;
    const state = createState();
    const input = createInput();
    placeState(state, x, y, z);
    input.crouchToggle = run % 5 === 0;
    input.freeHands = run % 7 === 0;
    let yaw = random() * 6;
    let next = 0;
    let onWall = 0;
    let fell = 0;
    for (let tick = 0; tick < 900; tick += 1) {
      input.jumpPresses = input.crouchPresses = input.movePresses = 0;
      const keysWere = [input.moveX, input.moveY];
      if (tick >= next) {
        next = tick + 4 + random() * 50;
        input.moveY = random() < 0.8 ? 1 : random() < 0.5 ? 0 : -1;
        input.moveX = random() < 0.6 ? 0 : random() < 0.5 ? 1 : -1;
        input.sprint = random() < 0.8;
        input.aim = random() < 0.1;
        const crouch = random() < 0.3;
        if (crouch && !input.crouch) input.crouchPresses = 1;
        if (random() < 0.5) input.jumpPresses = 1;
        input.crouch = crouch;
        input.jumpAt = input.crouchAt = state.t;
        if (random() < 0.25) yaw += (random() - 0.5) * 3;
      }
      if ((input.moveX && input.moveX !== keysWere[0]) || (input.moveY && input.moveY !== keysWere[1])) input.movePresses = 1;
      // Now and then at the end of a way over: the throw.
      if (state.mode === "over" && random() < 0.05) { input.jumpPresses = 1; input.jumpAt = state.t; }
      input.yaw = yaw += Math.sin(tick * 0.01 + run) * 0.01;
      const before = { x: state.x, y: state.y, z: state.z, mode: state.mode };
      state.events.count = 0;
      stepMovement(world, state, input, 1 / 120);
      const where = `run ${run}, tick ${tick}, ${before.mode} to ${state.mode} at ${state.x}, ${state.y}, ${state.z}`;
      assert.ok(Number.isFinite(state.x + state.y + state.z + state.vx + state.vy + state.vz), `numbers: ${where}`);
      assert.ok(Math.hypot(state.vx, state.vz) <= fastest + 1e-6, `speed: ${where}`);
      assert.ok(Math.hypot(state.x - before.x, state.z - before.z) < (fastest + 0.5) / 120, `thrown: ${where}`);
      assert.ok(Math.abs(state.y - before.y) <= MOVE.dropDown + 1e-6, `up or down: ${where}`);
      const down = pull(before, state, fell);
      fell = down.fell;
      assert.ok(down.more < 0.01, `pulled down: ${where}, from ${before.y}`);
      for (let i = 0; i < state.events.count; i += 1) assert.notEqual(state.events.items[i].type, "fellOut", where);
      onWall = state.mode === "wall" ? onWall + 1 : 0;
      assert.ok(onWall < longestOnWall * 120, `hangs: ${where}`);
    }
  }
  return played;
}

test("random play on the lab never breaks a rule", () => {
  assert.ok(playAtRandom(LAB_WORLD, 400, (random) => ({ x: -45 + random() * 115, z: 14 + random() * 60 })) > 300);
});

test("random play keeps the rules at both ends of every slider of the tuning menu", () => {
  const book = new TuningBook([MOVEMENT_TAB]);
  const place = (random) => ({ x: -45 + random() * 115, z: 14 + random() * 60 });
  const ends = ["min", "max"].map((end) => Object.fromEntries([...book.byKey].map(([key, value]) => [key, value[end]])));
  try {
    for (const changed of ends) {
      book.apply(book.cleanAll(changed));
      const limits = {
        fastest: Math.max(MOVE.slideTop, MOVE.ledgeTop, MOVE.sprint * MOVE.handsFree + MOVE.boostOver),
        longestOnWall: 0.2 + MOVE.kickEndS + MOVE.reachWaitS + MOVE.climbFeet / MOVE.climbTo + 0.3,
      };
      assert.ok(playAtRandom(LAB_WORLD, 60, place, limits) > 40);
    }
  } finally {
    book.apply({});
  }
});

test("random play on the game's own range never breaks a rule", () => {
  const map = PRACTICE_MAPS.range;
  const world = createMoveWorld({ ...map, bounds: map.playerBounds ?? map.worldBounds });
  assert.ok(playAtRandom(world, 400, (random) => ({ x: -45 + random() * 90, z: -70 + random() * 80 })) > 300);
});

// ---- 25 December: the turn in the air, the throw off a ledge, speed in turns ----

const wayOf = ({ rows }) => {
  const [a, b] = rows.slice(-2);
  return (Math.atan2(b.x - a.x, a.z - b.z) * 180) / Math.PI;
};
const jumpThen = (keys, late, yaw = () => 0) => go(worldOf(), at(0, 0), 1.7, (_, t) =>
  ({ ...(t > 1.25 + late ? keys : RUN), jump: t > 1.2 && t < 1.25, yaw: yaw(t) }));

test("a fresh key in the air turns the speed, less and less, and never adds any", () => {
  let before = 90;
  for (const late of [0.02, 0.1, 0.2, 0.26, 0.32, 0.38]) {
    const run = jumpThen({ d: true }, late);
    const turned = findEvent(run, "airTurned")?.turned ?? 0;
    assert.ok(turned <= before + 1e-6, `${late} s: ${turned} after ${before}`);
    assert.ok(run.rows.every((row) => row.v <= MOVE.sprint + 1e-6));
    before = turned;
  }
  assert.ok(before < 10);
  assert.equal(findEvent(jumpThen({ d: true }, 0.45), "airTurned"), undefined);
  near(wayOf(jumpThen({ d: true }, 0.05)), 85, 8, "a quarter turn");
  assert.ok(last(jumpThen({ s: true }, 0.05).rows).v <= MOVE.airFloor + 0.01, "against the way he only stops");
  // Many keys one after the other: still no speed out of nothing.
  const tapped = go(worldOf(), at(0, 0), 1.7, (_, t) => ({ w: Math.floor(t * 30) % 2 === 0 || t < 1.3, d: Math.floor(t * 30) % 2 === 1 && t > 1.3, shift: true, jump: t > 1.2 && t < 1.25, yaw: 0 }));
  const speeds = tapped.rows.filter((row) => row.mode === "air").map((row) => row.v);
  speeds.forEach((speed, i) => assert.ok(i === 0 || speed <= Math.max(speeds[i - 1], MOVE.airFloor) + 1e-6));
});

test("a key held over from the ground does not turn him, the mouse bends the way", () => {
  const held = go(worldOf(), at(0, 0), 1.7, (_, t) => ({ ...RUN, d: true, jump: t > 1.2 && t < 1.25 }));
  assert.equal(findEvent(held, "airTurned"), undefined);
  const bent = go(worldOf(), at(0, 0), 1.7, (_, t) => ({ d: true, w: t < 1, shift: true, jump: t > 1.2 && t < 1.25, yaw: t < 1.25 ? 0 : -(t - 1.25) * 120 }));
  const way = wayOf(bent);
  assert.ok(way > 100 && last(bent.rows).v > 4, `${way} degrees at ${last(bent.rows).v}`);
});

test("the throw off a ledge: in its window, forward, no higher than a jump, and it fades to the sprint", () => {
  const world = worldOf([box(-3, 3, -3, 0, 2)]);
  const press = (early) => go(world, at(0, 9), 4, (state, t, memory) => {
    if (state.z < 2.4) memory.jump ??= t;
    if (state.mode === "over" && state.over.at + state.over.riseS + 0.025 - state.t <= early) memory.again ??= t;
    return { ...RUN, jump: (memory.jump !== undefined && t < memory.jump + 0.05) || (memory.again !== undefined && t < memory.again + 0.05) };
  });
  const thrown = press(0.08);
  const jumped = findEvent(thrown, "jumped", (event) => event.boosted);
  assert.ok(jumped.speed >= 12 && jumped.speed <= 13, `${jumped.speed}`);
  assert.ok(highest(thrown.rows) < 2 + 1.2);
  near(last(thrown.rows).v, MOVE.sprint, 0.01, "back at the sprint");
  // Missed: the same run as without the press.
  const missed = press(0.3);
  assert.equal(findEvent(missed, "jumped", (event) => event.boosted), undefined);
  near(last(missed.rows).z, last(press(-1).rows).z, 1e-9, "nothing lost");
  // A low block by itself is no ledge.
  const low = go(worldOf([box(-3, 3, -3, 0, 0.5)]), at(0, 9), 3, (state) => ({ ...RUN, jump: state.mode === "over" }));
  assert.equal(findEvent(low, "jumped", (event) => event.boosted), undefined);
});

test("a turn on foot keeps the speed, turning round does not", () => {
  const turn = go(worldOf(), at(0, 0), 2.4, (_, t) => ({ ...RUN, yaw: t < 1.2 ? 0 : -Math.min(90, (t - 1.2) * 300) }));
  assert.ok(Math.min(...turn.rows.filter((row) => row.t > 1).map((row) => row.v)) > MOVE.sprint - 0.05);
  const round = go(worldOf(), at(0, 0), 2, (_, t) => (t < 1 ? { a: true } : { d: true }));
  assert.ok(Math.min(...round.rows.filter((row) => row.t > 1).map((row) => row.v)) < 1);
});

test("kicks off closed walls stay under the walls between the ranges, whatever the sliders say", () => {
  const was = MOVE.liftCrouch;
  MOVE.liftCrouch = 2.2;
  try {
    const walls = [box(-20, 20, -1, 0, 6), box(-20, 20, 4, 5, 6)].map((wall) => ({ ...wall, noClimb: true }));
    let top = 0;
    for (let late = 0; late < 0.2; late += 0.02) {
      const run = go(worldOf(walls), at(-6, 2, 0, 40), 4, (state, t, memory) => {
        if (state.mode === "wall") memory.touch ??= t; else memory.touch = undefined;
        const kicks = memory.touch !== undefined && t >= memory.touch + late;
        if (kicks) memory.yaw = (memory.yaw ?? 40) > 90 ? 40 : 140;
        return { ...RUN, crouch: true, yaw: memory.yaw ?? 40, jump: t < 0.05 || kicks };
      });
      top = Math.max(top, highest(run.rows));
    }
    assert.ok(top <= MOVE.closedFeet + 0.01, `${top}`);
  } finally {
    MOVE.liftCrouch = was;
  }
});
