import { TICK_HZ } from "../tick";
import {
  createInput, createState, placeState, speedOf, type MoveEvent, type MoveEventType, type MoveInput, type MoveMode,
  type MoveState,
} from "./state";
import { stepMovement } from "./step";
import type { MoveWorld } from "./world";

/** Scripted runs through the core: the lab's stations, its sweeps and the tests are made of these. */

/** The keys of one tick, as a person would hold them. Yaw in degrees, 0 is -Z. */
export type LabKeys = {
  w?: boolean;
  a?: boolean;
  s?: boolean;
  d?: boolean;
  shift?: boolean;
  crouch?: boolean;
  jump?: boolean;
  walk?: boolean;
  aim?: boolean;
  fire?: boolean;
  peek?: boolean;
  /** A notch of the wheel in this tick, with W on the wheel. */
  wheel?: boolean;
  /** A flick of the stick to the direction of these keys. */
  flick?: boolean;
  /** The key that switches the crouch. */
  toggle?: boolean;
  yaw?: number;
  /** Puts the player this far back on an endless lane, with all his speed. */
  shiftZ?: number;
};
/** Notes a drive keeps for itself during one run (times, counts). */
export type LabMemory = Record<string, number | undefined>;
/** The keys for the tick that begins `t` seconds into the run; null ends it. */
export type LabDrive = (state: MoveState, t: number, memory: LabMemory) => LabKeys | null;

/** Yaw in degrees. */
export type LabStart = { x: number; y: number; z: number; yaw: number; vz?: number; run?: number };
export type LabTry = { start: LabStart; maxS: number; drive: LabDrive };

export type LabRow = {
  t: number; x: number; y: number; z: number; v: number; vy: number; mode: MoveMode; crouched: boolean;
};
export type LabRun = { rows: LabRow[]; events: MoveEvent[] };

export const LAB_AT_START = (x: number, z: number, y = 0, yaw = 0): LabStart => ({ x, y, z, yaw });

/** Turns the keys of a drive into the input of each tick. MovementSim takes `fill` as its autopilot. */
export class LabPilot {
  private readonly memory: LabMemory = {};
  private keys: LabKeys = {};
  private ticks = 0;

  constructor(private readonly drive: LabDrive, private readonly maxS: number, private readonly tickS = 1 / TICK_HZ) {}

  /** `shiftZ` is asked for through `move`, so that a blended view can move along. */
  readonly fill = (state: MoveState, input: MoveInput, move?: (dz: number) => void): boolean => {
    const t = this.ticks * this.tickS;
    const keys = t < this.maxS ? this.drive(state, t, this.memory) : null;
    if (!keys) return false;
    this.ticks += 1;
    if (keys.shiftZ) {
      if (move) move(keys.shiftZ);
      else state.z += keys.shiftZ;
    }
    const now = state.t + this.tickS;
    input.moveX = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
    input.moveY = (keys.w ? 1 : 0) - (keys.s ? 1 : 0);
    input.yaw = ((keys.yaw ?? 0) * Math.PI) / 180;
    input.sprint = keys.shift ?? false;
    input.crouch = keys.crouch ?? false;
    input.walk = keys.walk ?? false;
    input.aim = keys.aim ?? false;
    input.fire = keys.fire ?? false;
    input.peek = keys.peek ?? false;
    input.jumpPresses = keys.jump && !this.keys.jump ? 1 : 0;
    input.crouchPresses = keys.crouch && !this.keys.crouch ? 1 : 0;
    input.togglePresses = keys.toggle && !this.keys.toggle ? 1 : 0;
    input.toggleKey = keys.toggle ?? false;
    input.wheelNotches = input.wheelY = keys.wheel ? 1 : 0;
    input.wheelX = 0;
    input.flicks = keys.flick ? 1 : 0;
    input.jumpAt = input.crouchAt = now;
    input.movePresses = 0;
    for (const key of ["w", "a", "s", "d"] as const) if (keys[key] && !this.keys[key] && !keys.flick) input.movePresses += 1;
    this.keys = keys;
    return true;
  };
}

export type RunOptions = {
  hz?: number;
  /** Changes the input that holds for the whole run: other speeds, empty hands, crouch on toggle. */
  input?: Partial<MoveInput>;
};

export const rowOf = (state: MoveState): LabRow => ({
  t: state.t, x: state.x, y: state.y, z: state.z, v: speedOf(state), vy: state.vy, mode: state.mode,
  crouched: state.crouched,
});

/** One run from a stand (or with `vz` and `run`), every tick written down. */
export function play(world: MoveWorld, { start, maxS, drive }: LabTry, { hz = TICK_HZ, input: held }: RunOptions = {}): LabRun {
  const state = createState();
  const input = Object.assign(createInput(), held);
  placeState(state, start.x, start.y, start.z);
  state.vz = start.vz ?? 0;
  state.run = start.run ?? 0;
  const pilot = new LabPilot(drive, maxS, 1 / hz);
  const rows: LabRow[] = [];
  const events: MoveEvent[] = [];
  while (pilot.fill(state, input)) {
    state.events.count = 0;
    stepMovement(world, state, input, 1 / hz);
    rows.push(rowOf(state));
    for (let i = 0; i < state.events.count; i += 1) events.push({ ...state.events.items[i] });
  }
  return { rows, events };
}

// ---- reading a run ----

export const findEvent = (run: LabRun, type: MoveEventType, more: (event: MoveEvent) => boolean = () => true) =>
  run.events.find((event) => event.type === type && more(event));
export const highest = (rows: readonly LabRow[]) => rows.reduce((top, row) => Math.max(top, row.y), -Infinity);
/** The slowest speed on the way from one z down to another. */
export const slowest = ({ rows }: LabRun, fromZ: number, toZ: number) =>
  rows.reduce((least, row) => (row.z <= fromZ && row.z >= toZ ? Math.min(least, row.v) : least), Infinity);
export const last = <T>(list: readonly T[]): T => list[list.length - 1];
/** Mean speed from a time on. */
export function meanSpeed({ rows }: LabRun, fromT: number): number {
  let sum = 0;
  let count = 0;
  for (const row of rows) {
    if (row.t < fromT) continue;
    sum += row.v;
    count += 1;
  }
  return sum / count;
}
