import { followGround, flyOn, keepOut, loseBlockedSpeed } from "./body";
import { endOver, notePress, stepOver, throwLate, tryOver } from "./over";
import { clearToggle, stepCrouch, stepJump, stepSlide, type Intent } from "./slide";
import { NEVER, SAME, say, since, speedOf, sprintLimit, within, type MoveInput, type MoveState } from "./state";
import { MOVE } from "./tuning";
import { clamp, length, lerp, type MoveWorld } from "./world";
import { stepIn } from "./step-in";
import { stepWall } from "./wall";

const intent: Intent = {
  mx: 0, my: 0, wx: 0, wz: 0, any: false, forward: false, run: false, crouchPressed: false,
  crouchKey: false, notches: 0,
};

/**
 * Presses with their real time, and what the crouch keys make of them. The key to hold and
 * the one that switches work side by side: the switch keeps him down, and the hold key takes
 * over from it, so letting that go always stands him up. Switched while held, he stays down.
 */
function readPresses(state: MoveState, input: MoveInput): boolean {
  const jumped = input.jumpPresses > 0;
  if (jumped) state.jumpAt = Math.min(state.t, input.jumpAt);
  if (input.crouchPresses + input.togglePresses > 0) state.crouchAt = Math.min(state.t, input.crouchAt);
  if (input.crouchToggle) {
    state.staysLow = false;
    if ((input.crouchPresses + input.togglePresses) % 2 === 1) state.wantCrouch = !state.wantCrouch;
  } else {
    if (input.crouchPresses > 0) state.staysLow = false;
    if (input.togglePresses % 2 === 1) state.staysLow = !state.staysLow;
    state.wantCrouch = input.crouch || state.staysLow;
  }
  intent.crouchPressed = (input.crouchPresses > 0 && (state.wantCrouch || !input.crouchToggle)) ||
    (input.togglePresses > 0 && state.wantCrouch);
  intent.crouchKey = input.crouch || input.toggleKey;
  // A press always lives for the tick it arrives in, however late.
  return jumped || within(state, state.jumpAt, MOVE.bufferS);
}

/** A notch of the wheel counts as its direction key for a moment. While that key is held it is nothing new. */
function readWheel(state: MoveState, input: MoveInput) {
  const { wheelX, wheelY } = input;
  const isHeld = (wheelX !== 0 && Math.sign(input.moveX) === wheelX) || (wheelY !== 0 && Math.sign(input.moveY) === wheelY);
  intent.notches = isHeld ? 0 : input.wheelNotches;
  if (intent.notches === 0) return;
  state.wheelUntil = state.t + MOVE.wheelHoldS;
  state.wheelX = wheelX;
  state.wheelY = wheelY;
}

function readKeys(state: MoveState, input: MoveInput) {
  readWheel(state, input);
  let { moveX, moveY } = input;
  if (state.t <= state.wheelUntil + SAME) {
    moveX = clamp(moveX + state.wheelX, -1, 1);
    moveY = clamp(moveY + state.wheelY, -1, 1);
  }
  const size = Math.max(1, length(moveX, moveY));
  const mx = moveX / size;
  const my = moveY / size;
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
  state.jogV = MOVE.jog * input.jogScale * (input.freeHands ? MOVE.handsFreeJog : 1);
  state.sprintV = Math.max(state.jogV, MOVE.sprint * input.sprintScale * (input.freeHands ? MOVE.handsFree : 1));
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
    const shoots = input.aim || input.fire;
    if (state.crouched && mode === "ground") state.run = 0;
    else if (shoots) state.run = Math.min(state.run, MOVE.shotKeeps);
    const waits = shoots && input.sprint && intent.forward;
    state.runLostS = (mode === "ground" || mode === "slide") && !waits ? state.runLostS + dt : 0;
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
    speed = state.walking ? MOVE.walk * input.walkScale : intent.run ? state.jogV : state.jogV * input.push;
    if (intent.run) speed += (state.sprintV - state.jogV) * (1 - (1 - state.run) ** 2);
    if (input.aim) speed = Math.min(speed, state.jogV * input.aimShare);
  }
  if (state.peeking) speed *= MOVE.peekShare;
  const angle = Math.abs(Math.atan2(intent.mx, intent.my)) / (Math.PI / 2);
  return speed * (angle < 0.5
    ? lerp(1, MOVE.diagonalShare, angle * 2)
    : angle < 1 ? lerp(MOVE.diagonalShare, MOVE.sideShare, angle * 2 - 1)
    : lerp(MOVE.sideShare, MOVE.backShare, angle - 1));
}

/** From this angle on a turn is a turn round, and speed is not carried through it: all of it up to 75 degrees, none from 105. */
const carriedAt = (cos: number) => clamp((cos + 0.26) / 0.52, 0, 1);

function stepOnFoot(state: MoveState, input: MoveInput, dt: number) {
  let top = wantedSpeed(state, input);
  const had = speedOf(state);
  // Faster than a sprint with its keys held: the speed goes slowly, the way turns as ever.
  const glides = intent.run && had > state.sprintV && top < had && MOVE.glide < MOVE.slow;
  if (glides) top = Math.max(top, had - MOVE.glide * dt);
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
      : top < had - 1e-6 && !glides ? MOVE.slow : MOVE.accel;
  const cos = intent.any && had > 0 && top > 0 ? (state.vx * tx + state.vz * tz) / (had * length(tx, tz)) : -1;
  const share = Math.min(1, (rate * dt) / gap);
  state.vx += dx * share;
  state.vz += dz * share;
  const keep = MOVE.turnKeep * carriedAt(cos);
  if (keep <= 0) return;
  // The straight way from one speed to the other is a short cut: he goes round, as fast as without the turn.
  const has = speedOf(state);
  const whole = top < had ? Math.max(top, had - rate * dt) : Math.min(top, had + rate * dt);
  if (has <= 0 || has >= whole) return;
  state.vx *= lerp(1, whole / has, keep);
  state.vz *= lerp(1, whole / has, keep);
}

/** What is left of a turn so long after leaving the ground: all of it until `fullS`, nothing from `endS` on. */
const leftOfTurn = (state: MoveState, fullS: number, endS: number) =>
  1 - clamp((since(state, state.airSince) - fullS) / Math.max(1e-6, endS - fullS), 0, 1);

const isSwinging = (state: MoveState) => state.swingLeft !== 0 && state.t <= state.turnUntil + SAME;

/** A fresh direction key soon after leaving the ground, a flick of a stick, or notches of the wheel: the speed he has turns toward it. */
function turnInAir(state: MoveState, input: MoveInput) {
  // Pulled back a stick brakes, like the key for it: only a flick ahead or to the side swings him.
  const swings = input.flicks > 0 && intent.my > -0.2;
  if (intent.any && swings) swing(state, MOVE.flickSwing, MOVE.flickCost, intent.wx, intent.wz, intent.mx);
  else if (intent.any && input.movePresses + input.flicks > 0) {
    turnToward(state, MOVE.airTurn * leftOfTurn(state, MOVE.airTurnFullS, MOVE.airTurnS));
  }
  if (intent.notches === 0) return;
  // To where he looks. A key beside the wheel leans it to its side.
  const mx = state.wheelX || input.moveX * MOVE.wheelSide;
  const my = state.wheelY || input.moveY * MOVE.wheelSide;
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  for (let i = 0; i < intent.notches; i += 1) {
    swing(state, MOVE.wheelSwing, 0, mx * cos - my * sin, -mx * sin - my * cos, input.moveX, Math.sign(input.moveX));
  }
}

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
/** So near to straight back (radians) either side is as short. */
const EITHER_SIDE = 0.25;

/**
 * Swings the whole speed round toward (wx, wz) by at most `most` degrees, less for what this jump
 * has swung before and late in it. Right round he goes the way of the side key, or the view.
 * `ahead`: a side key held beside the wheel, 1 right, -1 left.
 */
function swing(state: MoveState, most: number, cost: number, wx: number, wz: number, side: number, ahead = 0) {
  const strength = MOVE.swingNext ** state.swung * leftOfTurn(state, MOVE.swingFullS, MOVE.swingS);
  // The next one comes before the last is through: it goes on from where that one ends.
  const turns = state.t <= state.turnUntil + SAME;
  const vx = turns ? state.turnVx : state.vx;
  const vz = turns ? state.turnVz : state.vz;
  const speed = length(vx, vz);
  if (strength <= 0 || speed < 1 || speedOf(state) < 1) return;
  const from = Math.atan2(vx, -vz);
  let way = wrap(Math.atan2(wx, -wz) - from);
  // The key beside the wheel has turned him further already than he looks yet: the view is still on its way there.
  if (ahead !== 0 && way * ahead < 0 && Math.abs(way) < Math.PI / 2) return;
  if (Math.PI - Math.abs(way) < EITHER_SIDE) way = Math.abs(way) * (Math.abs(side) > 0.2 ? Math.sign(side) : state.turnSide);
  const reach = (most * strength * Math.PI) / 180;
  const turn = clamp(way, -reach, reach);
  const turned = (Math.abs(turn) * 180) / Math.PI;
  if (turned < 0.1) return;
  // What the key for it has cost comes back: never more than he jumped with.
  const next = speed * (1 - (cost * turned) / 90) + state.turnCost;
  state.swingLeft = (isSwinging(state) ? state.swingLeft : wrap(from - Math.atan2(state.vx, -state.vz))) + turn;
  state.swung += turned / most;
  state.turnCost = 0;
  state.turnVx = Math.sin(from + turn) * next;
  state.turnVz = -Math.cos(from + turn) * next;
  state.swingV = next;
  state.airCap = Math.max(MOVE.airFloor, next);
  state.turnUntil = state.t + MOVE.airTurnEaseS;
  const event = say(state, "airTurned");
  event.quality = next / speed;
  event.late = since(state, state.airSince);
  event.turned = turned;
}

/** Turns the speed by a share of the way round toward the keys. It never grows. */
function turnToward(state: MoveState, strength: number) {
  const swings = isSwinging(state);
  const vx = swings ? state.turnVx : state.vx;
  const vz = swings ? state.turnVz : state.vz;
  const speed = length(vx, vz);
  const wish = length(intent.wx, intent.wz);
  if (strength <= 0 || speed < 1 || wish < 0.5) return;
  state.swingLeft = 0;
  const fromX = vx / speed;
  const fromZ = vz / speed;
  const cos = (fromX * intent.wx + fromZ * intent.wz) / wish;
  const x = lerp(fromX, intent.wx / wish, strength);
  const z = lerp(fromZ, intent.wz / wish, strength);
  const left = length(x, z);
  if (left < 1e-6) {
    state.turnVx = state.turnVz = 0;
    state.airCap = MOVE.airFloor;
  } else {
    const turned = Math.acos(clamp((fromX * x + fromZ * z) / left, -1, 1)) / (Math.PI / 2);
    // Round to the side he keeps his speed but for the cost. A key against the way only stops him and sends him back slowly.
    const carried = clamp((cos + 0.9) / 0.5, 0, 1);
    const next = Math.min(speed, lerp(Math.min(left * speed, MOVE.airFloor), speed * (1 - MOVE.airTurnCost * turned), carried));
    state.turnVx = (x / left) * next;
    state.turnVz = (z / left) * next;
    state.airCap = Math.max(MOVE.airFloor, next);
    if (carried === 1) state.turnCost += speed - next;
  }
  state.turnUntil = state.t + MOVE.airTurnEaseS;
  const next = length(state.turnVx, state.turnVz);
  const event = say(state, "airTurned");
  event.quality = next / speed;
  event.late = since(state, state.airSince);
  event.turned = next > 0
    ? (Math.acos(clamp((fromX * state.turnVx + fromZ * state.turnVz) / next, -1, 1)) * 180) / Math.PI
    : 0;
}

function steerInAir(state: MoveState, input: MoveInput, dt: number) {
  turnInAir(state, input);
  if (state.t <= state.turnUntil + SAME) {
    const share = Math.min(1, dt / (state.turnUntil - state.t + dt));
    if (state.swingLeft !== 0) {
      // Round, with all of the speed on the whole way.
      const way = Math.atan2(state.vx, -state.vz) + state.swingLeft * share;
      const speed = lerp(speedOf(state), state.swingV, share);
      state.swingLeft *= 1 - share;
      state.vx = Math.sin(way) * speed;
      state.vz = -Math.cos(way) * speed;
      return;
    }
    state.vx += (state.turnVx - state.vx) * share;
    state.vz += (state.turnVz - state.vz) * share;
    return;
  }
  if (!intent.any) return;
  const had = speedOf(state);
  const wasX = state.vx;
  const wasZ = state.vz;
  state.vx += intent.wx * MOVE.airAccel * dt;
  state.vz += intent.wz * MOVE.airAccel * dt;
  if (had > 0) {
    // Across the way he flies the keys do more: that bends it.
    const wayX = wasX / had;
    const wayZ = wasZ / had;
    const along = intent.wx * wayX + intent.wz * wayZ;
    const more = (MOVE.airBend - MOVE.airAccel) * dt;
    state.vx += (intent.wx - wayX * along) * more;
    state.vz += (intent.wz - wayZ * along) * more;
  }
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
  const turned = input.yaw - state.lastYaw;
  state.lastYaw = input.yaw;
  if (Math.abs(turned) > 1e-4) state.turnSide = turned < 0 ? 1 : -1;
  readKeys(state, input);
  readSpeeds(state, input);
  stepRunUp(state, input, dt);
  stepCrouch(world, state, intent);
  let thrown = false;
  if (input.jumpPresses > 0) {
    notePress(state);
    thrown = throwLate(world, state);
    // Pressed in the air it is for what he flies at.
    if (state.mode === "air") state.climbs = true;
  }
  if (thrown || (buffered && stepJump(world, state))) clearToggle(state, input);
  stepWall(world, state, input, intent, buffered && state.jumpAt !== NEVER);
  tryOver(world, state, intent, dt);

  const oldX = state.x;
  const oldZ = state.z;
  if (state.mode === "over") {
    stepOver(state, dt);
    keepOut(world, state, oldX, oldZ, dt);
    if (endOver(world, state)) clearToggle(state, input);
  } else {
    if (state.mode === "slide") stepSlide(world, state, intent, dt);
    else if (state.mode === "ground") stepOnFoot(state, input, dt);
    else if (state.mode === "air") steerInAir(state, input, dt);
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
    stepIn(world, state, dt);
    if (state.mode === "ground" || state.mode === "slide") followGround(world, state, input, oldX, oldZ, dt);
    else flyOn(world, state, input, oldX, oldZ, dt);
  }
}
