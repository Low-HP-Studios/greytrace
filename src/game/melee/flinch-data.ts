/**
 * How the body of a dummy or a bot gives way when a fist lands on it: start values, read at
 * each use. The owner has one slider for all of it, `amount` ("Flinch" in the Melee tab).
 * It is only looks: damage, health and what a bot does know nothing of it.
 */

/** What one blow of full strength does to the trunk. Along the blow's way is +, against it -. */
export type FlinchRow = {
  /** The hips go this far (metres); the feet stay. */
  hips: number;
  /** The chest tips and the head tips (degrees). */
  tilt: number;
  head: number;
  /** Chest and head turn to the side of the fist (degrees). */
  turn: number;
  headTurn: number;
  /** Both lean over, away from the fist, the head half as much again (degrees): what his own eyes see best. */
  roll: number;
  /** The knees give (metres). */
  sink: number;
};

export type FlinchPlace = "head" | "chest" | "belly" | "leg";
export const FLINCH_PLACES = ["head", "chest", "belly", "leg"] as const satisfies readonly FlinchPlace[];

export const FLINCH = {
  /** All of it: 0 is none, 1 the start value. */
  amount: 1,
  /** From the landing to the furthest place, and from there all the way home. */
  riseMs: 40,
  homeMs: 190,
  /** A hit out of the air is this much stronger ... */
  flying: 1.6,
  /** ... as is a heavy one ... */
  heavy: 1.5,
  /** ... and nothing, no blow on another and no slider, gets further than this many blows. */
  most: 2.4,
  head: { hips: 0.004, tilt: 4, head: 19, turn: 6, headTurn: 14, roll: 4, sink: 0.004 },
  chest: { hips: 0.014, tilt: 7, head: -7, turn: 12, headTurn: 5, roll: 3.5, sink: 0.01 },
  belly: { hips: 0.04, tilt: -9, head: -8, turn: 8, headTurn: 3, roll: 2, sink: 0.018 },
  leg: { hips: 0.008, tilt: -4, head: -1, turn: 4, headTurn: 0, roll: 0, sink: 0.03 },
  /** The struck leg: the hips drop to its side, and its knee turns in (degrees). */
  knee: { drop: 4, turn: 12 },
} satisfies Record<FlinchPlace, FlinchRow> & Record<string, unknown>;
