import { COURSE_BLOCKS, COURSE_RAMPS } from "./lab-course";
import type { MoveBox, MoveRamp, MoveWorld } from "./world";

/**
 * The blocks and ramps of the movement lab. The Node lab runs on them
 * (`LAB_WORLD`), and the game draws the same ones and stands them in the
 * player's way (scene/lab/lab-layout.ts). Everything but the course is run
 * toward -Z. Places are a promise to scripts: never move one, only add.
 * "Face" is the z of the side a player runs at.
 */

export type LabBlock = MoveBox & { look: "wall" | "cover" };

const block = (
  minX: number, maxX: number, minZ: number, maxZ: number, height: number,
  { base = 0, look = "cover", noClimb = false }: { base?: number; look?: LabBlock["look"]; noClimb?: boolean } = {},
): LabBlock => ({ minX, maxX, minZ, maxZ, minY: base, maxY: base + height, look, noClimb });

/** Depth of a wall and of a block. */
export const THIN = 0.45;
export const DEEP = 3;
/** 3 m wide, its face at `face`. */
const hurdle = (x: number, face: number, height: number, depth = THIN) =>
  block(x - 1.5, x + 1.5, face - depth, face, height);
const wall = { look: "wall" } as const;

/** The ledge boost: from the first block over the gap to the next, 2 m up. */
export const LEDGE = { x: -48.4, face: 32, height: 2, depth: 1.5, gap: 9.5 } as const;
/** The lane and the line of the turn in the air. */
export const AIR_TURN = { x: 73.2, line: 24 } as const;

const GAPS = [{ x: 48, gap: 4.4 }, { x: 53, gap: 6 }, { x: 58, gap: 8.2 }];

export const LAB_BLOCKS: readonly LabBlock[] = [
  // Hills: up, a flat top, down again (H1 to H3).
  block(-37, -32, 44, 50, 3), block(-30, -25, 42, 48, 2),
  // Row 1, faces at z 48 (O1 to O7).
  hurdle(-20, 48, 0.3), hurdle(-15, 48, 0.5), hurdle(-10, 48, 0.8), hurdle(-5, 48, 1.1), hurdle(0, 48, 1.3),
  hurdle(5, 48, 1, DEEP), hurdle(10, 48, 1.6, DEEP),
  // The low roof with its sides (O8).
  block(13.5, 16.5, 44, 48, 0.3, { base: 1.3 }), block(13.2, 13.5, 44, 48, 1.6), block(16.5, 16.8, 44, 48, 1.6),
  // Row 2, faces at z 24 (T1 to T7), and the stairs (T8).
  hurdle(-20, 24, 1.8), hurdle(-15, 24, 2.2), hurdle(-10, 24, 2, DEEP), hurdle(-5, 24, 2.5, DEEP),
  hurdle(0, 24, 3, DEEP), hurdle(5, 24, 3.5, DEEP), hurdle(10, 24, 4, DEEP),
  ...Array.from({ length: 10 }, (_, i) => block(13.5, 16.5, 18, 24 - i * 0.4, (i + 1) * 0.2)),
  // Bounce wall (W), the pair (P1), the gate (P2 to P4), and the one nobody climbs (T9).
  block(22, 44, 43, 44, 6, wall),
  block(24, 24.4, 16, 30, 6, wall), block(27.8, 28.2, 16, 30, 6, wall),
  block(33, 33.4, 16, 30, 6, wall), block(36.6, 40.6, 16, 30, 3.85, wall),
  block(43.2, 45.8, 21, 24, 2.3, { noClimb: true }),
  // Gaps between platforms 2.4 high (G).
  ...GAPS.flatMap(({ x, gap }) => [block(x, x + 3, 48, 62, 2.4), block(x, x + 3, 40 - gap, 48 - gap, 2.4)]),
  // The flow line (F1).
  block(65, 69, 53.55, 54, 0.8), block(65, 69, 42, 46, 0.3, { base: 1.3 }), block(65, 69, 30, 34, 1),
  block(65, 69, 23.55, 24, 1.1),
  // A roof 2.2 up: room to run, none to jump (E4).
  block(-11.5, -8.5, 65, 69, 0.3, { base: 2.2 }), block(-11.8, -11.5, 65, 69, 2.5), block(-8.5, -8.2, 65, 69, 2.5),
  // Big steps, each half a metre over the last (S1).
  ...[0.3, 0.8, 1.3, 1.8].map((height, i) => block(73, 77, 46 - i * 2.5, 48.5 - i * 2.5, height)),
  // A doorway between two corners and the wall behind it (K1).
  block(48, 52.5, 21.5, 22, 2.3, { noClimb: true }), block(56.5, 61, 21.5, 22, 2.3, { noClimb: true }),
  block(48, 61, 14, 14.5, 3, { ...wall, noClimb: true }),
  // Round a corner in the air: the wall ahead and the one to turn round (A1 to A3).
  block(71, 80, 20, 20.5, 3, { ...wall, noClimb: true }), block(74.6, 80, 24.4, 24.9, 2.3, { noClimb: true }),
  // Up, and thrown on to the far one (L1 to L3).
  hurdle(LEDGE.x, LEDGE.face, LEDGE.height, LEDGE.depth),
  hurdle(LEDGE.x, LEDGE.face - LEDGE.depth - LEDGE.gap, LEDGE.height, DEEP),
  ...COURSE_BLOCKS,
];

export const LAB_RAMPS: readonly MoveRamp[] = [
  { minX: -37, maxX: -32, minZ: 50, maxZ: 62, startY: 3, endY: 0, axis: "z" },
  { minX: -37, maxX: -32, minZ: 32, maxZ: 44, startY: 0, endY: 3, axis: "z" },
  { minX: -30, maxX: -25, minZ: 48, maxZ: 62, startY: 2, endY: 0, axis: "z" },
  { minX: -30, maxX: -25, minZ: 28, maxZ: 42, startY: 0, endY: 2, axis: "z" },
  ...GAPS.map(({ x }) => ({ minX: x, maxX: x + 3, minZ: 62, maxZ: 72, startY: 2.4, endY: 0, axis: "z" as const })),
  ...COURSE_RAMPS,
];

/** The lab on an endless floor, for Node. In the game it stands on a beach (MOVEMENT_LAND in scene/beach/land.ts). */
export const LAB_WORLD: MoveWorld = {
  boxes: LAB_BLOCKS,
  ramps: LAB_RAMPS,
  floors: [{ minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity, y: 0 }],
  pads: [], circles: [], bounds: null, lowest: 0,
};

/** Where the feet leave the ground on the jump strip, and its middle. */
export const JUMP_STRIP = { x: -48, line: 50 } as const;
