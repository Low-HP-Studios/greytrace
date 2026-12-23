import { followGround, flyOn, keepOut, loseBlockedSpeed } from "./body";
import { endOver, stepOver, tryOver } from "./over";
import { clearToggle, stepCrouch, stepJump, stepSlide, type Intent } from "./slide";
import { NEVER, SAME, speedOf, sprintLimit, within, type MoveInput, type MoveState } from "./state";
import { MOVE } from "./tuning";
import { length, lerp, type MoveWorld } from "./world";
import { stepWall } from "./wall";

const intent: Intent = {
  mx: 0, my: 0, wx: 0, wz: 0, any: false, forward: false, run: false, crouchPressed: false,
};

/** Presses with their real time, and what crouch on hold or toggle makes of them. */
function readPresses(state: MoveState, input: MoveInput): boolean {
  const jumped = input.jumpPresses > 0;
  if (jumped) state.jumpAt = Math.min(state.t, input.jumpAt);
  if (input.crouchPresses > 0) state.crouchAt = Math.min(state.t, input.crouchAt);
  if (!input.crouchToggle) state.wantCrouch = input.crouch;
  else if (input.crouchPresses % 2 === 1) state.wantCrouch = !state.wantCrouch;
  intent.crouchPressed = input.crouchPresses > 0 && (state.wantCrouch || !input.crouchToggle);
  // A press always lives for the tick it arrives in, however late.
  return jumped || within(state, state.jumpAt, MOVE.bufferS);
}

function readKeys(state: MoveState, input: MoveInput) {
  const size = Math.max(1, length(input.moveX, input.moveY));
  const mx = input.moveX / size;
  const my = input.moveY / size;
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  let wx = mx * cos - my * sin;
  let wz = -mx * sin - my * cos;
  if (state.t < state.ignoreUntil - SAME) {
    const into = -(wx * state.ignoreNx + wz * state.ignoreNz);
    if (into > 0) {
      wx += into * state.ignoreNx;
      wz += into * state.ignoreNz;
    }
  }
  intent.mx = mx;
  intent.my = my;
  intent.wx = wx;
  intent.wz = wz;
  intent.any = mx !== 0 || my !== 0;
  intent.forward = my > 0.25 && my >= Math.abs(mx) * 0.8;
}

/** What the hands and the settings make of the speeds: on the ground only, never inside a move. */
function readSpeeds(state: MoveState, input: MoveInput) {
  if (state.mode !== "ground") return;
  const hands = input.freeHands ? MOVE.handsFree : 1;
  state.jogV = MOVE.jog * input.jogScale * hands;
  state.sprintV = Math.max(state.jogV, MOVE.sprint * input.sprintScale * hands);
}

/** The run-up to the sprint, 0 to 1. Kept in the air, over a top and in a slide. */
function stepRunUp(state: MoveState, input: MoveInput, dt: number) {
  const { mode } = state;
  const speed = speedOf(state);
  intent.run = input.sprint && intent.forward && !input.aim && !input.fire && (!state.crouched || mode === "slide");
  if (intent.run) {
    if (mode === "ground" && speed >= MOVE.runUpFrom * state.jogV) {
      state.run = Math.min(1, state.run + dt / MOVE.runUpS);
      state.runLostS = 0;
    }
  } else {
    if (input.aim || input.fire || (state.crouched && mode === "ground")) state.run = 0;
    state.runLostS = mode === "ground" || mode === "slide" ? state.runLostS + dt : 0;
    if (state.runLostS > MOVE.runUpGraceS + SAME) state.run = Math.max(0, state.run - dt / MOVE.runUpLossS);
  }
  state.sprinting = intent.run && speed >= sprintLimit(state) - 0.01;
  state.peeking = input.peek && mode === "ground" && !state.sprinting;
  state.walking = input.walk && !intent.run && !state.crouched;
}

/** Speed the keys ask for on foot. */
function wantedSpeed(state: MoveState, input: MoveInput): number {
  let speed: number;
  if (state.crouched) {
    speed = MOVE.crouch * input.crouchScale;
  } else {
    speed = state.walking ? MOVE.walk * input.walkScale : state.jogV;
    if (intent.run) speed += (state.sprintV - state.jogV) * (1 - (1 - state.run) ** 2);
    if (input.aim) speed = Math.min(speed, state.jogV * input.aimShare);
  }
  if (state.peeking) speed *= MOVE.peekShare;
  const angle = Math.abs(Math.atan2(intent.mx, intent.my)) / (Math.PI / 2);
  return speed * (angle < 1
    ? lerp(1, MOVE.sideShare, angle)
    : lerp(MOVE.sideShare, MOVE.backShare, angle - 1));
}

function stepOnFoot(state: MoveState, input: MoveInput, dt: number) {
  const top = wantedSpeed(state, input);
  const tx = intent.any ? intent.wx * top : 0;
  const tz = intent.any ? intent.wz * top : 0;
  const dx = tx - state.vx;
  const dz = tz - state.vz;
  const gap = length(dx, dz);
  if (gap === 0) return;
  const rate = !intent.any
    ? MOVE.decel
    : state.vx * tx + state.vz * tz < 0
      ? MOVE.reverse
      : top < speedOf(state) - 1e-6 ? MOVE.slow : MOVE.accel;
  const share = Math.min(1, (rate * dt) / gap);
  state.vx += dx * share;
  state.vz += dz * share;
}

function steerInAir(state: MoveState, dt: number) {
  if (!intent.any) return;
  state.vx += intent.wx * MOVE.airAccel * dt;
  state.vz += intent.wz * MOVE.airAccel * dt;
  const cap = Math.max(state.airCap, MOVE.airFloor);
  const speed = speedOf(state);
  if (speed <= cap) return;
  state.vx *= cap / speed;
  state.vz *= cap / speed;
}

/**
 * One tick of the player's body. The same state, input and world always give
 * the same result; nothing outside of `state` changes and nothing is made.
 */
export function stepMovement(world: MoveWorld, state: MoveState, input: MoveInput, dt: number) {
  state.tick += 1;
  state.t = state.tick * dt;
  const buffered = readPresses(state, input);
  readKeys(state, input);
  readSpeeds(state, input);
  stepRunUp(state, input, dt);
  stepCrouch(world, state, intent);
  if (buffered && stepJump(world, state)) clearToggle(state, input);
  stepWall(world, state, input, intent, buffered && state.jumpAt !== NEVER);
  tryOver(world, state, input, intent, dt);

  const oldX = state.x;
  const oldZ = state.z;
  if (state.mode === "over") {
    stepOver(state, dt);
    keepOut(world, state, oldX, oldZ, dt);
    endOver(world, state);
  } else {
    if (state.mode === "slide") stepSlide(world, state, intent, dt);
    else if (state.mode === "ground") stepOnFoot(state, input, dt);
    else if (state.mode === "air") steerInAir(state, dt);
    else if (!state.wall.climbing) {
      state.vx = state.wall.alongX;
      state.vz = state.wall.alongZ;
    }
    state.freeVx = state.vx;
    state.freeVz = state.vz;
    state.x += state.vx * dt;
    state.z += state.vz * dt;
    keepOut(world, state, oldX, oldZ, dt);
    loseBlockedSpeed(state, oldX, oldZ, dt);
    if (state.mode === "ground" || state.mode === "slide") followGround(world, state, input, oldX, oldZ, dt);
    else flyOn(world, state, input, oldX, oldZ, dt);
  }
  state.soft *= Math.max(0, 1 - MOVE.softStep * dt);
}
