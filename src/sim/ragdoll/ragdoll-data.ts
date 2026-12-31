/**
 * How a body without strength falls, as numbers. They are start values, found by looking at
 * falls, and are read at every use.
 */

/** Steps a second. All falls go in whole steps, so one is the same at any frame rate. */
export const FALL_HZ = 240;

export const RAGDOLL = {
  /** A little more than real: a fall reads heavier, and a bot is back after 1.2 s. */
  gravity: 11,
  /** What is left of the hold of a joint in each step at the first moment, as a share of the way back to the pose. */
  hold: 0.11,
  /** That hold is halved in this time (seconds), by the place that was hit; a joint may keep it longer (`lasts`). */
  weak: {
    head: { legs: 0.035, trunk: 0.05, arms: 0.05 },
    body: { legs: 0.055, trunk: 0.09, arms: 0.06 },
    leg: { legs: 0.07, trunk: 0.12, arms: 0.09 },
  },
  /** The leg that gives way first has this share of the others' time. */
  firstLeg: 0.45,
  /** How fast a joint loses its turning (1/s): stiff flesh at first, and what stays. */
  jointDrag: 9,
  jointDragStays: 3.5,
  /** What a joint is beyond its limits comes back by this share in each step. */
  limitBack: 0.02,
  /** All movement, in the air. */
  airDrag: 0.25,
  friction: 0.6,
  /** Knees slide too, or a runner goes head over heels. */
  legFriction: 0.3,
  /** Soles and heels slide, or he would lie there with his knees up. */
  footFriction: 0.18,
  /** A part that touches something loses its turning by this (1/s): bodies do not roll like logs. */
  touchDrag: 7,
  /** From this long after the trunk is down, or after the start, everything slows down (1/s), by the square of the seconds since then. */
  calmFromS: 0.1,
  calmLatestS: 1.5,
  calmGrows: 260,
  /** What hangs in the air gets only this share of it, or a leg would stand up there. */
  calmInAir: 0.08,
  /** ... until so long after he went down: then it gets all of it (seconds). */
  calmInAirS: 0.8,
  /**
   * Slower than this for so long (m/s, seconds) he lies still for good; so long after he went down a slow
   * rest of it is enough, and in the end he stops anyway. */
  stillSpeed: 0.14,
  stillS: 0.08,
  stillAfterS: 0.8,
  stillAfterSpeed: 0.4,
  longestS: 2.8,
  /** How fast a part that starts inside something comes out of it (m/s). */
  comesOut: 0.35,
  /** Of the push, the share the whole body gets; the rest is around the hit. */
  pushWhole: { head: 0.25, body: 0.3, leg: 0.05 },
  /**
   * As long as the chest is higher than this (metres), it is drawn over to the side of the hit, by this share of the
   * gravity after so many seconds, and by the square of the time.
   */
  toppleHigh: 0.2,
  topple: 0.22,
  toppleS: 0.5,
  /** A leg that is shot away: the trunk goes the other way and to the side of that leg (m/s). */
  legTips: { back: 0.7, side: 0.7 },
  /** The gun hangs in the right hand for so long (seconds), and then goes off to that side (m/s). */
  gunHeldS: 0.22,
  gunPush: 0.9,
};

/** How hard a hit throws the place it struck (m/s), and how far around it that reaches (metres). */
export const FALL_PUSH = {
  close: { speed: 2.2, reach: 0.33 },
  middle: { speed: 2.5, reach: 0.33 },
  far: { speed: 3.4, reach: 0.36 },
  breach: { speed: 4.2, reach: 0.6 },
  punch: { speed: 3, reach: 0.35 },
  heavy: { speed: 4.2, reach: 0.4 },
  flying: { speed: 4.2, reach: 0.5 },
  knife: { speed: 1.8, reach: 0.3 },
} as const;
