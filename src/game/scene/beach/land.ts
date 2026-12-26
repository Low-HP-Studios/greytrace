import { PAN_Y, SALTERN_PANS } from "../../../sim/maps/saltern";
import type { WorldBounds } from "../../types";

/**
 * The land of a map: flat ground at y 0 that the player walks on, with the sea
 * on three sides and dunes behind it. Everything of the beach is worked out from
 * this: terrain, sea floor in the water's shader, shore collision, palms, rocks
 * and fence (beach-layout.ts and its neighbours). The edges are even numbers,
 * because the terrain is a grid of 2 m.
 */
export type Land = WorldBounds & {
  /** The dunes run from maxZ to here, then comes a beach. The player stops at maxZ. */
  duneZ: number;
  /** The square of ground that carries the blocks' shade (ground-shade.ts): its middle, and half its side. */
  shade: { x: number; z: number; half: number };
  /** Basins sunk into the ground, with the water of the sea in them: at most MAX_PANS, PAN_Y deep. */
  pans?: readonly WorldBounds[];
};

/** So many the shaders of sea and sand know. */
export const MAX_PANS = 4;
export { PAN_Y };

export const RANGE_LAND: Land = {
  // It ends behind the walkway's wall (z 9.5).
  minX: -80, maxX: 80, minZ: -80, maxZ: 16, duneZ: 66, shade: { x: 0, z: 0, half: 84 },
};

/** Around the stations and the course of the movement map (sim/movement/lab-blocks.ts), open water ahead. */
export const MOVEMENT_LAND: Land = {
  minX: -80, maxX: 80, minZ: 4, maxZ: 80, duneZ: 130, shade: { x: 0, z: 42, half: 84 },
};

/** The salt works (sim/maps/saltern.ts): the open sea in the north, the dunes behind the south wall. */
export const SALTERN_LAND: Land = {
  minX: -46, maxX: 46, minZ: -26, maxZ: 26, duneZ: 76, shade: { x: 0, z: 0, half: 52 }, pans: SALTERN_PANS,
};
