import type { MeleeLookId } from "../weapons/melee-looks";

/**
 * How a hit with the hand works, as data. The numbers are start values: the owner
 * tunes them in the Melee tab (tuning/melee-values.ts). They are read at each use,
 * so never keep a copy of one.
 *
 * What is in the hand is only a look: a knife hits by the rows of the fist and has none of its own.
 */

/** What he hits with. */
export type MeleeItem = "fists" | MeleeLookId;
/** What a knife does: the first three take turns, the last one is for the air. */
export type MeleeBlow = "slash" | "back" | "stab" | "flying";
export const BLOWS_IN_TURN = ["slash", "back", "stab"] as const satisfies readonly MeleeBlow[];
/** A knife that rested for this long after it could strike again begins with the first one. */
export const BLOWS_START_AGAIN_MS = 700;
/** Pressed on the ground, or really in the air. */
export type MeleeKind = "punch" | "flying";

export type MeleeRow = {
  /** By what is hit. */
  head: number;
  body: number;
  leg: number;
  /** From the player's own eye to the front of the fist (metres). */
  reach: number;
  /** From the press until the fist lands ... */
  landMs: number;
  /** ... for so long it can still meet somebody ... */
  openMs: number;
  /** ... and until the hand is all the way back. */
  wholeMs: number;
  /** From one hit to the next, also with the button held. */
  nextMs: number;
  /** The gun in the other hand can fire again this long after the press: the left hand is nearly back. */
  fireMs: number;
};

export const MELEE = {
  /** Half the width of a fist, and what is forgiven around it: both sides of the aim, never further ahead (metres). */
  fist: 0.09,
  forgives: 0.04,
  /** At the landing on something the view nods by this much, and back (degrees). The aim stays. */
  viewPush: 0.8,
  punch: { head: 50, body: 30, leg: 20, reach: 1.05, landMs: 120, openMs: 30, wholeMs: 500, nextMs: 550, fireMs: 350 },
  /** Half as much again. */
  flying: { head: 75, body: 45, leg: 30, reach: 1.2, landMs: 170, openMs: 60, wholeMs: 700, nextMs: 750, fireMs: 500 },
} satisfies { fist: number; forgives: number; viewPush: number } & Record<MeleeKind, MeleeRow>;

/** A press this long before the hand is free still counts, like an early click of the trigger. */
export const EARLY_PRESS_MS = 150;
/** A hit that is cut short takes its hand back in this time. */
export const LET_GO_MS = 120;
/** A flying hit still lands this long after his feet are down again. */
export const LANDS_AFTER_GROUND_MS = 100;
