import { keepOut } from "./body";
import { hasHeadroom, heightOf, NEVER, SAME, type MoveState } from "./state";
import { MOVE } from "./tuning";
import { groundAt, length, type MoveWorld } from "./world";

/**
 * A step toward somebody he strikes at: a way over the ground on top of the one his keys take him. It is no speed: he
 * goes on as fast as before, and nothing that asks for his speed hears of it. Only on foot, and only over ground he
 * could walk: it ends before an edge and at whatever is in the way.
 */

/** The fastest it gets, how quickly it gets there, and how softly it ends (m/s, m/s2). */
const FASTEST = 6.5;
const QUICKENS = 250;
const SLOWS = 90;
/** Ground this far ahead of his middle has to be there, too, and not lower than a step (metres). */
const LOOKS_AHEAD = 0.2;
/** With less than this of its way left something is in the way. */
const LEAST_OF_WAY = 0.5;

/** From now on he may go this far (metres). Which way says `goStepIn`. */
export function openStepIn(state: MoveState, metres: number) {
  state.stepIn.left = Math.max(0, metres);
  state.stepIn.need = 0;
}

/** Along the unit direction (dx, dz), `need` metres from here if that much is left, and no longer than `seconds`. */
export function goStepIn(state: MoveState, dx: number, dz: number, need: number, seconds: number) {
  const { stepIn } = state;
  stepIn.dx = dx;
  stepIn.dz = dz;
  stepIn.need = Math.max(0, need);
  stepIn.until = state.t + seconds;
}

/** It comes to rest within a few centimetres. */
export function endStepIn(state: MoveState) {
  const { stepIn } = state;
  stepIn.left = stepIn.need = Math.min(stepIn.left, stepIn.need, (stepIn.v * stepIn.v) / (2 * SLOWS));
  stepIn.until = state.t + stepIn.v / SLOWS;
}

/** At once: he was put somewhere else, or it was cut off. */
export function dropStepIn(state: MoveState) {
  const { stepIn } = state;
  stepIn.left = stepIn.need = stepIn.v = 0;
  stepIn.until = NEVER;
}

const isGround = (world: MoveWorld, state: MoveState, x: number, z: number) =>
  groundAt(world, x, z, state.y, MOVE.stepUp) >= state.y - MOVE.stepUp;

/** One tick of it, after his own move on foot. */
export function stepIn(world: MoveWorld, state: MoveState, dt: number) {
  const { stepIn: step } = state;
  if (step.left <= 0 && step.v === 0) return;
  const way = Math.min(step.left, step.need);
  if (state.mode !== "ground" || way <= 1e-4 || state.t > step.until + SAME) {
    if (state.mode !== "ground" || step.left <= 1e-4) dropStepIn(state);
    else step.v = 0;
    return;
  }
  step.v = Math.min(FASTEST, step.v + QUICKENS * dt, Math.sqrt(2 * SLOWS * way), way / dt);
  const { x, y, z } = state;
  const go = step.v * dt;
  state.x += step.dx * go;
  state.z += step.dz * go;
  keepOut(world, state, x, z, dt);
  const gone = (state.x - x) * step.dx + (state.z - z) * step.dz;
  const ground = groundAt(world, state.x, state.z, y, MOVE.stepUp);
  if (
    gone < go * LEAST_OF_WAY || length(state.x - x, state.z - z) > go * 1.5 ||
    !isGround(world, state, state.x, state.z) || !isGround(world, state, state.x + step.dx * LOOKS_AHEAD, state.z + step.dz * LOOKS_AHEAD) ||
    (ground > y + 1e-4 && !hasHeadroom(world, state, ground, heightOf(state)))
  ) {
    state.x = x;
    state.z = z;
    dropStepIn(state);
    return;
  }
  step.left -= gone;
  step.need -= gone;
}
