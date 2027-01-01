import type { BlockingVolume } from "../../map-layout";
import { TARGET_HEALTH, type TargetState } from "../../types";
import {
  DOORWAY, DOORWAY_WALLS, FURNITURE, getHall, HALL_BACK_Z, HALL_HEIGHT, HALL_WALL, type HallId, HALLS, RUN_PIECES, SWITCHES, switchPlace,
} from "../hall/halls";
import { MAP_COLORS } from "../map-palette";

/**
 * The playground: three practice areas side by side on the one range map, each in
 * a hall of its own (scene/hall/halls.ts). Everything here is plain data: the
 * collision (blocking volumes), and the spawn rectangles and flight volumes of
 * the bots and drones. What the halls look like is in scene/hall/. The movement
 * map is another world with its own (scene/lab/lab-layout.ts).
 *
 *            -Z: every area shoots this way
 *                   __________________
 *                  | 70 m             |
 *     ____________ |                  |____________
 *   |  drone range |   target range   |  bot range |
 *   | x -78..-34   |   x -33.5..33.5  |  x 34..78  |
 *   =====o==============o===================o======   firing line, z 0
 *   |_____________[ ]________________[ ]___________|  z 0..9: ways through, switches
 */

// ── Yaw helpers ──────────────────────────────────────────────
// A yaw of 0 looks toward -Z; the look direction is (-sin yaw, -cos yaw).

export function yawFacing(dx: number, dz: number) {
  return Math.atan2(-dx, -dz);
}

export const YAW_NEG_Z = 0;

// ── Firing line ──────────────────────────────────────────────

/**
 * The one line the player shoots from, in every area. All of them look down
 * -Z, away from the sun, and lie side by side, so no lane points at another.
 */
export const FIRING_LINE_Z = 0;
/** An area reaches this far behind the line: to the back of the walkway that joins them. */
const LANE_BACK_Z = HALL_BACK_Z;

// ── Areas (spawns, menu mode list) ───────────────────────────

export type PlaygroundAreaId = "range" | "bots" | "drones";

export type PlaygroundArea = {
  id: PlaygroundAreaId;
  name: string;
  description: string;
  /** The area's colour in the area list. */
  accent: string;
  spawn: {
    position: [number, number, number];
    yaw: number;
    pitch: number;
  };
};

/** Lights of a section that is on, and everything else the player can switch. */
export const SECTION_LIGHT = MAP_COLORS.hallControl;

/** Colour of an area in the area list; a section that is on lights up in SECTION_LIGHT. */
export const PLAYGROUND_ACCENTS = {
  range: MAP_COLORS.signStrip,
  bots: SECTION_LIGHT,
  drones: SECTION_LIGHT,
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
    description: "Standing robots, 10 to 70 m from where you stand.",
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
    description: "Eight calm drones, close together: pull your spray from one to the next.",
    accent: PLAYGROUND_ACCENTS.drones,
    spawn: { position: [-56, 0, FIRING_LINE_Z], yaw: YAW_NEG_Z, pitch: 0.03 },
  },
];

export function getPlaygroundArea(id: PlaygroundAreaId): PlaygroundArea {
  return PLAYGROUND_AREAS.find((area) => area.id === id) ?? PLAYGROUND_AREAS[0];
}

// ── Data helpers ──────────────────────────────────────────────

export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

type BoxStyle = Pick<BlockingVolume, "material" | "color" | "trim" | "noClimb">;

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
  };
}

export function rectContains(rect: Rect, x: number, z: number) {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}

/** All walls go up to the roof, and nobody gets up on one. */
function wall(minX: number, maxX: number, minZ: number, maxZ: number, height = HALL_HEIGHT, baseY = 0) {
  return box(minX, maxX, minZ, maxZ, height, { material: "wall", noClimb: true }, baseY);
}

// ── Floor markings and signs (of the other maps) ─────────────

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

// ── Walls and roofs ──────────────────────────────────────────

/** Behind the trap of every hall, beside them, between them with the ways through, and behind the shooter. */
const HALL_VOLUMES: readonly BlockingVolume[] = [
  ...HALLS.map(({ minX, maxX, minZ }) => wall(minX, maxX, minZ - HALL_WALL, minZ)),
  wall(HALLS[0].minX - HALL_WALL, HALLS[0].minX, HALLS[0].minZ - HALL_WALL, HALL_BACK_Z),
  wall(HALLS[2].maxX, HALLS[2].maxX + HALL_WALL, HALLS[2].minZ - HALL_WALL, HALL_BACK_Z),
  ...DOORWAY_WALLS.flatMap((x) => {
    const [left, right] = [x - HALL_WALL / 2, x + HALL_WALL / 2];
    return [
      wall(left, right, getHall("range").minZ - HALL_WALL, DOORWAY.minZ),
      wall(left, right, DOORWAY.maxZ, HALL_BACK_Z),
      wall(left, right, DOORWAY.minZ, DOORWAY.maxZ, HALL_HEIGHT - DOORWAY.height, DOORWAY.height),
    ];
  }),
  wall(HALLS[0].minX - HALL_WALL, HALLS[2].maxX + HALL_WALL, HALL_BACK_Z, HALL_BACK_Z + HALL_WALL),
];

/** The roofs: the camera behind the player and bullets meet them, he cannot get up there. */
const ROOF_VOLUMES: readonly BlockingVolume[] = HALLS.map(({ minX, maxX, minZ }) =>
  wall(minX, maxX, minZ, HALL_BACK_Z, 0.3, HALL_HEIGHT));

const FURNITURE_VOLUMES: readonly BlockingVolume[] = FURNITURE.map(({ minX, maxX, minZ, maxZ, height }) =>
  box(minX, maxX, minZ, maxZ, height, { material: "fixture", noClimb: true }));

/** The wall is for a kick only, rails and block are for the feet. */
export const RUN_VOLUMES: readonly BlockingVolume[] = RUN_PIECES.map(({ kind, minX, maxX, minZ, maxZ, height }) =>
  box(minX, maxX, minZ, maxZ, height, { noClimb: kind === "wall" }));

const laneOf = (id: HallId): Rect => {
  const { minX, maxX, minZ } = getHall(id);
  return { minX, maxX, minZ, maxZ: FIRING_LINE_Z };
};

// ── Range distance lines ─────────────────────────────────────
//
// Painted across the range at true distances from the firing line; the numbers
// are on the side walls and, for the near ones, under the roof (hall-pieces.ts).
// A line starts at its distance (the edge nearest the player) and is wider the
// further out it is: seen from eye height a ground stripe gets thinner with the
// square of the distance. The floor's shader keeps the far ones whole.

const RANGE_LANE = laneOf("range");

export const RANGE_DISTANCE_LINES: readonly { metres: number; lineWidth: number }[] = [
  { metres: 10, lineWidth: 0.12 },
  { metres: 20, lineWidth: 0.35 },
  { metres: 30, lineWidth: 0.65 },
  { metres: 50, lineWidth: 1.5 },
  { metres: 70, lineWidth: 2.6 },
];

// ── Range dummies ────────────────────────────────────────────
//
// One row on each distance line, so the number beside a row is the range of
// every dummy in it. The x places are chosen as seen from the spawn: no dummy
// stands in front of another. They all face the spawn, so width and hit zones
// are the same everywhere.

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

const BOT_LANE = laneOf("bots");

export const BOT_ARENA = {
  /** Where bots spawn and move (they never leave it). */
  roam: { minX: 36, maxX: 76, minZ: -34, maxZ: -10 } as Rect,
  floor: { ...BOT_LANE, maxZ: LANE_BACK_Z } as Rect,
};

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

export const BOT_ARENA_VOLUMES: readonly BlockingVolume[] = BOT_ARENA_COVER.flatMap((cover) => cover.volumes);

// ── Drone field ───────────────────────────────────────────────

export const DRONE_PAD: readonly [number, number] = [-56, FIRING_LINE_Z];

const DRONE_LANE = laneOf("drones");

export const DRONE_FIELD = {
  /** The drones stay over this part of the floor. */
  flight: { minX: DRONE_PAD[0] - 11, maxX: DRONE_PAD[0] + 11, minZ: -25, maxZ: -10.5 } as Rect,
  floor: { ...DRONE_LANE, maxZ: LANE_BACK_Z } as Rect,
};

// ── Sections and activators ──────────────────────────────────
//
// The target lanes, the bot arena and the drone field each switch on and off
// as a whole. Walking into an area turns its section on and leaving it turns it
// off; shooting a section's activator plate switches it by hand. An off section's targets
// are not updated, drawn or hit. The activators hang on the wall behind the
// shooter, so nobody hits one while he trains; the bot arena has two more plates
// for bot speed and difficulty. At the end of every row stand two about the
// challenges: one starts that of the area, one switches all of those off. PlaygroundActivators draws the plates, their
// labels and the light strips; PlaygroundController runs the on/off rules.

export type PlaygroundSectionId = "range" | "bots" | "drones";

export const PLAYGROUND_SECTION_IDS: readonly PlaygroundSectionId[] = ["range", "bots", "drones"];

/** `challenge`: starts the timed challenge of its area (challenges/challenges.ts). `challengeSwitch`: whether those do anything. */
export type ActivatorPlateKind = "toggle" | "botSpeed" | "botDifficulty" | "challengeSwitch" | "challenge";

export type ActivatorPlate = {
  id: string;
  section: PlaygroundSectionId;
  kind: ActivatorPlateKind;
  /** The middle of its face. */
  at: readonly [x: number, y: number, z: number];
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
export const ACTIVATOR_PLATE = { width: 0.76, height: 0.86, depth: 0.05 } as const;

/** Four thin strips along the edges of a rect. */
function outline(rect: Rect, width = 0.12): Rect[] {
  return [
    { minX: rect.minX, maxX: rect.maxX, minZ: rect.minZ, maxZ: rect.minZ + width },
    { minX: rect.minX, maxX: rect.maxX, minZ: rect.maxZ - width, maxZ: rect.maxZ },
    { minX: rect.minX, maxX: rect.minX + width, minZ: rect.minZ + width, maxZ: rect.maxZ - width },
    { minX: rect.maxX - width, maxX: rect.maxX, minZ: rect.minZ + width, maxZ: rect.maxZ - width },
  ];
}

const PLATES_OF: Record<PlaygroundSectionId, readonly { id: string; kind: ActivatorPlateKind }[]> = {
  range: [
    { id: "range", kind: "toggle" }, { id: "rangeChallengeSwitch", kind: "challengeSwitch" }, { id: "rangeChallenge", kind: "challenge" },
  ],
  bots: [
    { id: "bots", kind: "toggle" }, { id: "botSpeed", kind: "botSpeed" },
    { id: "botDifficulty", kind: "botDifficulty" },
    { id: "botChallengeSwitch", kind: "challengeSwitch" }, { id: "botChallenge", kind: "challenge" },
  ],
  drones: [
    { id: "drones", kind: "toggle" }, { id: "droneChallengeSwitch", kind: "challengeSwitch" }, { id: "droneChallenge", kind: "challenge" },
  ],
};

/** In a row on the back wall, read from left to right by someone who has turned round. */
export const ACTIVATOR_PLATES: readonly ActivatorPlate[] = PLAYGROUND_SECTION_IDS.flatMap((section) =>
  PLATES_OF[section].map(({ id, kind }, index): ActivatorPlate => ({
    id, section, kind, at: [switchPlace(getHall(section), index), SWITCHES.y, SWITCHES.z],
  })));

/** The line the player stands on, from wall to wall. */
function firingLine({ minX, maxX }: Rect): Rect {
  return { minX, maxX, minZ: FIRING_LINE_Z - 0.06, maxZ: FIRING_LINE_Z + 0.06 };
}

export const PLAYGROUND_SECTIONS: Record<PlaygroundSectionId, PlaygroundSection> = {
  range: {
    id: "range",
    name: "Target range",
    area: { ...RANGE_LANE, maxZ: LANE_BACK_Z },
    strips: [
      firingLine(RANGE_LANE),
    ],
  },
  bots: {
    id: "bots",
    name: "Bot range",
    area: BOT_ARENA.floor,
    strips: [
      firingLine(BOT_LANE),
      ...outline(BOT_ARENA.roam, 0.16),
    ],
  },
  drones: {
    id: "drones",
    name: "Drone range",
    area: DRONE_FIELD.floor,
    strips: [
      firingLine(DRONE_LANE),
    ],
  },
};

/** The section a map of the range starts with on: that of its spawn. */
export function spawnSectionFor(mapId: string): PlaygroundSectionId {
  return mapId === "bots" || mapId === "drones" ? mapId : "range";
}

export function sectionContains(section: PlaygroundSection, x: number, z: number, margin = 0) {
  const area = section.area;
  return x >= area.minX - margin && x <= area.maxX + margin && z >= area.minZ - margin && z <= area.maxZ + margin;
}

/** Thickness of every sign board. */
export const SIGN_DEPTH = 0.12;

// ── Combined map data ─────────────────────────────────────────

export const PLAYGROUND_BLOCKING_VOLUMES: readonly BlockingVolume[] = [
  ...HALL_VOLUMES,
  ...ROOF_VOLUMES,
  ...BOT_ARENA_VOLUMES,
  ...FURNITURE_VOLUMES,
  ...RUN_VOLUMES,
];

// ── Bot and drone target entries ─────────────────────────────

export type BotPattern = "adad" | "runline" | "peek" | "mixed";

export type BotSpec = { id: string; pattern: BotPattern };
/** `place`: x, y, z of its middle; it hangs there, or glides to both sides of it. */
export type DroneSpec = { id: string; way: "hang" | "glide"; place: readonly [number, number, number] };

export const PLAYGROUND_BOTS: readonly BotSpec[] = [
  { id: "bot1", pattern: "adad" },
  { id: "bot2", pattern: "runline" },
  { id: "bot3", pattern: "peek" },
  { id: "bot4", pattern: "peek" },
  { id: "bot5", pattern: "mixed" },
  { id: "bot6", pattern: "mixed" },
];

/** Metres ahead of the drone pad, to its right, and up. */
const fromDronePad = (ahead: number, right: number, up: number) =>
  [DRONE_PAD[0] + right, up, DRONE_PAD[1] - ahead] as const;

/**
 * Four hang and four glide, 12 to 24 m out and 2 to 11 degrees from one to the
 * next: a sprayed gun is pulled across them. None passes in front of another as
 * seen from the pad (tests/drones.test.mjs).
 */
export const PLAYGROUND_DRONES: readonly DroneSpec[] = [
  { id: "drone1", way: "hang", place: fromDronePad(12.3, 5.2, 2.97) },
  { id: "drone2", way: "glide", place: fromDronePad(12.2, -4.2, 3.06) },
  { id: "drone3", way: "glide", place: fromDronePad(14.7, -0.2, 1.74) },
  { id: "drone4", way: "hang", place: fromDronePad(15, -1.5, 2.91) },
  { id: "drone5", way: "glide", place: fromDronePad(17.9, 1.5, 3.06) },
  { id: "drone6", way: "glide", place: fromDronePad(20.5, -8.5, 2.49) },
  { id: "drone7", way: "hang", place: fromDronePad(21.2, 5.4, 1.78) },
  { id: "drone8", way: "hang", place: fromDronePad(23.2, -5.3, 2.6) },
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
  const drones = PLAYGROUND_DRONES.map((drone): TargetState => ({
    id: drone.id,
    kind: "drone",
    position: [...drone.place],
    facingYaw: 0,
    radius: 0,
    hitUntil: 0,
    disabled: false,
    hp: TARGET_HEALTH,
    maxHp: TARGET_HEALTH,
    respawnMs: DRONE_RESPAWN_MS,
  }));
  return [...bots, ...drones];
}
