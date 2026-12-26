import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { backToGrip } from "./pieces";
import { atArmsLength } from "./pistol-pieces";
import { actionOnly, held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, type Vec3 } from "./plan";
import { hit } from "./touch";

/**
 * The Lancer: a tool that is worked by hand. The gun is turned to show its left
 * side and stays there; the fist takes the magazine out and brings the next one
 * in with the same hold, then goes straight up to the knob and pulls it once,
 * all the way, and lets it fly home.
 */

const WRITTEN_FOR_MS = 1700;
const INSPECT_MS = 3000;
const LEAN = 0.3125;
const down = (metres: number): Vec3 => [0, -metres, -metres * LEAN];
const OUT = down(0.095);
const MOUTH = down(0.072);

/** A fist round the front of the magazine, the thumb on its left. */
const FIST: FingerBends = {
  Thumb: [24, 10, 0, 18, 14], Index: [2, 26, 34, 18], Middle: [0, 34, 44, 24], Ring: [-2, 42, 50, 28], Pinky: [-5, 52, 54, 30],
};
const PALM: FingerBends = {
  Thumb: [14, 0, 0, 6, 8], Index: [2, 24, 34, 14], Middle: [0, 26, 38, 16], Ring: [-1, 28, 40, 18], Pinky: [-3, 30, 42, 18],
};
/** The first finger in front of the knob, the thumb behind it. */
const ON_KNOB: FingerBends = {
  Thumb: [24, 4, 0, 18, 14], Index: [0, 30, 60, 24], Middle: [0, 34, 62, 26], Ring: [-2, 42, 60, 26], Pinky: [-4, 60, 50, 20],
};
const OFF_KNOB: FingerBends = {
  Thumb: [20, 0, 0, 8, 6], Index: [2, 10, 26, 12], Middle: [0, 14, 30, 14], Ring: [-3, 22, 34, 16], Pinky: [-6, 32, 32, 14],
};
/** How far the pull takes the knob (`handTravel` in gun-parts.ts). */
const HAND_TRAVEL_M = 0.042;
const KNOB_HOLD: Vec3 = [0.034, 0.055, 0.056];
const KNOB_PALM = { fingers: [-0.35, 0.75, 0.55] as Vec3, palm: [-0.8, -0.05, -0.6] as Vec3 };

const LEAF_PALM = { fingers: [-0.9, 0.25, 0.15] as Vec3, palm: [-0.35, -0.7, -0.5] as Vec3 };
const ONE_FINGER: FingerBends = {
  Thumb: [10, 10, 0, 20, 20], Index: [0, 6, 14, 8], Middle: [0, 46, 66, 34], Ring: [-2, 54, 70, 36], Pinky: [-4, 58, 66, 34],
};

const AT_MAG = held(47, 20, 14, 0.024, 0.08, 0.004);
const PULLED = held(52, 18, 12, 0.022, 0.07, 0.006);
const WAITS = held(38, 17, 15, 0.023, 0.068, 0.004);
const WELL = held(50, 21, 14, 0.024, 0.08, 0.004);
const KNOB = held(35, 17, 16, 0.03, 0.036, 0);
/** The pull turns the muzzle up and brings the gun a little back. */
const KNOB_BACK = held(33, 21, 15, 0.03, 0.04, 0.006);
const BODY_MAG = held(46, 12, 28, -0.05, 0.12, -0.07);
const BODY_KNOB = held(26, 12, 22, -0.05, 0.09, -0.06);
const TAKES = held(-2, 3, 0, 0, 0.004, 0);
const SEATS = held(2, 3, 0, 0, 0.013, 0);
const FLIES_HOME = held(0, -3, 0, 0, -0.004, -0.006);
const AROUND: Vec3 = [0.05, 0, 0];

function empty({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(55), held(-2, -2, 0, 0, -0.004, 0), 0.05)
    .view(b.at(265), AT_MAG).view(b.at(320), AT_MAG).view(b.at(430), PULLED).view(b.at(640), WAITS)
    .view(b.at(860), WELL).view(b.at(1010), WELL)
    .view(b.at(1210), KNOB).view(b.at(1260), KNOB).view(b.at(1350), KNOB_BACK).view(b.at(1465), KNOB_BACK).view(b.at(1685), NO_POSE)
    .body(0, NO_POSE).body(b.at(265), BODY_MAG).body(b.at(1010), BODY_MAG).body(b.at(1210), BODY_KNOB).body(b.at(1465), BODY_KNOB)
    .body(b.at(1685), NO_POSE);

  // The old one: taken hold of, pulled out, down to the belt.
  b.left(b.at(35), b.at(255), "mag", AROUND)
    .thing("part_mag_rounds", 0, "hidden").thing("part_mag_rounds", b.at(700), "track")
    .thing(MAG, b.at(300), "track").thing(MAG, b.at(400), "track", { at: OUT }).thing(MAG, b.at(405), "hand", { at: OUT })
    .push(b.at(296), TAKES, 34, 120)
    .left(b.at(400), b.at(610), "belt").thing(MAG, b.at(612), "hidden").cue(b.at(560), "magPouch");
  hit(b, 292, "magRelease");
  hit(b, 325, "magOut");

  // The new one in the same fist: a moment in the mouth of the well, and home.
  b.thing(MAG, b.at(655), "hand", { at: OUT })
    .left(b.at(660), b.at(875), "mag")
    .thing(MAG, b.at(875), "track", { at: OUT }).thing(MAG, b.at(905), "track", { at: MOUTH }).thing(MAG, b.at(945), "track", { at: MOUTH })
    .thing(MAG, b.at(1010), "track", { fall: true })
    .seated(b.at(1010)).push(b.at(1005), SEATS, 38, 170);
  hit(b, 1010, "magIn");

  // One long pull, held back, and the knob flies home out of the opened hand.
  b.left(b.at(1055), b.at(1235), "knob", [0.03, 0.01, 0]).left(b.at(1450), b.at(1482), "letGo")
    .part("bolt", 0, 0, b.at(1258), 0, b.at(1345), 1, b.at(1468), 1, b.at(1500), 0)
    .push(b.at(1498), FLIES_HOME, 30, 150);
  hit(b, 1343, "chargingBack");
  hit(b, 1499, "chargingForward");
  return atArmsLength(backToGrip(b, b.at(1495), b.at(1655)).done(b.at(1685)));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(290), AT_MAG).view(b.at(370), AT_MAG).view(b.at(500), PULLED).view(b.at(760), WAITS)
    .view(b.at(1010), WELL).view(b.at(1290), WELL).view(b.at(1685), NO_POSE)
    .body(0, NO_POSE).body(b.at(290), BODY_MAG).body(b.at(1290), BODY_MAG).body(b.at(1685), NO_POSE);
  b.left(b.at(40), b.at(285), "mag", AROUND)
    .thing(MAG, b.at(345), "track").thing(MAG, b.at(465), "track", { at: OUT }).thing(MAG, b.at(470), "hand", { at: OUT })
    .push(b.at(340), TAKES, 34, 120)
    .left(b.at(470), b.at(700), "belt").thing(MAG, b.at(702), "hidden").cue(b.at(640), "magPouch");
  hit(b, 335, "magRelease");
  hit(b, 370, "magOut");
  // Halfway in with the fist; the heel of the hand makes sure of it.
  const HALF = down(0.02);
  b.thing(MAG, b.at(760), "hand", { at: OUT })
    .left(b.at(765), b.at(1005), "mag")
    .thing(MAG, b.at(1005), "track", { at: OUT }).thing(MAG, b.at(1035), "track", { at: MOUTH }).thing(MAG, b.at(1070), "track", { at: MOUTH })
    .thing(MAG, b.at(1130), "track", { at: HALF }).thing(MAG, b.at(1225), "track", { at: HALF }).thing(MAG, b.at(1262), "track", { fall: true })
    .left(b.at(1120), b.at(1215), "under")
    .seated(b.at(1262)).push(b.at(1258), SEATS, 38, 180);
  hit(b, 1262, "magIn", { gain: 0.9 });
  hit(b, 1264, "magSlap", { gain: 0.6 });
  return atArmsLength(backToGrip(b, b.at(1320), b.at(1530)).done(b.at(1685)));
}

const SIDE = held(-9, 7, 46, -0.068, 0.01, 0.004);
const SIDE_LATE = held(-6, 9, 49, -0.07, 0.015, 0.004);
const OTHER_SIDE = held(-64, 21, 16, -0.075, 0.038, -0.006);
const LEAF = "part_sight_rear_leaf";
const FOLDED: Vec3 = [88, 0, 0];

/** The left side; a finger folds the rear sight down and puts it up again; the other side. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS);
  b.view(0, NO_POSE).view(b.at(430), SIDE).view(b.at(1650), SIDE_LATE).view(b.at(2090), OTHER_SIDE)
    .view(b.at(2480), held(-67, 22, 17, -0.075, 0.041, -0.006)).view(b.at(2950), NO_POSE)
    .body(0, NO_POSE).body(b.at(430), held(-4, 6, 29, -0.04, 0.05, -0.02)).body(b.at(1650), held(-4, 6, 30, -0.04, 0.05, -0.02))
    .body(b.at(2090), held(-30, 9, 22, -0.05, 0.07, -0.04)).body(b.at(2480), held(-30, 9, 22, -0.05, 0.07, -0.04)).body(b.at(2950), NO_POSE)
    .left(b.at(520), b.at(860), "leaf", [0.05, 0.02, 0]).left(b.at(900), b.at(1010), "leafDown")
    .left(b.at(1290), b.at(1400), "leaf").left(b.at(1440), b.at(1760), "grip", [0.05, 0.02, 0])
    .thing(LEAF, 0, "track").thing(LEAF, b.at(910), "track").thing(LEAF, b.at(1005), "track", { turn: FOLDED, fall: true })
    .thing(LEAF, b.at(1290), "track", { turn: FOLDED }).thing(LEAF, b.at(1395), "track")
    .push(b.at(1000), held(0, 1.2, 0, 0, -0.002, 0), 30, 110);
  hit(b, 1003, "magRelease", { gain: 0.7, rate: 1.2 });
  hit(b, 1393, "magRelease", { gain: 0.6, rate: 1.35 });
  return atArmsLength(b.done(b.at(2950)));
}

export const lancer: GunReload = {
  stations: {
    mag: { node: MAG, at: [0.01, -0.06, 0.006], palm: { fingers: [-0.6, 0.6, 0.7], palm: [-0.6, 0, -0.8] }, fingers: FIST },
    under: { node: MAG, at: [0, -0.071, -0.017], palm: { fingers: [-0.55, 0.1, 0.8], palm: [-0.1, 0.95, -0.28] }, fingers: PALM },
    knob: { node: "part_bolt", at: KNOB_HOLD, palm: KNOB_PALM, fingers: ON_KNOB },
    // Where the pull ended, fixed to the gun, so that the knob goes home without the hand.
    letGo: { at: [KNOB_HOLD[0] + 0.02, KNOB_HOLD[1], KNOB_HOLD[2] - HAND_TRAVEL_M - 0.01], palm: KNOB_PALM, fingers: OFF_KNOB },
    // The tip of the first finger behind the leaf of the rear sight, then on top of it. An optic has a button there, on its left side.
    leaf: { at: [0.078, 0.107, -0.047], palm: LEAF_PALM, fingers: ONE_FINGER, withOptic: [0.022, -0.012, 0.008] },
    leafDown: { at: [0.078, 0.096, 0.006], palm: LEAF_PALM, fingers: ONE_FINGER, withOptic: [0.017, -0.008, -0.022] },
  },
  empty,
  tactical,
  action: (need) => atArmsLength(actionOnly(empty(need))),
  inspect,
  inspectMs: INSPECT_MS,
};
