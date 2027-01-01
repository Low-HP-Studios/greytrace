import { MOVE } from "./tuning";
import { canStand, ceilingAt, length, type MoveWorld } from "./world";

/** A time that never was. */
export const NEVER = -1e9;
/** Closer than this two times are the same: float error, not time (seconds). */
export const SAME = 1e-6;

export type MoveMode = "ground" | "slide" | "air" | "wall" | "over";

/** What the player wants in one tick. One reused object: MovementSim fills it in place. */
export type MoveInput = {
  /** -1 to 1 each, not normalised: right and forward. */
  moveX: number;
  moveY: number;
  /** How far a stick is pushed: this much of the jog, 0 to 1. Keys push fully. Nothing else goes by it. */
  push: number;
  /** Where the player looks (radians, 0 is -Z, as in the game). */
  yaw: number;
  sprint: boolean;
  /** The key itself, also with crouch on toggle. */
  crouch: boolean;
  /** Presses that belong to this tick, or came too late for their own. */
  jumpPresses: number;
  crouchPresses: number;
  /** The real time of the last of them (seconds on the clock of the state). */
  jumpAt: number;
  crouchAt: number;
  /** The key that switches between low and up: its presses, and the key itself. */
  togglePresses: number;
  toggleKey: boolean;
  /** Direction keys (W, A, S, D) that went down in this tick. Fresh ones turn a jump. */
  movePresses: number;
  /** The stick of a controller or a finger went to a new direction in this tick. */
  flicks: number;
  /** Notches of the wheel in this tick that stand for a direction, and which: -1, 0 or 1 each. */
  wheelNotches: number;
  wheelX: number;
  wheelY: number;
  walk: boolean;
  peek: boolean;
  aim: boolean;
  fire: boolean;
  /** Speed while aiming on foot, as a share of the jog: one number from the gun. */
  aimShare: number;
  /** Nothing in the hands. */
  freeHands: boolean;
  /** `crouch` switches too, as the button of a controller may. */
  crouchToggle: boolean;
  /** Saved speed settings against today's (1 is as tuned). */
  walkScale: number;
  jogScale: number;
  sprintScale: number;
  crouchScale: number;
};

export const createInput = (): MoveInput => ({
  moveX: 0, moveY: 0, push: 1, yaw: 0, sprint: false, crouch: false,
  jumpPresses: 0, crouchPresses: 0, jumpAt: NEVER, crouchAt: NEVER, togglePresses: 0, toggleKey: false, movePresses: 0, flicks: 0,
  wheelNotches: 0, wheelX: 0, wheelY: 0,
  walk: false, peek: false, aim: false, fire: false, aimShare: 0.6, freeHands: false, crouchToggle: false,
  walkScale: 1, jogScale: 1, sprintScale: 1, crouchScale: 1,
});

// ---- events ----

export type MoveEventType =
  | "jumped"
  | "landed"
  | "slideStarted"
  | "slideEnded"
  | "wallTouched"
  | "wallLeft"
  | "kicked"
  | "climbStarted"
  | "overStarted"
  | "overEnded"
  | "leftGround"
  | "airTurned"
  | "stepped"
  | "padLaunched"
  | "headHit"
  | "fellOut";

export type OverCause = "jump" | "justLanded" | "kerb";

/** Fields that say nothing for a type are 0, false or -1. */
export type MoveEvent = {
  type: MoveEventType;
  /** Seconds on the clock of the state, and the same on the game clock (MovementSim). */
  t: number;
  atMs: number;
  x: number;
  y: number;
  z: number;
  /** Over the ground, after the event. */
  speed: number;
  /** landed, headHit: how hard (m/s). */
  impact: number;
  /** jumped: share of the full height. overStarted: the rise. overEnded: the top over the last ground. stepped: up is plus. */
  height: number;
  /** overStarted: how long the rise takes (seconds). */
  duration: number;
  /** jumped: out of a slide. slideStarted: from a landing. overStarted, overEnded: onto the top, not across. */
  flag: boolean;
  /** slideStarted: with the push. kicked: a full one, the push is back. */
  pushed: boolean;
  /** slideStarted: the same slide goes on after a drop. */
  goesOn: boolean;
  /** kicked: with crouch, so the high one. */
  crouched: boolean;
  /** jumped: thrown forward off the end of a way over. */
  boosted: boolean;
  /**
   * kicked: 1 is perfect, and how long after the touch the press came (seconds, 0 for early).
   * jumped with a throw: 1 is perfect, 0.5 good, and how long after he came onto the top (under 0: before).
   * overEnded: how long before he came onto the top jump was pressed on the way (seconds, 0 for not at all).
   * airTurned: the share of the speed that is kept, and how long after leaving the ground.
   */
  quality: number;
  late: number;
  /** airTurned: how far round (degrees). */
  turned: number;
  cause: OverCause;
  /** Index of the box (wall, over) or of the pad. */
  index: number;
  /** wallTouched, kicked: out of the face. */
  nx: number;
  nz: number;
};

const EVENTS_KEPT = 48;

/** The events since it was last cleared; the objects are used again. */
export type EventList = { readonly items: readonly MoveEvent[]; count: number };

const createEvent = (): MoveEvent => ({
  type: "jumped", t: 0, atMs: 0, x: 0, y: 0, z: 0, speed: 0, impact: 0, height: 0, duration: 0,
  flag: false, pushed: false, goesOn: false, crouched: false, boosted: false, quality: 0, late: 0, turned: 0, cause: "jump", index: -1, nx: 0, nz: 0,
});

// ---- state ----

/** A face that was used since the last ground: again only lower. */
type UsedFace = { box: number; nx: number; nz: number; y: number };
const FACES_KEPT = 8;

/** Everything the next tick depends on: plain numbers, changed in place. */
export type MoveState = {
  /** Seconds; whole ticks since the state was made. */
  t: number;
  tick: number;
  x: number;
  /** The feet. */
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  mode: MoveMode;
  /** The body is low. May differ from the key: under a roof it stays low. */
  crouched: boolean;
  /** The key when held, or what the toggle says. */
  wantCrouch: boolean;
  /** The toggle key has put him down; the hold key may be used beside it. */
  staysLow: boolean;
  /** 0 to 1: how much of the last speed is there. */
  run: number;
  runLostS: number;
  sprinting: boolean;
  peeking: boolean;
  walking: boolean;
  /** The player's own speeds now; they change on the ground only, never inside a move. */
  jogV: number;
  sprintV: number;

  jumpAt: number;
  /** The last press of jump, also one that is used up, and whether it stood alone: none out of a row of them. */
  jumpPressedAt: number;
  jumpFresh: boolean;
  crouchAt: number;
  /** A crouch that waits for the sprint limit. */
  slideWantAt: number;

  groundedAt: number;
  landedAt: number;
  airSince: number;
  lastGroundY: number;
  /** Off the ground by a jump, a kick or a pad: no jump after the edge. */
  jumped: boolean;
  /** Jump was pressed for it: he goes over or onto the next thing in his way. One press is good for one. */
  climbs: boolean;
  /** The next jump may be a weak one. */
  tired: boolean;
  airCap: number;
  /** Thrown on off the end of a way over then, and whether the press was perfect. */
  thrownAt: number;
  thrownPerfect: boolean;
  /** A fresh key turns the way of a jump: the speed over the ground it ends in, and when. */
  turnUntil: number;
  turnVx: number;
  turnVz: number;
  /** What a key's turn has cost in this jump: a swing gives it back. */
  turnCost: number;
  /** A swing goes round and not straight over: the angle that is left (radians, to the right is plus), and how fast he ends. */
  swingLeft: number;
  swingV: number;
  /** Whole swings since he left the ground, in parts. */
  swung: number;
  /** Which way the view turned last: 1 right, -1 left. A swing right round goes that way. */
  turnSide: number;
  lastYaw: number;
  /** A notch of the wheel is a direction key held until then. */
  wheelUntil: number;
  wheelX: number;
  wheelY: number;
  /** The last speed before anything was in the way. */
  freeVx: number;
  freeVz: number;
  /** What a face took away, and when. */
  faceAt: number;
  faceV: number;
  faceX: number;
  faceZ: number;
  /** On top of something too narrow to stand on, sliding off: its box, or -1. */
  perch: number;

  slide: {
    at: number; v: number; dx: number; dz: number;
    pushed: boolean;
    /** Its speed is earned: kept into a jump. */
    credit: boolean;
    gained: number;
    /** It went off an edge then and may go on after a landing. */
    leftAt: number;
  };
  /** The push is back at `readyAt`; the wait began at `waitFrom`. */
  readyAt: number;
  waitFrom: number;

  wall: {
    box: number; at: number; nx: number; nz: number;
    /** The place on the face. */
    x: number; z: number;
    /** Feet, speed and speed into it at the touch, and the speed along it. */
    y0: number; v: number; into: number; alongX: number; alongZ: number;
    climbing: boolean; climbFrom: number; done: boolean;
    /** Since when the top is in reach. */
    reachAt: number;
  };
  used: UsedFace[];
  usedCount: number;
  /** W against this way does nothing until then. */
  ignoreUntil: number;
  ignoreNx: number;
  ignoreNz: number;

  over: {
    box: number; at: number; riseS: number;
    y0: number; vy0: number; top: number;
    dx: number; dz: number; v: number; riseV: number; exitV: number;
    /** Goes onto the top and stays there; otherwise across. */
    onto: boolean;
    /** Only a crouched body fits at the end. */
    low: boolean;
    gone: number; toEdge: number; far: number;
    /** Jump was pressed on the way then, for the throw at its end: the first press that counts. */
    pressAt: number;
    /** When he came onto the top, while a late press may still throw him. */
    upAt: number;
    /** Over a thin one: the rise is through. */
    isUp: boolean;
    /** Where the left hand goes. */
    handX: number; handZ: number; handY: number; nx: number; nz: number;
  };

  /** A step toward somebody he strikes at (step-in.ts): how far he still may, wants to, which way, how fast, until when. */
  stepIn: { left: number; need: number; dx: number; dz: number; v: number; until: number };

  padAt: number;
  fellOut: boolean;
  events: EventList;
};

export function createState(): MoveState {
  return {
    t: 0, tick: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mode: "ground",
    crouched: false, wantCrouch: false, staysLow: false, run: 0, runLostS: 9, sprinting: false, peeking: false, walking: false,
    jogV: MOVE.jog, sprintV: MOVE.sprint,
    jumpAt: NEVER, jumpPressedAt: NEVER, jumpFresh: false, crouchAt: NEVER, slideWantAt: NEVER,
    groundedAt: NEVER, landedAt: NEVER, airSince: NEVER, lastGroundY: 0, jumped: false, climbs: false,
    tired: true, airCap: 0, thrownAt: NEVER, thrownPerfect: false, turnUntil: NEVER, turnVx: 0, turnVz: 0,
    turnCost: 0, swingLeft: 0, swingV: 0, swung: 0, turnSide: 1, lastYaw: 0,
    wheelUntil: NEVER, wheelX: 0, wheelY: 0, freeVx: 0, freeVz: 0, faceAt: NEVER, faceV: 0, faceX: 0, faceZ: 0, perch: -1,
    slide: { at: NEVER, v: 0, dx: 0, dz: -1, pushed: false, credit: false, gained: 0, leftAt: NEVER },
    readyAt: NEVER, waitFrom: NEVER,
    wall: {
      box: -1, at: NEVER, nx: 0, nz: 0, x: 0, z: 0, y0: 0, v: 0, into: 0, alongX: 0, alongZ: 0,
      climbing: false, climbFrom: 0, done: false, reachAt: NEVER,
    },
    used: Array.from({ length: FACES_KEPT }, () => ({ box: -1, nx: 0, nz: 0, y: 0 })), usedCount: 0,
    ignoreUntil: NEVER, ignoreNx: 0, ignoreNz: 0,
    over: {
      box: -1, at: NEVER, riseS: 0, y0: 0, vy0: 0, top: 0, dx: 0, dz: -1, v: 0, riseV: 0, exitV: 0,
      onto: false, low: false, gone: 0, toEdge: 0, far: 0, pressAt: NEVER, upAt: NEVER, isUp: false, handX: 0, handZ: 0, handY: 0, nx: 0, nz: 0,
    },
    stepIn: { left: 0, need: 0, dx: 0, dz: -1, v: 0, until: NEVER },
    padAt: NEVER, fellOut: false,
    events: { items: Array.from({ length: EVENTS_KEPT }, createEvent), count: 0 },
  };
}

/**
 * Puts the player somewhere, standing still with everything fresh: no wait for
 * the push, no tired legs, no old presses. The clock runs on. With `keepKeys`
 * a crouch on toggle stays (a teleport in play); without, he stands up.
 */
export function placeState(state: MoveState, x: number, y: number, z: number, keepKeys = false) {
  state.x = x;
  state.y = y;
  state.z = z;
  state.vx = state.vy = state.vz = 0;
  state.mode = "ground";
  if (!keepKeys) state.wantCrouch = state.staysLow = state.crouched = false;
  state.run = 0;
  state.runLostS = 9;
  state.sprinting = false;
  state.jumpAt = state.jumpPressedAt = state.crouchAt = state.slideWantAt = NEVER;
  state.groundedAt = state.t;
  state.landedAt = state.airSince = state.faceAt = state.padAt = NEVER;
  state.lastGroundY = y;
  state.jumped = state.climbs = false;
  state.tired = true;
  state.airCap = 0;
  state.thrownAt = state.turnUntil = state.wheelUntil = NEVER;
  state.thrownPerfect = false;
  state.turnCost = state.swingLeft = state.swung = 0;
  state.freeVx = state.freeVz = 0;
  state.perch = -1;
  state.slide.at = state.slide.leftAt = NEVER;
  state.slide.v = 0;
  state.readyAt = state.waitFrom = NEVER;
  state.wall.box = -1;
  state.wall.climbing = false;
  state.usedCount = 0;
  state.ignoreUntil = NEVER;
  state.over.box = -1;
  state.over.upAt = NEVER;
  state.stepIn.left = state.stepIn.need = state.stepIn.v = 0;
  state.stepIn.until = NEVER;
  state.fellOut = false;
}

// ---- shared helpers of the tick ----

export const speedOf = (state: MoveState) => length(state.vx, state.vz);
/** Seconds since a time, with float error on the player's side. */
export const since = (state: MoveState, at: number) => state.t - at + SAME;
/** Not longer ago than this. */
export const within = (state: MoveState, at: number, seconds: number) => state.t - at <= seconds + SAME;
export const pushReady = (state: MoveState) => state.t >= state.readyAt - SAME;
/** The limit for "it is a sprint": slide, carry of the gun. */
export const sprintLimit = (state: MoveState) =>
  state.jogV + MOVE.sprintOnShare * (state.sprintV - state.jogV);
export const heightOf = (state: MoveState) =>
  state.crouched || state.mode === "over" ? MOVE.low : MOVE.stand;

/** Low when wanted, and as long as there is no room to stand up. */
export function setCrouched(world: MoveWorld, state: MoveState, want: boolean) {
  state.crouched = want || (state.crouched && !canStand(world, state.x, state.z, state.y));
}

/** No jumping from under a roof too low to stand: the press waits its 0.15 s for the way out. */
export const canJump = (world: MoveWorld, state: MoveState) =>
  !state.crouched || canStand(world, state.x, state.z, state.y);

/** Room for the feet at `y` over a body that is `height` tall. */
export const hasHeadroom = (world: MoveWorld, state: MoveState, y: number, height: number) =>
  ceilingAt(world, state.x, state.z, y + MOVE.stepUp) >= y + height - 1e-4;

/** Writes the next event with the place and speed of now. The caller fills in the rest. */
export function say(state: MoveState, type: MoveEventType): MoveEvent {
  const { events } = state;
  const event = events.items[Math.min(events.count, EVENTS_KEPT - 1)];
  events.count = Math.min(events.count + 1, EVENTS_KEPT);
  event.type = type;
  event.t = state.t;
  event.atMs = state.t * 1000;
  event.x = state.x;
  event.y = state.y;
  event.z = state.z;
  event.speed = speedOf(state);
  event.impact = event.height = event.duration = event.quality = event.late = event.turned = event.nx = event.nz = 0;
  event.flag = event.pushed = event.goesOn = event.crouched = event.boosted = false;
  event.cause = "jump";
  event.index = -1;
  return event;
}
