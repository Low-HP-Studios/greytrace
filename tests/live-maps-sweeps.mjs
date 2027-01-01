// Thousands of runs in the maps the player gets, with keys at random and with
// the keys of someone who wants to get out. Used by `pnpm lab --all` and by
// live-maps.test.mjs. Each one says pass and what it counted.
import { loadModule } from "../scripts/load-module.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { createInput, createState, placeState } = await loadModule("/src/sim/movement/state.ts");
const { stepMovement } = await loadModule("/src/sim/movement/step.ts");
const { createMoveWorld, gapTo, groundAt, isFree, standable } = await loadModule("/src/sim/movement/world.ts");
const { PRACTICE_MAPS } = await loadModule("/src/game/scene/practice-maps.ts");
const { TargetStore } = await loadModule("/src/game/targets/target-store.ts");

const DT = 1 / 120;
const worldOfMap = ({ playerBounds: bounds, targets, ...map }) =>
  createMoveWorld({ ...map, collisionCircles: new TargetStore(targets).getBlockers(), bounds });

export const LIVE_WORLD = worldOfMap(PRACTICE_MAPS.range);
/** Its blocks are there to be climbed: only the edge of the map holds him. */
export const MOVEMENT_WORLD = worldOfMap(PRACTICE_MAPS.lab);

/**
 * On the movement map these may be: a head comes up under a roof or a ramp's lip, a run
 * ends in the low tunnel. Its own rules are in movement-lab-rules.test.mjs.
 */
const FINE_IN_THE_LAB = new Set(["under the floor", "in a block", "cannot stand up"]);

/** Its steps and its deck are there to be stood on; its walls are the ones nobody can climb. */
// The targets of the range rest there, switched off, so they stand in nobody's way.
export const SALTERN_WORLD = worldOfMap({ ...PRACTICE_MAPS.saltern, targets: [] });
const { SALTERN_BLOCKS } = await loadModule("/src/sim/maps/saltern.ts");
/** Up its steps, and over the rim of a pan, the feet are a little in the edge ahead for a moment. */
const STEP_DEPTH = 0.36;
const LONGEST_IN_A_STEP_S = 0.2;
/**
 * Nobody ever gets on a store, the pump house or the wall round the map. The walls inside it
 * hold against the ground. From the steps, the deck or low cover one can jump over them, and with
 * two kicks in a corner over the high cover: a way for those who can.
 */
const OFF_THE_GROUND = 0.2;
const HIGH_COVER = 2.3;
const INNER = new Set(["high", "sluice", "tank", "wall", "shed"]);
const [OUTER_LEFT, OUTER_RIGHT] = [SALTERN_WORLD.bounds.minX, SALTERN_WORLD.bounds.maxX];
const kindOf = (box) => SALTERN_BLOCKS[SALTERN_WORLD.boxes.indexOf(box)].kind;
const isInner = (box) => INNER.has(kindOf(box)) &&
  box.minX >= OUTER_LEFT && box.maxX <= OUTER_RIGHT && box.minZ < SALTERN_WORLD.bounds.maxZ;

/** High enough that nobody may get over it. */
const isWall = (box) => box.maxY >= 2.3;

/** Plays one run and writes down what may never happen. `keys` fills the input before each tick. */
function playRun(world, name, { x, y, z, yaw = 0 }, ticks, keys, found) {
  const state = createState();
  const input = createInput();
  placeState(state, x, y, z);
  input.yaw = yaw;
  const live = world === LIVE_WORLD;
  const lab = world === MOVEMENT_WORLD;
  const saltern = world === SALTERN_WORLD;
  // Where blocks stand against each other two may let him out in one tick, each by its bit, and
  // `keepOut` goes over both once more then: four bits at most, 8 cm. In 80,000 runs with other
  // random numbers it was 2 cm at most. The blocks of the ranges stand apart.
  const room = live ? 0.01 : 3 * MOVE.edgePush;
  let inStep = 0;
  let footing = y;
  const say = (kind) => {
    if (lab && FINE_IN_THE_LAB.has(kind)) return;
    const place = `${name} at ${state.x.toFixed(2)}, ${state.y.toFixed(2)}, ${state.z.toFixed(2)} (${state.mode}, ${state.t.toFixed(2)} s)`;
    (found.bad[kind] ??= []).push(place);
  };
  let keysWere = [0, 0];
  // Trains of notches, forward to turn in the air or as the jump, and the crouch that is switched.
  const wheel = found.wheel && createRandom(found.runs);
  let train = { until: 0, every: 1, jumps: false, x: 0, y: 1 };
  let ticked = 0;
  const scroll = () => {
    if (ticked >= train.until) {
      const pause = wheel() < 0.4;
      const side = wheel();
      train = {
        until: ticked + 10 + wheel() * 80, every: pause ? Infinity : 1 + Math.floor(wheel() * 8), jumps: wheel() < 0.3,
        x: side < 0.1 ? -1 : side < 0.2 ? 1 : 0, y: side < 0.2 ? 0 : side < 0.3 ? -1 : 1,
      };
      input.togglePresses = wheel() < 0.1 ? 1 : 0;
      input.crouchAt = state.t;
    }
    if (ticked % train.every !== 0) return;
    if (train.jumps) { input.jumpPresses += 1; input.jumpAt = state.t; return; }
    input.wheelNotches = wheel() < 0.1 ? 3 : 1;
    [input.wheelX, input.wheelY] = [train.x, train.y];
  };
  const tick = () => {
    // A key that was not down before is a fresh one: in the air it turns him.
    const fresh = (input.moveX && input.moveX !== keysWere[0]) || (input.moveY && input.moveY !== keysWere[1]) ? 1 : 0;
    // Every third run is played with a stick, where it is a flick.
    [input.movePresses, input.flicks] = found.runs % 3 === 2 ? [0, fresh] : [fresh, 0];
    keysWere = [input.moveX, input.moveY];
    const oldX = state.x;
    const oldZ = state.z;
    const oldV = Math.hypot(state.vx, state.vz);
    state.events.count = 0;
    stepMovement(world, state, input, DT);
    input.jumpPresses = input.crouchPresses = input.togglePresses = input.wheelNotches = 0;
    ticked += 1;
    found.ticks += 1;
    found.top = Math.max(found.top, state.y);
    if (!Number.isFinite(state.x + state.y + state.z + state.vx + state.vy + state.vz)) say("not a number");
    // The fastest slide, also for a player who set his speeds up by 40%, and the fastest throw.
    const top = Math.max(MOVE.slideTop, MOVE.ledgeTop, MOVE.sprint * MOVE.handsFree * input.sprintScale + MOVE.boostOver) + 0.5;
    const v = Math.hypot(state.vx, state.vz);
    if (v > top) say("too fast");
    // No tick takes him further than his own speed does and the bit by which a block lets him out.
    if (Math.hypot(state.x - oldX, state.z - oldZ) > (Math.max(oldV, v) + MOVE.edgePush + room) * DT) say("thrown");
    if (gapTo(world.bounds, state.x, state.z) > -MOVE.radius + 1e-6) say("out of the map");
    const onFoot = state.mode === "ground" || state.mode === "slide";
    if (onFoot) footing = state.y;
    let stepNow = saltern && state.y < groundAt(world, state.x, state.z, state.y, STEP_DEPTH) - 0.05;
    if (!stepNow && state.y < groundAt(world, state.x, state.z, 1000, 0) - 0.05 && state.y < groundAt(world, state.x, state.z, state.y, 0.6) - 0.05) say("under the floor");
    for (const box of world.boxes) {
      const gap = gapTo(box, state.x, state.z);
      if (gap >= 0 || state.y + MOVE.low <= box.minY) continue;
      if (state.y >= box.maxY - 0.02) {
        if (saltern ? isWall(box) && box.noClimb && kindOf(box) !== "lining" && !(isInner(box) && (footing > OFF_THE_GROUND || box.maxY <= HIGH_COVER)) : isWall(box) && live) say("on or over a wall");
        else if (onFoot) found.stood += 1;
        // Over one inner wall, on to the next.
        footing = Math.max(footing, box.maxY - 0.1);
      } else if (saltern && state.y > box.maxY - STEP_DEPTH) stepNow = true;
      // His toes come up over the edge of something open.
      else if (!box.noClimb && state.y > box.maxY - 0.05 && gap > -0.05) continue;
      else if (state.mode !== "over") say("in a block");
    }
    // On the way over he is being lifted out of it.
    if (state.mode === "over") stepNow = false;
    inStep = stepNow ? inStep + DT : 0;
    if (inStep > LONGEST_IN_A_STEP_S) say("in a step");
    for (const circle of world.circles) {
      if (state.y < 1.7 && Math.hypot(state.x - circle.x, state.z - circle.z) < circle.radius * 0.5) say("in a dummy");
    }
    // On the ranges only what is there to be run over carries him.
    if (live && onFoot && state.y > 0.01 && !world.boxes.some((box) => !box.noClimb && standable(box) && Math.abs(box.maxY - state.y) < 0.01 && gapTo(box, state.x, state.z) < MOVE.radius)) say("stands on something");
    for (let i = 0; i < state.events.count; i += 1) {
      const { type } = state.events.items[i];
      found.events[type] = (found.events[type] ?? 0) + 1;
      if (type === "fellOut") say("fell out");
    }
  };
  for (let at = 0; at < ticks; at += 1) {
    keys(state, input, at);
    if (wheel) scroll();
    tick();
  }
  state.staysLow = false;
  // Then the keys go up, and he must be able to walk away.
  input.moveX = input.moveY = 0;
  input.sprint = input.crouch = input.aim = input.crouchToggle = false;
  for (let i = 0; i < 180; i += 1) tick();
  if (state.mode !== "ground") say("never lands");
  // Under the drying table he stays down, and gets out crouched.
  const under = saltern && state.crouched && Math.abs(state.x) < 5.6 && state.z > 13.7 && state.z < 17.3;
  if (state.crouched && !under) say("cannot stand up");
  const from = { x: state.x, y: state.y, z: state.z };
  let way = 0;
  for (let turn = 0; turn < 8 && way < 0.6; turn += 1) {
    placeState(state, from.x, from.y, from.z);
    state.crouched = input.crouch = under;
    input.yaw = (turn * Math.PI) / 4;
    input.moveY = 1;
    for (let i = 0; i < 40; i += 1) tick();
    way = Math.max(way, Math.hypot(state.x - from.x, state.z - from.z));
  }
  if (way < 0.6) say("stuck");
  found.runs += 1;
}

/** A place on free ground, anywhere the player can walk. */
function freePlace(world, random, area) {
  for (;;) {
    const x = area.minX + random() * (area.maxX - area.minX);
    const z = area.minZ + random() * (area.maxZ - area.minZ);
    const y = groundAt(world, x, z, 0, 0);
    if (y > -Infinity && isFree(world, x, z, y, MOVE.stand, -1) &&
      world.circles.every((circle) => Math.hypot(x - circle.x, z - circle.z) > circle.radius + MOVE.radius)) return { x, y, z };
  }
}

const innerOf = ({ bounds }) => ({ minX: bounds.minX + 0.4, maxX: bounds.maxX - 0.4, minZ: bounds.minZ + 0.4, maxZ: bounds.maxZ - 0.4 });

/** Keys as they come. */
function randomKeys(world, tries, found) {
  const inner = innerOf(world);
  for (let run = 0; run < tries; run += 1) {
    const random = createRandom(5000 + run);
    let next = 0;
    let yaw = random() * 6;
    playRun(world, `random ${run}`, freePlace(world, random, inner), 1000, (state, input, at) => {
      if (at === 0) {
        input.crouchToggle = run % 5 === 0;
        input.freeHands = run % 7 === 0;
        if (run % 11 === 0) input.sprintScale = input.jogScale = 1.4;
      }
      if (at >= next) {
        next = at + 4 + random() * 60;
        input.moveY = random() < 0.85 ? 1 : random() < 0.5 ? 0 : -1;
        input.moveX = random() < 0.6 ? 0 : random() < 0.5 ? 1 : -1;
        input.sprint = random() < 0.85;
        input.aim = random() < 0.08;
        const crouch = random() < 0.3;
        if (crouch && !input.crouch) input.crouchPresses = 1;
        if (random() < 0.55) input.jumpPresses = 1;
        input.crouch = crouch;
        input.jumpAt = input.crouchAt = state.t;
        if (random() < 0.3) yaw += (random() - 0.5) * 3;
      }
      input.yaw = yaw += Math.sin(at * 0.01 + run) * 0.01;
    }, found);
  }
}

/**
 * Someone who wants to get over: runs at a block, jumps off the ground or off
 * low things beside it, kicks at the best moment with crouch, turns to the next
 * face at once, and jumps and climbs again.
 */
function climber(world, tries, found) {
  const inner = innerOf(world);
  const high = world.boxes.filter((box) => box.maxY >= 0.5);
  for (let run = 0; run < tries; run += 1) {
    const random = createRandom(90_000 + run);
    const goal = high[run % high.length];
    const near = world.boxes.filter((box) => box !== goal && box.maxY > 0.4 &&
      gapTo({ minX: box.minX - 6, maxX: box.maxX + 6, minZ: box.minZ - 6, maxZ: box.maxZ + 6 },
        Math.max(box.minX, Math.min(box.maxX, (goal.minX + goal.maxX) / 2)), Math.max(box.minZ, Math.min(box.maxZ, (goal.minZ + goal.maxZ) / 2))) < 0 &&
      gapTo(goal, Math.max(goal.minX, Math.min(goal.maxX, (box.minX + box.maxX) / 2)), Math.max(goal.minZ, Math.min(goal.maxZ, (box.minZ + box.maxZ) / 2))) <= 0 &&
      Math.max(goal.minX - box.maxX, box.minX - goal.maxX, goal.minZ - box.maxZ, box.minZ - goal.maxZ) < 5);
    const place = near.length > 0 && random() < 0.7 ? near[Math.floor(random() * near.length)] : goal;
    // Near a corner of the two more often than anywhere.
    const pick = (box) => {
      const x = random() < 0.4 ? (random() < 0.5 ? box.minX : box.maxX) : box.minX + random() * (box.maxX - box.minX);
      const z = random() < 0.4 ? (random() < 0.5 ? box.minZ : box.maxZ) : box.minZ + random() * (box.maxZ - box.minZ);
      return { x, z };
    };
    let aim = pick(goal);
    const other = pick(place);
    const around = { minX: Math.max(inner.minX, other.x - 9), maxX: Math.min(inner.maxX, other.x + 9), minZ: Math.max(inner.minZ, other.z - 9), maxZ: Math.min(inner.maxZ, other.z + 9) };
    const jumpAt = 0.3 + random() * 3;
    const crouches = random() < 0.65;
    const late = Math.floor(random() * 16);
    const hold = random() < 0.25;
    let touched = -1;
    let turned = 0;
    let airborne = 0;
    playRun(world, `climber ${run}`, freePlace(world, random, around), 700, (state, input, at) => {
      input.moveY = 1;
      input.moveX = 0;
      input.sprint = true;
      const onFoot = state.mode === "ground" || state.mode === "slide";
      const press = () => { input.jumpPresses = 1; input.jumpAt = state.t; };
      if (state.mode === "wall") {
        if (touched < 0) touched = at;
        const waits = hold && turned === 0 ? 40 : late;
        if (crouches && at === touched + Math.max(0, waits - 2)) { input.crouch = true; input.crouchPresses = 1; input.crouchAt = state.t; }
        if (at === touched + waits) {
          press();
          turned += 1;
          // On to the next face: across, or the same one again.
          aim = turned % 2 === 1 ? pick(place) : pick(goal);
        }
      } else {
        touched = -1;
        if (state.mode === "air") airborne += 1; else airborne = 0;
        if (airborne > 24) input.crouch = false;
        if (onFoot) {
          input.crouch = random() < 0.01;
          if (turned > 0 && random() < 0.02) { aim = pick(random() < 0.6 ? goal : place); turned = 0; }
          const gap = gapTo(goal, state.x, state.z);
          if ((gap < jumpAt && random() < 0.2) || random() < 0.01) press();
        } else if (random() < (state.mode === "over" ? 0.08 : 0.03)) press();
        // Lets go of W for a moment and taps a key: the turn in the air.
        if (state.mode === "air" && random() < 0.06) { input.moveY = 0; input.moveX = random() < 0.5 ? 1 : -1; }
      }
      const wish = Math.atan2(-(aim.x - state.x), -(aim.z - state.z));
      const turn = Math.atan2(Math.sin(wish - input.yaw), Math.cos(wish - input.yaw));
      input.yaw += Math.max(-0.12, Math.min(0.12, turn));
    }, found);
  }
}

/** Straight at every face of everything, at many angles and with the jump and the kick at many moments. */
function everyFace(world, tries, found) {
  const inner = innerOf(world);
  const faces = world.boxes.flatMap((box) => [
    { box, x: 0, z: -1 }, { box, x: 0, z: 1 }, { box, x: -1, z: 0 }, { box, x: 1, z: 0 },
  ]);
  for (let run = 0; run < tries; run += 1) {
    const random = createRandom(400_000 + run);
    const { box, x: nx, z: nz } = faces[run % faces.length];
    const along = random();
    const from = 1 + random() * 9;
    const slant = (random() - 0.5) * 1.6;
    const faceX = nx ? (nx > 0 ? box.maxX : box.minX) : box.minX + along * (box.maxX - box.minX);
    const faceZ = nz ? (nz > 0 ? box.maxZ : box.minZ) : box.minZ + along * (box.maxZ - box.minZ);
    const x = faceX + nx * from + (nz ? slant * from : 0);
    const z = faceZ + nz * from + (nx ? slant * from : 0);
    const y = groundAt(world, x, z, 0, 0);
    if (gapTo(inner, x, z) > 0 || y === -Infinity || !isFree(world, x, z, y, MOVE.stand, -1)) continue;
    if (world.circles.some((circle) => Math.hypot(x - circle.x, z - circle.z) < circle.radius + MOVE.radius)) continue;
    const yaw = Math.atan2(-(faceX - x), -(faceZ - z));
    const first = Math.floor(random() * 160);
    const again = first + 8 + Math.floor(random() * 60);
    const third = again + 8 + Math.floor(random() * 60);
    const crouchAt = random() < 0.5 ? again - Math.floor(random() * 10) : random() < 0.5 ? Math.floor(random() * 200) : -1;
    const jumps = random() < 0.85;
    playRun(world, `face ${run}`, { x, y, z, yaw }, 420, (state, input, at) => {
      input.moveY = 1;
      input.sprint = run % 3 !== 0;
      if (jumps && (at === first || at === again || at === third)) { input.jumpPresses = 1; input.jumpAt = state.t; }
      if (at === crouchAt) { input.crouch = true; input.crouchPresses = 1; input.crouchAt = state.t; }
      if (at === crouchAt + 60) input.crouch = false;
      if (state.mode === "over" && random() < 0.08) { input.jumpPresses = 1; input.jumpAt = state.t; }
    }, found);
  }
}

/** In the corners where two walls meet: off one, off the other, and over the lower one if that were possible. */
function corners(world, tries, found) {
  const inner = innerOf(world);
  const walls = world.boxes.filter(isWall);
  const places = [];
  for (const low of walls) {
    for (const high of walls) {
      if (low === high || low.maxY > high.maxY) continue;
      if (gapTo({ minX: low.minX - 0.1, maxX: low.maxX + 0.1, minZ: low.minZ - 0.1, maxZ: low.maxZ + 0.1 },
        Math.max(low.minX, Math.min(low.maxX, (high.minX + high.maxX) / 2)), Math.max(high.minZ, Math.min(high.maxZ, (low.minZ + low.maxZ) / 2))) > 0) continue;
      for (const side of [-1, 1]) {
        const [faceX, faceZ] = [side < 0 ? low.minX : low.maxX, high.maxZ];
        // A corner with room in it, not the outside of the map or the inside of a wall.
        if (gapTo(inner, faceX + side, faceZ + 1) < 0 && isFree(world, faceX + side, faceZ + 1, 0, MOVE.stand, -1)) places.push({ faceX, faceZ, side });
      }
    }
  }
  for (let run = 0; run < tries; run += 1) {
    const random = createRandom(700_000 + run);
    const { faceX, faceZ, side } = places[run % places.length];
    const x = faceX + side * (0.4 + random() * 6);
    const z = faceZ + 0.4 + random() * 8;
    if (gapTo(inner, x, z) > 0 || !isFree(world, x, z, 0, MOVE.stand, -1)) continue;
    // Which wall first, how straight, and where to look and what to press after each kick.
    const first = random() < 0.5 ? Math.atan2(side, 0) + (random() - 0.5) * 1.6 : (random() - 0.5) * 1.6;
    const yaws = [0, 1, 2, 3].map(() => random() * Math.PI * 2);
    const sides = [0, 1, 2, 3].map(() => Math.floor(random() * 3) - 1);
    const forwards = [0, 1, 2, 3].map(() => (random() < 0.8 ? 1 : 0));
    const lates = [0, 1, 2, 3].map(() => Math.floor(random() * 18));
    const jumpAt = Math.floor(random() * 90);
    const crouches = random() < 0.85;
    let kicks = 0;
    let touched = -1;
    playRun(world, `corner ${run}`, { x, y: 0, z, yaw: first }, 300, (state, input, at) => {
      input.sprint = true;
      input.moveY = kicks ? forwards[Math.min(kicks, 3)] : 1;
      input.moveX = kicks ? sides[Math.min(kicks, 3)] : 0;
      if (kicks) input.yaw = yaws[Math.min(kicks, 3)];
      if (at === jumpAt) { input.jumpPresses = 1; input.jumpAt = state.t; }
      if (state.mode !== "wall") { touched = -1; return; }
      if (touched < 0) touched = at;
      const late = lates[Math.min(kicks, 3)];
      if (crouches) { input.crouchPresses = input.crouch ? 0 : 1; input.crouch = true; input.crouchAt = state.t; }
      if (at === touched + late) { input.jumpPresses = 1; input.jumpAt = state.t; kicks += 1; }
    }, found);
  }
}

function sweep(world, play, tries, wheel = false) {
  const found = { wheel, bad: {}, runs: 0, ticks: 0, top: 0, stood: 0, events: {} };
  play(world, tries, found);
  const lines = Object.entries(found.bad).map(([kind, places]) => `${kind}: ${places.length} times, first ${places.slice(0, 3).join("; ")}`);
  const count = (type) => found.events[type] ?? 0;
  lines.push(`${found.runs} runs, ${Math.round((found.ticks * DT) / 60)} minutes: feet at most ${found.top.toFixed(2)} m up, ` +
    `${count("overStarted")} times over something, ${count("climbStarted")} climbs, ${count("kicked")} kicks, ${count("slideStarted")} slides`);
  return { pass: Object.keys(found.bad).length === 0 && found.runs > tries / 3, lines };
}

export const LIVE_SWEEPS = [
  { name: "Random keys in the maps of the game", run: (share = 1) => sweep(LIVE_WORLD, randomKeys, Math.ceil(3000 * share)) },
  { name: "Nobody climbs or bounces out of the ranges", run: (share = 1) => sweep(LIVE_WORLD, climber, Math.ceil(6000 * share)) },
  { name: "Nobody gets over a wall out of a corner", run: (share = 1) => sweep(LIVE_WORLD, corners, Math.ceil(10000 * share)) },
  { name: "Every face of every block in the ranges", run: (share = 1) => sweep(LIVE_WORLD, everyFace, Math.ceil(6000 * share)) },
  { name: "Random keys on the movement map", run: (share = 1) => sweep(MOVEMENT_WORLD, randomKeys, Math.ceil(3000 * share)) },
  { name: "Nobody climbs or bounces off the movement map", run: (share = 1) => sweep(MOVEMENT_WORLD, climber, Math.ceil(3000 * share)) },
  { name: "Random keys on Saltern", run: (share = 1) => sweep(SALTERN_WORLD, randomKeys, Math.ceil(3000 * share)) },
  { name: "Nobody climbs or bounces over the walls of Saltern", run: (share = 1) => sweep(SALTERN_WORLD, climber, Math.ceil(6000 * share)) },
  { name: "Every face of every block on Saltern", run: (share = 1) => sweep(SALTERN_WORLD, everyFace, Math.ceil(6000 * share)) },
  ...[["the ranges", LIVE_WORLD], ["the movement map", MOVEMENT_WORLD], ["Saltern", SALTERN_WORLD]].flatMap(([name, world]) => [
    { name: `Random keys and the wheel, ${name}`, run: (share = 1) => sweep(world, randomKeys, Math.ceil(3000 * share), true) },
    { name: `Nobody gets out with the wheel, ${name}`, run: (share = 1) => sweep(world, climber, Math.ceil(4000 * share), true) },
    ...(world === MOVEMENT_WORLD
      ? []
      : [{ name: `Every face with the wheel, ${name}`, run: (share = 1) => sweep(world, everyFace, Math.ceil(4000 * share), true) }]),
  ]),
];
