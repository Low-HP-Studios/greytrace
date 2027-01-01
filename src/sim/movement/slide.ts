import {
  canJump, pushReady, say, setCrouched, since, speedOf, sprintLimit, within, NEVER, SAME, type MoveInput, type MoveState,
} from "./state";
import { MOVE } from "./tuning";
import { clamp, groundAt, length, lerp, type MoveWorld } from "./world";

/** What the keys mean in this tick. One reused object, filled by step.ts. */
export type Intent = {
  /** The keys, right and forward, no longer than 1. */
  mx: number;
  my: number;
  /** The same over the ground of the world. */
  wx: number;
  wz: number;
  any: boolean;
  forward: boolean;
  /** Shift, mostly forward, and nothing that forbids a sprint. */
  run: boolean;
  /** Crouch was pressed (on toggle: switched on). */
  crouchPressed: boolean;
  /** Either crouch key is down: over things and off walls only that counts. */
  crouchKey: boolean;
  /** Notches of the wheel that are a fresh direction key. */
  notches: number;
};

export function startSlide(state: MoveState, fromLanding: boolean) {
  const { slide } = state;
  const speed = speedOf(state);
  const pushed = pushReady(state);
  slide.pushed = slide.credit = pushed;
  slide.gained = 0;
  if (pushed) {
    state.waitFrom = state.t;
    state.readyAt = state.t + MOVE.boostWaitS;
  } else {
    state.readyAt = Math.max(state.readyAt, state.t + MOVE.boostEarlyS);
  }
  state.mode = "slide";
  state.crouched = true;
  slide.at = state.t;
  slide.leftAt = NEVER;
  slide.dx = state.vx / speed;
  slide.dz = state.vz / speed;
  slide.v = pushed ? Math.max(speed, Math.min(speed + MOVE.boost, state.sprintV + MOVE.boostOver)) : speed;
  const event = say(state, "slideStarted");
  event.pushed = pushed;
  event.flag = fromLanding;
  event.speed = slide.v;
}

/** A slide that went off an edge goes on where it lands; it needs no new push and uses none. */
export function goOnSliding(state: MoveState) {
  const { slide } = state;
  const speed = speedOf(state);
  state.mode = "slide";
  state.crouched = true;
  slide.leftAt = NEVER;
  slide.v = speed;
  slide.dx = state.vx / speed;
  slide.dz = state.vz / speed;
  const event = say(state, "slideStarted");
  event.pushed = slide.pushed;
  event.flag = event.goesOn = true;
}

/**
 * A slide that came too early, without the push or a slope behind it, takes the
 * run-up with it: the sprint has to build again. Spamming slides is slower than running.
 */
export function payForSlide(state: MoveState) {
  if (!state.slide.credit) state.run = Math.min(state.run, MOVE.earlyKeeps);
}

export const canGoOnSliding = (state: MoveState) =>
  state.slide.leftAt !== NEVER && state.t - state.slide.leftAt < MOVE.slideGoesOnS - SAME;

/** Crouch and slide by the keys: starting one, holding it, letting it go. */
export function stepCrouch(world: MoveWorld, state: MoveState, intent: Intent) {
  const { slide } = state;
  if (state.mode === "ground") {
    // Pressed while the run-up still builds: the crouch waits a moment for the sprint.
    const fast = speedOf(state) >= sprintLimit(state) - 0.01;
    const building = intent.run && !state.crouched && state.wantCrouch;
    if (intent.crouchPressed && building && !fast) state.slideWantAt = state.t;
    const waits = building && within(state, state.slideWantAt, MOVE.slideMemoryS);
    if ((intent.crouchPressed || waits) && intent.forward && fast) {
      state.slideWantAt = NEVER;
      startSlide(state, false);
    } else {
      setCrouched(world, state, state.wantCrouch && !waits);
      if (!waits) state.slideWantAt = NEVER;
    }
  } else if (state.mode === "air" || state.mode === "wall") {
    setCrouched(world, state, state.wantCrouch);
  }
  if (state.mode === "slide") {
    if (!state.wantCrouch && since(state, slide.at) >= MOVE.slideMinS) {
      state.mode = "ground";
      payForSlide(state);
      setCrouched(world, state, false);
      say(state, "slideEnded").flag = true;
    } else if (slide.v < MOVE.slideExitShare * state.jogV || since(state, slide.at) > MOVE.slideMaxS + 2 * SAME) {
      state.mode = "ground";
      payForSlide(state);
      say(state, "slideEnded");
    }
  }
}

/** Speed and way of a slide for one tick: friction, slope, keys. */
export function stepSlide(world: MoveWorld, state: MoveState, intent: Intent, dt: number) {
  const { slide } = state;
  if (intent.any) {
    if (intent.my < -0.3) {
      slide.v = Math.max(0, slide.v - MOVE.brake * dt);
    } else {
      const now = Math.atan2(-slide.dx, -slide.dz);
      const want = Math.atan2(-intent.wx, -intent.wz);
      const turn = Math.atan2(Math.sin(want - now), Math.cos(want - now));
      const next = now + clamp(turn, -MOVE.steer * dt, MOVE.steer * dt);
      slide.dx = -Math.sin(next);
      slide.dz = -Math.cos(next);
    }
  }
  const spanX = slide.dx * MOVE.slopeSpan;
  const spanZ = slide.dz * MOVE.slopeSpan;
  const ahead = groundAt(world, state.x + spanX, state.z + spanZ, state.y, MOVE.dropDown);
  const behind = groundAt(world, state.x - spanX, state.z - spanZ, state.y, MOVE.dropDown);
  const grade = Math.abs(ahead - behind) < 1 ? (behind - ahead) / (2 * MOVE.slopeSpan) : 0;
  const age = state.t - slide.at;
  let ease = 1;
  if (slide.pushed) {
    ease = age <= MOVE.earlyS + SAME
      ? MOVE.earlyShare
      : lerp(MOVE.earlyShare, 1, clamp((age - MOVE.earlyS) / MOVE.earlyBlendS, 0, 1));
  }
  const relief = grade > 0 ? clamp(grade / MOVE.reliefGrade, 0, 1) : 0;
  let friction = (MOVE.slideBase + MOVE.slideDrag * slide.v) * (1 - relief * (1 - MOVE.reliefMin)) * ease;
  if (!slide.credit && grade < 0.08 && slide.v > state.sprintV) friction += MOVE.overDrag;
  const pull = (MOVE.slopePull * grade) / Math.sqrt(1 + grade * grade);
  const before = slide.v;
  // Nothing makes a slide faster than that, but what he brings from a boost runs out slowly.
  slide.v = clamp(before + (pull - friction) * dt, 0, Math.max(MOVE.slideTop, state.sprintV + MOVE.boostOver, before));
  slide.gained += Math.max(0, slide.v - before);
  if (slide.gained >= MOVE.slopeCredit) slide.credit = true;
  state.vx = slide.dx * slide.v;
  state.vz = slide.dz * slide.v;
}

/** Off the ground: `airCap` is the most the keys may bring in the air. */
export function leaveGround(state: MoveState) {
  state.mode = "air";
  state.airSince = state.t;
  state.airCap = Math.max(speedOf(state), MOVE.airFloor);
  state.perch = -1;
  state.turnUntil = NEVER;
  state.turnCost = state.swingLeft = state.swung = 0;
}

/** A pressed jump from the ground, from a slide, or just after an edge. Says whether it came. */
export function stepJump(world: MoveWorld, state: MoveState): boolean {
  const { slide } = state;
  const slid = state.mode === "slide";
  if (slid) {
    if (since(state, slide.at) < MOVE.slideJumpFromS || !canJump(world, state)) return false;
    state.vx = slide.dx * slide.v;
    state.vz = slide.dz * slide.v;
  } else if (state.mode === "ground") {
    if (!canJump(world, state)) return false;
  } else if (state.mode !== "air" || state.jumped || state.jumpAt - state.groundedAt > MOVE.coyoteS + SAME) {
    return false;
  }
  const speed = length(state.vx, state.vz);
  const rested = state.t - state.landedAt;
  const fresh = slid && slide.credit;
  if (slid) payForSlide(state);
  let height = 1;
  if (!fresh && state.tired && rested < MOVE.tiredS) {
    height = lerp(MOVE.tiredHeight, 1, clamp(rested / MOVE.tiredS, 0, 1));
  }
  if (!fresh && speed > state.sprintV && (slid || rested < MOVE.hopTaxS - SAME)) {
    const share = Math.max(state.sprintV, speed - MOVE.hopTax) / speed;
    state.vx *= share;
    state.vz *= share;
  }
  state.vy = MOVE.jumpV * Math.sqrt(height);
  state.jumped = state.climbs = true;
  state.jumpAt = NEVER;
  state.crouched = false;
  slide.leftAt = NEVER;
  leaveGround(state);
  const event = say(state, "jumped");
  event.flag = slid;
  event.height = height;
  return true;
}

/** Spends a crouch on toggle: a jump or a kick stands up again. A held key says itself what it wants. */
export function clearToggle(state: MoveState, input: MoveInput) {
  if (input.crouchToggle) state.wantCrouch = false;
  else if (state.staysLow) {
    state.staysLow = false;
    state.wantCrouch = input.crouch;
  }
}
