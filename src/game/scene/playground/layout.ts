import type { BlockingVolume, WalkableSurface } from "../../map-layout";
import { INTERNAL_CONTENT } from "../../internal";
import { TARGET_HEALTH, type TargetState } from "../../types";
import { LAB_MARKINGS, LAB_SPAWN, LAB_SURFACES, LAB_VOLUMES } from "../lab/lab-layout";
import { MAP_COLORS } from "../map-palette";

/**
 * The playground: three practice areas side by side on the one range map.
 * Everything here is plain data: the collision (blocking volumes and walkable
 * ramps), the floor markings and signs drawn by PlaygroundStatic, and the spawn
 * rectangles and flight volumes of the bots and drones. The movement lab behind
 * them has its own (scene/lab/lab-layout.ts); internal builds add it here.
 *
 *            -Z: every area shoots this way, away from the sun
 *        ______________________________
 *                  | 70 m             |
 *     open sea     |                  |____________
 *   drone field    |   target range   |  bot arena |
 *   x -78..-34     |   x -33.5..33.5  |  x 34..78  |
 *   =====o==============o===================o======   firing line, z 0
 *   the walkway between the areas                     z 0..9 
 *
 *   internal only:  the movement lab, z 12..80
 */

// ── Yaw helpers ──────────────────────────────────────────────
// A yaw of 0 looks toward -Z; the look direction is (-sin yaw, -cos yaw).

export function yawFacing(dx: number, dz: number) {
  return Math.atan2(-dx, -dz);
}

export const YAW_POS_X = yawFacing(1, 0);
export const YAW_NEG_X = yawFacing(-1, 0);
export const YAW_NEG_Z = 0;

// ── Firing line ──────────────────────────────────────────────

/**
 * The one line the player shoots from, in every area. All of them look down
 * -Z, away from the sun, and lie side by side, so no lane points at another.
 */
export const FIRING_LINE_Z = 0;
/** An area reaches this far behind the line: to the back of the walkway that joins them. */
const LANE_BACK_Z = FIRING_LINE_Z + 9;

// ── Areas (spawns, menu mode list) ───────────────────────────

export type PlaygroundAreaId = "range" | "bots" | "drones" | "lab";

export type PlaygroundArea = {
  id: PlaygroundAreaId;
  name: string;
  description: string;
  /** Internal testing content: only in dev or with `?internal` (internal.ts). */
  internal?: boolean;
  /** The area's colour in the area list. */
  accent: string;
  spawn: {
    position: [number, number, number];
    yaw: number;
    pitch: number;
  };
};

/** Lights of a section that is on, and everything else the player can switch. */
export const SECTION_LIGHT = MAP_COLORS.control;
const FLOOR_PAINT = MAP_COLORS.floorPaint;

/** Colour of an area in the area list; a section that is on lights up in SECTION_LIGHT. */
export const PLAYGROUND_ACCENTS = {
  range: MAP_COLORS.signStrip,
  bots: SECTION_LIGHT,
  drones: SECTION_LIGHT,
  lab: MAP_COLORS.signStrip,
} as const;

/**
 * The playground's areas, in menu order. Each spawn is a feet position on
 * the range map (y 0 = floor) with a look yaw and pitch in radians. The
 * menu's modes start here; in game the player walks from one to the next.
 */
export const PLAYGROUND_AREAS: readonly PlaygroundArea[] = [
  {
    id: "range",
    name: "Target range",
    description: "Static dummies, 10 to 70 m from where you stand.",
    accent: PLAYGROUND_ACCENTS.range,
    spawn: { position: [0, 0, FIRING_LINE_Z], yaw: YAW_NEG_Z, pitch: -0.03 },
  },
  {
    id: "bots",
    name: "Bot range",
    description: "Bots strafe, run and peek from cover. They never shoot back.",
    accent: PLAYGROUND_ACCENTS.bots,
    spawn: { position: [56, 0, FIRING_LINE_Z], yaw: YAW_NEG_Z, pitch: -0.03 },
  },
  {
    id: "drones",
    name: "Drone range",
    description: "Small drones fly figure-eights, wander, dive and dart across the sky.",
    accent: PLAYGROUND_ACCENTS.drones,
    spawn: { position: [-56, 0, FIRING_LINE_Z], yaw: YAW_NEG_Z, pitch: 0.28 },
  },
  {
    id: "lab",
    name: "Movement lab",
    description: "A station for every move, and a course against the clock.",
    accent: PLAYGROUND_ACCENTS.lab,
    internal: true,
    spawn: { position: LAB_SPAWN, yaw: YAW_NEG_Z, pitch: -0.05 },
  },
];

/** The areas this build shows (the lab only with internal content). */
export const VISIBLE_PLAYGROUND_AREAS: readonly PlaygroundArea[] = PLAYGROUND_AREAS.filter(
  (area) => !area.internal || INTERNAL_CONTENT,
);

export function getPlaygroundArea(id: PlaygroundAreaId): PlaygroundArea {
  return PLAYGROUND_AREAS.find((area) => area.id === id) ?? PLAYGROUND_AREAS[0];
}

// ── Data helpers ──────────────────────────────────────────────

export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

type BoxStyle = Pick<BlockingVolume, "material" | "color" | "trim" | "noClimb" | "noAutoOver">;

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
    noClimb: style.noClimb,
    noAutoOver: style.noAutoOver,
  };
}

export function rectContains(rect: Rect, x: number, z: number) {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}

const WALL_THICKNESS = 0.5;
/** Walls beside a lane: higher than anyone in the next one. */
const LANE_WALL_HEIGHT = 3;
/** Pale walls behind the targets. */
const BACKSTOP_HEIGHT = 4;

/** The high ones round the areas stay closed for climbing; the walkway's low one is open. */
function wall(minX: number, maxX: number, minZ: number, maxZ: number, height: number) {
  return box(minX, maxX, minZ, maxZ, height, { material: "wall", noClimb: height >= LANE_WALL_HEIGHT });
}

// ── Floor markings and signs (drawn by PlaygroundStatic) ─────

export type FloorMarking = Rect & {
  color: string;
  /** Height of the surface it lies on. */
  y?: number;
  opacity?: number;
  /** A line across the range (along x), kept whole when seen from afar (line-paint.ts). */
  line?: boolean;
  /** Marks of one layer lie at one height, higher layers above; without one the order decides. */
  layer?: number;
};

export type SignBoard = {
  position: [number, number, number];
  yaw: number;
  width: number;
  height: number;
  /**
   * ground: a low board standing on the sand, a blocking volume drawn with the
   * map (the yaw must be a quarter turn). wall: hung on a wall. posts: on posts
   * of its own. The last two stop bullets but not the player.
   */
  mount: "ground" | "wall" | "posts";
  title: string;
  lines: readonly string[];
};

// ── Range lane ───────────────────────────────────────────────

/**
 * The range runs from the firing line between two walls to a pale backstop.
 * The backstop is high enough to stand behind the head of every dummy from
 * 20 m out, seen from the firing line.
 */
const RANGE_LANE: Rect = { minX: -33.5, maxX: 33.5, minZ: -76, maxZ: FIRING_LINE_Z };
/** The wall behind the dummies; its far side looks out to sea (WallNote.tsx). */
export const RANGE_BACKSTOP: Rect = {
  minX: RANGE_LANE.minX - WALL_THICKNESS,
  maxX: RANGE_LANE.maxX + WALL_THICKNESS,
  minZ: RANGE_LANE.minZ - WALL_THICKNESS,
  maxZ: RANGE_LANE.minZ,
};
/**
 * The dividers start a little ahead of the firing line, so running sideways
 * from a spawn leads into the next area and not into the end of a wall.
 */
const DIVIDER_START_Z = FIRING_LINE_Z - 1;
/** The walls right and left of the range also bound the bot arena and the drone field. */
const RANGE_LANE_VOLUMES: BlockingVolume[] = [
  wall(RANGE_BACKSTOP.minX, RANGE_BACKSTOP.maxX, RANGE_BACKSTOP.minZ, RANGE_BACKSTOP.maxZ, BACKSTOP_HEIGHT),
  wall(RANGE_LANE.minX - WALL_THICKNESS, RANGE_LANE.minX, RANGE_LANE.minZ, DIVIDER_START_Z, LANE_WALL_HEIGHT),
  wall(RANGE_LANE.maxX, RANGE_LANE.maxX + WALL_THICKNESS, RANGE_LANE.minZ, DIVIDER_START_Z, LANE_WALL_HEIGHT),
];

// ── Range distance lines ─────────────────────────────────────
//
// Painted across the range at true distances from the firing line, each with a
// number board standing on it. A line starts at its distance (the edge nearest
// the player) and is wider the further out it is: seen from eye height a
// ground stripe gets thinner with the square of the distance. The far ones are
// still under a pixel deep on low settings; line-paint.ts keeps those whole
// (`line`). The boards stand
// left of centre in a gap between the dummies as seen from the spawn, closing
// in with distance, and grow so each number looks about the same size.

/** A small board with a number, standing on the ground. */
export type DistanceBoard = {
  position: [number, number, number];
  yaw: number;
  width: number;
  height: number;
  label: string;
};

type RangeDistanceLine = { metres: number; lineWidth: number; boardX: number; boardHeight: number };

const RANGE_DISTANCE_LINES: readonly RangeDistanceLine[] = [
  { metres: 10, lineWidth: 0.25, boardX: -4.8, boardHeight: 0.45 },
  { metres: 20, lineWidth: 0.6, boardX: -8.4, boardHeight: 0.75 },
  { metres: 30, lineWidth: 1, boardX: -10.95, boardHeight: 1.05 },
  { metres: 50, lineWidth: 1.8, boardX: -15.75, boardHeight: 1.5 },
  { metres: 70, lineWidth: 2.8, boardX: -18.9, boardHeight: 1.9 },
];

const RANGE_DISTANCE_MARKINGS: FloorMarking[] = RANGE_DISTANCE_LINES.map(({ metres, lineWidth }) => ({
  minX: RANGE_LANE.minX,
  maxX: RANGE_LANE.maxX,
  minZ: FIRING_LINE_Z - metres - lineWidth,
  maxZ: FIRING_LINE_Z - metres,
  color: FLOOR_PAINT,
  opacity: 0.7,
  line: true,
}));

export const RANGE_DISTANCE_BOARDS: readonly DistanceBoard[] = RANGE_DISTANCE_LINES.map(
  ({ metres, boardX, boardHeight }) => {
    const z = FIRING_LINE_Z - metres;
    const [spawnX, , spawnZ] = getPlaygroundArea("range").spawn.position;
    return {
      position: [boardX, 0, z],
      yaw: yawFacing(spawnX - boardX, spawnZ - z),
      width: boardHeight * 1.35,
      height: boardHeight,
      label: String(metres),
    };
  },
);

// ── Range dummies ────────────────────────────────────────────
//
// One row on each distance line, so the number beside a row is the range of
// every dummy in it. The x places are chosen as seen from the spawn: no dummy
// stands in front of another or of a distance board (the gap left of centre),
// and none behind the sign. They all face the spawn, so width and hit zones are
// the same everywhere.

const RANGE_DUMMY_ROWS: ReadonlyArray<{ metres: number; x: readonly number[] }> = [
  { metres: 10, x: [-8.6, 7.2] },
  { metres: 20, x: [-19, -11, 0, 10, 22] },
  { metres: 30, x: [-21, -4.5, 6, 19.2, 26.4] },
  { metres: 50, x: [-23.5, -10, 3.5, 15, 28] },
  { metres: 70, x: [-15.8, -7, 9.1, 16.8, 26.6] },
];

export const RANGE_DUMMIES: ReadonlyArray<{ position: [number, number, number]; yaw: number }> = RANGE_DUMMY_ROWS
  .flatMap(({ metres, x: row }) => {
    const z = FIRING_LINE_Z - metres;
    const [spawnX, , spawnZ] = getPlaygroundArea("range").spawn.position;
    return row.map((x): { position: [number, number, number]; yaw: number } => ({
      position: [x, 0, z],
      yaw: yawFacing(spawnX - x, spawnZ - z),
    }));
  });

// ── Bot arena ─────────────────────────────────────────────────

/** Where the player stands. */
export const BOT_PAD: readonly [number, number] = [56, FIRING_LINE_Z];

const BOT_LANE: Rect = { minX: RANGE_LANE.maxX + WALL_THICKNESS, maxX: 78, minZ: -38, maxZ: FIRING_LINE_Z };

export const BOT_ARENA = {
  /** Where bots spawn and move (they never leave it). */
  roam: { minX: 36, maxX: 76, minZ: -34, maxZ: -10 } as Rect,
  floor: { ...BOT_LANE, maxZ: LANE_BACK_Z } as Rect,
};

const BOT_ARENA_WALLS: BlockingVolume[] = [
  wall(BOT_LANE.minX, BOT_LANE.maxX + WALL_THICKNESS, BOT_LANE.minZ - WALL_THICKNESS, BOT_LANE.minZ, BACKSTOP_HEIGHT),
  wall(BOT_LANE.maxX, BOT_LANE.maxX + WALL_THICKNESS, BOT_LANE.minZ, BOT_LANE.maxZ, LANE_WALL_HEIGHT),
];

// Cover, placed in metres ahead of the player and to the right. As seen
// from the pad no block stands behind another, so every bot that peeks has the
// pale back wall behind it. Bots plan their way round these same boxes and
// peek from behind them (bot-nav.ts).

/** Head and shoulders of a standing bot show above it, the scalp of a crouched one. */
const COVER_LOW = 1.1;
/** Hides a standing bot. Nobody gets on it: it is closed for climbing. */
const COVER_HIGH = 2.3;

/** Metres ahead of the pad and to its right, to world (x, z). */
export function fromBotPad(ahead: number, right: number): [number, number] {
  return [BOT_PAD[0] + right, BOT_PAD[1] - ahead];
}

/** The block facing the pad: its front face is `ahead`, its middle at `right`. */
export type BotCoverFront = { ahead: number; right: number; width: number; depth: number };

export type BotCover = {
  kind: "low" | "high" | "corner";
  front: BotCoverFront;
  /** Corners: a low wall runs back from this end (-1 left, 1 right). */
  leg?: -1 | 1;
  volumes: readonly BlockingVolume[];
};

function coverBox({ ahead, right, width, depth }: BotCoverFront, height: number): BlockingVolume {
  const [x0, z0] = fromBotPad(ahead, right - width / 2);
  const [x1, z1] = fromBotPad(ahead + depth, right + width / 2);
  return box(Math.min(x0, x1), Math.max(x0, x1), Math.min(z0, z1), Math.max(z0, z1), height, {
    noClimb: height >= COVER_HIGH,
  });
}

function lowCover(ahead: number, right: number): BotCover {
  const front = { ahead, right, width: 3.4, depth: 0.6 };
  return { kind: "low", front, volumes: [coverBox(front, COVER_LOW)] };
}

function highCover(ahead: number, right: number): BotCover {
  const front = { ahead, right, width: 2.4, depth: 0.6 };
  return { kind: "high", front, volumes: [coverBox(front, COVER_HIGH)] };
}

function cornerCover(ahead: number, right: number, leg: -1 | 1): BotCover {
  const front = { ahead, right, width: 2.4, depth: 0.6 };
  const back = { ahead, right: right + leg * (front.width / 2 + 0.3), width: 0.6, depth: 3.2 };
  return {
    kind: "corner",
    front,
    leg,
    volumes: [coverBox(front, COVER_HIGH), coverBox(back, COVER_LOW)],
  };
}

export const BOT_ARENA_COVER: readonly BotCover[] = [
  lowCover(14, -8),
  lowCover(15.5, 7.5),
  highCover(19.5, -0.5),
  cornerCover(22, -15.5, -1),
  cornerCover(21, 15, 1),
  highCover(28.5, -8),
  highCover(27.5, 8),
];

const BOT_ARENA_VOLUMES: BlockingVolume[] = [
  ...BOT_ARENA_WALLS,
  ...BOT_ARENA_COVER.flatMap((cover) => cover.volumes),
];

// ── Drone field ───────────────────────────────────────────────

const DRONE_PAD: readonly [number, number] = [-56, FIRING_LINE_Z];

/** No wall behind it: the drones fly against the open sky over the sea. */
const DRONE_LANE: Rect = { minX: -78, maxX: RANGE_LANE.minX - WALL_THICKNESS, minZ: -40, maxZ: FIRING_LINE_Z };

export const DRONE_FIELD = {
  /** Drones fly inside this box (x, y, z ranges). */
  flight: { minX: -76, maxX: -36, minY: 3.5, maxY: 20, minZ: -36, maxZ: -8 },
  floor: { ...DRONE_LANE, maxZ: LANE_BACK_Z } as Rect,
};

// ── Walkway ──────────────────────────────────────────────────
//
// Behind the firing line, past all three areas: the way from one to the next on
// foot. The low wall along its back is one a player can climb.

const WALKWAY: Rect = { minX: DRONE_LANE.minX, maxX: BOT_LANE.maxX + WALL_THICKNESS, minZ: FIRING_LINE_Z, maxZ: LANE_BACK_Z };

const WALKWAY_WALL = wall(WALKWAY.minX, WALKWAY.maxX, WALKWAY.maxZ, WALKWAY.maxZ + WALL_THICKNESS, 1.1);

const WALKWAY_MARKING: FloorMarking = { ...WALKWAY, color: FLOOR_PAINT, opacity: 0.12 };

// ── Sections and activators ──────────────────────────────────
//
// The target lanes, the bot arena and the drone field each switch on and off
// as a whole. Walking into an area turns its section on and leaving it turns it
// off; shooting a section's activator plate switches it by hand. An off section's targets
// are not updated, drawn or hit. Each activator is a tilted plate on a
// pedestal (a blocking volume, so it has collision and is drawn with the
// map), facing the section's player pad; the bot arena has two more plates
// for bot speed and difficulty. PlaygroundActivators draws the plates, their
// labels and the light strips; PlaygroundController runs the on/off rules.

export type PlaygroundSectionId = "range" | "bots" | "drones";

export const PLAYGROUND_SECTION_IDS: readonly PlaygroundSectionId[] = ["range", "bots", "drones"];

/** `challenge`: starts the timed challenge of its area (challenges/challenges.ts). */
export type ActivatorPlateKind = "toggle" | "botSpeed" | "botDifficulty" | "challenge";

export type ActivatorPlate = {
  id: string;
  section: PlaygroundSectionId;
  kind: ActivatorPlateKind;
  /** Pedestal footprint centre (x, z) on the floor. */
  base: [number, number];
  /** Yaw (three.js rotation.y) that turns the plate face (+Z) toward its pad. */
  faceYaw: number;
};

export type PlaygroundSection = {
  id: PlaygroundSectionId;
  name: string;
  /** Inside this (plus SECTION_EXIT_MARGIN) the section may stay on. */
  area: Rect;
  /** Thin floor light strips, lit while the section is on. */
  strips: readonly Rect[];
};

/** Leaving a section's area by this much more turns it off (no flicker at the line). */
export const SECTION_EXIT_MARGIN = 1.5;
/** Pedestal size and plate placement (PlaygroundActivators). */
export const ACTIVATOR_PEDESTAL = { half: 0.22, height: 0.95 } as const;
export const ACTIVATOR_PLATE = {
  width: 0.7,
  height: 0.84,
  depth: 0.06,
  /** Plate centre height and backward tilt (face up toward the player). */
  centerY: 1.3,
  tilt: 0.52,
} as const;

/** three.js rotation.y that points an object's +Z from (x, z) toward (tx, tz). */
function faceToward(x: number, z: number, tx: number, tz: number) {
  return Math.atan2(tx - x, tz - z);
}

/** Four thin strips along the edges of a rect. */
function outline(rect: Rect, width = 0.12): Rect[] {
  return [
    { minX: rect.minX, maxX: rect.maxX, minZ: rect.minZ, maxZ: rect.minZ + width },
    { minX: rect.minX, maxX: rect.maxX, minZ: rect.maxZ - width, maxZ: rect.maxZ },
    { minX: rect.minX, maxX: rect.minX + width, minZ: rect.minZ + width, maxZ: rect.maxZ - width },
    { minX: rect.maxX - width, maxX: rect.maxX, minZ: rect.minZ + width, maxZ: rect.maxZ - width },
  ];
}

/** A square ring on the floor around a pedestal. */
function baseRing([x, z]: [number, number], half = 0.6): Rect[] {
  return outline({ minX: x - half, maxX: x + half, minZ: z - half, maxZ: z + half }, 0.08);
}

const RANGE_SPAWN: [number, number] = [0, FIRING_LINE_Z];
/**
 * Plates stand on an arc on the player's right and behind the firing line, all
 * at the same reach, so none is ever between a shooter and a target: a missed
 * shot must not switch an area off. The area's sign says where they are.
 */
function besideShooter([x, z]: readonly [number, number], place: number): Pick<ActivatorPlate, "base" | "faceYaw"> {
  const reach = 4.3;
  const turn = 0.19 + place * 0.46;
  const base: [number, number] = [x + reach * Math.cos(turn), z + reach * Math.sin(turn)];
  return { base, faceYaw: faceToward(...base, x, z) };
}

export const ACTIVATOR_PLATES: readonly ActivatorPlate[] = [
  {
    id: "range",
    section: "range",
    kind: "toggle",
    ...besideShooter(RANGE_SPAWN, 0),
  },
  { id: "bots", section: "bots", kind: "toggle", ...besideShooter(BOT_PAD, 0) },
  { id: "botSpeed", section: "bots", kind: "botSpeed", ...besideShooter(BOT_PAD, 1) },
  { id: "botDifficulty", section: "bots", kind: "botDifficulty", ...besideShooter(BOT_PAD, 2) },
  {
    id: "drones",
    section: "drones",
    kind: "toggle",
    ...besideShooter(DRONE_PAD, 0),
  },
  { id: "rangeChallenge", section: "range", kind: "challenge", ...besideShooter(RANGE_SPAWN, 1) },
  { id: "botChallenge", section: "bots", kind: "challenge", ...besideShooter(BOT_PAD, 3) },
  { id: "droneChallenge", section: "drones", kind: "challenge", ...besideShooter(DRONE_PAD, 1) },
];

/** The line the player stands on, from wall to wall. */
function firingLine({ minX, maxX }: Rect): Rect {
  return { minX, maxX, minZ: FIRING_LINE_Z - 0.06, maxZ: FIRING_LINE_Z + 0.06 };
}

function plateRings(section: PlaygroundSectionId): Rect[] {
  return ACTIVATOR_PLATES.filter((plate) => plate.section === section).flatMap((plate) => baseRing(plate.base));
}

export const PLAYGROUND_SECTIONS: Record<PlaygroundSectionId, PlaygroundSection> = {
  range: {
    id: "range",
    name: "Target range",
    area: { ...RANGE_LANE, maxZ: LANE_BACK_Z },
    strips: [
      firingLine(RANGE_LANE),
      ...plateRings("range"),
    ],
  },
  bots: {
    id: "bots",
    name: "Bot range",
    area: BOT_ARENA.floor,
    strips: [
      firingLine(BOT_LANE),
      ...outline(BOT_ARENA.roam, 0.16),
      ...plateRings("bots"),
    ],
  },
  drones: {
    id: "drones",
    name: "Drone range",
    area: DRONE_FIELD.floor,
    strips: [
      firingLine(DRONE_LANE),
      ...outline(DRONE_FIELD.flight, 0.16),
      ...plateRings("drones"),
    ],
  },
};

/**
 * The section a map's spawn starts with on. The lab has none, but without
 * internal content its map starts at the range spawn (practice-maps.ts).
 */
export function spawnSectionFor(mapId: string): PlaygroundSectionId | null {
  if (mapId === "lab" && !INTERNAL_CONTENT) return "range";
  return mapId === "range" || mapId === "bots" || mapId === "drones" ? mapId : null;
}

export function sectionContains(section: PlaygroundSection, x: number, z: number, margin = 0) {
  const area = section.area;
  return x >= area.minX - margin && x <= area.maxX + margin && z >= area.minZ - margin && z <= area.maxZ + margin;
}

const ACTIVATOR_PEDESTALS: BlockingVolume[] = ACTIVATOR_PLATES.map((plate) => {
  const [x, z] = plate.base;
  const h = ACTIVATOR_PEDESTAL.half;
  return box(x - h, x + h, z - h, z + h, ACTIVATOR_PEDESTAL.height, {
    material: "fixture",
    trim: SECTION_LIGHT,
    noAutoOver: true,
  });
});

// ── Signs ─────────────────────────────────────────────────────
//
// One low board in view of each area's spawn, whole in that first view on every
// screen shape down to 4:3 at the narrowest field of view, and below the line of
// fire. The range and the bot arena have theirs close and small: seen over its
// top the sand shows again from 7 m, so it covers no target and no number board.

/** A sign's place ahead of a spawn and left of its middle. */
function besideFirstView([x, z]: readonly [number, number]): Pick<SignBoard, "position" | "yaw" | "width" | "height"> {
  return { position: [x - 1.65, 0, z - 4.2], yaw: yawFacing(0, 1), width: 1.05, height: 0.525 };
}

export const PLAYGROUND_SIGNS: readonly SignBoard[] = [
  {
    ...besideFirstView(RANGE_SPAWN),
    mount: "ground",
    title: "TARGET RANGE",
    lines: ["Plate on your right: on/off", "Drones: left.  Bots: right"],
  },
  {
    ...besideFirstView(BOT_PAD),
    mount: "ground",
    title: "BOT RANGE",
    lines: ["Plates right: on/off, speed, level", "Target range: walk left"],
  },
  // The drone field's spawn looks up: further out and larger, under the lowest drones.
  {
    position: [DRONE_PAD[0] - 5.2, 0, FIRING_LINE_Z - 14],
    yaw: yawFacing(0, 1),
    width: 3.2,
    height: 1.6,
    mount: "ground",
    title: "DRONE RANGE",
    lines: ["Plate on your right: on/off", "Target range: walk right", "Dashing drones: shoot when they stop."],
  },
  // On the walls between the areas, for a player who looks along the line.
  {
    position: [RANGE_LANE.maxX, 0, DIVIDER_START_Z - 3],
    yaw: YAW_NEG_X,
    width: 5.2,
    height: 2.6,
    mount: "wall",
    title: "BOT RANGE",
    lines: ["Behind this wall"],
  },
  {
    position: [BOT_LANE.minX, 0, DIVIDER_START_Z - 3],
    yaw: YAW_POS_X,
    width: 5.2,
    height: 2.6,
    mount: "wall",
    title: "TARGET RANGE",
    lines: ["Behind this wall"],
  },
  {
    position: [RANGE_LANE.minX, 0, DIVIDER_START_Z - 3],
    yaw: YAW_POS_X,
    width: 5.2,
    height: 2.6,
    mount: "wall",
    title: "DRONE RANGE",
    lines: ["Behind this wall"],
  },
  {
    position: [DRONE_LANE.maxX, 0, DIVIDER_START_Z - 3],
    yaw: YAW_NEG_X,
    width: 5.2,
    height: 2.6,
    mount: "wall",
    title: "TARGET RANGE",
    lines: ["Behind this wall"],
  },
];

/** Thickness of every sign board. */
export const SIGN_DEPTH = 0.12;

const SOLID_SIGNS: BlockingVolume[] = PLAYGROUND_SIGNS.filter((sign) => sign.mount === "ground").map((sign) => {
  const [x, , z] = sign.position;
  const alongX = Math.abs(Math.cos(sign.yaw)) > 0.5;
  const halfX = (alongX ? sign.width : SIGN_DEPTH) / 2;
  const halfZ = (alongX ? SIGN_DEPTH : sign.width) / 2;
  return box(x - halfX, x + halfX, z - halfZ, z + halfZ, sign.height, { material: "fixture" });
});

// ── Combined map data ─────────────────────────────────────────
// The movement lab is internal testing content (internal.ts): without it none
// of its volumes, ramps or markings are built.

export const PLAYGROUND_BLOCKING_VOLUMES: readonly BlockingVolume[] = [
  ...RANGE_LANE_VOLUMES,
  WALKWAY_WALL,
  ...BOT_ARENA_VOLUMES,
  ...ACTIVATOR_PEDESTALS,
  ...SOLID_SIGNS,
  ...(INTERNAL_CONTENT ? LAB_VOLUMES : []),
];

export const PLAYGROUND_WALKABLE_SURFACES: readonly WalkableSurface[] = INTERNAL_CONTENT ? LAB_SURFACES : [];

export const PLAYGROUND_FLOOR_MARKINGS: readonly FloorMarking[] = [
  WALKWAY_MARKING,
  ...RANGE_DISTANCE_MARKINGS,
  ...(INTERNAL_CONTENT ? LAB_MARKINGS : []),
];

// ── Bot and drone target entries ─────────────────────────────

export type BotPattern = "adad" | "runline" | "peek" | "mixed";
export type DronePathKind = "figure8" | "wander" | "dive" | "dart";
export type DroneSize = "small" | "large";

export type BotSpec = { id: string; pattern: BotPattern };
export type DroneSpec = { id: string; path: DronePathKind; size: DroneSize; hp: number };

export const PLAYGROUND_BOTS: readonly BotSpec[] = [
  { id: "bot1", pattern: "adad" },
  { id: "bot2", pattern: "runline" },
  { id: "bot3", pattern: "peek" },
  { id: "bot4", pattern: "peek" },
  { id: "bot5", pattern: "mixed" },
  { id: "bot6", pattern: "mixed" },
];

export const PLAYGROUND_DRONES: readonly DroneSpec[] = [
  { id: "drone1", path: "figure8", size: "large", hp: TARGET_HEALTH },
  { id: "drone2", path: "figure8", size: "large", hp: TARGET_HEALTH },
  { id: "drone3", path: "wander", size: "small", hp: 1 },
  { id: "drone4", path: "wander", size: "small", hp: 1 },
  { id: "drone5", path: "dive", size: "small", hp: 1 },
  { id: "drone6", path: "dive", size: "small", hp: 1 },
  { id: "drone7", path: "dart", size: "small", hp: 1 },
  { id: "drone8", path: "dart", size: "small", hp: 1 },
];

/** Where the bots stand when the arena first starts, in metres ahead of the pad and to its right. */
const BOT_START_SPOTS: ReadonlyArray<readonly [number, number]> = [
  [12, -2.5],
  [18, 5],
  [17.5, -12.5],
  [18, 12.5],
  [24, -4],
  [25, 3.5],
];

export const BOT_RESPAWN_MS = 1200;
export const DRONE_RESPAWN_MS = 900;

/** Target-list entries for the bots and drones (their `position` is only a spawn hint). */
export function createPlaygroundTargets(): TargetState[] {
  const bots = PLAYGROUND_BOTS.map((bot, index): TargetState => {
    const [x, z] = fromBotPad(...BOT_START_SPOTS[index]);
    return {
      id: bot.id,
      kind: "bot",
      position: [x, 0, z],
      facingYaw: Math.PI,
      radius: 0,
      hitUntil: 0,
      disabled: false,
      hp: TARGET_HEALTH,
      maxHp: TARGET_HEALTH,
      respawnMs: BOT_RESPAWN_MS,
    };
  });
  const f = DRONE_FIELD.flight;
  const drones = PLAYGROUND_DRONES.map((drone, index): TargetState => ({
    id: drone.id,
    kind: "drone",
    position: [
      f.minX + (index + 0.5) * ((f.maxX - f.minX) / PLAYGROUND_DRONES.length),
      (f.minY + f.maxY) / 2,
      (f.minZ + f.maxZ) / 2,
    ],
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
