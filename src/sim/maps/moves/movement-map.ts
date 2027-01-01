import { createMoveWorld, type MoveCircle, type MoveRamp, type MoveWorld, type Rect } from "../../movement/world";

/**
 * What a movement map is: plain data without three or React. Metres; the player
 * looks along -Z at yaw 0. Collision comes only from here, never from what is drawn.
 */

/** What a block is for. It decides how it looks, nothing else. */
export type BlockUse =
  /** One runs and lands on it. */
  | "way"
  /** Hands or feet go on it: climb, kick, pull up. */
  | "touch"
  /** Under it only in a slide. */
  | "bar"
  /** Only there to be run round, to be kicked off, or to hold the rest up. */
  | "wall";

export type MapBlock = Rect & { minY: number; maxY: number; use: BlockUse; noClimb: boolean };

/** Yaw in degrees, 0 is -Z and 90 is -X. */
export type MapPlace = { x: number; y: number; z: number; yaw: number };

/** A checkpoint: passed in this order, standing in it with the feet at least `minY` high. */
export type Gate = Rect & {
  /** What the leg that ends here is called. */
  name: string;
  minY: number;
  /** Where one stands again after a fall. */
  back: MapPlace;
  /** Feet lower than this on the next leg: fallen. */
  fallY: number;
};

export type MovementMapId = "inlet" | "standpipe";
export type Medal = "bronze" | "silver" | "gold";

export type MovementMap = {
  id: MovementMapId;
  /** Times and ghosts of another version do not count: up with every change of a block, a gate or a place. */
  version: number;
  name: string;
  /** In one sentence. */
  idea: string;
  level: "easy" | "medium" | "hard";
  size: "short" | "long";
  blocks: readonly MapBlock[];
  ramps: readonly MoveRamp[];
  /** Round, from the ground to the roof. Nobody kicks off them. */
  pipes: readonly MoveCircle[];
  /** The first one is the start: the clock runs from the moment he leaves it. The last one is the finish. */
  gates: readonly Gate[];
  /** Seconds. */
  medalsS: Readonly<Record<Medal, number>>;
  /** The hall it stands in, and the water in it. */
  hall: Rect & { roofY: number };
  waterY: number;
};

/** The ground under the water. Nobody gets there: he has fallen long before. */
const BED_UNDER_WATER = 3;

export const bedOf = ({ waterY }: MovementMap) => waterY - BED_UNDER_WATER;

/** A block from its plan, its top and how thick it is. */
export const slab = (
  minX: number, maxX: number, minZ: number, maxZ: number, top: number, thick = 0.6, use: BlockUse = "way",
): MapBlock => ({ minX, maxX, minZ, maxZ, minY: top - thick, maxY: top, use, noClimb: false });

/** One nobody gets on top of. Kicks off it are fine. */
export const wall = (minX: number, maxX: number, minZ: number, maxZ: number, minY: number, maxY: number): MapBlock =>
  ({ minX, maxX, minZ, maxZ, minY, maxY, use: "wall", noClimb: true });

const middle = (min: number, max: number) => (min + max) / 2;

/** What the movement and the game's own map take for a block. */
export const centerAndSize = ({ minX, maxX, minY, maxY, minZ, maxZ }: Rect & { minY: number; maxY: number }) => ({
  center: [middle(minX, maxX), middle(minY, maxY), middle(minZ, maxZ)] as [number, number, number],
  size: [maxX - minX, maxY - minY, maxZ - minZ] as [number, number, number],
});

/** A kick needs a wall he touches. The walls of the hall stand this much behind the edge of the map, so they give none. */
const BEHIND_EDGE = 0.1;
const WALL_THICK = 1;

/**
 * The walls of the hall: he runs along them, and only the yellow walls on the way can be kicked off.
 * Else there would be a second way round most of the legs.
 */
export function hallWalls(map: MovementMap): MapBlock[] {
  const { minX, maxX, minZ, maxZ, roofY } = map.hall;
  const near = BEHIND_EDGE;
  const far = near + WALL_THICK;
  const bed = bedOf(map);
  return [
    wall(minX - far, minX - near, minZ - far, maxZ + far, bed, roofY), wall(maxX + near, maxX + far, minZ - far, maxZ + far, bed, roofY),
    wall(minX - near, maxX + near, minZ - far, minZ - near, bed, roofY), wall(minX - near, maxX + near, maxZ + near, maxZ + far, bed, roofY),
  ];
}

/** The world a run is played in, for the check in Node. The game makes the same one from the map's volumes. */
export const createMapWorld = (map: MovementMap): MoveWorld => createMoveWorld({
  blockingVolumes: [...map.blocks, ...hallWalls(map)].map((block) => ({ ...centerAndSize(block), noClimb: block.noClimb })),
  walkableSurfaces: [{ kind: "slab", ...hallFloor(map) }, ...map.ramps.map((ramp) => ({ kind: "ramp" as const, ...ramp }))],
  collisionCircles: map.pipes,
  bounds: map.hall,
});

export const hallFloor = (map: MovementMap): Rect & { y: number } => {
  const { minX, maxX, minZ, maxZ } = map.hall;
  return { minX, maxX, minZ, maxZ, y: bedOf(map) };
};

/** From the best down. */
const MEDALS: readonly Medal[] = ["gold", "silver", "bronze"];

/** The best medal a time is good for, or null. */
export const medalFor = (map: MovementMap, timeS: number): Medal | null =>
  MEDALS.find((medal) => timeS <= map.medalsS[medal]) ?? null;

/** The next better one than this time has (none yet: bronze), or null with gold. */
export function nextMedal(map: MovementMap, timeS: number | null): Medal | null {
  const has = timeS === null ? -1 : MEDALS.findIndex((medal) => timeS <= map.medalsS[medal]);
  return has < 0 ? "bronze" : MEDALS[has - 1] ?? null;
}
