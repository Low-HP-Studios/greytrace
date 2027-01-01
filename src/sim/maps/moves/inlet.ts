import type { MoveRamp } from "../../movement/world";
import { slab, type MapBlock, type MovementMap } from "./movement-map";

/**
 * INLET, easy and short: wide slabs over the water, one idea after the other. Out toward -Z over
 * three gaps and a low wall, up a ramp, down a slide to the right, under a bar, and back over stepping
 * stones, up onto a block and off it to the finish. Every gap can be jumped without a sprint (4.1 m
 * clean, 6.4 m with the edge caught), so nobody is stuck here; whoever sprints is twice as fast.
 */

/** The way out and the way back, 6 m wide; the slide between them. */
const OUT = { minX: -3, maxX: 3 };
const BACK = { minX: 31, maxX: 37 };
const DECK = 4;

const out = (fromZ: number, toZ: number, top: number): MapBlock => slab(OUT.minX, OUT.maxX, toZ, fromZ, top);
/** `x`: how far to the side its middle lies. `half`: half its width. */
const back = (fromZ: number, toZ: number, top: number, x = 0, half = 3, thick?: number): MapBlock =>
  slab((BACK.minX + BACK.maxX) / 2 + x - half, (BACK.minX + BACK.maxX) / 2 + x + half, fromZ, toZ, top, thick);

const BLOCKS: readonly MapBlock[] = [
  // Start, and three gaps: 2.5, 3 and 3.5 m.
  out(9, -5, 0), out(-7.5, -16, 0), out(-19, -28, 0), out(-31.5, -46, 0.5),
  // A low wall across the way: jump over it.
  { ...OUT, minZ: -39.45, maxZ: -39, minY: 0.5, maxY: 1.3, use: "touch", noClimb: false },
  // The deck where it turns right, at the top of the ramp.
  slab(-3, 7, -64, -56, DECK),
  // Under the slide's foot: a long flat with the bar over it.
  slab(19, 37, -64, -56, 1),
  { minX: 24, maxX: 25, minZ: -64, maxZ: -56, minY: 2.3, maxY: 2.7, use: "bar", noClimb: false },
  // Back: a gap, three stones to the left and right, 3 m apart.
  back(-53, -46, 1), back(-43, -39, 1, -0.9, 2), back(-36, -32, 1, 0.9, 2), back(-29, -25, 1, -0.9, 2),
  // A block of 2 m to pull oneself up on, then down and out.
  back(-22, -11, 1), { ...back(-15, -6, 3), minY: 0.4, use: "touch" },
  back(-1.5, 9, 0.5),
];

const RAMPS: readonly MoveRamp[] = [
  { ...OUT, minZ: -56, maxZ: -46, startY: DECK, endY: 0.5, axis: "z" },
  { minX: 7, maxX: 19, minZ: -64, maxZ: -56, startY: DECK, endY: 1, axis: "x" },
];

export const INLET: MovementMap = {
  id: "inlet", version: 1, name: "Inlet", idea: "Wide slabs over the water, one idea after the other.",
  level: "easy", size: "short",
  blocks: BLOCKS, ramps: RAMPS, pipes: [],
  gates: [
    { name: "Start", ...OUT, minZ: 1, maxZ: 9, minY: -0.1, back: { x: 0, y: 0, z: 6, yaw: 0 }, fallY: -1.6 },
    { name: "The gaps", ...OUT, minZ: -36, maxZ: -31.5, minY: 0.4, back: { x: 0, y: 0.5, z: -33.5, yaw: 0 }, fallY: -1.6 },
    { name: "The deck", minX: -3, maxX: 7, minZ: -64, maxZ: -56, minY: 3.9, back: { x: -1, y: DECK, z: -60, yaw: -90 }, fallY: -0.6 },
    { name: "The bar", minX: 30, maxX: 37, minZ: -64, maxZ: -56, minY: 0.9, back: { x: 34, y: 1, z: -61.5, yaw: 180 }, fallY: -0.6 },
    { name: "The stones", ...BACK, minZ: -22, maxZ: -15, minY: 0.9, back: { x: 34, y: 1, z: -20.5, yaw: 180 }, fallY: -0.6 },
    { name: "The last block", ...BACK, minZ: 2, maxZ: 9, minY: 0.4, back: { x: 34, y: 0.5, z: 5, yaw: 180 }, fallY: -1.6 },
  ],
  medalsS: { bronze: 40, silver: 24, gold: 17 },
  hall: { minX: -14, maxX: 48, minZ: -76, maxZ: 20, roofY: 11 },
  waterY: -3,
};
