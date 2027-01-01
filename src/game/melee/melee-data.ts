import type { MeleeLookId } from "../weapons/melee-looks";

/**
 * How a hit with the hand works, as data: a light and a heavy one, each also in the air. The numbers are start values: the owner
 * tunes them in the Melee tab (tuning/melee-values.ts). They are read at each use,
 * so never keep a copy of one.
 *
 * A knife hits as hard and as far as the fist. Only its strikes on the ground have times of their own (`knife`, `knifeHeavy`).
 */

/** What he hits with. */
export type MeleeItem = "fists" | MeleeLookId;
/** What a knife does: three light ones in turn, a heavy one, and in the air a light and a heavy one. */
export type MeleeBlow = "slash" | "back" | "stab" | "hook" | "flying" | "talon";
export const HEAVY_BLOWS = { ground: "hook", air: "talon" } as const satisfies Record<"ground" | "air", MeleeBlow>;
export const BLOWS_IN_TURN = ["slash", "back", "stab"] as const satisfies readonly MeleeBlow[];
/** A knife that rested for this long after it could strike again begins with the first one. */
export const BLOWS_START_AGAIN_MS = 700;
/** Pressed on the ground, or really in the air. */
export type MeleeKind = "punch" | "flying";
/** The quick one of the fire button and the melee key, or the slow, hard one of the aim button with empty hands. */
export type MeleeWeight = "light" | "heavy";
/** Its row in `MELEE`: one for each thing a fist does, and the light and the heavy one of a knife on the ground. */
export type FistRowId = "punch" | "heavy" | "flying" | "flyingHeavy";
export type KnifeRowId = "knife" | "knifeHeavy";
export type MeleeRowId = FistRowId | KnifeRowId;
export const rowIdOf = (kind: MeleeKind, weight: MeleeWeight, item: MeleeItem): MeleeRowId => {
  const heavy = weight === "heavy";
  if (kind === "flying") return heavy ? "flyingHeavy" : "flying";
  if (item !== "fists") return heavy ? "knifeHeavy" : "knife";
  return heavy ? "heavy" : "punch";
};

export type MeleeRow = {
  /** By what is hit. */
  head: number;
  body: number;
  leg: number;
  /** From the player's own eye to the front of the fist (metres). */
  reach: number;
  /** From the press until the fist lands (longer by what it waited) ... */
  landMs: number;
  /** ... for so long it can still meet somebody ... */
  openMs: number;
  /** ... and until the hand is all the way back. */
  wholeMs: number;
  /** From one hit to the next, also with the button held. */
  nextMs: number;
  /** The gun in the other hand can fire again this long after the press: the left hand is nearly back. (Beside a gun none is heavy.) */
  fireMs: number;
};
export type MeleeTimes = Pick<MeleeRow, "landMs" | "openMs" | "wholeMs" | "nextMs">;

export const MELEE = {
  /** Half the width of a fist, and what is forgiven around it: both sides of the aim, never further ahead (metres). */
  fist: 0.09,
  forgives: 0.09,
  /** In the air it also takes somebody this far below the aim (metres). */
  below: 0.35,
  /** A knife on the ground goes all the way across: it also takes somebody so far to either side of the aim (degrees). */
  sweep: 18,
  /** While he closes in on somebody the fist stays drawn back for up to this long, and lands as he gets there (ms). */
  waitMs: 130,
  /** He really goes this far toward somebody who is just too far away, in a light and in a heavy one (metres). 0: never. */
  stepIn: 0.5,
  heavyStepIn: 0.8,
  /** At the landing on something the view nods by this much, and back (degrees). The aim stays. */
  viewPush: 0.8,
  punch: { head: 40, body: 25, leg: 20, reach: 1.05, landMs: 110, openMs: 30, wholeMs: 390, nextMs: 400, fireMs: 300 },
  heavy: { head: 90, body: 55, leg: 40, reach: 1.05, landMs: 320, openMs: 40, wholeMs: 850, nextMs: 900, fireMs: 850 },
  flying: { head: 60, body: 38, leg: 25, reach: 1.2, landMs: 150, openMs: 60, wholeMs: 580, nextMs: 600, fireMs: 430 },
  /** The only one that can kill at once: on the head. */
  flyingHeavy: { head: 100, body: 75, leg: 50, reach: 1.2, landMs: 260, openMs: 60, wholeMs: 1000, nextMs: 1100, fireMs: 1000 },
  /**
   * The strikes of a knife on the ground, in place of `punch` and `heavy`: slower, so that he sees the hand go back, all the
   * way across and home. Only the times: all else is the fist's row, also once that is tuned (`getMeleeRow`).
   */
  knife: { landMs: 280, openMs: 30, wholeMs: 820, nextMs: 800 },
  knifeHeavy: { landMs: 420, openMs: 40, wholeMs: 1150, nextMs: 1150 },
} satisfies Record<"fist" | "forgives" | "below" | "sweep" | "waitMs" | "stepIn" | "heavyStepIn" | "viewPush", number> & Record<FistRowId, MeleeRow> & Record<KnifeRowId, MeleeTimes>;

/** The times of a knife and the rest of a fist. */
const knifeRow = (fist: "punch" | "heavy", knife: KnifeRowId): Readonly<MeleeRow> => ({
  get head() { return MELEE[fist].head; },
  get body() { return MELEE[fist].body; },
  get leg() { return MELEE[fist].leg; },
  get reach() { return MELEE[fist].reach; },
  get fireMs() { return MELEE[fist].fireMs; },
  get landMs() { return MELEE[knife].landMs; },
  get openMs() { return MELEE[knife].openMs; },
  get wholeMs() { return MELEE[knife].wholeMs; },
  get nextMs() { return MELEE[knife].nextMs; },
});
const KNIFE_ROWS: Record<KnifeRowId, Readonly<MeleeRow>> = { knife: knifeRow("punch", "knife"), knifeHeavy: knifeRow("heavy", "knifeHeavy") };
/** The numbers of a hit, live: the same object every time. */
export const getMeleeRow = (id: MeleeRowId): Readonly<MeleeRow> => (id === "knife" || id === "knifeHeavy" ? KNIFE_ROWS[id] : MELEE[id]);

/**
 * At this share of the way to its landing it is drawn back and has not set off: there it waits. Whoever draws it goes by
 * the same number, so that nothing is on its way while it waits.
 */
export const WAITS_AT: Record<MeleeRowId, number> = { punch: 0.38, knife: 0.7, heavy: 0.5, knifeHeavy: 0.7, flying: 0.45, flyingHeavy: 0.5 };
/** Whom he steps toward: nobody further than this from his aim (degrees). A fist waits for somebody up to the other one from it. */
export const STEP_AIM_DEG = 15;
export const WAIT_AIM_DEG = 25;
/** So far before somebody's front the step ends (metres from the eye). */
export const STEP_ENDS_AT = 0.65;

/** A press this long before the hand is free still counts, like an early click of the trigger. */
export const EARLY_PRESS_MS = 150;
/** ... and this long in a strike of a knife on the ground, which takes longer: clicked again and again it goes on without a gap. */
export const KNIFE_EARLY_PRESS_MS = 300;
/** A hit that is cut short takes its hand back in this time. */
export const LET_GO_MS = 120;
/** A flying hit still lands this long after his feet are down again, or this share of its way to the landing if that is longer. */
export const LANDS_AFTER_GROUND_MS = 100;
export const LANDS_AFTER_GROUND_SHARE = 0.6;
