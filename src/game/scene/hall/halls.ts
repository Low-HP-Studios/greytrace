/**
 * The three halls of the range as plain numbers: each lies where its area always
 * lay (playground/layout.ts), with a roof over it. What stands in them besides
 * targets and cover, and what is solid of it. Nothing here knows three or React.
 *
 *      drones            targets            bots
 *    x -78..-34        x -33.5..33.5      x 34..78
 *   ____________                         ____________
 *  |            |______________________ |            |     all shoot toward -Z
 *  |            |                      ||            |
 *  |=============[ ]==================[ ]============|     firing line, z 0
 *  |____________[ ]____________________[ ]___________|     z 9: switches, benches, window
 */

export type HallId = "drones" | "range" | "bots";

export type Hall = {
  id: HallId;
  /** Which number the light of this hall has in the shader (hall-shader.ts). */
  index: 0 | 1 | 2;
  minX: number;
  maxX: number;
  /** The face of the bullet trap. */
  minZ: number;
  /** The wall behind the shooter. */
  maxZ: number;
};

export const HALL_HEIGHT = 7;
/** Between two halls, and around all of them. */
export const HALL_WALL = 0.5;
export const HALL_BACK_Z = 9;

export const HALLS: readonly Hall[] = [
  { id: "drones", index: 0, minX: -78, maxX: -34, minZ: -40, maxZ: HALL_BACK_Z },
  { id: "range", index: 1, minX: -33.5, maxX: 33.5, minZ: -76, maxZ: HALL_BACK_Z },
  { id: "bots", index: 2, minX: 34, maxX: 78, minZ: -38, maxZ: HALL_BACK_Z },
];

export const getHall = (id: HallId): Hall => HALLS.find((hall) => hall.id === id) ?? HALLS[1];
export const middleOf = ({ minX, maxX }: Hall) => (minX + maxX) / 2;

/** The way from one hall to the next, behind the firing line. */
export const DOORWAY = { minZ: 2, maxZ: 7, height: 3.4 } as const;
/** The walls that have one: their middles. */
export const DOORWAY_WALLS = [-33.75, 33.75] as const;

// ── Lamps ─────────────────────────────────────────────────────

/** Lines of light along the hall, this far apart, in tubes of 5 m from one baffle to the next. */
export const LAMPS = {
  gapX: 8,
  gapZ: 5,
  /** The middle of the first row, behind the shooter; the others follow toward the targets. */
  firstZ: 5,
  length: 4.7,
  y: 6,
  halfWidth: 0.09,
} as const;

/** The lines of a hall by x. */
export function lampLines({ minX, maxX }: Hall): number[] {
  const middle = (minX + maxX) / 2;
  const reach = (maxX - minX) / 2 - 1;
  const lines: number[] = [];
  for (let i = -8; i < 8; i += 1) {
    const x = (i + 0.5) * LAMPS.gapX;
    if (Math.abs(x) <= reach) lines.push(middle + x);
  }
  return lines;
}

/** How many rows of tubes a hall has: they come on one after another. */
export const lampRows = ({ minZ }: Hall) => Math.floor((LAMPS.firstZ - minZ - 2) / LAMPS.gapZ) + 1;

// ── What stands behind the line ───────────────────────────────

export type Footprint = { minX: number; maxX: number; minZ: number; maxZ: number; height: number };

/** The board with the switches on the wall behind the shooter, and the cabinet under it. */
export const SWITCHES = {
  /** From one plate to the next. */
  gap: 1.02,
  y: 1.52,
  z: HALL_BACK_Z - 0.12,
  cabinet: { height: 0.78, depth: 0.42 },
} as const;

/** The plates on the board of each hall. The last two are about its challenge and stand apart from the others. */
export const SWITCH_COUNT: Record<HallId, number> = { range: 3, bots: 5, drones: 3 };
const APART = 0.5;
/** The cabinet under them has whole doors only. */
const DOOR_WIDTH = 0.6;
/** From the first plate to the last, in steps of `gap`. */
const switchSpan = (hall: Hall) => SWITCH_COUNT[hall.id] - 1 + APART;

/** The plates of a hall side by side, by x: the last one first, because one reads them with the range behind him. */
export function switchPlace(hall: Hall, index: number): number {
  const step = SWITCH_COUNT[hall.id] - 1 - index;
  return middleOf(hall) + (step + (step > 1 ? APART : 0) - switchSpan(hall) / 2) * SWITCHES.gap;
}

export type FurnitureKind = "cabinet" | "bench" | "lockers" | "shelf" | "table";
/** Something against the back wall: solid as one block, drawn in detail by hall-pieces.ts. */
export type Furniture = Footprint & { kind: FurnitureKind; hall: HallId };

/** Under twice the player's radius: on a deeper one he who lands close to the wall slides toward it and stays up there. */
const DEPTH: Record<FurnitureKind, number> = { cabinet: 0.42, bench: 0.5, lockers: 0.5, shelf: 0.5, table: 0.66 };
const HEIGHT: Record<FurnitureKind, number> = { cabinet: 0.78, bench: 0.46, lockers: 1.95, shelf: 2.1, table: 0.92 };

function against(hall: Hall, kind: FurnitureKind, at: number, width: number): Furniture {
  const x = middleOf(hall) + at;
  return {
    kind, hall: hall.id, minX: x - width / 2, maxX: x + width / 2, minZ: HALL_BACK_Z - DEPTH[kind], maxZ: HALL_BACK_Z, height: HEIGHT[kind],
  };
}

export const FURNITURE: readonly Furniture[] = HALLS.flatMap((hall) => {
  const near = [
    against(hall, "cabinet", 0, Math.round((switchSpan(hall) * SWITCHES.gap + 1.3) / DOOR_WIDTH) * DOOR_WIDTH),
    against(hall, "bench", -9.6, 3.2),
    against(hall, "bench", 9.6, 3.2),
    against(hall, "lockers", -14.6, 3.6),
    against(hall, "shelf", 14.4, 2.8),
  ];
  // The big hall is half as wide again.
  if (hall.id !== "range") return near;
  return [...near, against(hall, "table", -21.5, 3.4), against(hall, "bench", 21, 3.2), against(hall, "lockers", 26, 3), against(hall, "shelf", -27, 2.8)];
});

/** To run over and along: a low rail, a block to stand on, a wall to kick off. */
export type RunPiece = Footprint & { kind: "rail" | "block" | "wall"; hall: HallId };

/** Across the straight way from hall to hall, with room to walk by on both sides. */
const RUN_Z = { minZ: 3.3, maxZ: 5.7 } as const;

/**
 * Behind the line, so no shot is in their way, and far from where he starts.
 * From the big hall a boost off a rail leads through the way to the next one,
 * among the drones off the block toward the end wall, among the bots along the wall.
 */
export const RUN_PIECES: readonly RunPiece[] = [
  { kind: "rail", hall: "range", minX: -14.2, maxX: -13.75, ...RUN_Z, height: 0.9 },
  { kind: "rail", hall: "range", minX: 13.75, maxX: 14.2, ...RUN_Z, height: 0.9 },
  { kind: "block", hall: "drones", minX: -46.6, maxX: -43.4, ...RUN_Z, height: 1.2 },
  { kind: "rail", hall: "drones", minX: -67.2, maxX: -66.75, ...RUN_Z, height: 0.9 },
  { kind: "rail", hall: "bots", minX: 44.2, maxX: 44.65, ...RUN_Z, height: 0.9 },
  { kind: "wall", hall: "bots", minX: 64, maxX: 69, minZ: 5.5, maxZ: 5.9, height: 3.2 },
];

/** What the feet stand on: rubber mats behind the line, concrete before it, the default step on a cover. */
export function hallStepAt(feetY: number, z: number): "rubber" | "concrete" | "default" {
  if (feetY > 0.02) return "default";
  return z > 0 ? "rubber" : "concrete";
}

/** Which hall a place lies in: the walls between them stand at the same x everywhere. */
export function hallAt(x: number): Hall {
  return x < DOORWAY_WALLS[0] ? HALLS[0] : x > DOORWAY_WALLS[1] ? HALLS[2] : HALLS[1];
}
