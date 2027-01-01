// Plays the movement maps (src/sim/maps/moves/) in Node with the game's own movement and the
// rules of a run, pressing keys as a hand would: a press may come too early or too late, a look
// may be off, and the view turns at a limited pace. Used by moves.test.mjs and by `pnpm lab --all`.
import { loadModule } from "../scripts/load-module.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const { MovesRun } = await loadModule("/src/sim/maps/moves/moves-run.ts");
const { createMapWorld } = await loadModule("/src/sim/maps/moves/movement-map.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { createState, createInput, placeState } = await loadModule("/src/sim/movement/state.ts");
const { stepMovement } = await loadModule("/src/sim/movement/step.ts");

export const HZ = 120;
const DT = 1 / HZ;
const worlds = new Map();
export const worldOf = (map) => {
  if (!worlds.has(map)) worlds.set(map, createMapWorld(map));
  return worlds.get(map);
};

/** Bell-shaped, one is its spread. */
const bell = (random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

/** Fills the input from keys that are down or not. `tap`: jump goes down in this tick. */
export function fillInput(input, state, k, before, yaw) {
  const now = state.t + DT;
  input.moveX = (k.d ? 1 : 0) - (k.a ? 1 : 0);
  input.moveY = (k.w ? 1 : 0) - (k.s ? 1 : 0);
  input.yaw = (yaw * Math.PI) / 180;
  input.sprint = k.shift ?? false;
  input.crouch = k.crouch ?? false;
  input.jumpPresses = k.tap ? 1 : 0;
  input.crouchPresses = k.crouch && !before.crouch ? 1 : 0;
  input.wheelNotches = input.wheelY = k.wheel ? 1 : 0;
  input.jumpAt = input.crouchAt = now;
  input.movePresses = 0;
  for (const key of ["w", "a", "s", "d"]) if (k[key] && !before[key]) input.movePresses += 1;
}

/**
 * route: a list of steps. Each: { to: [x, z] | yaw, next: {...}, keys... }
 *   next: { x|z: number, dir: 1|-1 } past a line; { mode: "ground"|"wall"|"air"|"over" }; { s: seconds in this step };
 *     { top: true } as he comes onto a thin top (the best moment of the boost)
 *   jump: pressed as the step begins. crouch, w (default true), shift (default true), a, d, wheel: held during it.
 *   gate: index of the checkpoint from which the hand takes it up again after a fall.
 * hand: { press: s, look: degrees, turn: degrees a second }: how far off a press and a look are (spread), how fast the view turns.
 * from, to: only the legs between two checkpoints. tries: gives up after so many falls. shift: { step: s } moves one press alone. inputs: gets the keys of every tick.
 * jog: without the sprint. pause: how long he looks before he sets off from a checkpoint.
 */
export function playMap(map, route, {
  seed = 1, hand = {}, maxS = 300, from = 0, to = map.gates.length - 1, shift = {}, jog = false, pause = 0, tries = Infinity, rows = null, inputs = null,
} = {}) {
  const { press = 0, look = 0, turn = 1400 } = hand;
  const random = createRandom(seed);
  const world = worldOf(map);
  const state = createState();
  const input = createInput();
  input.freeHands = true;
  const run = new MovesRun(map);
  const stepOfGate = (g) => route.findIndex((s) => s.gate === g);
  let before = {};
  let yaw;
  let step;
  let stepAt = 0;
  let off;
  let late;
  let seenAt;
  let waitUntil = pause;
  const fallsAt = {};
  const events = [];
  const begin = (i) => {
    step = i;
    stepAt = state.t;
    seenAt = null;
    off = bell(random) * look;
    late = bell(random) * press + (shift[i] ?? 0);
  };
  const { back } = map.gates[from];
  placeState(state, back.x, back.y, back.z);
  yaw = back.yaw;
  if (from > 0) {
    run.gate = from;
    run.phase = "running";
  }
  begin(stepOfGate(from));

  // Whether the line will be crossed `late` seconds from now (minus: was crossed that long ago).
  const isPast = (next) => {
    const s = state.t - stepAt;
    if (next.s !== undefined) return s >= Math.max(0, next.s + late);
    if (next.top) {
      // He comes onto a thin top as soon as the rise is through.
      return state.over.at > 0 && state.t - state.over.at >= state.over.riseS + late - DT && (state.mode === "over" || late > 0);
    }
    if (next.mode) {
      if (s < (next.after ?? 0) || state.mode !== next.mode) return false;
      seenAt ??= state.t;
      return state.t - seenAt >= Math.max(0, late);
    }
    const axis = next.x !== undefined ? "x" : "z";
    const v = axis === "x" ? state.vx : state.vz;
    return (state[axis] - v * late - next[axis]) * next.dir >= 0;
  };

  let falls = 0;
  let done = false;
  while (state.t < maxS && !done) {
    let s = route[step];
    let tap = false;
    while (s?.next && state.t >= waitUntil && isPast(s.next)) {
      // A press before the touch of a wall that is older than the buffer does nothing.
      const lost = s.next.mode === "wall" && late < -MOVE.bufferS;
      begin(step + 1);
      s = route[step];
      if (s?.jump) {
        tap = !lost;
        break;
      }
    }
    if (!s) break;
    const want = (s.to ? (Math.atan2(state.x - s.to[0], state.z - s.to[1]) * 180) / Math.PI : s.yaw) + off;
    const d = ((((want - yaw) % 360) + 540) % 360) - 180;
    yaw += Math.sign(d) * Math.min(Math.abs(d), (s.turn ?? turn) * DT);
    const waits = state.t < waitUntil;
    const k = {
      w: !waits && (s.w ?? true), a: s.a, d: s.d, s: s.s, shift: !jog && (s.shift ?? true), crouch: s.crouch, tap,
      wheel: s.wheel && state.tick % s.wheel === 0,
    };
    fillInput(input, state, k, before, yaw);
    before = k;
    inputs?.(input, state.t);
    state.events.count = 0;
    run.beforeTick(state, input);
    stepMovement(world, state, input, DT);
    const speed = Math.hypot(state.vx, state.vz);
    run.afterTick(state, DT);
    rows?.push({ t: state.t, x: state.x, y: state.y, z: state.z, yaw, mode: state.mode, step, gate: run.gate, v: speed });
    for (let i = 0; i < state.events.count; i += 1) events.push({ ...state.events.items[i], step });
    for (const event of run.events) {
      if (event.type === "passed" || event.type === "finished") {
        if (run.gate >= to) done = true;
        else if (step < stepOfGate(run.gate)) begin(stepOfGate(run.gate));
      } else if (event.type === "back") {
        falls += 1;
        fallsAt[run.gate] = (fallsAt[run.gate] ?? 0) + 1;
        before = {};
        yaw = map.gates[run.gate].back.yaw;
        begin(stepOfGate(run.gate));
        waitUntil = state.t + 0.3 + pause;
      }
    }
    run.events.length = 0;
    if (falls >= tries) break;
    // Stuck somewhere: he asks for the checkpoint.
    if (!done && state.t - stepAt > 12) run.askBack();
  }
  return { done, timeS: done && from === 0 && run.phase === "finished" ? run.splitsS.at(-1) : done ? state.t : null, falls, fallsAt, splits: run.splitsS, path: run.path, events, last: { ...state } };
}
