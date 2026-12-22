import { type Gait, GAIT_KEYS } from "./gait";

const DEG = Math.PI / 180;

/**
 * How the body walks and runs: our own numbers, from how people move and from
 * looking at the result in the animation lab (review/anim). Forward and backward
 * are two different ways to run; sideways is a forward run with the hips and feet
 * turned into it. Lengths are metres on the 1.65 m body.
 */
const JOG_FORWARD: Gait = {
  cadence: 188, speed: 5.6, duty: 0.22, ahead: -0.1, width: 0.035,
  hipHeight: 0.945, bounce: 0.028, bounceLow: 0.095, sway: 0.006, chestSway: 0.02,
  pelvisYaw: 9 * DEG, pelvisDrop: 5 * DEG, chestYaw: 6 * DEG,
  hipFold: 0, chestFold: 3 * DEG, hipLean: 9 * DEG, chestLean: 12 * DEG, leanRock: 1.4 * DEG,
  land: -7 * DEG, flatAt: 0.24, heelUpAt: 0.36, leave: 58 * DEG,
  thigh: 60 * DEG, thighAt: 0.63, knee: 108 * DEG, kneeAt: 0.46, ankle: -7 * DEG, clear: 0.05,
  toeOut: 5 * DEG,
};

const JOG_SIDE: Gait = {
  ...JOG_FORWARD,
  cadence: 188, speed: 5, duty: 0.235, ahead: -0.1, width: 0.045, hipHeight: 0.935,
  pelvisYaw: 8 * DEG, chestYaw: 4 * DEG, hipFold: 3 * DEG, chestFold: 8 * DEG, hipLean: 8 * DEG, chestLean: 7 * DEG,
  leave: 54 * DEG, thigh: 54 * DEG, knee: 100 * DEG,
};

const JOG_BACK: Gait = {
  cadence: 226, speed: 4.5, duty: 0.28, ahead: 0, width: 0.06,
  hipHeight: 0.92, bounce: 0.018, bounceLow: 0.14, sway: 0.008, chestSway: 0.02,
  pelvisYaw: 6 * DEG, pelvisDrop: 4 * DEG, chestYaw: 3 * DEG,
  // Bent forward: the weight stays in front of the feet that push.
  hipFold: 5 * DEG, chestFold: 11 * DEG, hipLean: 0, chestLean: 1 * DEG, leanRock: 1 * DEG,
  land: 22 * DEG, flatAt: 0.4, heelUpAt: 0.6, leave: 14 * DEG,
  thigh: 48 * DEG, thighAt: 0.24, knee: 94 * DEG, kneeAt: 0.4, ankle: -8 * DEG, clear: 0.06,
  toeOut: 8 * DEG,
};

const CROUCH_FORWARD: Gait = {
  cadence: 214, speed: 2.7, duty: 0.51, ahead: 0.05, width: 0.075,
  // The head decides the height (human-motion.ts); this is about where it ends up.
  hipHeight: 0.67, bounce: 0.011, bounceLow: 0.03, sway: 0.012, chestSway: 0,
  pelvisYaw: 9 * DEG, pelvisDrop: 3 * DEG, chestYaw: 3 * DEG,
  hipFold: 15 * DEG, chestFold: 26 * DEG, hipLean: 3 * DEG, chestLean: 4 * DEG, leanRock: 0.8 * DEG,
  land: -10 * DEG, flatAt: 0.16, heelUpAt: 0.5, leave: 48 * DEG,
  thigh: 74 * DEG, thighAt: 0.68, knee: 114 * DEG, kneeAt: 0.42, ankle: -16 * DEG, clear: 0.05,
  toeOut: 8 * DEG,
};

const CROUCH_SIDE: Gait = {
  ...CROUCH_FORWARD,
  // Short, quick, low steps, and leaning a little away: the hips stay over the feet, not behind them.
  cadence: 232, speed: 2.4, duty: 0.52, ahead: -0.05, width: 0.08, hipFold: 13 * DEG, chestFold: 25 * DEG,
  hipLean: -4 * DEG, chestLean: -4 * DEG, leave: 40 * DEG, thigh: 66 * DEG, knee: 110 * DEG,
};

const CROUCH_BACK: Gait = {
  ...CROUCH_FORWARD,
  cadence: 208, speed: 2.2, duty: 0.54, ahead: 0.06, width: 0.09, hipFold: 15 * DEG, chestFold: 27 * DEG, hipLean: 0, chestLean: 0,
  land: 18 * DEG, flatAt: 0.3, heelUpAt: 0.7, leave: 10 * DEG,
  thigh: 80 * DEG, thighAt: 0.3, knee: 116 * DEG, kneeAt: 0.45, ankle: -14 * DEG,
};

const SPRINT: Gait = {
  ...JOG_FORWARD,
  cadence: 230, speed: 8.6, duty: 0.185, ahead: -0.105, width: 0.025,
  hipHeight: 0.955, bounce: 0.026, bounceLow: 0.09, pelvisYaw: 11 * DEG, pelvisDrop: 5 * DEG, chestYaw: 7 * DEG,
  hipLean: 12 * DEG, chestLean: 18 * DEG,
  land: 6 * DEG, flatAt: 0.3, heelUpAt: 0.34, leave: 62 * DEG,
  thigh: 72 * DEG, thighAt: 0.64, knee: 120 * DEG, kneeAt: 0.48,
};

const COLUMNS = { JOG_FORWARD, JOG_SIDE, JOG_BACK, CROUCH_FORWARD, CROUCH_SIDE, CROUCH_BACK, SPRINT };

function mixInto(out: Gait, other: Gait, share: number): void {
  for (const key of GAIT_KEYS) out[key] += (other[key] - out[key]) * share;
}

/**
 * The gait for a direction. `sideways` is 0 straight, 1 fully to the side;
 * `way` -1 runs backwards; `crouch` and `sprint` 0..1.
 */
export function mixGait(out: Gait, way: 1 | -1, sideways: number, crouch: number, sprint: number, scratch: Gait): Gait {
  Object.assign(out, way > 0 ? COLUMNS.JOG_FORWARD : COLUMNS.JOG_BACK);
  if (way > 0) mixInto(out, COLUMNS.JOG_SIDE, sideways);
  if (sprint > 0) mixInto(out, COLUMNS.SPRINT, sprint);
  if (crouch > 0) {
    Object.assign(scratch, way > 0 ? COLUMNS.CROUCH_FORWARD : COLUMNS.CROUCH_BACK);
    if (way > 0) mixInto(scratch, COLUMNS.CROUCH_SIDE, sideways);
    mixInto(out, scratch, crouch);
  }
  return out;
}

export function createGait(): Gait {
  return { ...COLUMNS.JOG_FORWARD };
}
