import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { backToGrip, PALM_TO_GUN, throwOut, tipped } from "./pieces";
import { held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, SPARE, type Vec3 } from "./plan";

/**
 * The Viper: the hand goes for the new magazine first. It comes up beside the
 * old one, both leave the gun in one fist, the old one is flicked away and the
 * new one slapped in. Empty, a short tug at the knob follows.
 */

/** The times in the plans below are milliseconds of a reload this long. */
const WRITTEN_FOR_MS = 1700;
const INSPECT_MS = 3400;
const DROP_M = 0.1;

/** Round one stick, from its left side. */
const ROUND_MAG: FingerBends = {
  Thumb: [24, 4, 0, 4, 6], Index: [2, 34, 72, 40], Middle: [0, 54, 72, 42], Ring: [-2, 62, 66, 42], Pinky: [-4, 56, 58, 40],
};
/** Round two of them, the thumb between. */
const ROUND_BOTH: FingerBends = {
  Thumb: [24, 4, 0, 2, 4], Index: [2, 16, 46, 34], Middle: [0, 24, 70, 42], Ring: [-2, 26, 74, 44], Pinky: [-4, 26, 60, 40],
};
/** The middle finger hooked in front of the knob, the first one beside it: the hand comes from below and leaves the bolt to be seen. */
const ON_KNOB: FingerBends = {
  Thumb: [14, -4, 0, 4, 6], Index: [1, 26, 30, 14], Middle: [-1, 28, 34, 16], Ring: [-3, 44, 54, 26], Pinky: [-6, 56, 56, 28],
};
const OFF_KNOB: FingerBends = {
  Thumb: [18, -4, 0, 4, 6], Index: [2, 10, 14, 8], Middle: [0, 12, 16, 8], Ring: [-3, 26, 36, 18], Pinky: [-6, 38, 40, 20],
};
const FROM_THE_LEFT = { fingers: [-0.12, 0.45, 0.88], palm: [-0.99, 0, -0.13] } as const;
const AT_THE_KNOB = { fingers: [-0.28, 0.82, 0.5], palm: [-0.95, -0.2, -0.2] } as const;
const UNDER_THE_FLOOR = { fingers: [-0.55, 0.1, 0.83], palm: [0.05, 1, 0] } as const;
/** How far the pull takes the knob (`handTravel` in gun-parts.ts). */
const HAND_TRAVEL_M = 0.044;

const CATCH = "part_mag_catch";
const OLD_ROUNDS = "part_mag_rounds";
const MAG_AT: Vec3 = [0, 0.02, 0.103];
/** The new one stands in front of the old one, a little lower: it passes the well. */
const BESIDE: Vec3 = [0, -0.05, 0.038];
/** Between the two, in the fist. */
const FIST: Vec3 = [0, -0.055, 0.122];

/** Both magazines, turned by `deg` in the fist and moved by `by`. */
function both(deg: number, by: Vec3) {
  const spareAt: Vec3 = [MAG_AT[0], MAG_AT[1] + BESIDE[1], MAG_AT[2] + BESIDE[2]];
  const spare = tipped(deg, FIST, spareAt, by);
  return {
    old: tipped(deg, FIST, MAG_AT, by),
    fresh: { at: [BESIDE[0] + spare.at[0], BESIDE[1] + spare.at[1], BESIDE[2] + spare.at[2]] as Vec3, turn: spare.turn },
  };
}

/** On the way up it stays out at arm's length. */
const UP_EARLY = held(20, 9, 3, -0.012, 0.016, -0.036);
const MAG_POSE = held(52, 24, 8, -0.048, 0.062, -0.024);
const PULLED = held(57, 27, 5, -0.052, 0.074, -0.026);
const WELL = held(62, 25, 2, -0.046, 0.074, -0.026);
const KNOB_POSE = held(40, 19, 12, -0.012, 0.044, -0.004);
const KNOB_BACK = held(35, 23, 11, -0.012, 0.05, 0.012);

/** The old one falls this long before it is gone. Until then the new one in the gun is the copy. */
const FALL_MS = 520;
function changeOver(b: PlanBuilder, thrown: number) {
  const t = thrown + b.share(FALL_MS + 5);
  return b.thing(SPARE, t, "hidden").thing(MAG, t, "track").thing(OLD_ROUNDS, t, "track");
}

function pressCatch(b: PlanBuilder, t: number, until: number) {
  const s = b.share(30);
  b.thing(CATCH, 0, "track").thing(CATCH, t, "track").thing(CATCH, t + s, "track", { turn: [-10, 0, 0] })
    .thing(CATCH, until, "track", { turn: [-10, 0, 0] }).thing(CATCH, until + s, "track");
}

function empty({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(55), held(-3, -2, 0, 0, -0.006, -0.012), 0.1).view(b.at(170), UP_EARLY, 0.4)
    .view(b.at(400), MAG_POSE).view(b.at(520), MAG_POSE).view(b.at(660), PULLED).view(b.at(800), PULLED)
    .view(b.at(950), WELL).view(b.at(1080), WELL)
    .view(b.at(1280), KNOB_POSE).view(b.at(1310), KNOB_POSE).view(b.at(1375), KNOB_BACK).view(b.at(1460), KNOB_BACK)
    .view(b.at(1690), NO_POSE);

  // The new one first, up beside the old one.
  const beside = both(0, [0, 0, 0]);
  const out = both(0, [0, -DROP_M, 0]);
  const drift = both(-4, [0.004, -DROP_M - 0.004, 0.002]);
  const flick = both(-26, [0.014, -DROP_M - 0.008, 0]);
  b.left(b.at(20), b.at(230), "chest").cue(b.at(235), "magPouch")
    .thing(SPARE, 0, "hidden").thing(SPARE, b.at(240), "hand", { ...beside.fresh, station: "pair" })
    .left(b.at(260), b.at(480), "pair").thing(SPARE, b.at(480), "track", beside.fresh);
  pressCatch(b, b.at(505), b.at(590));

  // Out together, a moment side by side, and the old one is flicked away.
  b.thing(OLD_ROUNDS, 0, "hidden")
    .cue(b.at(515), "magRelease").cue(b.at(560), "magOut");
  for (const [node, way] of [[MAG, "old"], [SPARE, "fresh"]] as const) {
    b.thing(node, b.at(530), "track", beside[way]).thing(node, b.at(650), "track", out[way]).thing(node, b.at(780), "track", drift[way])
      .thing(node, b.at(840), "track", { ...flick[way], fall: true });
  }
  throwOut(b, b.at(840), { by: [0.16, 0.02, -0.12], spin: [-340, 0, 40], ms: FALL_MS });

  changeOver(b, b.at(840));

  // The new one under the well and slapped home.
  b.left(b.at(850), b.at(950), "spare")
    .thing(SPARE, b.at(960), "track", { at: [0, -DROP_M, 0] }).thing(SPARE, b.at(1000), "track", { at: [0, -DROP_M + 0.004, 0] })
    .thing(SPARE, b.at(1060), "track", { fall: true })
    .cue(b.at(1052), "magIn", { rate: 1.06 }).cue(b.at(1064), "magSlap", { gain: 0.7, rate: 1.1 }).seated(b.at(1060))
    .push(b.at(1056), held(2, 4.5, 0, 0, 0.016, 0), 35, 190);

  // A short tug.
  b.left(b.at(1110), b.at(1285), "charging").left(b.at(1425), b.at(1460), "letGo")
    .part("bolt", 0, 0, b.at(1310), 0, b.at(1370), 1, b.at(1460), 1, b.at(1490), 0)
    .cue(b.at(1330), "chargingBack", { rate: 1.1 }).cue(b.at(1482), "chargingForward", { rate: 1.08 })
    .push(b.at(1484), held(0, -1.6, 0, 0, -0.003, -0.009), 30, 140);
  return backToGrip(b, b.at(1470), b.at(1660)).done(b.at(1690));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(190), UP_EARLY, 0.4).view(b.at(460), MAG_POSE).view(b.at(600), MAG_POSE).view(b.at(780), PULLED).view(b.at(930), PULLED)
    .view(b.at(1090), WELL).view(b.at(1270), WELL).view(b.at(1660), NO_POSE);
  const beside = both(0, [0, 0, 0]);
  const out = both(0, [0, -DROP_M, 0]);
  const drift = both(-3, [0.003, -DROP_M - 0.004, 0.002]);
  b.left(b.at(30), b.at(280), "chest").cue(b.at(285), "magPouch")
    .thing(SPARE, 0, "hidden").thing(SPARE, b.at(290), "hand", { ...beside.fresh, station: "pair" })
    .left(b.at(320), b.at(570), "pair").thing(SPARE, b.at(570), "track", beside.fresh);
  pressCatch(b, b.at(600), b.at(700));
  b.cue(b.at(612), "magRelease").cue(b.at(665), "magOut");
  for (const [node, way] of [[MAG, "old"], [SPARE, "fresh"]] as const) {
    b.thing(node, b.at(630), "track", beside[way]).thing(node, b.at(780), "track", out[way]).thing(node, b.at(930), "track", drift[way]);
  }
  // Only let go of: it slips out of the fist.
  throwOut(b, b.at(930), { by: [-0.3, -0.5, -0.15], spin: [-120, 0, 20], ms: FALL_MS });
  changeOver(b, b.at(930));
  b.left(b.at(950), b.at(1090), "spare")
    .thing(SPARE, b.at(1100), "track", { at: [0, -DROP_M, 0] }).thing(SPARE, b.at(1220), "track")
    .cue(b.at(1208), "magIn").seated(b.at(1216))
    .push(b.at(1212), held(1, 3, 0, 0, 0.012, 0), 45, 210);
  return backToGrip(b, b.at(1310), b.at(1570)).done(b.at(1660));
}

export const viper: GunReload = {
  stations: {
    palmToGun: PALM_TO_GUN,
    mag: { node: MAG, at: [0.016, -0.055, 0.101], turns: true, palm: FROM_THE_LEFT, fingers: ROUND_MAG },
    spare: { node: SPARE, at: [0.016, -0.055, 0.101], turns: true, palm: FROM_THE_LEFT, fingers: ROUND_MAG },
    pair: { node: MAG, at: [0.016, -0.055, 0.121], turns: true, palm: FROM_THE_LEFT, fingers: ROUND_BOTH },
    // Under the knob, the fingers up in front of it.
    charging: { node: "part_bolt", at: [0.05, 0.047, 0.094], palm: AT_THE_KNOB, fingers: ON_KNOB },
    // Where the pull ends, the fingers just off the knob.
    letGo: { at: [0.06, 0.045, 0.094 - HAND_TRAVEL_M - 0.004], palm: AT_THE_KNOB, fingers: OFF_KNOB },
    // The heel of the hand at the floor plate, and drawn back for the knock.
    floor: { node: MAG, at: [0, -0.11, 0.105], palm: UNDER_THE_FLOOR, fingers: "flat" },
    under: { at: [0.006, -0.17, 0.1], palm: UNDER_THE_FLOOR, fingers: "flat" },
  },
  empty,
  tactical,
  inspect,
  inspectMs: INSPECT_MS,
  magDropM: DROP_M,
  spareMag: true,
};

const FLAT = held(72, 16, 22, -0.066, 0.064, -0.012);
const FLAT_NEAR = held(79, 20, 20, -0.064, 0.072, -0.002);
const RIGHT = held(-88, 22, 34, -0.085, 0.066, -0.01);
const RIGHT_ON = held(-96, 25, 33, -0.083, 0.071, -0.004);

/** From one side to the other it dips under the middle of the picture. */
const ACROSS = held(4, 2, 34, -0.05, -0.004, -0.03);
const ACROSS_BACK = held(-44, 10, 22, -0.05, 0.02, -0.01);

/** Laid flat: the magazine is slid out by half, pushed back and knocked home. Then the other side. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.55);
  const down = (metres: number) => ({ at: [0, -metres, 0] as Vec3 });
  // On the other side the left hand has nothing to reach for: weight 0 leaves the gun out there.
  b.view(0, NO_POSE).view(b.at(460), FLAT).view(b.at(1250), FLAT_NEAR).view(b.at(1680), FLAT)
    .view(b.at(1980), ACROSS, 0.4).view(b.at(2300), RIGHT, 0).view(b.at(2900), RIGHT_ON, 0)
    .view(b.at(3130), ACROSS_BACK, 0).view(b.at(3370), NO_POSE);
  b.left(b.at(120), b.at(500), "mag");
  pressCatch(b, b.at(560), b.at(680));
  b.thing(MAG, b.at(610), "track").thing(MAG, b.at(840), "track", down(0.052)).thing(MAG, b.at(1060), "track", down(0.056))
    .thing(MAG, b.at(1220), "track", down(0.014)).thing(MAG, b.at(1528), "track", down(0.014))
    .thing(MAG, b.at(1552), "track", { fall: true })
    .cue(b.at(575), "magRelease", { gain: 0.7 }).cue(b.at(690), "magOut", { gain: 0.6, rate: 0.9 }).cue(b.at(1540), "magSlap", { gain: 0.9 })
    // The heel of the hand knocks the last bit in.
    .left(b.at(1240), b.at(1450), "under").left(b.at(1475), b.at(1528), "floor")
    .push(b.at(1540), held(1, 4, 0, 0, 0.014, 0), 35, 190)
    .left(b.at(1660), b.at(2050), "hip").left(b.at(2880), b.at(3290), "grip", null, "palmToGun");
  return b.done(b.at(3370));
}
