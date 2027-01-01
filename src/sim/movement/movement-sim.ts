import { TICK_HZ, TICK_MS } from "../tick";
import {
  createInput, createState, heightOf, NEVER, placeState, pushReady, speedOf, type EventList, type MoveInput, type MoveMode,
  type MoveState,
} from "./state";
import type { BoostAhead } from "./boost-ahead";
import { isLedgeOpen } from "./over";
import { stepMovement } from "./step";
import { dropStepIn, endStepIn, goStepIn, openStepIn } from "./step-in";
import { MOVE } from "./tuning";
import { canStand, faceAhead, groundAt, length, lerp, type MoveWorld } from "./world";

const TICK_S = 1 / TICK_HZ;
/** Closer to the end of a tick than this is the end: float error (ms). */
const SNAP_MS = 1e-6;
/** A slow frame runs at most this many ticks (50 ms); older time is dropped. */
export const MAX_TICKS = 6;
const QUEUE = 64;
/** The wall is announced this long before the touch, for the view (seconds). */
const WALL_AHEAD_S = 0.15;
/** Scripted runs are played as tuned, whatever the player has set. */
const AS_TUNED = createInput();

/** `crouchToggle` switches between low and up on every press, `crouch` holds him low. */
export type MoveButton = "forward" | "back" | "left" | "right" | "sprint" | "crouch" | "crouchToggle" | "jump";

/** What holds for a whole frame. Set it before `advance`; it stays until it is changed. */
export type MoveSettings = Pick<MoveInput,
  "walk" | "peek" | "aim" | "fire" | "aimShare" | "freeHands" | "crouchToggle" |
  "walkScale" | "jogScale" | "sprintScale" | "crouchScale">;

/** The rules of a map that count in ticks, like the run on a movement map (src/sim/maps/moves/): so they are the same at any frame rate. */
export type TickRules = {
  /** May change the keys of the tick that comes. */
  beforeTick: (state: MoveState, input: MoveInput) => void;
  /** Where he looks (radians) if it put him somewhere else, or null. */
  afterTick: (state: MoveState, tickS: number) => number | null;
};

/** How far an edge goes on from a place on it, seen by who comes at it, and how deep the block is (metres). */
export type EdgeRoom = { left: number; right: number; depth: number };

/** Where the player is for this picture, and everything others need to know. Read only, used again. */
export type MovementView = {
  /** Between the last two ticks. The feet. */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Over the ground. */
  speed: number;
  /** The way of the DRAWN body over the ground by the time of the frame: for the feet of HumanMotion. */
  drawnVx: number;
  drawnVz: number;
  /** Where the last tick looked. The same as the camera, but for a scripted run. */
  yaw: number;

  mode: MoveMode;
  stance: "stand" | "walk" | "crouch" | "slide";
  tier: "walk" | "jog" | "run";
  grounded: boolean;
  crouched: boolean;
  /** Crouched only because there is no room to stand. */
  heldLow: boolean;
  bodyHeight: number;
  /** 0 to 1: field of view, carry of the gun. */
  runUp: number;
  sprinting: boolean;
  /** Since the feet left the ground, 0 on it (seconds). */
  airS: number;

  slide: { active: boolean; pushed: boolean; ageS: number; speed: number; yaw: number };
  /** The wait for the next push, on the game clock. `durationMs` grows when a slide comes too early. */
  slideReady: { ready: boolean; startedAtMs: number; durationMs: number; remainingMs: number };
  wall: {
    /** On the wall: the beat, or climbing. */
    touching: boolean;
    climbing: boolean;
    /** Out of the face, and the place on it (y: the top of the wall). */
    nx: number;
    nz: number;
    x: number;
    y: number;
    z: number;
    /** Since the touch (seconds). */
    ageS: number;
    /** Time to a touch that is coming, or -1 (seconds, at most 0.15). */
    comingS: number;
    /** Its top is open for a climb. */
    canClimb: boolean;
    edge: EdgeRoom;
  };
  /** The last kick: since when (seconds, large if never), the place on the face and the way out of it. */
  kick: { ageS: number; x: number; z: number; nx: number; nz: number };
  /** Since the last throw off a ledge (seconds, large if never). */
  thrownS: number;
  /** That throw was perfect, not only good. */
  thrownPerfect: boolean;
  over: {
    active: boolean;
    /** 0 to 1 while the feet rise, 1 on the way on. */
    rise: number;
    riseS: number;
    /** From the place it began to the top. */
    height: number;
    onto: boolean;
    yaw: number;
    /** The left hand's place on the edge, and out of the face. */
    handX: number;
    handY: number;
    handZ: number;
    nx: number;
    nz: number;
    edge: EdgeRoom;
    /** The ground under the player now (metres in the world): where he comes down if he goes across. */
    floorY: number;
  };
  /** The left hand is on a wall or an edge. The right one always keeps the gun. */
  leftHandBusy: boolean;
};

const createView = (): MovementView => ({
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, drawnVx: 0, drawnVz: 0, yaw: 0,
  mode: "ground", stance: "stand", tier: "jog", grounded: true, crouched: false, heldLow: false,
  bodyHeight: MOVE.stand, runUp: 0, sprinting: false, airS: 0,
  slide: { active: false, pushed: false, ageS: 0, speed: 0, yaw: 0 },
  slideReady: { ready: true, startedAtMs: 0, durationMs: 0, remainingMs: 0 },
  wall: {
    touching: false, climbing: false, nx: 0, nz: 0, x: 0, y: 0, z: 0, ageS: 0, comingS: -1, canClimb: false,
    edge: { left: 0, right: 0, depth: 0 },
  },
  kick: { ageS: 1e9, x: 0, z: 0, nx: 0, nz: 0 },
  thrownS: 1e9, thrownPerfect: false,
  over: {
    active: false, rise: 0, riseS: 0, height: 0, onto: false, yaw: 0, handX: 0, handY: 0, handZ: 0, nx: 0, nz: 0,
    edge: { left: 0, right: 0, depth: 0 }, floorY: 0,
  },
  leftHandBusy: false,
});

/** The edge of a box's face with the normal (nx, nz) on both sides of (x, z). */
function readEdge(world: MoveWorld, box: number, nx: number, nz: number, x: number, z: number, out: EdgeRoom) {
  const { minX, maxX, minZ, maxZ } = world.boxes[box];
  if (Math.abs(nx) > Math.abs(nz)) {
    // Out of a face toward +X he looks along -X: his left is +Z.
    out.left = nx > 0 ? maxZ - z : z - minZ;
    out.right = maxZ - minZ - out.left;
    out.depth = maxX - minX;
  } else {
    // Out of a face toward +Z he looks along -Z: his left is -X.
    out.left = nz > 0 ? x - minX : maxX - x;
    out.right = maxX - minX - out.left;
    out.depth = maxZ - minZ;
  }
}

/** The parts of the state that are blended for the picture. */
type Drawn = { x: number; y: number; z: number; vx: number; vy: number; vz: number };
const createDrawn = (): Drawn => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });

function copyDrawn(to: Drawn, from: Drawn) {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
  to.vx = from.vx;
  to.vy = from.vy;
  to.vz = from.vz;
}

/** `tap`: down and up at once, whatever holds the button. */
type Press = { button: MoveButton; down: boolean; atMs: number; fresh: boolean; tap: boolean };

/**
 * Runs the movement in ticks of 1/120 s behind frames of any length: keys come
 * in with the time they happened, `advance` runs the ticks that are due, and
 * `view` is the place between the last two. All times are game time (ms).
 */
export class MovementSim {
  readonly view = createView();
  readonly state: MoveState = createState();
  readonly settings: MoveSettings = {
    walk: false, peek: false, aim: false, fire: false, aimShare: 0.6, freeHands: false, crouchToggle: false,
    walkScale: 1, jogScale: 1, sprintScale: 1, crouchScale: 1,
  };
  /**
   * A scripted run (the lab): fills the keys of each tick itself, false ends
   * it. The player's own keys and settings count for nothing meanwhile.
   */
  autopilot: ((state: MoveState, input: MoveInput) => boolean) | null = null;

  rules: TickRules | null = null;
  /** In the last `advance` the rules put him somewhere else: this is where he looks there. Else null. */
  placedYaw: number | null = null;

  private readonly input = createInput();
  private readonly before = createDrawn();
  private readonly held: Record<MoveButton, boolean> = {
    forward: false, back: false, left: false, right: false, sprint: false, crouch: false, crouchToggle: false, jump: false,
  };
  /** A stick beside the keys: right and forward, length 1. `fresh` waits for the next tick. */
  private readonly stickWay = { x: 0, y: 0, push: 0, fresh: false };
  /** Waiting presses by time; the objects are used again. */
  private readonly queue: Press[] = Array.from({ length: QUEUE }, () => ({ button: "jump", down: false, atMs: 0, fresh: true, tap: false }));
  private queued = 0;
  /** Game time of the state's time 0. */
  private originMs = NaN;
  private lastMs = NaN;
  private lastYaw = 0;
  /** The view was put somewhere: no speed from the way there. */
  private placed = true;
  /** When the last kick was (seconds on the clock of the state). */
  private kickedAt = NEVER;

  constructor(public world: MoveWorld) {}

  /** What happened in the ticks of the last `advance`. */
  get events(): EventList {
    return this.state.events;
  }

  /** The time of the last frame on the clock of the state (seconds). */
  get nowS(): number {
    return Number.isNaN(this.originMs) ? this.state.t : (this.lastMs - this.originMs) / 1000;
  }

  /**
   * A key went down or up at this game time. A time that makes no sense (not a
   * number, or later than `nowMs`) means now. Repeats of a held key are ignored.
   * `fresh`: just pressed, not one that is found to be down (after a pause): only a fresh key turns a jump.
   */
  button(button: MoveButton, down: boolean, atMs: number, nowMs: number, fresh = true) {
    let last = this.held[button];
    for (let i = 0; i < this.queued; i += 1) if (this.queue[i].button === button && !this.queue[i].tap) last = this.queue[i].down;
    if (last === down) return;
    this.wait(button, down, atMs, nowMs, fresh, false);
  }

  /**
   * One notch of the wheel, or a second key while the first is held: a press of its own that is over at once.
   * What is held stays held. A direction is asked for a moment (`MOVE.wheelHoldS`) and may turn a jump.
   */
  tap(button: MoveButton, atMs: number, nowMs: number) {
    this.wait(button, true, atMs, nowMs, true, true);
  }

  private wait(button: MoveButton, down: boolean, atMs: number, nowMs: number, fresh: boolean, tap: boolean) {
    if (this.queued === QUEUE) this.take();
    const time = atMs <= nowMs ? atMs : nowMs;
    let at = this.queued;
    const press = this.queue[at];
    // In order of time; the ups and downs of one key keep the order they came in.
    while (at > 0 && this.queue[at - 1].atMs > time && this.queue[at - 1].button !== button) {
      this.queue[at] = this.queue[at - 1];
      at -= 1;
    }
    this.queue[at] = press;
    press.button = button;
    press.down = down;
    press.fresh = fresh;
    press.tap = tap;
    press.atMs = at > 0 ? Math.max(time, this.queue[at - 1].atMs) : time;
    this.queued += 1;
  }

  /**
   * Where a stick stands, once per frame: right and forward with length 1, and
   * the push from 0 to 1. Any direction key held counts instead of it. `fresh`:
   * it is a new direction, and a flick of the stick swings a jump (`MOVE.flickSwing`).
   */
  stick(x: number, y: number, push: number, fresh: boolean) {
    const { stickWay } = this;
    stickWay.x = x;
    stickWay.y = y;
    stickWay.push = push;
    // A frame without a tick must not swallow it.
    stickWay.fresh = push > 0 && (fresh || stickWay.fresh);
  }

  /** How much of the jog is asked for now: 1 with keys, at rest too. */
  get pushed(): number {
    return this.usesStick ? this.stickWay.push : 1;
  }

  private get usesStick(): boolean {
    const { held } = this;
    return this.stickWay.push > 0 && !held.forward && !held.back && !held.left && !held.right;
  }

  /** A jump now throws him off the ledge he is going over. */
  get throwOpen(): boolean {
    return isLedgeOpen(this.state);
  }

  /** A time on the clock of the state as game time (ms). */
  timeOf(seconds: number): number {
    return this.originMs + seconds * 1000;
  }

  /**
   * When he comes onto the top he is on his way to and jump throws him on (game time, ms), with the keys as
   * they are; NaN if he does not within `seconds`. `jumps`: if he jumped now, from the ground.
   */
  boostAhead(ahead: BoostAhead, seconds: number, jumps = false): number {
    ahead.look(this.world, this.state, this.input, seconds, jumps);
    return ahead.upAt === NEVER ? NaN : this.timeOf(ahead.upAt);
  }

  isHeld(button: MoveButton): boolean {
    return this.held[button];
  }

  /** He strikes at somebody: from now on he may go this far toward him (metres). */
  openStep(metres: number) {
    openStepIn(this.state, metres);
  }

  /** Which way (length 1), how far from here, and in which time (ms). Asked for anew in every frame, before the ticks. */
  stepToward(dx: number, dz: number, metres: number, withinMs: number) {
    goStepIn(this.state, dx, dz, metres, withinMs / 1000);
  }

  /** How much of it is left (metres). */
  get stepLeft(): number {
    return this.state.stepIn.left;
  }

  endStep() {
    endStepIn(this.state);
  }

  /** Focus or the mouse was lost, or play stopped: every key is up, nothing waits. A crouch that was switched on stays. */
  releaseButtons() {
    this.queued = 0;
    dropStepIn(this.state);
    for (const button in this.held) this.held[button as MoveButton] = false;
    this.stick(0, 0, 0, false);
    this.state.jumpAt = this.state.slideWantAt = this.state.wheelUntil = NEVER;
  }

  /** After a time in which he stood although the clock ran (the gun rack): it never was. */
  restartClock(nowMs: number) {
    this.originMs += nowMs - this.lastMs;
    this.lastMs = nowMs;
    this.queued = 0;
    this.state.jumpAt = this.state.slideWantAt = this.state.wheelUntil = NEVER;
  }

  /** Spawn or teleport: stands still there with everything fresh. `keepKeys`: held keys and crouch stay. */
  reset(x: number, y: number, z: number, yaw: number, keepKeys = false) {
    if (!keepKeys) this.releaseButtons();
    this.kickedAt = NEVER;
    placeState(this.state, x, y, z, keepKeys);
    this.state.events.count = 0;
    this.jumpView(yaw);
    this.fillView(this.lastMs, 0);
    this.placed = true;
  }

  /** Moves the player with all his speed, as if the map were longer (the lab's endless lane). */
  shift(dx: number, dz: number) {
    this.state.x += dx;
    this.state.z += dz;
    this.before.x += dx;
    this.before.z += dz;
    this.view.x += dx;
    this.view.z += dz;
  }

  /** Runs the ticks that are due at `nowMs` and brings `view` up to date. Once per frame. */
  advance(nowMs: number, yaw: number): MovementView {
    const { state } = this;
    state.events.count = 0;
    this.placedYaw = null;
    if (Number.isNaN(this.originMs)) {
      this.originMs = nowMs - state.t * 1000;
      this.lastMs = nowMs;
      this.jumpView(yaw);
    }
    const frameMs = nowMs - this.lastMs;
    let due = Math.floor((nowMs - this.originMs + SNAP_MS) / TICK_MS) - state.tick;
    if (due > MAX_TICKS) {
      this.originMs += (due - MAX_TICKS) * TICK_MS;
      due = MAX_TICKS;
    }
    for (; due > 0; due -= 1) {
      copyDrawn(this.before, state);
      const endMs = this.originMs + (state.tick + 1) * TICK_MS;
      this.readInput(endMs);
      this.input.yaw = frameMs > 0
        ? lerp(this.lastYaw, yaw, Math.max(0, Math.min(1, (endMs - this.lastMs) / frameMs)))
        : yaw;
      if (this.placedYaw !== null) this.input.yaw = this.placedYaw;
      if (this.autopilot) {
        const { yaw: looks } = this.input;
        Object.assign(this.input, AS_TUNED);
        if (!this.autopilot(state, this.input)) {
          this.autopilot = null;
          this.input.yaw = looks;
        }
      }
      this.rules?.beforeTick(state, this.input);
      stepMovement(this.world, state, this.input, TICK_S);
      const placedYaw = this.rules?.afterTick(state, TICK_S) ?? null;
      if (placedYaw !== null) {
        this.placedYaw = placedYaw;
        // No picture on the way there.
        copyDrawn(this.before, state);
        this.placed = true;
      }
    }
    const { events } = state;
    for (let i = 0; i < events.count; i += 1) events.items[i].atMs = this.originMs + events.items[i].t * 1000;
    this.lastMs = nowMs;
    this.lastYaw = this.placedYaw ?? yaw;
    this.fillView(nowMs, frameMs);
    return this.view;
  }

  /** The first waiting press is used up; what it says about its key counts from now on. */
  private take(): Press {
    const press = this.queue[0];
    this.queued -= 1;
    for (let i = 0; i < this.queued; i += 1) this.queue[i] = this.queue[i + 1];
    this.queue[this.queued] = press;
    if (!press.tap) this.held[press.button] = press.down;
    return press;
  }

  private readInput(endMs: number) {
    const { input, settings, held } = this;
    input.jumpPresses = input.crouchPresses = input.togglePresses = input.movePresses = input.flicks = 0;
    input.wheelNotches = input.wheelX = input.wheelY = 0;
    while (this.queued > 0 && this.queue[0].atMs <= endMs + SNAP_MS) {
      const { button, down, atMs, fresh, tap } = this.take();
      if (!down || endMs - atMs > MOVE.pressTooOldS * 1000) continue;
      if (button === "jump") {
        input.jumpPresses += 1;
        input.jumpAt = (atMs - this.originMs) / 1000;
      } else if (button === "crouch" || button === "crouchToggle") {
        if (button === "crouch") input.crouchPresses += 1;
        else input.togglePresses += 1;
        input.crouchAt = (atMs - this.originMs) / 1000;
      } else if (tap) {
        if (button === "sprint") continue;
        input.wheelNotches += 1;
        input.wheelX = button === "right" ? 1 : button === "left" ? -1 : 0;
        input.wheelY = button === "forward" ? 1 : button === "back" ? -1 : 0;
      } else if (fresh && button !== "sprint") {
        input.movePresses += 1;
      }
    }
    input.moveX = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    input.moveY = (held.forward ? 1 : 0) - (held.back ? 1 : 0);
    input.push = 1;
    const { stickWay } = this;
    if (this.usesStick) {
      input.moveX = stickWay.x;
      input.moveY = stickWay.y;
      input.push = stickWay.push;
      if (stickWay.fresh) input.flicks = 1;
    }
    stickWay.fresh = false;
    input.sprint = held.sprint;
    input.crouch = held.crouch;
    input.toggleKey = held.crouchToggle;
    input.walk = settings.walk;
    input.peek = settings.peek;
    input.aim = settings.aim;
    input.fire = settings.fire;
    input.aimShare = settings.aimShare;
    input.freeHands = settings.freeHands;
    input.crouchToggle = settings.crouchToggle;
    input.walkScale = settings.walkScale;
    input.jogScale = settings.jogScale;
    input.sprintScale = settings.sprintScale;
    input.crouchScale = settings.crouchScale;
  }

  private jumpView(yaw: number) {
    const { state, view } = this;
    copyDrawn(this.before, state);
    this.lastYaw = this.input.yaw = yaw;
    view.x = state.x;
    view.z = state.z;
    this.placed = true;
  }

  private fillView(nowMs: number, frameMs: number) {
    const { view, state, before, world } = this;
    // Before the first frame there is no clock, and nothing to blend.
    const share = Number.isNaN(this.originMs)
      ? 1
      : Math.max(0, Math.min(1, (nowMs - this.originMs) / TICK_MS - state.tick));
    const x = lerp(before.x, state.x, share);
    const z = lerp(before.z, state.z, share);
    if (this.placed) {
      view.drawnVx = state.vx;
      view.drawnVz = state.vz;
      this.placed = false;
    } else if (frameMs > 0) {
      view.drawnVx = ((x - view.x) * 1000) / frameMs;
      view.drawnVz = ((z - view.z) * 1000) / frameMs;
    }
    view.x = x;
    view.y = lerp(before.y, state.y, share);
    view.z = z;
    view.vx = lerp(before.vx, state.vx, share);
    view.vy = lerp(before.vy, state.vy, share);
    view.vz = lerp(before.vz, state.vz, share);
    view.speed = length(view.vx, view.vz);
    view.yaw = this.input.yaw;

    const { mode } = state;
    const sliding = mode === "slide";
    view.mode = mode;
    view.grounded = mode === "ground" || sliding;
    view.crouched = state.crouched;
    view.heldLow = state.crouched && !state.wantCrouch && !sliding && !canStand(world, state.x, state.z, state.y);
    view.bodyHeight = heightOf(state);
    view.stance = sliding ? "slide" : state.crouched ? "crouch" : state.walking ? "walk" : "stand";
    view.tier = sliding || state.sprinting ? "run" : state.walking ? "walk" : "jog";
    view.runUp = state.run;
    view.sprinting = state.sprinting;
    view.airS = view.grounded ? 0 : state.t - state.airSince;

    view.slide.active = sliding;
    view.slide.pushed = sliding && state.slide.pushed;
    view.slide.ageS = sliding ? state.t - state.slide.at : 0;
    view.slide.speed = sliding ? state.slide.v : 0;
    view.slide.yaw = Math.atan2(-state.slide.dx, -state.slide.dz);

    const { slideReady } = view;
    slideReady.ready = pushReady(state);
    slideReady.startedAtMs = slideReady.ready ? 0 : this.originMs + state.waitFrom * 1000;
    slideReady.durationMs = slideReady.ready ? 0 : (state.readyAt - state.waitFrom) * 1000;
    slideReady.remainingMs = slideReady.ready ? 0 : Math.max(0, this.originMs + state.readyAt * 1000 - nowMs);

    this.fillWall();
    this.fillKick();
    view.thrownS = Math.min(1e9, state.t - state.thrownAt);
    view.thrownPerfect = state.thrownPerfect;
    const { over } = state;
    view.over.active = mode === "over";
    view.over.rise = view.over.active ? Math.min(1, (state.t - over.at) / over.riseS) : 0;
    view.over.riseS = over.riseS;
    view.over.height = over.top - over.y0;
    view.over.onto = over.onto;
    view.over.yaw = Math.atan2(-over.dx, -over.dz);
    view.over.handX = over.handX;
    view.over.handY = over.handY;
    view.over.handZ = over.handZ;
    view.over.nx = over.nx;
    view.over.nz = over.nz;
    if (view.over.active) readEdge(world, over.box, over.nx, over.nz, over.handX, over.handZ, view.over.edge);
    // A thin top is no ground: this is what lies under it.
    const floorY = groundAt(world, x, z, view.y, 0.05);
    view.over.floorY = floorY > -Infinity ? floorY : world.lowest;
    view.leftHandBusy = view.over.active || view.wall.touching;
  }

  private fillWall() {
    const { state, world } = this;
    const { wall } = this.view;
    wall.touching = state.mode === "wall";
    wall.climbing = wall.touching && state.wall.climbing;
    wall.ageS = wall.touching ? state.t - state.wall.at : 0;
    wall.comingS = -1;
    if (wall.touching) {
      wall.nx = state.wall.nx;
      wall.nz = state.wall.nz;
      // Beside him, not on from the first touch by his speed: a second wall across the way takes that at once.
      const gap = (state.x - state.wall.x) * wall.nx + (state.z - state.wall.z) * wall.nz;
      wall.x = state.x - wall.nx * gap;
      wall.z = state.z - wall.nz * gap;
      wall.y = world.boxes[state.wall.box].maxY;
      wall.canClimb = !world.boxes[state.wall.box].noClimb;
      readEdge(world, state.wall.box, wall.nx, wall.nz, wall.x, wall.z, wall.edge);
      return;
    }
    const speed = speedOf(state);
    if (state.mode !== "air" || speed < MOVE.wallInto) return;
    const hit = faceAhead(
      world, state.x, state.y, state.z, state.vx / speed, state.vz / speed, speed * WALL_AHEAD_S, -MOVE.wallTop,
    );
    if (hit.box < 0 || speed * hit.cos < MOVE.wallInto) return;
    wall.comingS = Math.max(0, hit.gap / speed);
    wall.nx = hit.nx;
    wall.nz = hit.nz;
    // Straight at the face from where the body will be when it meets it, as in the touch itself.
    const wayX = state.vx / speed;
    const wayZ = state.vz / speed;
    const off = (hit.edge - hit.gap) * -(wayX * hit.nx + wayZ * hit.nz);
    wall.x = state.x + wayX * hit.gap - hit.nx * off;
    wall.z = state.z + wayZ * hit.gap - hit.nz * off;
    wall.y = world.boxes[hit.box].maxY;
    wall.canClimb = !world.boxes[hit.box].noClimb;
    readEdge(world, hit.box, hit.nx, hit.nz, wall.x, wall.z, wall.edge);
  }

  private fillKick() {
    const { state, view: { kick } } = this;
    const { items, count } = state.events;
    for (let i = 0; i < count; i += 1) {
      const event = items[i];
      if (event.type !== "kicked") continue;
      // The body touched the face, so that is as far off as the place of the touch was.
      const gap = (event.x - state.wall.x) * event.nx + (event.z - state.wall.z) * event.nz;
      this.kickedAt = event.t;
      kick.x = event.x - event.nx * gap;
      kick.z = event.z - event.nz * gap;
      kick.nx = event.nx;
      kick.nz = event.nz;
    }
    kick.ageS = state.t - this.kickedAt;
  }
}
