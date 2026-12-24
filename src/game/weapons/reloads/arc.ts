import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { backToGrip, throwOut } from "./pieces";
import { held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, SPARE, type Vec3 } from "./plan";

/**
 * The Arc: its magazine sits behind the grip, at the shoulder. The muzzle
 * rises, the hand works back at the elbow, and the old and the new magazine
 * pass through the lower left of the picture. Its mark is the long pull at the
 * front handle, far out in full view. With rounds left the hand goes from the
 * shoulder to the front grip in one sweep.
 */

/** The times in the plans below are milliseconds of a reload this long. */
const WRITTEN_FOR_MS = 2200;
const INSPECT_MS = 3600;
const DROP_M = 0.1;
/** How far the hand pulls the front handle (`handTravel` in `gun-parts.ts`). */
const HAND_TRAVEL_M = 0.06;

const BOX: FingerBends = {
  Thumb: [24, 4, 0, 4, 6], Index: [2, 32, 68, 38], Middle: [0, 50, 68, 40], Ring: [-2, 58, 62, 40], Pinky: [-4, 54, 56, 38],
};
/** The middle finger hooked in front of the knob, the first one beside it. */
const ON_KNOB: FingerBends = {
  Thumb: [14, -4, 0, 4, 6], Index: [1, 26, 30, 14], Middle: [-1, 28, 34, 16], Ring: [-3, 44, 54, 26], Pinky: [-6, 56, 56, 28],
};
const OFF_KNOB: FingerBends = {
  Thumb: [18, -4, 0, 4, 6], Index: [2, 10, 14, 8], Middle: [0, 12, 16, 8], Ring: [-3, 26, 36, 18], Pinky: [-6, 38, 40, 20],
};
const AT_THE_SHOULDER = { fingers: [-0.5, 0.35, 0.79], palm: [-0.85, 0.1, -0.5] } as const;
const FROM_BELOW = { fingers: [-0.28, 0.82, 0.5], palm: [-0.95, -0.2, -0.2] } as const;

const CATCH = "part_mag_catch";
const ROUNDS = "part_mag_rounds";
type Place = { at: Vec3; turn?: Vec3 };
const down = (metres: number): Place => ({ at: [0, -metres, 0] });
/** Held up at the lower left, where the player sees it. */
const SHOWN: Place = { at: [0.135, -0.115, 0.22], turn: [-25, 0, 0] };
/** Turned a little while he looks at it. */
const LOOKED_AT: Place = { at: [0.137, -0.107, 0.222], turn: [-33, 0, 5] };
/** Where the swing that throws the empty one lets go of it. */
const LET_GO: Place = { at: [0.153, -0.11, 0.238], turn: [-40, 0, 7] };

const RISING = held(24, 20, 10, -0.02, 0.046, -0.04);
const MAG_POSE = held(40, 31, 12, -0.03, 0.078, -0.046);
const AWAY = held(37, 28, 13, -0.026, 0.074, -0.046);
const WELL = held(43, 32, 11, -0.03, 0.08, -0.044);
const KNOB_POSE = held(33, 12, 10, -0.008, 0.03, -0.03);
const KNOB_BACK = held(30, 16, 9, -0.008, 0.036, -0.014);

function pressCatch(b: PlanBuilder, t: number, until: number) {
  const s = b.share(40);
  b.thing(CATCH, 0, "track").thing(CATCH, t, "track").thing(CATCH, t + s, "track", { turn: [-14, 0, 0] })
    .thing(CATCH, until, "track", { turn: [-14, 0, 0] }).thing(CATCH, until + s, "track");
}

function empty({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(190), RISING, 0.6).view(b.at(370), MAG_POSE).view(b.at(450), MAG_POSE).view(b.at(840), AWAY)
    .view(b.at(1200), WELL).view(b.at(1350), WELL).view(b.at(1620), KNOB_POSE).view(b.at(1690), KNOB_POSE)
    .view(b.at(1830), KNOB_BACK).view(b.at(1880), KNOB_BACK).view(b.at(2185), NO_POSE);
  b.thing(ROUNDS, 0, "hidden").left(b.at(20), b.at(325), "mag", [0.05, -0.04, 0]);
  pressCatch(b, b.at(345), b.at(430));
  // The hand works at the shoulder, out of the picture, so it is quick there and the gun shows what it does.
  b.thing(MAG, b.at(365), "track").thing(MAG, b.at(455), "track", down(DROP_M)).thing(MAG, b.at(600), "track", SHOWN)
    .thing(MAG, b.at(700), "track", LOOKED_AT)
    .cue(b.at(355), "magRelease").cue(b.at(400), "magOut");
  // Thrown on from there, and the hand is off to the next one.
  b.thing(MAG, b.at(760), "track", { ...LET_GO, fall: true });
  throwOut(b, b.at(760), { by: [0.5, -0.1, 0.5], spin: [-260, 0, 60], ms: 520 });
  b.left(b.at(765), b.at(910), "chest").cue(b.at(910), "magPouch");
  b.thing(SPARE, 0, "hidden").thing(SPARE, b.at(918), "hand", SHOWN)
    .left(b.at(922), b.at(1075), "spare")
    .thing(SPARE, b.at(1075), "track", SHOWN).thing(SPARE, b.at(1125), "track", LOOKED_AT).thing(SPARE, b.at(1278), "track", down(0.05)).thing(SPARE, b.at(1330), "track")
    .cue(b.at(1322), "magIn").cue(b.at(1332), "magSlap", { gain: 0.8 }).seated(b.at(1330))
    .push(b.at(375), held(3, -3.5, 1.5, 0, -0.012, 0), 60, 240).push(b.at(1324), held(-3, 4.5, 0, 0, 0.018, -0.004), 45, 210)
    .thing(SPARE, b.at(1345), "hidden").thing(MAG, b.at(1345), "track").thing(ROUNDS, b.at(1345), "track");

  // The long way to the front, and one long pull.
  b.left(b.at(1365), b.at(1630), "charging", [0.05, -0.03, 0])
    .part("bolt", 0, 0, b.at(1690), 0, b.at(1825), 1, b.at(1866), 1, b.at(1900), 0)
    .left(b.at(1864), b.at(1886), "letGo")
    .cue(b.at(1745), "chargingBack").cue(b.at(1892), "chargingForward")
    .push(b.at(1888), held(2, -2.5, 0, 0, 0, -0.006), 35, 170);
  return backToGrip(b, b.at(1895), b.at(2110)).done(b.at(2185));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(210), RISING, 0.6).view(b.at(420), MAG_POSE).view(b.at(520), MAG_POSE).view(b.at(980), AWAY)
    .view(b.at(1370), WELL).view(b.at(1550), WELL).view(b.at(2150), NO_POSE);
  b.left(b.at(30), b.at(365), "mag", [0.05, -0.04, 0]);
  pressCatch(b, b.at(390), b.at(490));
  // A look at what is left in the old one before it goes into the pouch.
  b.thing(MAG, b.at(415), "track").thing(MAG, b.at(525), "track", down(DROP_M)).thing(MAG, b.at(690), "track", SHOWN)
    .cue(b.at(400), "magRelease").cue(b.at(460), "magOut").thing(MAG, b.at(870), "track", LOOKED_AT)
    .thing(MAG, b.at(900), "hand", LOOKED_AT).left(b.at(905), b.at(1055), "chest")
    .thing(MAG, b.at(1065), "hidden").cue(b.at(1065), "magPouch")
    .thing(MAG, b.at(1080), "hand", SHOWN).left(b.at(1085), b.at(1235), "mag")
    .thing(MAG, b.at(1235), "track", SHOWN).thing(MAG, b.at(1295), "track", LOOKED_AT).thing(MAG, b.at(1452), "track", down(0.05)).thing(MAG, b.at(1512), "track")
    .cue(b.at(1504), "magIn").cue(b.at(1514), "magSlap", { gain: 0.5 }).seated(b.at(1510))
    .push(b.at(425), held(2.5, -2.5, 1, 0, -0.009, 0), 70, 260).push(b.at(1506), held(-2.5, 3.5, 0, 0, 0.014, 0), 50, 220);
  // One sweep from the shoulder to the front grip.
  b.left(b.at(1560), b.at(1990), "grip", [0.06, -0.05, 0]);
  return b.done(b.at(2150));
}

const FULL_LENGTH = held(-6, 10, 54, -0.05, 0.022, -0.03);
const FULL_NEAR = held(-9, 9, 57, -0.046, 0.026, -0.028);
const FOR_THE_KNOB = held(6, 9, 41, -0.045, 0.018, -0.026);
const KNOB_DRAWN = held(4, 11, 39, -0.045, 0.022, -0.014);

/** The whole left side, then the bolt is drawn slowly and let go. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.55);
  b.view(0, NO_POSE).view(b.at(520), FULL_LENGTH).view(b.at(1250), FULL_NEAR).view(b.at(1650), FOR_THE_KNOB)
    .view(b.at(1800), FOR_THE_KNOB).view(b.at(2350), KNOB_DRAWN).view(b.at(2800), KNOB_DRAWN).view(b.at(3500), NO_POSE);
  b.left(b.at(1250), b.at(1660), "charging", [0.05, -0.02, 0])
    .part("bolt", 0, 0, b.at(1780), 0, b.at(2330), 1, b.at(2700), 1, b.at(2736), 0)
    .cue(b.at(1900), "chargingBack", { gain: 0.6, rate: 0.9 }).cue(b.at(2728), "chargingForward", { gain: 0.8 })
    .left(b.at(2698), b.at(2722), "letGo")
    .push(b.at(2726), held(2, -2, 0, 0, 0, -0.005), 40, 180)
    .left(b.at(2900), b.at(3330), "grip");
  return b.done(b.at(3500));
}

export const arc: GunReload = {
  stations: {
    mag: { node: MAG, at: [0.016, -0.015, -0.19], turns: true, palm: AT_THE_SHOULDER, fingers: BOX },
    spare: { node: SPARE, at: [0.016, -0.015, -0.19], turns: true, palm: AT_THE_SHOULDER, fingers: BOX },
    charging: { node: "part_bolt", at: [0.052, 0.043, 0.157], palm: FROM_BELOW, fingers: ON_KNOB },
    letGo: { at: [0.062, 0.041, 0.157 - HAND_TRAVEL_M], palm: FROM_BELOW, fingers: OFF_KNOB },
  },
  empty,
  tactical,
  inspect,
  inspectMs: INSPECT_MS,
  spareMag: true,
  magDropM: DROP_M,
};
