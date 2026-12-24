import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { backToGrip } from "./pieces";
import { held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, type Vec3 } from "./plan";

/**
 * The Hush: quiet hands. Empty, the handle is drawn back first and laid in its
 * notch, the magazine is changed without a knock, and then comes the one loud
 * moment: the open hand strikes the handle down and the bolt runs home. With
 * rounds left the new magazine is only pressed home with the palm.
 */

/** The times in the plans below are milliseconds of a reload this long. */
const WRITTEN_FOR_MS = 2000;
const INSPECT_MS = 3600;
const DROP_M = 0.095;
/** The notch at the back of the slot, degrees up. */
const NOTCH_DEG = 20;

const ROUND_MAG: FingerBends = {
  Thumb: [24, 4, 0, 4, 6], Index: [2, 32, 68, 38], Middle: [0, 50, 68, 40], Ring: [-2, 58, 62, 40], Pinky: [-4, 54, 56, 38],
};
/** The middle finger hooked in front of the handle, the first one beside it. */
const ON_HANDLE: FingerBends = {
  Thumb: [14, -4, 0, 4, 6], Index: [1, 26, 30, 14], Middle: [-1, 28, 34, 16], Ring: [-3, 44, 54, 26], Pinky: [-6, 56, 56, 28],
};
/** Open and firm, for the strike. */
const OPEN_HAND: FingerBends = {
  Thumb: [12, -6, 0, 4, 6], Index: [3, 8, 12, 6], Middle: [0, 8, 12, 6], Ring: [-3, 10, 14, 7], Pinky: [-7, 12, 16, 8],
};
const FROM_THE_LEFT = { fingers: [-0.12, 0.45, 0.88], palm: [-0.99, 0, -0.13] } as const;
const STRIKING = { fingers: [-0.42, 0.66, 0.62], palm: [-0.8, -0.6, 0] } as const;
const UNDER_THE_FLOOR = { fingers: [-0.55, 0.1, 0.83], palm: [0.05, 1, 0] } as const;
const ALONG = { fingers: [-0.75, 0.15, 0.64], palm: [-0.15, 0.97, 0.1] } as const;
const AROUND_BARREL: FingerBends = {
  Thumb: [30, 0, 0, 14, 12], Index: [2, 26, 34, 18], Middle: [0, 30, 38, 20], Ring: [-2, 34, 40, 20], Pinky: [-5, 38, 40, 20],
};

const CATCH = "part_mag_catch";
const ROUNDS = "part_mag_rounds";
const down = (metres: number) => ({ at: [0, -metres, 0] as Vec3 });

const HANDLE_POSE = held(36, 17, 13, -0.014, 0.044, -0.008);
const HANDLE_BACK = held(33, 20, 12, -0.014, 0.05, 0.002);
const MAG_POSE = held(53, 23, 6, -0.046, 0.062, -0.01);
const AWAY = held(48, 21, 8, -0.044, 0.058, -0.012);
const WELL = held(56, 24, 4, -0.044, 0.064, -0.01);
/** The handle looks up at the player. */
const STRIKE_POSE = held(33, 13, 11, -0.012, 0.012, -0.016);

function pressCatch(b: PlanBuilder, t: number, until: number) {
  const s = b.share(40);
  b.thing(CATCH, 0, "track").thing(CATCH, t, "track").thing(CATCH, t + s, "track", { turn: [-10, 0, 0] })
    .thing(CATCH, until, "track", { turn: [-10, 0, 0] }).thing(CATCH, until + s, "track");
}

function empty({ ms, open }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE);
  if (open) {
    // An earlier reload has left the handle in its notch: the hand goes for the magazine, with more time.
    b.view(b.at(620), MAG_POSE).left(b.at(80), b.at(640), "mag")
      .part("bolt", 0, 1).part("boltLift", 0, 1);
  } else {
    b.view(b.at(300), HANDLE_POSE).view(b.at(350), HANDLE_POSE).view(b.at(490), HANDLE_BACK).view(b.at(590), HANDLE_BACK)
      .left(b.at(30), b.at(290), "handle").left(b.at(610), b.at(790), "mag")
      .part("bolt", 0, 0, b.at(340), 0, b.at(465), 1).part("boltLift", 0, 0, b.at(470), 0, b.at(535), 1)
      .cue(b.at(400), "chargingBack", { gain: 0.6, rate: 0.95 }).cue(b.at(530), "magSlap", { gain: 0.25, rate: 1.4 })
      .view(b.at(800), MAG_POSE);
  }
  b.opensAt(b.at(535))
    .view(b.at(840), MAG_POSE).view(b.at(1050), AWAY).view(b.at(1270), WELL).view(b.at(1395), WELL)
    .view(b.at(1590), STRIKE_POSE).view(b.at(1700), STRIKE_POSE).view(b.at(1985), NO_POSE);

  pressCatch(b, b.at(785), b.at(870));
  b.thing(ROUNDS, 0, "hidden").thing(MAG, b.at(810), "track").thing(MAG, b.at(925), "track", down(DROP_M))
    .cue(b.at(797), "magRelease", { gain: 0.6 }).cue(b.at(845), "magOut", { gain: 0.6 })
    .thing(MAG, b.at(935), "hand", down(DROP_M))
    .left(b.at(935), b.at(1075), "chest").thing(MAG, b.at(1078), "hidden").cue(b.at(1078), "magPouch", { gain: 0.7 })
    .thing(MAG, b.at(1090), "hand", down(DROP_M)).thing(ROUNDS, b.at(1090), "track")
    .left(b.at(1095), b.at(1265), "mag")
    .thing(MAG, b.at(1265), "track", down(DROP_M)).thing(MAG, b.at(1305), "track", down(DROP_M - 0.006)).thing(MAG, b.at(1400), "track")
    .cue(b.at(1388), "magIn", { gain: 0.7 }).seated(b.at(1392))
    .push(b.at(1388), held(1, 2, 0, 0, 0.007, 0), 50, 180);

  // Up over the handle, and down on it.
  b.left(b.at(1430), b.at(1590), "over", [0.05, -0.04, 0]).left(b.at(1620), b.at(1672), "struck")
    .part("boltLift", b.at(1638), 1, b.at(1660), 0).part("bolt", b.at(1655), 1, b.at(1695), 0)
    .cue(b.at(1645), "magRelease", { gain: 1.1, rate: 0.75 }).cue(b.at(1688), "chargingForward", { gain: 1.1, rate: 0.95 })
    .push(b.at(1642), held(4, -2.5, 0, 0, -0.01, 0), 45, 190);
  return backToGrip(b, b.at(1715), b.at(1930)).done(b.at(1985));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(450), MAG_POSE).view(b.at(560), MAG_POSE).view(b.at(860), AWAY)
    .view(b.at(1170), WELL).view(b.at(1520), PRESSED).view(b.at(1960), NO_POSE);
  b.left(b.at(50), b.at(400), "mag");
  pressCatch(b, b.at(450), b.at(590));
  b.thing(MAG, b.at(490), "track").thing(MAG, b.at(690), "track", down(DROP_M))
    .cue(b.at(465), "magRelease", { gain: 0.5 }).cue(b.at(550), "magOut", { gain: 0.5, rate: 0.95 })
    .thing(MAG, b.at(705), "hand", down(DROP_M))
    .left(b.at(705), b.at(900), "chest").thing(MAG, b.at(905), "hidden").cue(b.at(900), "magPouch", { gain: 0.7 })
    .thing(MAG, b.at(940), "hand", down(DROP_M))
    .left(b.at(945), b.at(1155), "mag")
    // Up until it is held by the well, then the palm presses it home.
    .thing(MAG, b.at(1155), "track", down(DROP_M)).thing(MAG, b.at(1270), "track", down(0.016)).thing(MAG, b.at(1430), "track", down(0.016))
    .left(b.at(1280), b.at(1430), "floor", [0.03, -0.04, 0])
    .thing(MAG, b.at(1510), "track")
    .cue(b.at(1490), "magIn", { gain: 0.55, rate: 0.95 }).seated(b.at(1495))
    .push(b.at(1480), held(0, 1.5, 0, 0, 0.008, 0), 70, 220);
  return backToGrip(b, b.at(1620), b.at(1880), "left").done(b.at(1960));
}
const PRESSED = held(58, 25, 3, -0.044, 0.068, -0.01);

const LEFT_SIDE = held(-10, 11, 55, -0.055, 0.02, -0.03);
const LEFT_NEAR = held(-13, 9, 59, -0.05, 0.026, -0.026);
const RIGHT = held(-86, 22, 34, -0.085, 0.064, -0.012);
const RIGHT_ON = held(-95, 25, 33, -0.083, 0.07, -0.004);
/** From one side to the other it dips under the middle of the picture. */
const ACROSS_BACK = held(-44, 10, 22, -0.05, 0.02, -0.01);

/** The hand runs along the big barrel to its end, then the gun rolls slowly over. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.55);
  b.view(0, NO_POSE).view(b.at(520), LEFT_SIDE).view(b.at(1500), LEFT_NEAR).view(b.at(1640), LEFT_NEAR)
    .view(b.at(2350), RIGHT, 0).view(b.at(3050), RIGHT_ON, 0).view(b.at(3300), ACROSS_BACK, 0).view(b.at(3570), NO_POSE);
  b.left(b.at(420), b.at(640), "barrel").left(b.at(700), b.at(1450), "muzzle")
    .left(b.at(1600), b.at(2050), "hip").left(b.at(3060), b.at(3480), "grip");
  return b.done(b.at(3570));
}

export const hush: GunReload = {
  stations: {
    mag: { node: MAG, at: [0.016, -0.045, 0.104], turns: true, palm: FROM_THE_LEFT, fingers: ROUND_MAG },
    // The heel of the hand at the floor plate.
    floor: { node: MAG, at: [0, -0.096, 0.108], palm: UNDER_THE_FLOOR, fingers: "flat" },
    // Under the handle, the fingers up in front of it; the hand turns it up into the notch.
    handle: { node: "part_bolt", at: [0.05, 0.045, 0.094], turns: true, palm: { fingers: [-0.28, 0.82, 0.5], palm: [-0.95, -0.2, -0.2] }, fingers: ON_HANDLE },
    over: { at: [0.078, 0.136, 0.062], palm: STRIKING, fingers: OPEN_HAND },
    struck: { at: [0.058, 0.074, 0.068], palm: STRIKING, fingers: OPEN_HAND },
    // Along the barrel, cupped from below.
    barrel: { at: [0.004, 0.066, 0.235], palm: ALONG, fingers: AROUND_BARREL },
    muzzle: { at: [0.004, 0.066, 0.35], palm: ALONG, fingers: AROUND_BARREL },
  },
  empty,
  tactical,
  inspect,
  inspectMs: INSPECT_MS,
  magDropM: DROP_M,
  boltLiftDeg: -NOTCH_DEG,
};
