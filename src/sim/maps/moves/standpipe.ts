import { slab, wall, type MapBlock, type MovementMap } from "./movement-map";

/**
 * STANDPIPE, hard and short: a square shaft with a thick pipe in its middle. Eight legs go round
 * the pipe and up, each asks for one move that nothing easier replaces. In metres, with empty hands: a sprint
 * jump gets 11.3 far with the last moment of the edge and the far one caught, a slide-jump 14.3, a
 * climb 3.6 high. Nobody kicks off the walls of the hall or the pipe (movement-map.ts): where a kick is
 * asked for a yellow wall stands beside the way. tests/moves-sweeps.mjs looks for easier ways.
 *
 *        leg 2 and 7 (north, -Z)
 *      +--------------------------+
 *      | NW                    NE |
 *      |       +----------+       |  leg 3
 *  leg 1, 5, 6 |   pipe   |       |  and 8
 *      |       +----------+       |
 *      | SW (start)            SE |
 *      +--------------------------+
 *              leg 4 (south)
 */

const HALF = 16;
/** Corners are 7 m square, the pipe 8 m. */
const IN = 9;
const PIPE = 4;
const WATER = -4;
const ROOF = 24;
const WEST = { minX: -HALF, maxX: -IN };
const EAST = { minX: IN, maxX: HALF };

const west = (fromZ: number, toZ: number, top: number) => slab(WEST.minX, WEST.maxX, toZ, fromZ, top);
const north = (fromX: number, toX: number, top: number) => slab(fromX, toX, -HALF, -IN, top);
/** The side of the cell of leg 5 that is open. */
const DOOR = -13.1;
/** The posts of leg 4: too short to stop on in a run, so one hops on. They stand in the water. */
const POST = 0.9;
const post = (x: number, top: number) => slab(x - POST, x + POST, 12.5 - POST, 12.5 + POST, top, top - WATER + 2);

const BLOCKS: readonly MapBlock[] = [
  // Leg 1, the long jump: 12 m, half a metre up. Only out of a slide.
  west(HALF, 8, 0), west(-4, -HALF, 0.5), slab(-IN, -3.8, -HALF, -IN, 0.5),
  // Leg 2, the boost: over a thin wall of 2.2 m, jump again on its top, and 8 m over the water.
  slab(-4.6, -3.8, -HALF, -IN + 3, 2.7, 2.2, "touch"), north(4.2, HALF, 3),
  // Leg 3, the high kick: 3.9 m up, off the yellow wall. A climb ends at 3.6.
  slab(IN, 12.6, -4, 5, 6.9, 4.5, "way"), slab(12.6, HALF, -IN, 5, 3), slab(11, EAST.maxX, 5, HALF, 6.9),
  { ...wall(HALF - 0.4, HALF, -6, 5, 2.4, 9), use: "touch" },
  // Leg 4, the hops: three posts, 5.2 m from one to the next, each a bit higher.
  post(4.7, 7.1), post(-0.5, 7.3), post(-5.7, 7.5),
  // Leg 5, the corner: off the edge, past the fin, and in through the door behind it.
  slab(-HALF, -8, 9, HALF, 7.8), wall(-HALF, -9.5, 7.2, 7.6, 5, 13), slab(-HALF, DOOR, -4, 7.2, 7.4), wall(DOOR - 0.4, DOOR, -4, 4, 7.4, 13),
  // Leg 6, the climb: 3.4 m.
  slab(-HALF, WEST.maxX, -HALF, -4, 10.8, 3.6, "touch"),
  // Leg 7, under the bar and out: 12 m.
  { ...slab(-10.4, -9.6, -HALF, -IN + 1, 12.5, 0.4), use: "bar", noClimb: true }, wall(-10.4, -9.6, -HALF, -IN + 1, 12.5, 17),
  north(-IN, -7.4, 10.8), north(4.3, HALF, 11.2),
  // Leg 8, the last one: over a thin wall, the boost, and off the yellow wall on the way. That wall starts
  // as far off and as high as a boost comes: nearer or lower, a slide-jump reaches it too and does without.
  slab(3.5, HALF, -IN, -8.2, 13.2, 2.6, "touch"), slab(EAST.minX, EAST.maxX, 5.5, HALF, 13.6),
  { ...wall(HALF - 0.4, HALF, -2.5, 5.5, 12.6, 17), use: "touch" },
];

const fall = (y: number) => y - 2.2;

export const STANDPIPE: MovementMap = {
  id: "standpipe", version: 1, name: "Standpipe", idea: "Straight up a shaft. Eight legs, and nothing easier gets past any of them.",
  level: "hard", size: "short",
  blocks: BLOCKS, ramps: [], pipes: [{ x: 0, z: 0, radius: PIPE }],
  gates: [
    { name: "Start", ...WEST, minZ: 10, maxZ: HALF, minY: -0.1, back: { x: -12.5, y: 0, z: 14.5, yaw: 0 }, fallY: fall(0) },
    { name: "The long jump", ...WEST, minZ: -HALF, maxZ: -5, minY: 0.4, back: { x: -14, y: 0.5, z: -12.5, yaw: -90 }, fallY: fall(0.5) },
    { name: "The boost", minX: 5, maxX: HALF, minZ: -HALF, maxZ: -IN, minY: 2.9, back: { x: 12.5, y: 3, z: -14.5, yaw: 180 }, fallY: fall(3) },
    { name: "The high kick", minX: 11, maxX: HALF, minZ: 5, maxZ: HALF, minY: 6.8, back: { x: 14.5, y: 6.9, z: 12.5, yaw: 90 }, fallY: fall(6.9) },
    { name: "The hops", ...WEST, minZ: 9, maxZ: HALF, minY: 7.7, back: { x: -11, y: 7.8, z: 14.5, yaw: 0 }, fallY: fall(7.4) },
    { name: "The corner", minX: -HALF, maxX: DOOR, minZ: -4, maxZ: 7.2, minY: 7.3, back: { x: -14.7, y: 7.4, z: 5, yaw: 0 }, fallY: fall(7.4) },
    { name: "The climb", ...WEST, minX: -HALF, minZ: -HALF, maxZ: -5, minY: 10.7, back: { x: -15, y: 10.8, z: -12.5, yaw: -90 }, fallY: fall(10.8) },
    { name: "The bar", minX: 5, maxX: HALF, minZ: -HALF, maxZ: -IN, minY: 11.1, back: { x: 10, y: 11.2, z: -14.8, yaw: 205 }, fallY: fall(11.2) },
    { name: "The last one", ...EAST, minZ: 6, maxZ: HALF, minY: 13.5, back: { x: 12.5, y: 13.6, z: 12, yaw: 180 }, fallY: fall(13.6) },
  ],
  medalsS: { bronze: 90, silver: 40, gold: 24 },
  hall: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF, roofY: ROOF },
  waterY: WATER,
};
