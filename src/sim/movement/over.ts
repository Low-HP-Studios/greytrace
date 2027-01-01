import { TICK_HZ } from "../tick";
import { leaveGround, startSlide, type Intent } from "./slide";
import {
  canJump, NEVER, SAME, say, setCrouched, speedOf, within, type MoveState, type OverCause,
} from "./state";
import { MOVE } from "./tuning";
import { heightOfJump, speedToRise } from "./wall";
import {
  clamp, faceAhead, groundAt, isFree, lerp, length, standable, type FaceHit, type MoveBox, type MoveWorld,
} from "./world";

/**
 * "Over": step-up, vault and mantle are one move, and it takes a jump: nothing
 * but a kerb is gone over by itself. The height of the top over the feet sets how
 * long the rise takes and how much speed is kept. Jump again in the moment he
 * comes onto the top and it throws him on (`throwOn`).
 */

/** Feet at the top already (a fall ends there): nothing to climb, so no speed is lost. */
const riseTime = (height: number) =>
  height <= 0 ? 0.02 : Math.min(MOVE.overRiseBase, height * 0.5) + MOVE.overRisePerM * height;

const speedKept = (height: number) =>
  lerp(1, MOVE.overKeepLeast, clamp((height - MOVE.overKeepFull) / (MOVE.overMax - MOVE.overKeepFull), 0, 1));

/** A top too thin to stand on is only gone over across it: not along the whole length of a wall (metres). */
const LONGEST_WAY_OVER = 4.5;

export const gravityAt = (vy: number) => (vy > MOVE.peakV ? MOVE.gUp : vy > -MOVE.peakV ? MOVE.gPeak : MOVE.gDown);

/** The feet after `seconds` of free flight. */
function flightHeight(state: MoveState, seconds: number): number {
  const step = 1 / 120;
  let y = state.y;
  let vy = state.vy;
  for (let time = 0; time < seconds; time += step) {
    const g = gravityAt(vy);
    y += vy * step + 0.5 * g * step * step;
    vy += g * step;
  }
  return y;
}

/** Room on the way over and where it ends: 2 to stand, 1 crouched only, 0 none. */
function roomOver(world: MoveWorld, state: MoveState, hit: FaceHit, box: MoveBox, dx: number, dz: number): 0 | 1 | 2 {
  const onto = standable(box);
  const top = box.maxY + (onto ? 0 : MOVE.overClear);
  const end = onto ? hit.edge + 0.35 : hit.far + 0.1;
  let room: 1 | 2 = 2;
  for (let i = 0; i <= 4; i += 1) {
    const way = (end * i) / 4;
    const x = state.x + dx * way;
    const z = state.z + dz * way;
    if (room === 2 && isFree(world, x, z, top, MOVE.stand, hit.box)) continue;
    if (!isFree(world, x, z, top, MOVE.low, hit.box)) return 0;
    room = 1;
  }
  return room;
}

function startOver(
  world: MoveWorld, state: MoveState, hit: FaceHit, speed: number, dx: number, dz: number, cause: OverCause,
) {
  const box = world.boxes[hit.box];
  if (!standable(box) && hit.far - hit.edge > LONGEST_WAY_OVER) return;
  const room = roomOver(world, state, hit, box, dx, dz);
  if (room === 0) return;
  const { over } = state;
  const height = box.maxY - state.y;
  const v = Math.max(speed, 2);
  over.box = hit.box;
  over.at = state.t;
  over.onto = standable(box);
  over.low = room === 1;
  over.toEdge = Math.max(0.05, hit.edge - 0.1);
  over.riseS = Math.max(riseTime(height), over.toEdge / v);
  over.y0 = state.y;
  over.vy0 = clamp(state.vy, -8, 9);
  over.top = box.maxY + (over.onto ? 0 : MOVE.overClear);
  over.dx = dx;
  over.dz = dz;
  // The rise ends at the edge; with nothing to climb the body just runs on.
  over.v = over.riseV = height <= 0 ? v : over.toEdge / over.riseS;
  over.exitV = Math.max(v * speedKept(height), state.jogV);
  over.gone = 0;
  over.pressAt = over.upAt = NEVER;
  over.isUp = false;
  over.far = hit.far + 0.1;
  over.handX = state.x + dx * hit.edge;
  over.handZ = state.z + dz * hit.edge;
  over.handY = box.maxY;
  over.nx = hit.nx;
  over.nz = hit.nz;
  state.mode = "over";
  state.crouched = false;
  state.climbs = false;
  state.wall.box = -1;
  state.wall.climbing = false;
  state.perch = -1;
  const event = say(state, "overStarted");
  event.cause = cause;
  event.height = height;
  event.duration = over.riseS;
  event.flag = over.onto;
  event.index = hit.box;
}

/** On foot: thin low things in any run, higher ones only when the jump for them came down just in front. */
function tryFromFoot(
  world: MoveWorld, state: MoveState, hit: FaceHit, dx: number, dz: number, justLanded: boolean,
) {
  const box = world.boxes[hit.box];
  const speed = speedOf(state);
  const height = box.maxY - state.y;
  if ((hit.edge - 0.1) / Math.max(speed, 1) > Math.max(0.1, riseTime(height))) return;
  if (height <= MOVE.kerb) {
    if (!standable(box)) startOver(world, state, hit, speed, dx, dz, "kerb");
    return;
  }
  if (!justLanded || height > MOVE.closedOver || hit.width < MOVE.landWidth) return;
  // A ramp or stairs lead up to it: just run on.
  const before = hit.edge - 0.05;
  if (groundAt(world, state.x + dx * before, state.z + dz * before, box.maxY, 0) >= box.maxY - MOVE.stepUp) return;
  const degrees = (Math.acos(Math.min(1, hit.cos)) * 180) / Math.PI;
  const inset = (MOVE.landInset * (degrees - MOVE.landAngle)) / (MOVE.landAngleFar - MOVE.landAngle);
  if (degrees > MOVE.landAngle && (degrees > MOVE.landAngleFar || hit.inset < inset)) return;
  startOver(world, state, hit, speed, dx, dz, "justLanded");
}

/** Off the ground. Says whether this one is not in the way (yet), so that the next may matter. */
function tryFromAir(
  world: MoveWorld, state: MoveState, intent: Intent, hit: FaceHit, v: number, dx: number, dz: number, dt: number,
): boolean {
  const box = world.boxes[hit.box];
  const height = box.maxY - state.y;
  if (height > MOVE.overMax || hit.cos < 0.64) return false;
  // The feet must be over the top from the moment the FRONT of the body meets the face
  // until its back (on a wide top: its middle) is past the edge.
  const half = MOVE.radius / Math.max(0.3, hit.cos);
  const pace = Math.max(v, 0.5);
  // The toes caught its edge on the way up and are over it now: the speed it took comes back.
  const caught = state.mode === "air" && within(state, state.faceAt, MOVE.faceS);
  if (caught && height < 0 && (hit.edge - 0.1) / pace <= 0.1) {
    const had = Math.max(speedOf(state), state.faceV);
    state.vx = dx * had;
    state.vz = dz * had;
    state.faceAt = NEVER;
  }
  const atFront = flightHeight(state, Math.max(0, (hit.edge - half) / pace));
  const atBack = flightHeight(state, Math.max(0, (standable(box) ? hit.edge : hit.far + half) / pace));
  if (Math.min(atFront, atBack) >= box.maxY + 0.01) return true;
  // Feet still over the top: he falls on until this tick would take them under it. Never pulled down.
  if (height < 0 && flightHeight(state, dt) >= box.maxY) return true;
  // Crouch held means "do not climb", and first of all the bounce.
  if (intent.crouchKey && (height > MOVE.overCrouch ||
    (state.mode === "wall" && state.t - state.wall.at < MOVE.kickFullS - SAME))) return false;
  if ((hit.edge - 0.1) / pace <= Math.max(0.1, riseTime(height)) && (height <= 1 || hit.gap <= MOVE.overReach)) {
    startOver(world, state, hit, v, dx, dz, "jump");
  }
  return false;
}

/** Starts one when the body is about to run or fly into something it can get over, and jump was pressed for it. */
export function tryOver(world: MoveWorld, state: MoveState, intent: Intent, dt: number) {
  const { mode, wall } = state;
  const onFoot = mode === "ground" || mode === "slide";
  const justLanded = onFoot && state.climbs && within(state, state.landedAt, MOVE.landGraceS);
  if (!onFoot && !state.climbs) return;
  if (mode === "over" || (mode === "slide" && !justLanded) || !intent.any || intent.my <= 0.3) return;
  const speed = speedOf(state);
  let v = Math.max(mode === "wall" ? wall.v : speed, 3);
  let dx = intent.wx;
  let dz = intent.wz;
  if (mode === "wall") {
    dx = -wall.nx;
    dz = -wall.nz;
  } else if (speed > 2) {
    dx = state.vx / speed;
    dz = state.vz / speed;
  } else {
    const wish = length(dx, dz);
    if (wish < 1e-6) return;
    dx /= wish;
    dz /= wish;
  }
  // The way and speed the body had when a face stopped it stay good for a moment.
  if (!onFoot && within(state, state.faceAt, MOVE.faceS)) {
    dx = state.faceX;
    dz = state.faceZ;
    v = Math.max(v, state.faceV);
  }
  const below = mode === "air" ? Math.max(0.6, -state.vy * 0.15) : -0.02;
  let after = -Infinity;
  for (let tries = 0; tries < 3; tries += 1) {
    const hit = faceAhead(world, state.x, state.y, state.z, dx, dz, 3, below, after);
    if (hit.box < 0 || -(intent.wx * hit.nx + intent.wz * hit.nz) < 0.5) return;
    const box = world.boxes[hit.box];
    if (box.noClimb && box.maxY - state.lastGroundY > MOVE.closedOver) return;
    if (onFoot) {
      tryFromFoot(world, state, hit, dx, dz, justLanded);
      return;
    }
    // Stairs in a jump: this step is cleared, the one behind it may not be.
    if (!tryFromAir(world, state, intent, hit, v, dx, dz, dt)) return;
    after = hit.edge + 0.02;
  }
}

const TICK_S = 1 / TICK_HZ;
type Way = MoveState["over"];

/** On top the speed goes evenly to the one he leaves with. */
const towardExit = ({ riseV, exitV }: Way, v: number, dt: number) =>
  riseV >= exitV ? Math.max(exitV, v - MOVE.overAccel * dt) : Math.min(exitV, v + MOVE.overAccel * dt);

/** So far along, at this speed, the way over is done. */
const isThere = ({ onto, toEdge, far, exitV }: Way, gone: number, v: number) =>
  onto ? gone > toEdge + 0.15 && (v >= exitV * 0.98 || gone > toEdge + 0.6) : gone >= far;

/** Moves the body along the way over; step.ts keeps it out of what stands beside. */
export function stepOver(state: MoveState, dt: number) {
  const { over } = state;
  const time = state.t - over.at;
  if (time < over.riseS - SAME) {
    // A smooth curve that starts with the vertical speed the body came with.
    const u = time / over.riseS;
    const rise = over.top - over.y0;
    const start = rise >= 0 ? clamp(over.vy0 * over.riseS, 0, 2.5 * rise) : clamp(over.vy0 * over.riseS, 3 * rise, 0);
    state.y = over.y0 + start * (u * u * u - 2 * u * u + u) + rise * (3 * u * u - 2 * u * u * u);
    over.v = over.riseV;
  } else {
    state.y = over.top;
    over.v = towardExit(over, over.v, dt);
  }
  over.gone += over.v * dt;
  state.vx = over.dx * over.v;
  state.vz = over.dz * over.v;
  state.vy = 0;
  state.x += state.vx * dt;
  state.z += state.vz * dt;
}

/** Jump is pressed: only the first press on the way counts, and none out of a row of them (a wheel gives one every 30 ms). */
export function notePress(state: MoveState) {
  const { over } = state;
  state.jumpFresh = state.jumpAt - state.jumpPressedAt >= MOVE.ledgeFreshS - SAME;
  state.jumpPressedAt = state.jumpAt;
  if (state.mode === "over" && over.pressAt === NEVER && over.upAt === NEVER && state.jumpFresh) over.pressAt = state.jumpAt;
}

/** The press was in time for this throw: `lateS` after he came onto the top, under 0 before. */
const isPerfect = (lateS: number) =>
  lateS >= -MOVE.ledgePerfectS - SAME && lateS <= MOVE.ledgePerfectLateS + SAME;

/**
 * The boost: jump was pressed again in the moment he came onto the top, and he is
 * thrown on, in the perfect moment a good deal faster. Off a top one stands on it
 * is a whole jump. Off a thin one he gets no higher over the last ground than any
 * jump does, or just off the top: a flat throw, and nothing opens that a jump does not reach.
 */
function throwOn(state: MoveState, lateS: number) {
  const { over } = state;
  const perfect = isPerfect(lateS);
  const speed = Math.max(over.exitV, Math.min(MOVE.ledgeTop, state.sprintV + (perfect ? MOVE.ledgePerfect : MOVE.ledgeBoost)));
  state.vx = over.dx * speed;
  state.vz = over.dz * speed;
  state.vy = Math.min(MOVE.jumpV, speedToRise(Math.max(
    state.lastGroundY + heightOfJump() - state.y, over.top + MOVE.ledgeRise - state.y,
  )));
  state.crouched = false;
  leaveGround(state);
  state.jumped = true;
  state.climbs = true;
  state.thrownAt = state.t;
  state.thrownPerfect = perfect;
  state.jumpAt = over.upAt = NEVER;
  state.slide.leftAt = NEVER;
  const event = say(state, "jumped");
  event.boosted = true;
  event.height = 1;
  event.quality = perfect ? 1 : 0.5;
  event.late = lateS;
}

const throwsFrom = (height: number) => height >= MOVE.ledgeFrom;

/** A press just after he came onto the top still throws him. Says whether it did. */
export function throwLate(world: MoveWorld, state: MoveState): boolean {
  const { over } = state;
  const lateS = state.jumpAt - over.upAt;
  if (over.upAt === NEVER || state.mode === "wall" || lateS > MOVE.ledgeLateS + SAME) return false;
  if (!state.jumpFresh || !canJump(world, state)) {
    over.upAt = NEVER;
    return false;
  }
  if (state.mode === "over") leaveTop(world, state);
  throwOn(state, Math.max(0, lateS));
  return true;
}

/** The press that is meant for the throw: on the way over, or in the air just before a short one began. */
const pressFor = (state: MoveState) =>
  state.over.pressAt === NEVER && state.jumpFresh && within(state, state.jumpAt, MOVE.ledgeS) ? state.jumpAt : state.over.pressAt;

/** He is up: throws him if jump was pressed in time for it, else a late press may still do it. */
function comeUp(world: MoveWorld, state: MoveState, height: number, pressAt: number): boolean {
  if (!throwsFrom(height)) return false;
  if (pressAt === NEVER) state.over.upAt = state.t;
  else if (within(state, pressAt, MOVE.ledgeS) && canJump(world, state)) {
    throwOn(state, pressAt - state.t);
    return true;
  }
  return false;
}

/** A jump that came down on something high without the hands is the same: the boost is open there too. */
export function landHigh(world: MoveWorld, state: MoveState, height: number): boolean {
  const { over } = state;
  const speed = speedOf(state);
  if (!throwsFrom(height) || speed < 1) return false;
  over.dx = state.vx / speed;
  over.dz = state.vz / speed;
  over.exitV = speed;
  over.top = state.y;
  return comeUp(world, state, height, state.jumpFresh ? state.jumpAt : NEVER);
}

/** A jump pressed now would throw him on off the end of this way, as far as it can be told on the way, or still does. */
export function isLedgeOpen(state: MoveState): boolean {
  const { over } = state;
  if (state.t - state.jumpPressedAt < MOVE.ledgeFreshS - SAME) return false;
  if (over.upAt !== NEVER) return within(state, over.upAt, MOVE.ledgeLateS - TICK_S);
  if (state.mode !== "over" || over.v <= 0 || over.pressAt !== NEVER || !throwsFrom(over.top - state.lastGroundY)) return false;
  if (!over.onto) return over.at + over.riseS - state.t <= MOVE.ledgeS;
  let { gone, v } = over;
  for (let left = 0; left <= MOVE.ledgeS; left += TICK_S) {
    const time = state.t + left - over.at;
    if (time >= over.riseS - SAME) {
      if (isThere(over, gone, v)) return true;
      v = towardExit(over, v, TICK_S);
    }
    gone += v * TICK_S;
  }
  return false;
}

/** Back on foot on the top, or in the air over a thin one. */
function leaveTop(world: MoveWorld, state: MoveState) {
  const { over } = state;
  const height = over.top - state.lastGroundY;
  state.vx = over.dx * over.exitV;
  state.vz = over.dz * over.exitV;
  state.usedCount = 0;
  state.tired = false;
  state.crouched = true;
  if (over.onto) {
    state.mode = "ground";
    state.groundedAt = state.t;
    state.lastGroundY = state.y;
    state.jumped = false;
  } else {
    leaveGround(state);
    state.jumped = true;
  }
  setCrouched(world, state, state.wantCrouch);
  const event = say(state, "overEnded");
  event.flag = over.onto;
  event.index = over.box;
  event.height = height;
  event.late = over.pressAt === NEVER ? 0 : (over.onto ? state.t : over.at + over.riseS) - over.pressAt;
  over.box = -1;
  state.faceAt = NEVER;
}

/** The far side or the top is reached. Says whether a jump took him on. */
export function endOver(world: MoveWorld, state: MoveState): boolean {
  const { over } = state;
  if (state.t - over.at < over.riseS - SAME) return false;
  const height = over.top - state.lastGroundY;
  // Over a thin one he is up as soon as the rise is through, and goes on from there.
  if (!over.onto && !over.isUp) {
    over.isUp = true;
    const pressAt = pressFor(state);
    if (throwsFrom(height) && pressAt !== NEVER && within(state, pressAt, MOVE.ledgeS) && canJump(world, state)) leaveTop(world, state);
    if (comeUp(world, state, height, pressAt)) return true;
  }
  if (!isThere(over, over.gone, over.v)) return false;
  leaveTop(world, state);
  if (!over.onto) return false;
  if (comeUp(world, state, height, pressFor(state))) return true;
  if (state.wantCrouch && speedOf(state) >= MOVE.slideLandShare * state.jogV) startSlide(state, true);
  return false;
}
