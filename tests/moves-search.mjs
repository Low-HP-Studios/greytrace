// Looks for a way over one leg of a movement map that does without its own move: thousands of
// made-up runs, and the best of them changed a little again and again. Used by moves.test.mjs (a
// few) and by `pnpm lab --all` (many).
import { loadModule } from "../scripts/load-module.mjs";
import { fillInput, HZ, worldOf } from "./moves-player.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const { MovesRun } = await loadModule("/src/sim/maps/moves/moves-run.ts");
const { createState, createInput, placeState } = await loadModule("/src/sim/movement/state.ts");
const { stepMovement } = await loadModule("/src/sim/movement/step.ts");
const { gapTo } = await loadModule("/src/sim/movement/world.ts");

const DT = 1 / HZ;
const PARTS = 9;
const LONGEST_S = 5;
/** More than any leg is long. */
const FIRST = 100;

/** The moves that make a leg, by what the movement says of them. */
const MOVE_OF = {
  slideStarted: () => "slide",
  jumped: (event) => (event.boosted ? "boost" : event.height < 0.99 ? "hop" : "jump"),
  kicked: (event) => (event.crouched ? "highKick" : "kick"),
  airTurned: () => "turn",
};

/** One run from a checkpoint, played from a list of parts. `without`: moves that end it. */
export function playParts(map, gate, parts, without, trace = null, near = map.gates[gate + 1], first = null, noKickAt = null) {
  const state = createState();
  const input = createInput();
  input.freeHands = true;
  const run = new MovesRun(map);
  const { back, fallY } = map.gates[gate];
  const goal = map.gates[gate + 1];
  const world = worldOf(map);
  placeState(state, back.x, back.y, back.z);
  run.gate = gate;
  run.phase = "running";
  const used = new Set();
  let before = {};
  let at = 0;
  let endsAt = parts[0].s;
  let fresh = true;
  let yaw = back.yaw;
  let nearest = Infinity;
  let there = !first;
  while (state.t < LONGEST_S) {
    while (state.t >= endsAt && at < parts.length - 1) {
      at += 1;
      endsAt += parts[at].s;
      fresh = true;
    }
    const part = parts[at];
    const d = ((((part.yaw - yaw) % 360) + 540) % 360) - 180;
    yaw += Math.sign(d) * Math.min(Math.abs(d), 1400 * DT);
    const k = { w: part.w, a: part.side < 0, d: part.side > 0, shift: true, crouch: part.crouch, tap: fresh && part.jump, wheel: fresh && part.wheel };
    fresh = false;
    fillInput(input, state, k, before, yaw);
    before = k;
    state.events.count = 0;
    run.beforeTick(state, input);
    stepMovement(world, state, input, DT);
    for (let i = 0; i < state.events.count; i += 1) {
      const event = state.events.items[i];
      const move = MOVE_OF[event.type]?.(event);
      if (!move) continue;
      if (without.includes(move) || (noKickAt && /kick/i.test(move) && gapTo(noKickAt, event.x, event.z) < 0.6)) return { done: false, nearest, used };
      used.add(move);
      there ||= first.includes(move) && gapTo(near, event.x, event.z) < 1;
      trace?.push({ move, t: state.t, x: event.x, y: event.y, z: event.z, v: event.speed, index: event.index, nx: event.nx, nz: event.nz });
    }
    run.afterTick(state, DT);
    if (run.gate > gate) return { done: true, nearest: 0, used, t: state.t };
    if (run.falls > 0 || state.y < fallY) break;
    // On the way to `near` first: whoever has made one of these moves counts as nearer than everybody who has not.
    nearest = Math.min(nearest, (there ? 0 : FIRST) + Math.max(0, gapTo(first && there ? goal : near, state.x, state.z)) + 2 * Math.max(0, goal.minY - 1.5 - state.y));
  }
  return { done: false, nearest, used };
}

/**
 * tries: runs in the first round; rounds: how often the best are changed a little.
 * near: what the best ones are nearest to, where that is not the next checkpoint itself (a door).
 * first: the moves he is to make at `near` before the checkpoint counts (a kick off a wall on the way).
 * noKickAt: a wall nobody may kick off, for a way that is known and harder than the leg itself.
 * Says how many of them got there, and with what.
 */
export function searchLeg(map, gate, { without = [], tries = 1500, rounds = 12, seed = 1, near, first, noKickAt } = {}) {
  const random = createRandom(seed);
  const { back } = map.gates[gate];
  const goal = map.gates[gate + 1];
  const to = [(goal.minX + goal.maxX) / 2, (goal.minZ + goal.maxZ) / 2];
  const straight = (Math.atan2(back.x - to[0], back.z - to[1]) * 180) / Math.PI;
  const part = () => ({
    s: 0.03 + random() ** 2 * 1.1, yaw: (random() < 0.35 ? Math.round(straight / 90) * 90 : straight) + (random() * 2 - 1) * (random() < 0.3 ? 180 : 55),
    w: random() < 0.95, side: random() < 0.7 ? 0 : random() < 0.5 ? -1 : 1, crouch: random() < 0.25, jump: random() < 0.55, wheel: random() < 0.15,
  });
  const change = (parts) => parts.map((it) => {
    const r = random();
    if (r < 0.08) return part();
    if (r < 0.45) return { ...it, s: Math.max(0.02, it.s + (random() - 0.5) * 0.25) };
    if (r < 0.7) return { ...it, yaw: it.yaw + (random() - 0.5) * 40 };
    if (r < 0.74) return { ...it, jump: !it.jump };
    if (r < 0.78) return { ...it, crouch: !it.crouch };
    if (r < 0.8) return { ...it, side: Math.round(random() * 2) - 1 };
    return it;
  });
  let runs = 0;
  const ways = new Map();
  const play = (parts) => {
    const result = playParts(map, gate, parts, without, null, near, first, noKickAt);
    runs += 1;
    if (result.done) {
      const way = [...result.used].filter((move) => move !== "jump").sort().join(" ") || "jump";
      const had = ways.get(way);
      if (had) had.count += 1;
      else ways.set(way, { count: 1, parts });
    }
    return { parts, nearest: result.nearest };
  };
  let best = Array.from({ length: tries }, () => play(Array.from({ length: PARTS }, part)));
  for (let round = 0; round < rounds; round += 1) {
    best.sort((a, b) => a.nearest - b.nearest);
    const kept = best.slice(0, 40);
    best = [...kept, ...Array.from({ length: Math.ceil(tries / 3) }, () => play(change(kept[Math.floor(random() ** 2 * kept.length)].parts)))];
  }
  best.sort((a, b) => a.nearest - b.nearest);
  return { runs, done: [...ways.values()].reduce((sum, { count }) => sum + count, 0), ways, nearest: best[0].nearest };
}
