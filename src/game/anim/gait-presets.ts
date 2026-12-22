import { type Gait, GAIT_KEYS } from "./gait";

const DEG = Math.PI / 180;

/**
 * How the body walks and runs: our own numbers, from how people move and from
 * looking at the result in the animation lab (review/anim). Forward and backward
 * are two different ways to run; sideways is a forward run with the hips and feet
 * turned into it. Lengths are metres on the 1.65 m body.
 */
const JOG_FORWARD: Gait = {
  cadence: 184, speed: 5.6, duty: 0.27, ahead: -0.07, width: 0.035,
  hipHeight: 0.955, bounce: 0.03, bounceLow: 0.115, sway: 0.006, hipSway: 0.03,
  pelvisYaw: 9 * DEG, pelvisDrop: 5 * DEG, chestYaw: 4 * DEG,
  hipLean: 7 * DEG, chestLean: 10 * DEG, leanRock: 1.4 * DEG,
  land: -7 * DEG, flatAt: 0.24, heelUpAt: 0.36, leave: 58 * DEG,
  thigh: 50 * DEG, thighAt: 0.66, knee: 104 * DEG, kneeAt: 0.4, ankle: -4 * DEG,
  toeOut: 5 * DEG,
};

const JOG_SIDE: Gait = {
  ...JOG_FORWARD,
  cadence: 188, speed: 5, duty: 0.29, width: 0.045, hipHeight: 0.94,
  pelvisYaw: 8 * DEG, chestYaw: 3 * DEG, hipLean: 5 * DEG, chestLean: 5 * DEG,
  leave: 54 * DEG, thigh: 46 * DEG, knee: 95 * DEG,
};

const JOG_BACK: Gait = {
  cadence: 204, speed: 4.5, duty: 0.33, ahead: 0.02, width: 0.06,
  hipHeight: 0.93, bounce: 0.02, bounceLow: 0.14, sway: 0.008, hipSway: 0.03,
  pelvisYaw: 6 * DEG, pelvisDrop: 4 * DEG, chestYaw: 3 * DEG,
  // Leaning against the way of travel: the weight stays in front.
  hipLean: -4 * DEG, chestLean: -8 * DEG, leanRock: 1 * DEG,
  land: 22 * DEG, flatAt: 0.4, heelUpAt: 0.6, leave: 14 * DEG,
  thigh: 44 * DEG, thighAt: 0.2, knee: 82 * DEG, kneeAt: 0.42, ankle: 6 * DEG,
  toeOut: 8 * DEG,
};

const CROUCH_FORWARD: Gait = {
  cadence: 172, speed: 2.7, duty: 0.54, ahead: 0.09, width: 0.075,
  hipHeight: 0.68, bounce: 0.011, bounceLow: 0.03, sway: 0.012, hipSway: 0.03,
  pelvisYaw: 9 * DEG, pelvisDrop: 3 * DEG, chestYaw: 3 * DEG,
  hipLean: 12 * DEG, chestLean: 22 * DEG, leanRock: 0.8 * DEG,
  land: -10 * DEG, flatAt: 0.16, heelUpAt: 0.5, leave: 48 * DEG,
  thigh: 74 * DEG, thighAt: 0.7, knee: 108 * DEG, kneeAt: 0.42, ankle: -6 * DEG,
  toeOut: 8 * DEG,
};

const CROUCH_SIDE: Gait = {
  ...CROUCH_FORWARD,
  cadence: 172, speed: 2.4, width: 0.08, hipLean: 2 * DEG, chestLean: 3 * DEG, leave: 40 * DEG,
};

const CROUCH_BACK: Gait = {
  ...CROUCH_FORWARD,
  cadence: 174, speed: 2.2, duty: 0.55, ahead: 0.1, width: 0.09, hipLean: -12 * DEG, chestLean: -20 * DEG,
  land: 18 * DEG, flatAt: 0.3, heelUpAt: 0.7, leave: 10 * DEG,
  thigh: 78 * DEG, thighAt: 0.3, knee: 104 * DEG, kneeAt: 0.45, ankle: 4 * DEG,
};

const SPRINT: Gait = {
  ...JOG_FORWARD,
  cadence: 226, speed: 8.6, duty: 0.2, ahead: -0.1, width: 0.025,
  hipHeight: 0.955, bounce: 0.026, bounceLow: 0.09, pelvisYaw: 11 * DEG, pelvisDrop: 5 * DEG, chestYaw: 7 * DEG,
  hipLean: 12 * DEG, chestLean: 18 * DEG,
  land: 6 * DEG, flatAt: 0.3, heelUpAt: 0.34, leave: 62 * DEG,
  thigh: 68 * DEG, thighAt: 0.64, knee: 118 * DEG, kneeAt: 0.38,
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
