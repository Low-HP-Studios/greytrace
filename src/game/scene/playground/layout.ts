import type { BlockingVolume, WalkableRamp, WalkableSurface } from "../../map-layout";
import type { TargetState } from "../../types";

/**
 * The playground: three practice areas laid out around the range spawn on the
 * one range map. Everything here is plain data: the collision (blocking
 * volumes and walkable ramps, the same format as the movement test area in
 * practice-maps.ts), the floor markings and signs drawn by PlaygroundStatic,
 * the course gates read by the course timer, and the spawn rectangles and
 * flight volumes of the bots and drones.
 *
 *            -Z (target lanes, existing range)
 *                         ^
 *   drone field   spawn (0, 6)    bot arena
 *   x -76..-34    test area z 12..30   x 34..77
 *                 movement course z 36..61
 *                         v
 *                        +Z
 */

// ── Yaw helpers ──────────────────────────────────────────────
// A yaw of 0 looks toward -Z; the look direction is (-sin yaw, -cos yaw).

export function yawFacing(dx: number, dz: number) {
  return Math.atan2(-dx, -dz);
}

export const YAW_POS_X = yawFacing(1, 0);
export const YAW_NEG_X = yawFacing(-1, 0);
export const YAW_NEG_Z = 0;

// ── Areas (teleport targets, menu mode list) ─────────────────

export type PlaygroundAreaId = "range" | "bots" | "drones" | "course";

export type PlaygroundArea = {
  id: PlaygroundAreaId;
  name: string;
  description: string;
  /** Key that teleports here in game (KeyboardEvent.code). */
  hotkey: string;
  /** Accent colour of the area's trims and signs. */
  accent: string;
  spawn: {
    position: [number, number, number];
    yaw: number;
    pitch: number;
  };
};

export const PLAYGROUND_ACCENTS = {
  range: "#f4f1ea",
  bots: "#ff3e6c",
  drones: "#ff7a1a",
  course: "#2ec4ff",
} as const;

/**
 * The playground's areas, in menu order. Each spawn is a feet position on
 * the range map (y 0 = floor) with a look yaw and pitch in radians. A mode
 * picker can list these and spawn the player at `spawn`; in game the
 * `hotkey` teleports to the area.
 */
export const PLAYGROUND_AREAS: readonly PlaygroundArea[] = [
  {
    id: "range",
    name: "Target range",
    description: "Static dummies in lanes from 15 to 70 m.",
    hotkey: "Digit3",
    accent: PLAYGROUND_ACCENTS.range,
    spawn: { position: [0, 0, 6], yaw: YAW_NEG_Z, pitch: -0.05 },
  },
  {
    id: "bots",
    name: "Bot arena",
    description: "Bots strafe, run, stop and crouch-peek. They never shoot back.",
    hotkey: "Digit4",
    accent: PLAYGROUND_ACCENTS.bots,
    spawn: { position: [38, 0, 34], yaw: YAW_POS_X, pitch: -0.04 },
  },
  {
    id: "drones",
    name: "Drone field",
    description: "Small drones fly figure-eights, wander, dive and dart across the sky.",
    hotkey: "Digit5",
    accent: PLAYGROUND_ACCENTS.drones,
    spawn: { position: [-40, 0, 38], yaw: YAW_NEG_X, pitch: 0.28 },
  },
  {
    id: "course",
    name: "Movement course",
    description: "Mantles, vaults, slide ramps, wall jumps and jump gaps against the clock.",
    hotkey: "Digit6",
    accent: PLAYGROUND_ACCENTS.course,
    spawn: { position: [-26, 0, 40], yaw: YAW_POS_X, pitch: -0.05 },
  },
];

export function getPlaygroundArea(id: PlaygroundAreaId): PlaygroundArea {
  return PLAYGROUND_AREAS.find((area) => area.id === id) ?? PLAYGROUND_AREAS[0];
}

// ── Data helpers ──────────────────────────────────────────────

export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

type BoxStyle = Pick<BlockingVolume, "material" | "color" | "trim">;

/** A blocking box from its footprint, height and base. */
function box(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  height: number,
  style: BoxStyle = {},
  baseY = 0,
): BlockingVolume {
  return {
    center: [(minX + maxX) / 2, baseY + height / 2, (minZ + maxZ) / 2],
    size: [maxX - minX, height, maxZ - minZ],
    material: style.material ?? "cover",
    color: style.color,
    trim: style.trim,
  };
}

export function rectContains(rect: Rect, x: number, z: number) {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}

// ── Floor markings and signs (drawn by PlaygroundStatic) ─────

export type FloorMarking = Rect & {
  color: string;
  /** Height of the surface it lies on. */
  y?: number;
  opacity?: number;
};

export type SignBoard = {
  position: [number, number, number];
  yaw: number;
  width: number;
  height: number;
  title: string;
  lines: readonly string[];
  accent: string;
};

// ── Movement course ───────────────────────────────────────────
//
// Three lanes side by side (z 36..61), run as a snake:
//   lane 1 (z 36..44)     +X : mantle 1.0 / 1.6, vault 0.8 x2, ledge 2.0,
//                              sprint-jump gap, slide-jump drop gap
//   lane 2 (z 44.5..52.5) -X : wall-jump shaft to a 3.0 m ledge, slide ramp
//                              down, mantle staircase (1.2 / +1.0 / +1.4)
//   lane 3 (z 53..61)     +X : vault rhythm x3, ramp up, sprint-jump gap,
//                              wall-kick corridor gap, finish
//
// Gap widths are edge to edge, tuned against MOVEMENT_TUNING and measured in
// game (?movedebug, flat ground, takeoff to touchdown): a sprint jump
// (8.6 m/s) covers ~5.0 m and peaks at 1.09 m; a slide-jump (11.6 m/s entry,
// light friction for the first 0.4 s of the slide) covers ~6.5-6.8 m when the
// jump comes anywhere in the first ~0.4 s, and still beats the sprint jump up
// to ~0.8 s into the slide. Over the 7.4 m gap with its 1.3 m drop a
// sprint jump falls ~1.2 m short; a slide-jump in the first 0.3 s lands with
// room to spare. A jump plus a wall kick peaks ~1.9 m above the takeoff. Falling short in the air still catches a ledge (air mantle) up
// to 0.9 m ahead and 1.6 m below its top, so each gap has a fail zone: feet
// below it inside the gap put the player back (last checkpoint during a run,
// otherwise the gap's own retry point), which cuts the catch short.

export type CourseGate = Rect & {
  id: string;
  label: string;
  /** Feet must be at least this high (platform-top gates). */
  minY: number;
  /** Where a fall puts the player back (feet position) and the look yaw. */
  respawn: [number, number, number];
  yaw: number;
};

export type CourseFailZone = Rect & {
  /** Feet below this height inside the rect count as a fall. */
  belowY: number;
  /** Where a fall outside a timed run puts the player (the takeoff platform). */
  retry: CourseGate;
};

export type CourseDefinition = {
  id: string;
  label: string;
  accent: string;
  /** Leaving this during a run cancels the run. */
  bounds: Rect;
  /** Standing here arms the timer; leaving it into the course starts the run. */
  start: CourseGate;
  /** In order; the finish needs all of them. */
  checkpoints: readonly CourseGate[];
  finish: CourseGate;
  failZones: readonly CourseFailZone[];
  volumes: readonly BlockingVolume[];
  ramps: readonly WalkableRamp[];
  markings: readonly FloorMarking[];
};

const C = PLAYGROUND_ACCENTS.course;
const COURSE_WALL: BoxStyle = { material: "wall", color: "#a2aab4" };
const COURSE_BLOCK: BoxStyle = { material: "cover", color: "#c6cbd2", trim: C };
const COURSE_VAULT: BoxStyle = { material: "cover", color: "#d9c79a", trim: C };
const COURSE_KICK_WALL: BoxStyle = { material: "wall", color: "#86a8c4", trim: C };
const WALL_H = 3.5;
const RAMP_COLOR = "#b7c7d6";

/** Lane z ranges. */
const L1 = { minZ: 36, maxZ: 44 };
const L2 = { minZ: 44.5, maxZ: 52.5 };
const L3 = { minZ: 53, maxZ: 61 };

/** Gap widths (edge to edge) and platform heights; see the notes above. */
export const COURSE_GAPS = {
  /** Lane 1, E -> F (same height): a sprint jump. */
  sprintJump1: 4.6,
  /** Lane 1, F (2.0 m) -> G (0.7 m) drop gap: needs a slide-jump. */
  slideJump: 7.4,
  slideJumpDrop: 1.3,
  /** Lane 3, O -> P (same height): a sprint jump. */
  sprintJump2: 5.0,
  /** Lane 3, P -> R (same height) between two walls: needs wall kicks. */
  wallJump: 9.5,
} as const;

const PLATFORM_H = 2.0;
const G_H = PLATFORM_H - COURSE_GAPS.slideJumpDrop;
/** Fail zones trigger this far below the landing platform top. */
const FAIL_DEPTH = 0.4;
// Lane 1 platforms (x ranges): E ledge, F, G.
const E = { minX: 4, maxX: 8 };
const F = { minX: E.maxX + COURSE_GAPS.sprintJump1, maxX: 17 };
const G = { minX: F.maxX + COURSE_GAPS.slideJump, maxX: 28 };
// Lane 2: wall-jump shaft and the 3.0 m ledge it leads to, then the slide ramp.
const SHAFT = { minX: 12, maxX: 19, minZ: 47, maxZ: 50 };
const LEDGE_I = { minX: 8, maxX: 12, height: 3.0 };
const SLIDE_RAMP = { minX: -6, maxX: LEDGE_I.minX };
const STAIRS = [
  { minX: -13, maxX: -10, height: 1.2 },
  { minX: -17, maxX: -13, height: 2.2 },
  { minX: -22, maxX: -17, height: 3.6 },
] as const;
// Lane 3: vaults, ramp up to O, gap to P, wall-kick gap to R.
const LANE3_VAULTS = [-22, -18, -14] as const;
// The ramp tops out 0.4 m before O and a flat strip bridges the rest, so the
// body is at O's height before it reaches the face (the grounded step-up onto
// a box is only 0.3 m).
const RAMP_UP = { minX: -10, maxX: -1.4, flatTo: -1 };
const O = { minX: RAMP_UP.flatTo, maxX: 3 };
const P = { minX: O.maxX + COURSE_GAPS.sprintJump2, maxX: 12.5 };
const R = { minX: P.maxX + COURSE_GAPS.wallJump, maxX: 28 };
/** Kick corridor over the P -> R gap: two walls 3.2 m apart. */
const KICK = { minX: P.maxX - 1, maxX: R.minX + 1, nearZ: L3.minZ + 0.6, farZ: L3.minZ + 3.8 };

function gate(
  id: string,
  label: string,
  rect: Rect,
  /** Height of the surface the gate lies on. */
  topY: number,
  yaw: number,
): CourseGate {
  return {
    id,
    label,
    ...rect,
    minY: topY > 0 ? topY - 0.3 : -1,
    respawn: [(rect.minX + rect.maxX) / 2, topY, (rect.minZ + rect.maxZ) / 2],
    yaw,
  };
}

const COURSE_VOLUMES: BlockingVolume[] = [
  // Outer walls (entry gap at the south-west corner, exit off the east end of lane 3).
  box(-24, 28.5, 35.5, 36, WALL_H, COURSE_WALL),
  box(-28.5, -28, 35.5, 61.5, WALL_H, COURSE_WALL),
  box(28, 28.5, 35.5, L2.maxZ, WALL_H, COURSE_WALL),
  box(-28.5, 28.5, 61, 61.5, WALL_H, COURSE_WALL),
  // Lane dividers (open at the turns).
  box(-28, 24, 44, 44.5, WALL_H, COURSE_WALL),
  box(-24, 28, 52.5, 53, WALL_H, COURSE_WALL),

  // Lane 1.
  box(-19, -16, L1.minZ, L1.maxZ, 1.0, COURSE_BLOCK),
  box(-12, -9, L1.minZ, L1.maxZ, 1.6, COURSE_BLOCK),
  box(-5.2, -4.8, L1.minZ, L1.maxZ, 0.8, COURSE_VAULT),
  box(-0.2, 0.2, L1.minZ, L1.maxZ, 0.8, COURSE_VAULT),
  box(E.minX, E.maxX, L1.minZ, L1.maxZ, PLATFORM_H, COURSE_BLOCK),
  box(F.minX, F.maxX, L1.minZ, L1.maxZ, PLATFORM_H, COURSE_BLOCK),
  box(G.minX, G.maxX, L1.minZ, L1.maxZ, G_H, COURSE_BLOCK),

  // Lane 2: shaft side fills (too tall to climb), the 3.0 m ledge, stairs.
  box(SHAFT.minX, SHAFT.maxX, L2.minZ, SHAFT.minZ, 5.0, COURSE_KICK_WALL),
  box(SHAFT.minX, SHAFT.maxX, SHAFT.maxZ, L2.maxZ, 5.0, COURSE_KICK_WALL),
  box(LEDGE_I.minX, LEDGE_I.maxX, L2.minZ, L2.maxZ, LEDGE_I.height, COURSE_BLOCK),
  ...STAIRS.map((step) => box(step.minX, step.maxX, L2.minZ, L2.maxZ, step.height, COURSE_BLOCK)),

  // Lane 3.
  ...LANE3_VAULTS.map((x) => box(x - 0.2, x + 0.2, L3.minZ, L3.maxZ, 0.8, COURSE_VAULT)),
  box(O.minX, O.maxX, L3.minZ, L3.maxZ, PLATFORM_H, COURSE_BLOCK),
  box(P.minX, P.maxX, L3.minZ, L3.maxZ, PLATFORM_H, COURSE_BLOCK),
  box(R.minX, R.maxX, L3.minZ, L3.maxZ, PLATFORM_H, COURSE_BLOCK),
  // The kick corridor over the wall gap.
  box(KICK.minX, KICK.maxX, L3.minZ, KICK.nearZ, 6.0, COURSE_KICK_WALL),
  box(KICK.minX, KICK.maxX, KICK.farZ, KICK.farZ + 0.6, 6.0, COURSE_KICK_WALL),
];

function rampX(minX: number, maxX: number, lane: { minZ: number; maxZ: number }, startY: number, endY: number): WalkableRamp {
  return { kind: "ramp", minX, maxX, ...lane, startY, endY, axis: "x", color: RAMP_COLOR };
}

const COURSE_RAMPS: WalkableRamp[] = [
  rampX(SLIDE_RAMP.minX, SLIDE_RAMP.maxX, L2, 0, LEDGE_I.height),
  rampX(RAMP_UP.minX, RAMP_UP.maxX, L3, 0, PLATFORM_H),
  rampX(RAMP_UP.maxX, RAMP_UP.flatTo, L3, PLATFORM_H, PLATFORM_H),
];

const COURSE_START = gate("start", "Start", { minX: -28, maxX: -23, ...L1 }, 0, YAW_POS_X);
const COURSE_CHECKPOINTS: CourseGate[] = [
  gate("cp1", "Ledge", { ...E, ...L1 }, PLATFORM_H, YAW_POS_X),
  gate("cp2", "Sprint jump", { minX: F.minX, maxX: F.minX + 1.5, ...L1 }, PLATFORM_H, YAW_POS_X),
  gate("cp3", "Slide jump", { ...G, ...L1 }, G_H, YAW_POS_X),
  gate("cp4", "Wall-jump shaft", { minX: LEDGE_I.minX, maxX: LEDGE_I.maxX, ...L2 }, LEDGE_I.height, YAW_NEG_X),
  gate("cp5", "Staircase", { minX: STAIRS[2].minX, maxX: STAIRS[2].maxX, ...L2 }, STAIRS[2].height, YAW_NEG_X),
  gate("cp6", "Wall gap", { minX: P.minX, maxX: P.minX + 1.5, ...L3 }, PLATFORM_H, YAW_POS_X),
];
// Respawn points on the takeoff platforms: at the back, for a run-up.
COURSE_CHECKPOINTS[0].respawn = [E.minX + 0.6, PLATFORM_H, (L1.minZ + L1.maxZ) / 2];
COURSE_CHECKPOINTS[1].respawn = [F.minX + 0.6, PLATFORM_H, (L1.minZ + L1.maxZ) / 2];
COURSE_CHECKPOINTS[5].respawn = [P.minX + 0.6, PLATFORM_H, KICK.nearZ + 1.6];
const COURSE_FINISH = gate("finish", "Finish", { minX: R.minX + 0.5, maxX: R.maxX, ...L3 }, PLATFORM_H, YAW_POS_X);
/** Retry point for the lane-3 sprint gap outside a run: the top of the ramp. */
const O_RETRY = gate("o", "Ramp top", { ...O, ...L3 }, PLATFORM_H, YAW_POS_X);
O_RETRY.respawn = [O.minX + 0.4, PLATFORM_H, (L3.minZ + L3.maxZ) / 2];

const COURSE_FAIL_ZONES: CourseFailZone[] = [
  { minX: E.maxX, maxX: F.minX, ...L1, belowY: PLATFORM_H - FAIL_DEPTH, retry: COURSE_CHECKPOINTS[0] },
  { minX: F.maxX, maxX: G.minX, ...L1, belowY: G_H - FAIL_DEPTH, retry: COURSE_CHECKPOINTS[1] },
  { minX: O.maxX, maxX: P.minX, ...L3, belowY: PLATFORM_H - FAIL_DEPTH, retry: O_RETRY },
  { minX: P.maxX, maxX: R.minX, ...L3, belowY: PLATFORM_H - FAIL_DEPTH, retry: COURSE_CHECKPOINTS[5] },
];

const COURSE_MARKINGS: FloorMarking[] = [
  // Lane floors.
  { minX: -28, maxX: 28, ...L1, color: "#2a3a48", opacity: 0.32 },
  { minX: -28, maxX: 28, ...L2, color: "#2a3a48", opacity: 0.32 },
  { minX: -28, maxX: 28, ...L3, color: "#2a3a48", opacity: 0.32 },
  // Start pad and line, finish pad, checkpoint pads on the platforms.
  { ...COURSE_START, color: "#3ee07a", opacity: 0.55 },
  { minX: -23.15, maxX: -22.85, ...L1, color: "#ffffff", opacity: 0.95 },
  { ...COURSE_FINISH, y: PLATFORM_H, color: "#ffffff", opacity: 0.75 },
  ...COURSE_CHECKPOINTS.map((cp): FloorMarking => ({
    minX: cp.minX + 0.3,
    maxX: cp.maxX - 0.3,
    minZ: cp.minZ + 0.3,
    maxZ: cp.maxZ - 0.3,
    y: cp.minY + 0.3,
    color: C,
    opacity: 0.35,
  })),
  // Pit floors (fall here and you go back).
  ...COURSE_FAIL_ZONES.map((zone): FloorMarking => ({ ...zone, color: "#ff4a4a", opacity: 0.4 })),
];

export const MOVEMENT_COURSE: CourseDefinition = {
  id: "course",
  label: "Movement course",
  accent: C,
  bounds: { minX: -29, maxX: 29, minZ: 35, maxZ: 62 },
  start: COURSE_START,
  checkpoints: COURSE_CHECKPOINTS,
  finish: COURSE_FINISH,
  failZones: COURSE_FAIL_ZONES,
  volumes: COURSE_VOLUMES,
  ramps: COURSE_RAMPS,
  markings: COURSE_MARKINGS,
};

/** localStorage key for the course best time. */
export const COURSE_STORAGE_KEY = "greytrace.course.v1";

// ── Bot arena ─────────────────────────────────────────────────

const B = PLAYGROUND_ACCENTS.bots;

export const BOT_ARENA = {
  /** Where bots spawn and move (they never leave it). */
  roam: { minX: 48, maxX: 72, minZ: 14, maxZ: 56 } as Rect,
  /** The point bots strafe across from (the player pad). */
  observer: [38, 34] as [number, number],
  floor: { minX: 34, maxX: 76, minZ: 9, maxZ: 61 } as Rect,
};

const BOT_ARENA_VOLUMES: BlockingVolume[] = [
  box(76, 77, 8, 62, 4.0, { material: "wall", color: "#7d8792", trim: B }),
  box(44, 76, 8, 8.5, 2.2, { material: "wall", color: "#8c95a0", trim: B }),
  box(44, 76, 61.5, 62, 2.2, { material: "wall", color: "#8c95a0", trim: B }),
];

const BOT_ARENA_MARKINGS: FloorMarking[] = [
  { ...BOT_ARENA.floor, color: "#3a2a30", opacity: 0.22 },
  { ...BOT_ARENA.roam, color: B, opacity: 0.1 },
  { minX: 36, maxX: 40, minZ: 32, maxZ: 36, color: B, opacity: 0.5 },
];

// ── Drone field ───────────────────────────────────────────────

const D = PLAYGROUND_ACCENTS.drones;

export const DRONE_FIELD = {
  /** Drones fly inside this box (x, y, z ranges). */
  flight: { minX: -76, maxX: -48, minY: 3.5, maxY: 20, minZ: 12, maxZ: 64 },
  floor: { minX: -77, maxX: -34, minZ: 9, maxZ: 67 } as Rect,
};

const DRONE_PYLONS: Array<[number, number]> = [[-74, 14], [-74, 30], [-74, 46], [-74, 62], [-58, 66], [-58, 10]];

const DRONE_FIELD_VOLUMES: BlockingVolume[] = DRONE_PYLONS.map(([x, z]) =>
  box(x - 0.45, x + 0.45, z - 0.45, z + 0.45, 9, { material: "wall", color: "#8c95a0", trim: D })
);

const DRONE_FIELD_MARKINGS: FloorMarking[] = [
  { ...DRONE_FIELD.floor, color: "#3a3024", opacity: 0.2 },
  { minX: -42, maxX: -38, minZ: 36, maxZ: 40, color: D, opacity: 0.5 },
  // Distance stripes at 10 m steps from the pad.
  ...[-50, -60, -70].map((x): FloorMarking => ({ minX: x - 0.15, maxX: x + 0.15, minZ: 12, maxZ: 64, color: D, opacity: 0.4 })),
];

// ── Signs ─────────────────────────────────────────────────────

export const PLAYGROUND_SIGNS: readonly SignBoard[] = [
  {
    position: [33, 0, 26],
    yaw: yawFacing(-1, -0.6),
    width: 4.2,
    height: 2.1,
    title: "BOT ARENA",
    lines: ["Moving bots. They never shoot back.", "Key 4 here  ·  B speed  ·  N difficulty"],
    accent: B,
  },
  {
    position: [-33, 0, 28],
    yaw: yawFacing(1, -0.6),
    width: 4.2,
    height: 2.1,
    title: "DRONE FIELD",
    lines: ["Flick and track flying drones.", "Key 5 here"],
    accent: D,
  },
  {
    position: [-25, 0, 33],
    yaw: yawFacing(0.4, -1),
    width: 4.2,
    height: 2.1,
    title: "MOVEMENT COURSE",
    lines: ["Mantle · vault · slide · wall jump", "Key 6 start  ·  G: restart"],
    accent: C,
  },
  {
    position: [24, 0, 33],
    yaw: yawFacing(0, -1),
    width: 3.6,
    height: 1.6,
    title: "PLAYGROUND",
    lines: ["H: area list  ·  3 range  4 bots", "5 drones  6 course"],
    accent: PLAYGROUND_ACCENTS.range,
  },
];

// ── Combined map data ─────────────────────────────────────────

export const PLAYGROUND_BLOCKING_VOLUMES: readonly BlockingVolume[] = [
  ...COURSE_VOLUMES,
  ...BOT_ARENA_VOLUMES,
  ...DRONE_FIELD_VOLUMES,
];

export const PLAYGROUND_WALKABLE_SURFACES: readonly WalkableSurface[] = [...COURSE_RAMPS];

export const PLAYGROUND_FLOOR_MARKINGS: readonly FloorMarking[] = [
  ...COURSE_MARKINGS,
  ...BOT_ARENA_MARKINGS,
  ...DRONE_FIELD_MARKINGS,
];

// ── Bot and drone target entries ─────────────────────────────

export type BotPattern = "adad" | "runline" | "crouchpeek" | "mixed";
export type DronePathKind = "figure8" | "wander" | "dive" | "dart";
export type DroneSize = "small" | "large";

export type BotSpec = { id: string; pattern: BotPattern };
export type DroneSpec = { id: string; path: DronePathKind; size: DroneSize; hp: number };

export const PLAYGROUND_BOTS: readonly BotSpec[] = [
  { id: "bot1", pattern: "adad" },
  { id: "bot2", pattern: "adad" },
  { id: "bot3", pattern: "runline" },
  { id: "bot4", pattern: "runline" },
  { id: "bot5", pattern: "crouchpeek" },
  { id: "bot6", pattern: "mixed" },
];

export const PLAYGROUND_DRONES: readonly DroneSpec[] = [
  { id: "drone1", path: "figure8", size: "large", hp: 120 },
  { id: "drone2", path: "figure8", size: "large", hp: 120 },
  { id: "drone3", path: "wander", size: "small", hp: 1 },
  { id: "drone4", path: "wander", size: "small", hp: 1 },
  { id: "drone5", path: "dive", size: "small", hp: 1 },
  { id: "drone6", path: "dive", size: "small", hp: 1 },
  { id: "drone7", path: "dart", size: "small", hp: 1 },
  { id: "drone8", path: "dart", size: "small", hp: 1 },
];

export const BOT_RESPAWN_MS = 1200;
export const DRONE_RESPAWN_MS = 900;

/** Target-list entries for the bots and drones (their `position` is only a spawn hint). */
export function createPlaygroundTargets(): TargetState[] {
  const roam = BOT_ARENA.roam;
  const bots = PLAYGROUND_BOTS.map((bot, index): TargetState => ({
    id: bot.id,
    kind: "bot",
    position: [
      roam.minX + ((index % 3) + 0.5) * ((roam.maxX - roam.minX) / 3),
      0,
      roam.minZ + (Math.floor(index / 3) + 0.5) * ((roam.maxZ - roam.minZ) / 2),
    ],
    facingYaw: YAW_NEG_X,
    radius: 0,
    hitUntil: 0,
    disabled: false,
    hp: 100,
    maxHp: 100,
    respawnMs: BOT_RESPAWN_MS,
  }));
  const f = DRONE_FIELD.flight;
  const drones = PLAYGROUND_DRONES.map((drone, index): TargetState => ({
    id: drone.id,
    kind: "drone",
    position: [(f.minX + f.maxX) / 2, (f.minY + f.maxY) / 2, f.minZ + (index + 0.5) * ((f.maxZ - f.minZ) / PLAYGROUND_DRONES.length)],
    facingYaw: 0,
    radius: 0,
    hitUntil: 0,
    disabled: false,
    hp: drone.hp,
    maxHp: drone.hp,
    respawnMs: DRONE_RESPAWN_MS,
  }));
  return [...bots, ...drones];
}
