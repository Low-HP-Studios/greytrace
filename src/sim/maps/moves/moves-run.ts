import { placeState, type MoveInput, type MoveState } from "../../movement/state";
import { inside, type Rect } from "../../movement/world";
import type { MovementMap } from "./movement-map";
import { RunPath } from "./run-path";

/**
 * The rules of a run on a movement map, without three or React: the clock from
 * leaving the start to the finish, checkpoints in their order, falls, back and
 * again. MovementSim asks it before and after every tick, so a run is the same at
 * any frame rate, and the time at a gate is worked out inside the tick.
 */

/** Times of other rules do not count: up when a run becomes shorter or longer by them, or by how fast he moves. */
export const MOVES_RULES = 1;

/** A fall costs this long, standing at the last checkpoint. The clock runs on. */
export const FALL_WAIT_S = 0.3;

export type MovesPhase = "ready" | "running" | "finished";

/**
 * started: he left the start. passed: a checkpoint, with its time. finished: the last one.
 * back: he stands at the last checkpoint again, after a fall or because he asked for it.
 * restarted: he stands at the start, and nothing has happened yet.
 */
export type MovesEventType = "started" | "passed" | "finished" | "back" | "restarted";
export type MovesEvent = {
  type: MovesEventType;
  /** The checkpoint he passed or stands at, 0 is the start. */
  gate: number;
  /** On the clock of the run (seconds). */
  timeS: number;
  /** back: he fell. False: he asked for it. */
  fell: boolean;
};

const isOnFoot = ({ mode }: MoveState) => mode !== "air" && mode !== "wall";

/** How far along the way from (x0, z0) to (x1, z1) it crosses the edge of the rectangle: 0 to 1. One of the two ends lies inside. */
function crossing(rect: Rect, x0: number, z0: number, x1: number, z1: number): number {
  const entering = !inside(rect, x0, z0);
  const inX = entering ? x1 : x0;
  const inZ = entering ? z1 : z0;
  const dx = (entering ? x0 : x1) - inX;
  const dz = (entering ? z0 : z1) - inZ;
  // From the end that lies inside out to the nearest side on the way.
  const sideX = dx > 0 ? (rect.maxX - inX) / dx : dx < 0 ? (rect.minX - inX) / dx : Infinity;
  const sideZ = dz > 0 ? (rect.maxZ - inZ) / dz : dz < 0 ? (rect.minZ - inZ) / dz : Infinity;
  const out = Math.min(1, sideX, sideZ);
  return entering ? 1 - out : out;
}

export class MovesRun {
  phase: MovesPhase = "ready";
  /** The last checkpoint he passed, 0 is the start. */
  gate = 0;
  falls = 0;
  /** The time at every checkpoint after the start, the last one is that of the run. */
  splitsS: number[] = [];
  /** What happened since somebody last took them (`events.length = 0`). */
  readonly events: MovesEvent[] = [];
  /** His way since the start, for the ghost of this run. */
  readonly path = new RunPath();
  private startedAt = 0;
  private endedAt = 0;
  private waitsUntil = -Infinity;
  private asked: "back" | "restart" | null = null;
  /** Where he was a tick ago. */
  private x = 0;
  private y = 0;
  private z = 0;
  private vy = 0;
  private stood = true;
  private yaw = 0;

  constructor(readonly map: MovementMap) {}

  /** On the clock of the movement (seconds), for the picture also between two ticks. */
  timeAt(nowS: number): number {
    if (this.phase === "ready") return 0;
    return Math.max(0, (this.phase === "finished" ? this.endedAt : nowS) - this.startedAt);
  }

  /** He fell or asked, and stands for a moment. */
  isWaiting(state: MoveState): boolean {
    return state.t < this.waitsUntil;
  }

  /** Back to the last checkpoint, as after a fall. Done in the next tick. After the finish it is a new run. */
  askBack() {
    this.asked ??= "back";
  }

  /** From the start, at once and with the clock at 0. */
  askRestart() {
    this.asked = "restart";
  }

  /** A new start that somebody else gives him: he already stands there. */
  reset() {
    this.phase = "ready";
    this.gate = this.falls = 0;
    this.splitsS = [];
    this.path.clear();
    this.waitsUntil = -Infinity;
    this.asked = null;
  }

  /**
   * Before a tick: everybody is as fast as the movement is made, whatever he has set. Whoever waits
   * has no keys; what he holds counts again when the wait is over.
   */
  beforeTick(state: MoveState, input: MoveInput) {
    input.walkScale = input.jogScale = input.sprintScale = input.crouchScale = 1;
    if (this.isWaiting(state)) {
      input.moveX = input.moveY = 0;
      input.sprint = input.crouch = input.toggleKey = false;
      input.jumpPresses = input.crouchPresses = input.togglePresses = input.movePresses = 0;
      input.flicks = input.wheelNotches = 0;
    }
    this.yaw = input.yaw;
    this.remember(state);
  }

  /** After a tick. If he was put somewhere else it says where he looks there (radians), else null. */
  afterTick(state: MoveState, dt: number): number | null {
    const wasRunning = this.phase === "running";
    const placed = this.step(state, dt);
    this.asked = null;
    const yaw = placed ? (this.map.gates[this.gate].back.yaw * Math.PI) / 180 : null;
    // The way begins as he leaves the start: what he did there, or how he came back to it, is no part of it.
    if (this.phase === "running" || (wasRunning && this.phase === "finished")) {
      if (placed) this.path.place();
      this.path.record(state, yaw ?? this.yaw);
    }
    return yaw;
  }

  private step(state: MoveState, dt: number): boolean {
    if (this.asked === "restart" || (this.asked && this.phase === "finished")) {
      this.reset();
      const { back } = this.map.gates[0];
      placeState(state, back.x, back.y, back.z);
      this.say("restarted", 0, 0);
      return true;
    }
    const { gates } = this.map;
    if (this.asked) {
      this.putBack(state, false);
      return true;
    }
    if (this.phase === "ready" && !inside(gates[0], state.x, state.z)) {
      const share = crossing(gates[0], this.x, this.z, state.x, state.z);
      this.phase = "running";
      this.startedAt = state.t - dt * (1 - share);
      this.say("started", 0, 0);
    }
    if (this.phase === "running") this.passGates(state, dt);
    if (state.y >= gates[this.gate].fallY) return false;
    this.putBack(state, true);
    return true;
  }

  private passGates(state: MoveState, dt: number) {
    const { gates } = this.map;
    const next = gates[this.gate + 1];
    if (!isOnFoot(state) || state.y < next.minY || !inside(next, state.x, state.z)) return;
    let share = 0;
    if (!inside(next, this.x, this.z)) share = crossing(next, this.x, this.z, state.x, state.z);
    if (this.y < next.minY) share = Math.max(share, (next.minY - this.y) / (state.y - this.y));
    // Down out of the air: when his feet touched the ground.
    if (!this.stood && this.y > state.y) share = Math.max(share, Math.min(1, (this.y - state.y) / Math.max(1e-6, -this.vy * dt)));
    const timeS = state.t - dt * (1 - share) - this.startedAt;
    this.gate += 1;
    this.splitsS.push(timeS);
    const isLast = this.gate === gates.length - 1;
    if (isLast) {
      this.phase = "finished";
      this.endedAt = this.startedAt + timeS;
    }
    this.say(isLast ? "finished" : "passed", this.gate, timeS);
  }

  private putBack(state: MoveState, fell: boolean) {
    const { back } = this.map.gates[this.gate];
    if (fell && this.phase === "running") this.falls += 1;
    placeState(state, back.x, back.y, back.z);
    this.waitsUntil = state.t + FALL_WAIT_S;
    this.say("back", this.gate, this.timeAt(state.t), fell);
  }

  private say(type: MovesEventType, gate: number, timeS: number, fell = false) {
    this.events.push({ type, gate, timeS, fell });
  }

  private remember(state: MoveState) {
    this.x = state.x;
    this.y = state.y;
    this.z = state.z;
    this.vy = state.vy;
    this.stood = isOnFoot(state);
  }
}
