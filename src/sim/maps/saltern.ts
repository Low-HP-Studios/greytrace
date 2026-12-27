import { createMoveWorld, type MoveWorld, type Rect } from "../movement/world";

/**
 * Saltern, an old salt works by the sea: the first map made for two teams, 3
 * against 3 up to 5 against 5. Plain numbers in metres and nothing else, so a
 * server can load the same file. Collision comes only from here, never from what
 * is drawn. x goes right (east), z down (south), the sea is in the north.
 *
 *      z -25  ______ rope, open sea _______________________________
 *            |store|   pan 1   | salt |  pan 2  tank  pan 3 ...
 *      z -10 |_____|  ---- sluice wall ----   --- ----
 *            | west   the yard      steps [ pump deck ] steps     east
 *      z 11  |_____   ____________            ____________      _____|
 *            |store|  | west shed |   court   | east shed |     |store|
 *      z 25  |_____|__|___________|___________|___________|_____|_____|
 *          x -40                      0                            40
 *
 * The west half is written down, the east half is its mirror image. Three lanes: the
 * pans for far guns, the pumps for middle ones, sheds and court for close ones.
 */

/** A server and a player with different numbers do not play together: count it up with every change below. */
export const SALTERN_VERSION = 2;

export type SalternKind =
  /** Salt stores, 4 m: nobody gets on or over. */
  | "building"
  /** 3.2 m, closed from the ground. */
  | "wall" | "shed"
  /** 2.3 m, hides a standing player. */
  | "high" | "sluice" | "tank"
  /** 1.1 m: a sprint goes over by itself. */
  | "low" | "gate" | "rail" | "salt"
  /** 0.8 m, the foot of a window. */
  | "sill"
  /** 2.4 m, climbed from its sides or by the steps. */
  | "deck" | "step"
  /** The deck beside the tunnel: closed, or one could pull himself up through the tunnel's ceiling. Wide enough to stand on. */
  | "lining"
  /** The pump house on the deck, with its roof: a jump off the rail must not end on it. */
  | "pumps"
  /** The drying table in the court: slide under it, jump on it. Its ends are closed, for the reason of the lining. */
  | "table" | "tableEnd";

export type SalternBlock = Rect & {
  kind: SalternKind;
  minY: number;
  maxY: number;
  /** Nobody climbs it. */
  noClimb: boolean;
  /** The part of a step that its higher neighbours leave free: only that is drawn. */
  shown?: Rect;
};

export const SALTERN_BOUNDS: Rect = { minX: -40, maxX: 40, minZ: -25, maxZ: 25 };
/** The bottom of the pans. The sea runs into them, 22 cm deep: one walks in and out without a jump. */
export const PAN_Y = -0.28;

const HEIGHT: Record<SalternKind, number> = {
  building: 4, wall: 3.2, shed: 3.2, high: 2.3, sluice: 2.3, tank: 2.3, low: 1.1, gate: 1.1, rail: 1.1, salt: 1.1, sill: 0.8, deck: 2.4,
  step: 0, lining: 2.4, pumps: 3.3, table: 0.3, tableEnd: 1.6,
};
const CLOSED: ReadonlySet<SalternKind> = new Set(["building", "wall", "shed", "high", "sluice", "tank", "pumps", "lining", "tableEnd"]);

/** `minY`: where it stands. A gate stands on the bottom of a pan, its top is that of other low cover. */
const block = (kind: SalternKind, minX: number, maxX: number, minZ: number, maxZ: number, minY = 0, maxY = minY + HEIGHT[kind]): SalternBlock =>
  ({ kind, minX, maxX, minZ, maxZ, minY, maxY, noClimb: CLOSED.has(kind) });

const mirrorRect = <T extends Rect>(rect: T): T => ({ ...rect, minX: -rect.maxX, maxX: -rect.minX });
const mirror = (it: SalternBlock): SalternBlock => ({ ...mirrorRect(it), ...(it.shown ? { shown: mirrorRect(it.shown) } : {}) });

const STEPS_UNDER = 0.5;

/**
 * Steps in place of a ramp: solid from every side, and a sprint, a slide and a bot
 * take them like flat ground. Each one reaches in under all higher ones, because a
 * top less than 1.1 m deep cannot be stood on. The last ones reach in under what they
 * lead to for the same reason: without that the player hopped over the top step.
 */
function stepsUp(minX: number, maxX: number, minZ: number, maxZ: number, top: number, count: number): SalternBlock[] {
  return Array.from({ length: count }, (_, i) => {
    const from = minX + ((maxX - minX) * i) / count;
    const to = minX + ((maxX - minX) * (i + 1)) / count;
    return { ...block("step", from, maxX + STEPS_UNDER, minZ, maxZ, 0, (top * (i + 1)) / count), shown: { minX: from, maxX: to, minZ, maxZ } };
  });
}

const WEST: readonly SalternBlock[] = [
  // Salt stores in the corners, and the screen before the spawn with a low window.
  block("building", -40, -32.5, -25, -13), block("building", -40, -32.5, 13, 25),
  block("wall", -33, -32.5, -8, -1.5), block("wall", -33, -32.5, 1.5, 8), block("sill", -33, -32.5, -1.5, 1.5),
  block("high", -29.3, -28.7, -2.4, 2.4), block("wall", -29.3, -28.7, 7.2, 10.4), block("high", -29.3, -28.7, -11, -7.6),
  block("high", -32.5, -30.4, 12.4, 13),
  // The sluice wall between the yard and the pans.
  block("sluice", -28, -18.5, -10, -9.5), block("sluice", -14, -4.5, -10, -9.5),
  // The yard. The last two cut the long lines past the deck and cover both mouths of the tunnel.
  block("low", -23.6, -23, -7, -3.6), block("low", -21.5, -20.9, 5.4, 8.8), block("high", -14.6, -14, -9.5, -6.6),
  block("high", -3.4, -2.8, -8.7, -5.9), block("wall", -11, -10.4, 7.6, 11),
  // The pump deck: solid left and right of the tunnel.
  block("deck", -8, -2.7, -5, 5), block("lining", -2.7, -1.5, -5, 5), ...stepsUp(-17, -8, 1, 4, 2.4, 12),
  block("rail", -6.6, -3.2, -4.8, -4.2, 2.4), block("rail", -6.6, -3.2, 4.2, 4.8, 2.4),
  // The pans: stacked salt on the ridge, sluice gates in the water, low cover on the walkway.
  block("salt", -17, -14.5, -20.4, -17.6),
  block("gate", -24.1, -23.5, -21.4, -18.4, -0.3, 1.1), block("gate", -8.5, -7.9, -19.2, -16.2, -0.3, 1.1),
  block("low", -21.6, -21, -13.6, -11.4),
  // The drying shed: door in the west, door in the east further south, window to the yard.
  block("shed", -28, -27.6, 11, 15), block("shed", -28, -27.6, 18, 25),
  block("shed", -27.6, -21, 11, 11.4), block("sill", -21, -17.5, 11, 11.4), block("shed", -17.5, -11, 11, 11.4),
  block("shed", -11.4, -11, 11.4, 19), block("shed", -11.4, -11, 22, 25),
  block("high", -20.6, -20, 16, 20), block("salt", -16.6, -13.4, 15.2, 15.8), block("salt", -25, -24.4, 20.6, 23.8),
  // The court.
  block("low", -7.6, -4.4, 10, 10.6), block("tableEnd", -6.2, -5, 14, 17),
];

const MIDDLE: readonly SalternBlock[] = [
  // The deck over the tunnel, with the pump house on it.
  block("deck", -1.5, 1.5, -5, 5, 2.05, 2.4), block("pumps", -1.2, 1.2, -1.8, 1.8, 2.4),
  block("tank", -1.2, 1.2, -20.5, -17.5), block("high", -0.3, 0.3, -13.4, -10.8),
  block("table", -5, 5, 14, 17, 1.3), block("high", -0.3, 0.3, 19, 23),
];

const { minX: W, maxX: E, minZ: N, maxZ: S } = SALTERN_BOUNDS;
/** They stand outside the bounds: nobody can ever be on the far side of one. */
const OUTER: readonly SalternBlock[] = [
  block("wall", W - 0.5, W, N, S), block("wall", E, E + 0.5, N, S), block("wall", W - 0.5, E + 0.5, S, S + 0.5),
];

export const SALTERN_BLOCKS: readonly SalternBlock[] = [...OUTER, ...WEST, ...WEST.map(mirror), ...MIDDLE];

const WEST_PANS: readonly Rect[] = [
  { minX: -30, maxX: -17, minZ: -23.5, maxZ: -14 }, { minX: -14.5, maxX: -1.2, minZ: -23.5, maxZ: -14 },
];
export const SALTERN_PANS: readonly Rect[] = [...WEST_PANS, ...WEST_PANS.map(mirrorRect)];

export type Team = 0 | 1;
/** `team` 0 starts in the west and looks east (yaw -90 degrees), 1 the other way. */
export type Spawn = { id: string; team: Team; x: number; y: number; z: number; yaw: number };

const WEST_SPAWNS: readonly (readonly [number, number])[] = [[-38, 0], [-36, -2.8], [-36, 2.8], [-38, -5.5], [-38, 5.5]];
export const SALTERN_SPAWNS: readonly Spawn[] = WEST_SPAWNS.flatMap(([x, z], i): Spawn[] => [
  { id: `west${i + 1}`, team: 0, x, y: 0, z, yaw: -Math.PI / 2 }, { id: `east${i + 1}`, team: 1, x: -x, y: 0, z, yaw: Math.PI / 2 },
]);

/** The places players call by name, so signs, call-outs and later zones say the same. The first that holds a point counts. */
export type Place = Rect & { name: string; minY: number; maxY: number };
const place = (name: string, minX: number, maxX: number, minZ: number, maxZ: number, minY = -1, maxY = 20): Place =>
  ({ name, minX, maxX, minZ, maxZ, minY, maxY });
export const SALTERN_PLACES: readonly Place[] = [
  place("Deck", -8, 8, -5, 5, 2), place("Tunnel", -1.5, 1.5, -5, 5, -1, 2),
  place("West", -40, -32.5, -13, 13), place("East", 32.5, 40, -13, 13),
  place("West shed", -28, -11, 11, 25), place("East shed", 11, 28, 11, 25), place("Court", -11, 11, 11, 25),
  place("West pans", -32.5, 0, -25, -10), place("East pans", 0, 32.5, -25, -10),
  place("West yard", -32.5, 0, -10, 25), place("East yard", 0, 32.5, -10, 25),
];
export const placeAt = (x: number, y: number, z: number): Place | null =>
  SALTERN_PLACES.find((it) => x >= it.minX && x <= it.maxX && z >= it.minZ && z <= it.maxZ && y >= it.minY && y <= it.maxY) ?? null;

/** Where the bots walk to: feet positions in all lanes, on both sides; on the deck one on each long side. */
const WEST_GOALS: readonly (readonly [number, number, number])[] = [
  [-4, 2.4, 2], [-26, 0, -3], [-10, PAN_Y, -16], [-26, PAN_Y, -16], [-18, 0, 20], [-24, 0, 13], [-7, 0, 22], [-20, 0, 1],
];
export const SALTERN_GOALS: readonly (readonly [number, number, number])[] = [
  ...WEST_GOALS, ...WEST_GOALS.map(([x, y, z]) => [-x, y, y > 0 ? -z : z] as const),
  [0, 0, 3], [0, 0, 12.5], [0, 0, -22.5],
];

/** The flat ground `area` without the pans, as strips. */
export function groundAround(area: Rect, holes: readonly Rect[]): Rect[] {
  let rects: Rect[] = [{ minX: area.minX, maxX: area.maxX, minZ: area.minZ, maxZ: area.maxZ }];
  for (const hole of holes) {
    rects = rects.flatMap((r) => {
      if (hole.maxX <= r.minX || hole.minX >= r.maxX || hole.maxZ <= r.minZ || hole.minZ >= r.maxZ) return [r];
      const minZ = Math.max(r.minZ, hole.minZ);
      const maxZ = Math.min(r.maxZ, hole.maxZ);
      return [
        { ...r, maxZ: minZ }, { ...r, minZ: maxZ },
        { minX: r.minX, maxX: Math.max(r.minX, hole.minX), minZ, maxZ }, { minX: Math.min(r.maxX, hole.maxX), maxX: r.maxX, minZ, maxZ },
      ].filter((q) => q.maxX - q.minX > 1e-6 && q.maxZ - q.minZ > 1e-6);
    });
  }
  return rects;
}

export type SalternFloor = Rect & { kind: "slab"; y: number };
/** All floors on a flat land: its ground, and the bottoms of the pans. */
export const salternFloors = (land: Rect): SalternFloor[] => [
  ...groundAround(land, SALTERN_PANS).map((rect) => ({ kind: "slab" as const, ...rect, y: 0 })),
  ...SALTERN_PANS.map((rect) => ({ kind: "slab" as const, ...rect, y: PAN_Y })),
];

type Box = Rect & { minY: number; maxY: number };
export const centerAndSize = ({ minX, maxX, minY, maxY, minZ, maxZ }: Box) => ({
  center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2] as [number, number, number],
  size: [maxX - minX, maxY - minY, maxZ - minZ] as [number, number, number],
});

/** The map as everything that moves on it meets it. */
export const createSalternWorld = (): MoveWorld => createMoveWorld({
  blockingVolumes: SALTERN_BLOCKS.map((it) => ({ ...centerAndSize(it), noClimb: it.noClimb })),
  walkableSurfaces: salternFloors(SALTERN_BOUNDS),
  bounds: SALTERN_BOUNDS,
});
