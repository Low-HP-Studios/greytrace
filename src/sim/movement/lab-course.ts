import type { LabBlock } from "./lab-blocks";
import type { LabDrive, LabKeys } from "./lab-run";
import type { MoveRamp, Rect } from "./world";

/**
 * The lab's free course: every move of the lab in one run against the clock.
 * Out toward -Z over a wall, under a roof, up stairs and over a gap, down a
 * ramp to the side, off a wall and back toward +Z round corners and over a
 * climb, to a finish beside the start. Its blocks belong to LAB_BLOCKS.
 */

/** The way out and the way back, 5 m and 6 m wide. */
const OUT = { minX: -58.5, maxX: -53.5 };
const BACK = { minX: -75, maxX: -69 };
const START_Z = 73;
const DECK = 2;
const STAIRS_Z = 45;
const GAP = { fromZ: 33, toZ: 27 };
const TURN = { minZ: 21, maxZ: GAP.toZ };
const RAMP = { minX: -66.5, maxX: OUT.minX };
/** The side of the bounce wall that looks at the course. */
const WALL_X = -78;
const CLIMB = { minZ: 59, maxZ: 62, height: 2.5 };
const LAST_WALL_Z = 69;
const FIRST_WALL_Z = 64;

const cover = (rect: Rect, height: number, base = 0): LabBlock =>
  ({ ...rect, minY: base, maxY: base + height, look: "cover", noClimb: false });
/** Hides a standing player, and nobody gets onto it. */
const corner = (minX: number, maxX: number, z: number): LabBlock =>
  ({ minX, maxX, minZ: z, maxZ: z + 0.5, minY: 0, maxY: 2.3, look: "cover", noClimb: true });

export const COURSE_BLOCKS: readonly LabBlock[] = [
  cover({ ...OUT, minZ: FIRST_WALL_Z - 0.45, maxZ: FIRST_WALL_Z }, 0.8),
  // The low roof and its sides.
  cover({ ...OUT, minZ: 53, maxZ: 57 }, 0.3, 1.3),
  cover({ minX: OUT.minX - 0.3, maxX: OUT.minX, minZ: 53, maxZ: 57 }, 1.6),
  cover({ minX: OUT.maxX, maxX: OUT.maxX + 0.3, minZ: 53, maxZ: 57 }, 1.6),
  // Ten steps up to the deck, the gap, and the deck where it turns.
  ...Array.from({ length: 10 }, (_, i) =>
    cover({ ...OUT, minZ: GAP.fromZ, maxZ: STAIRS_Z - i * 0.4 }, ((i + 1) * DECK) / 10)),
  cover({ ...OUT, ...TURN }, DECK),
  { minX: WALL_X - 0.5, maxX: WALL_X, minZ: 28, maxZ: 44, minY: 0, maxY: 6, look: "wall", noClimb: false },
  corner(-76, -71.3, 47), corner(-72.7, -68, 52),
  cover({ ...BACK, minZ: CLIMB.minZ, maxZ: CLIMB.maxZ }, CLIMB.height),
  cover({ ...BACK, minZ: LAST_WALL_Z, maxZ: LAST_WALL_Z + 0.45 }, 1.1),
];

export const COURSE_RAMPS: readonly MoveRamp[] = [
  { ...RAMP, ...TURN, startY: 0, endY: DECK, axis: "x" },
];

export type CourseGate = Rect & {
  /** For "Missed: ...". */
  label: string;
  /** The feet must be at least this high. */
  minY: number;
};

const START: Rect = { ...OUT, minZ: START_Z, maxZ: START_Z + 4 };
const FINISH: Rect = { ...BACK, minZ: START_Z, maxZ: START_Z + 4 };
/** To be passed in this order. */
const GATES: readonly CourseGate[] = [
  { label: "the low roof", ...OUT, minZ: 53, maxZ: 57, minY: -1 },
  { label: "the gap", ...OUT, ...TURN, minY: DECK - 0.1 },
  { label: "the turn", minX: WALL_X, maxX: -66, minZ: 40, maxZ: 43, minY: -1 },
  { label: "the corners", minX: -76, maxX: -72.7, minZ: 50, maxZ: 54, minY: -1 },
  { label: "the climb", ...BACK, minZ: CLIMB.minZ, maxZ: CLIMB.maxZ, minY: CLIMB.height - 0.1 },
];

export const LAB_COURSE = {
  start: START,
  finish: FINISH,
  gates: GATES,
  /** Times to beat, in seconds: easy, good, and hard (the clean run below takes 12.8). */
  goalsS: [22, 17, 14],
  /** Leaving this ends the run. */
  bounds: { minX: -80, maxX: -51, minZ: 13, maxZ: 80 },
  gap: GAP,
  turn: TURN,
  ramp: RAMP,
  out: OUT,
  back: BACK,
  wallX: WALL_X,
} as const;

const isIn = (rect: Rect, x: number, z: number) =>
  x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;

/** What happened in a step; "gate", "missed": see `gate`. */
export type CourseNews = "ready" | "started" | "gate" | "finished" | "missed" | "left" | null;

/**
 * The clock of one player on the course, stepped with his place once per
 * frame. Start and finish are timed where he crosses the line, between two
 * frames, so the frame rate does not change a time.
 */
export class CourseClock {
  status: "idle" | "ready" | "running" | "finished" = "idle";
  startMs = 0;
  timeMs = 0;
  /** Gates passed; the next one is GATES[gate]. */
  gate = 0;
  private lastZ = NaN;
  private lastMs = 0;

  /** Forgets the run and where he was (play begins, a teleport). */
  reset() {
    this.status = "idle";
    this.gate = 0;
    this.lastZ = NaN;
  }

  /** Time that did not count (the gun rack). */
  skip(ms: number) {
    this.startMs += ms;
    this.lastMs += ms;
  }

  step(x: number, y: number, z: number, nowMs: number): CourseNews {
    const { lastZ, lastMs } = this;
    this.lastZ = z;
    this.lastMs = nowMs;
    /** When the line at START_Z was crossed. */
    const crossedMs = () => lastMs + ((lastZ - START_Z) / (lastZ - z)) * (nowMs - lastMs);

    if (isIn(START, x, z)) {
      if (this.status === "ready") return null;
      this.status = "ready";
      this.gate = 0;
      return "ready";
    }
    if (this.status === "ready") {
      if (z < START_Z && lastZ >= START_Z && x >= OUT.minX && x <= OUT.maxX) {
        this.status = "running";
        this.startMs = crossedMs();
        return "started";
      }
      this.status = "idle";
      return "left";
    }
    if (this.status === "finished" && !isIn(FINISH, x, z)) this.status = "idle";
    if (this.status !== "running") return null;
    if (!isIn(LAB_COURSE.bounds, x, z)) {
      this.status = "idle";
      return "left";
    }
    const next = GATES[this.gate];
    if (next && y >= next.minY && isIn(next, x, z)) {
      this.gate += 1;
      return "gate";
    }
    if (!isIn(FINISH, x, z)) return null;
    if (next) {
      this.status = "idle";
      return "missed";
    }
    this.status = "finished";
    this.timeMs = (lastZ < START_Z ? crossedMs() : nowMs) - this.startMs;
    return "finished";
  }
}

/** Looks from the player's place to a point (degrees). */
const toward = (state: { x: number; z: number }, x: number, z: number) =>
  (Math.atan2(state.x - x, state.z - z) * 180) / Math.PI;

/** A clean run as a practised player does it. */
export const runCourse: LabDrive = (state, t, memory) => {
  const keys: LabKeys = { w: true, shift: true, yaw: 0 };
  if (memory.back !== undefined) {
    if (state.z > START_Z + 1) return null;
    if (state.z < 46.6) keys.yaw = toward(state, -70.4, 47.6);
    else if (state.z < 51.6) keys.yaw = toward(state, -73.6, 52.4);
    else keys.yaw = state.z < CLIMB.minZ - 2 ? toward(state, -72, CLIMB.maxZ) : 180;
    keys.jump = (state.z > CLIMB.minZ - 1.9 && state.z < CLIMB.minZ - 1.4) ||
      (state.y < 0.1 && state.z > LAST_WALL_Z - 2.6 && state.z < LAST_WALL_Z - 1.6);
    return keys;
  }
  if (memory.turn === undefined) {
    if (state.y > DECK - 0.1 && state.z < TURN.maxZ && state.mode !== "air") memory.turn = t;
    const slides = (state.z < 59.5 && state.z > 52.4) || (state.z < GAP.fromZ + 2.7 && state.mode !== "air" && state.z > GAP.fromZ);
    keys.crouch = slides;
    keys.jump = (state.z < GAP.fromZ + 0.35 && state.z > GAP.fromZ - 1) ||
      (state.z < FIRST_WALL_Z + 2.4 && state.z > FIRST_WALL_Z + 1.4);
    return keys;
  }
  const toWall = state.x - WALL_X - 0.35;
  keys.yaw = state.x > RAMP.minX ? toward(state, RAMP.minX, 24) : toward(state, WALL_X, 36.5);
  if (toWall < 2.4) memory.air ??= t;
  // Down the ramp, and once more just before the wall.
  keys.crouch = memory.air === undefined && ((state.x < RAMP.maxX && state.x > RAMP.minX - 1) || toWall < 5.2);
  if (memory.air === undefined) return keys;
  keys.jump = t < memory.air + 0.05;
  if (state.mode === "wall") memory.touch ??= t;
  if (memory.touch === undefined) return keys;
  keys.jump = t > memory.touch + 0.02;
  if (t > memory.touch + 0.08) memory.back = t;
  return keys;
};
