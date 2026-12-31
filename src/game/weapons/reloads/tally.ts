import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { type HandWay, held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, type Vec3 } from "./plan";

/**
 * The Tally: neat and exact, nothing thrown and nothing slapped. The short
 * magazine is held by its sides, goes straight in and gets a small pull to
 * test it; empty, two fingers draw the handle once. With rounds left the
 * shooter only glances at the side of the gun.
 */

/** The times in the plans below are milliseconds of a reload this long. */
const WRITTEN_FOR_MS = 2300;
const INSPECT_MS = 3800;
const DROP_M = 0.09;
/** How far the hand draws the handle (`handTravel` in `gun-parts.ts`). */
const HAND_TRAVEL_M = 0.07;
/** The bolt this far open shows the round, as a share of the pull. */
const AJAR = 0.28;

/** Round the short magazine from its left side: the fingers over its front edge, the thumb behind it, the small finger at the floor plate. */
const ROUND_MAG: FingerBends = {
  Thumb: [41, -14, -8, 26, 22], Index: [2, 8, 66, 54], Middle: [0, 30, 80, 53], Ring: [-2, 38, 80, 54], Pinky: [-4, 49, 71, 48],
};
/** The same hand spread, so that it comes and goes past both edges. */
const ROUND_THE_EDGES: HandWay = {
  fingers: { Thumb: [0, -14, -8, 2, 8], Index: [4, 6, 44, 28], Middle: [0, 18, 50, 30], Ring: [-2, 24, 52, 30], Pinky: [-6, 32, 50, 28] },
  until: 0.93,
};
/** The magazine stays in the fist all the way to the pouch and back. */
const WITH_THE_MAG: HandWay = { fingers: ROUND_MAG, until: 1 };
const TWO_FINGERS: FingerBends = {
  Thumb: [14, -4, 0, 4, 6], Index: [1, 26, 30, 14], Middle: [-1, 28, 34, 16], Ring: [-3, 50, 60, 30], Pinky: [-6, 60, 60, 30],
};
/** Hooked in front of the handle, the tips beside the receiver and not in it. */
const ON_THE_HANDLE: FingerBends = {
  Thumb: [30, -4, 0, 30, 40], Index: [1, 19, 86, 46], Middle: [-1, 29, 87, 48], Ring: [-3, 45, 79, 39], Pinky: [-6, 45, 79, 39],
};
const OFF_THE_HANDLE: FingerBends = {
  Thumb: [24, -4, 0, 18, 22], Index: [2, 8, 58, 30], Middle: [0, 18, 60, 32], Ring: [-3, 34, 62, 32], Pinky: [-6, 38, 62, 32],
};
const FROM_THE_LEFT = { fingers: [-0.08, 0.546, 0.834], palm: [-0.988, 0.077, -0.137] } as const;
const ALONG_THE_SIDE = { fingers: [-0.145, 0.61, 0.78], palm: [-0.989, -0.086, -0.117] } as const;

/** Down and a little to the left between the hold and the magazine, so that no finger is drawn through the fore grip. */
const UNDER_THE_GUN: Vec3 = [0.03, -0.09, 0];

const CATCH = "part_mag_catch";
const ROUNDS = "part_mag_rounds";
const down = (metres: number) => ({ at: [0, -metres, 0] as Vec3 });

const RISING = held(22, 11, 6, -0.02, 0.026, -0.024);
const MAG_POSE = held(48, 21, 8, -0.042, 0.056, -0.012);
const AWAY = held(45, 19, 9, -0.04, 0.052, -0.014);
const WELL = held(51, 22, 6, -0.042, 0.058, -0.012);
const KNOB_POSE = held(34, 11, 4, 0, 0.026, -0.008);
const KNOB_BACK = held(31, 14, 3, 0, 0.032, 0.002);
/** The left side turned to the eye for a moment. */
const GLANCE = held(12, 3, 38, -0.046, 0.002, -0.018);
/** The muzzle dips under the middle of the picture on its way across. */
const TURNING = held(32, 3, 14, -0.028, 0.008, -0.016);

function pressCatch(b: PlanBuilder, t: number, until: number) {
  const s = b.share(40);
  b.thing(CATCH, 0, "track").thing(CATCH, t, "track").thing(CATCH, t + s, "track", { turn: [-14, 0, 0] })
    .thing(CATCH, until, "track", { turn: [-14, 0, 0] }).thing(CATCH, until + s, "track");
}

/** Out straight down, into the pouch, the new one straight up, and the small pull. Ends with the hand on it at `out + 1010`. */
function swapNeatly(b: PlanBuilder, out: number) {
  const at = (ms: number) => b.at(out + ms);
  pressCatch(b, at(-40), at(70));
  return b.thing(MAG, at(0), "track").thing(MAG, at(142), "track", down(DROP_M))
    .cue(at(-22), "magRelease", { gain: 0.8 }).cue(at(45), "magOut", { gain: 0.85 })
    .push(at(20), held(1.5, -1.5, 0, 0, -0.005, 0), 60, 240)
    .thing(MAG, at(148), "hand", down(DROP_M)).left(at(148), at(338), "chest", null, null, WITH_THE_MAG)
    .thing(MAG, at(340), "hidden").cue(at(340), "magPouch", { gain: 0.9 })
    .thing(MAG, at(365), "hand", down(DROP_M)).left(at(370), at(570), "mag", null, null, WITH_THE_MAG)
    .thing(MAG, at(570), "track", down(DROP_M)).thing(MAG, at(610), "track", down(DROP_M - 0.004))
    .thing(MAG, at(790), "track").cue(at(772), "magIn").seated(at(780))
    .push(at(774), held(-1, 2.5, 0, 0, 0.01, 0), 45, 180)
    // The test: it gives 2 mm and holds.
    .thing(MAG, at(890), "track").thing(MAG, at(925), "track", down(0.002)).thing(MAG, at(975), "track")
    .cue(at(922), "magSlap", { gain: 0.2, rate: 1.35 }).push(at(900), held(1, -2, 0, 0, -0.007, 0), 55, 170);
}

function empty({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(190), RISING, 0.6).view(b.at(440), MAG_POSE).view(b.at(560), MAG_POSE).view(b.at(850), AWAY)
    .view(b.at(1180), WELL).view(b.at(1310), WELL).view(b.at(1650), KNOB_POSE).view(b.at(1740), KNOB_POSE)
    .view(b.at(1880), KNOB_BACK).view(b.at(1930), KNOB_BACK).view(b.at(2285), NO_POSE);
  b.thing(ROUNDS, 0, "hidden").left(b.at(40), b.at(430), "mag", UNDER_THE_GUN, null, ROUND_THE_EDGES);
  swapNeatly(b, 480).thing(ROUNDS, b.at(845), "track");

  b.left(b.at(1462), b.at(1695), "charging", [0.08, -0.06, 0], null, { ...ROUND_THE_EDGES, until: 0.6 })
    .part("bolt", 0, 0, b.at(1735), 0, b.at(1870), 1, b.at(1912), 1, b.at(1946), 0)
    .left(b.at(1910), b.at(1932), "letGo")
    .cue(b.at(1790), "chargingBack").cue(b.at(1938), "chargingForward")
    .push(b.at(1934), held(2, -2.5, 0, 0, 0, -0.005), 35, 170);
  return b.left(b.at(1945), b.at(2190), "grip", UNDER_THE_GUN, null, ROUND_THE_EDGES).done(b.at(2285));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(200), RISING, 0.6).view(b.at(480), MAG_POSE).view(b.at(620), MAG_POSE).view(b.at(930), AWAY)
    .view(b.at(1260), WELL).view(b.at(1510), WELL).view(b.at(1700), TURNING, 0.95).view(b.at(1850), GLANCE, 0.9).view(b.at(1960), GLANCE, 0.9).view(b.at(2290), NO_POSE);
  b.left(b.at(50), b.at(480), "mag", UNDER_THE_GUN, null, ROUND_THE_EDGES);
  swapNeatly(b, 560);
  return b.left(b.at(1575), b.at(1860), "grip", UNDER_THE_GUN, null, ROUND_THE_EDGES).done(b.at(2290));
}

const TO_THE_HANDLE = held(24, 2, 14, -0.026, -0.002, -0.022);
/** Between the sides it dips under the middle of the picture. */
const ROLLING = held(-24, 2, 28, -0.056, 0.004, -0.022);
const PORT = held(-80, 20, 38, -0.08, 0.058, -0.012);
const PORT_NEAR = held(-86, 23, 37, -0.078, 0.066, -0.004);
const SCOPE = held(-8, 10, 54, -0.05, 0.012, -0.024);
const SCOPE_NEAR = held(-18, 8, 60, -0.046, 0.018, -0.018);

/** The gun rolls over in the hand on its handle, the bolt opens a little on the round; then the side with the scope. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.55);
  b.view(0, NO_POSE).view(b.at(380), TO_THE_HANDLE, 0).view(b.at(600), ROLLING, 0).view(b.at(900), PORT, 0).view(b.at(1550), PORT_NEAR, 0)
    .view(b.at(1660), PORT_NEAR, 0).view(b.at(1980), ROLLING, 0).view(b.at(2350), SCOPE, 0.9).view(b.at(2950), SCOPE_NEAR, 0.9)
    .view(b.at(3120), SCOPE_NEAR, 0.9).view(b.at(3750), NO_POSE);
  b.left(b.at(110), b.at(480), "pinch", [0.05, -0.02, 0])
    .part("bolt", 0, 0, b.at(860), 0, b.at(1060), AJAR, b.at(1530), AJAR, b.at(1640), 0)
    .thing("part_round", 0, "hidden").thing("part_round", b.at(840), "track").thing("part_round", b.at(1660), "hidden")
    .cue(b.at(930), "chargingBack", { gain: 0.45, rate: 1.1 }).cue(b.at(1630), "chargingForward", { gain: 0.5, rate: 1.1 })
    .left(b.at(1720), b.at(2180), "grip");
  return b.done(b.at(3750));
}

export const tally: GunReload = {
  stations: {
    mag: { node: MAG, at: [0.0139, -0.0102, 0.136], turns: true, palm: FROM_THE_LEFT, fingers: ROUND_MAG },
    charging: { node: "part_bolt", at: [0.0543, 0.0818, 0.142], palm: ALONG_THE_SIDE, fingers: ON_THE_HANDLE },
    /** From the side, the fingers hooked in front of the handle: the gun can roll over in this hand. */
    pinch: { node: "part_bolt", at: [0.085, 0.075, 0.15], palm: { fingers: [-0.8, 0.35, 0.48], palm: [-0.5, 0.05, -0.86] }, fingers: TWO_FINGERS },
    letGo: { at: [0.07, 0.08, 0.142 - HAND_TRAVEL_M], palm: ALONG_THE_SIDE, fingers: OFF_THE_HANDLE },
  },
  empty,
  tactical,
  inspect,
  inspectMs: INSPECT_MS,
  magDropM: DROP_M,
};
