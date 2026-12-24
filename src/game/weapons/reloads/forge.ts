import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { backToGrip, tipped, throwOut } from "./pieces";
import { held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, SPARE } from "./plan";

/**
 * The Forge: weight, in two beats. The big magazine is hooked in at the front
 * and rocked back until it locks, and the gun goes down with it. Empty, the old
 * one is thrown aside and the knob gets one hard pull; with rounds left it goes
 * into the pouch, everything is calmer, and the knob is left alone.
 */

/** The times in the plans below are milliseconds of a reload this long. */
const WRITTEN_FOR_MS = 2400;
const INSPECT_MS = 3600;
const DROP_M = 0.1;

/** Round the magazine from its left side: fingers over the front edge, the thumb behind at the catch. */
const ROUND_MAG: FingerBends = {
  Thumb: [24, 4, 0, 6, 10], Index: [2, 22, 54, 40], Middle: [0, 34, 60, 44], Ring: [-2, 38, 62, 44], Pinky: [-4, 40, 46, 32],
};
/** Hooked in front of the knob, which is between the first two fingers and the thumb. */
const ON_KNOB: FingerBends = {
  Thumb: [24, 4, 0, 18, 14], Index: [0, 30, 60, 24], Middle: [0, 34, 62, 26], Ring: [-2, 42, 60, 26], Pinky: [-4, 60, 50, 20],
};

const OFF_KNOB: FingerBends = {
  Thumb: [20, 0, 0, 8, 6], Index: [2, 12, 34, 16], Middle: [0, 16, 36, 18], Ring: [-3, 22, 36, 18], Pinky: [-6, 32, 32, 14],
};
/** How far the pull takes the knob (`handTravel` in gun-parts.ts). */
const HAND_TRAVEL_M = 0.07;

/** Where part_mag has its origin, and its upper front edge, which goes into the well first. */
const MAG_AT = [0, 0.014, 0.122] as const;
const FRONT_LIP = [0, 0.064, 0.154] as const;
const tilted = (deg: number, down: number, forward: number, left = 0) => tipped(deg, FRONT_LIP, MAG_AT, [left, -down, forward]);
/** The front lip in the well, the lower end forward: the back is still below the catch. */
const HOOKED = tilted(-20, 0.036, -0.003);
/** Clear of the well. */
const OUT = tilted(-17, DROP_M, 0.012);
const CATCH = "part_mag_catch";
const OLD_ROUNDS = "part_mag_rounds";

// How the gun is held: at the magazine, while the hand is away, showing the well, at the knob.
const MAG_POSE = held(54, 25, 6, -0.045, 0.062, -0.01);
const PULLED = held(57, 23, 5, -0.049, 0.052, -0.005);
const WAITING = held(48, 21, 7, -0.042, 0.055, -0.005);
const WELL = held(60, 25, 0, -0.038, 0.058, -0.01);
const KNOB_POSE = held(41, 20, 10, 0, 0.03, -0.04);
const KNOB_BACK = held(38, 23, 9, 0, 0.036, -0.02);
/** What the rocking magazine does to the gun. */
const LOCKS = held(3, -5, 0, 0, -0.016, 0.004);

/** Presses the catch from `t` on and lets go of it at `until`. */
function pressCatch(b: PlanBuilder, t: number, until: number) {
  const s = b.share(40);
  b.thing(CATCH, 0, "track").thing(CATCH, t, "track").thing(CATCH, t + s, "track", { turn: [-10, 0, 0] })
    .thing(CATCH, until, "track", { turn: [-10, 0, 0] }).thing(CATCH, until + s, "track");
}

function empty({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(70), held(-3, -2, 0, 0, -0.006, 0.004), 0.1)
    .view(b.at(370), MAG_POSE).view(b.at(430), MAG_POSE).view(b.at(600), PULLED).view(b.at(860), WAITING)
    .view(b.at(1200), WELL).view(b.at(1420), WELL).view(b.at(1540), WELL)
    .view(b.at(1790), KNOB_POSE).view(b.at(1840), KNOB_POSE).view(b.at(1945), KNOB_BACK).view(b.at(2040), KNOB_BACK)
    .view(b.at(2375), NO_POSE);

  // The old one: catch, rocked forward, off the hook, thrown aside.
  b.left(b.at(40), b.at(300), "mag", [0.03, -0.05, 0]);
  pressCatch(b, b.at(365), b.at(480));
  b.thing(OLD_ROUNDS, 0, "hidden")
    .thing(MAG, b.at(400), "track").thing(MAG, b.at(480), "track", HOOKED).thing(MAG, b.at(580), "track", OUT)
    .thing(MAG, b.at(645), "track", OUT).thing(MAG, b.at(705), "track", { ...tilted(-30, 0.135, 0.02, 0.035), fall: true })
    .cue(b.at(385), "magRelease").cue(b.at(450), "magOut");
  throwOut(b, b.at(705), { by: [1.5, -1.1, 0.1], spin: [-260, 60, 90], ms: 600 });

  // The new one: up to the hook, a moment there, rocked back until it locks.
  b.left(b.at(720), b.at(930), "chest")
    .thing(SPARE, 0, "hidden").thing(SPARE, b.at(940), "hand", OUT).cue(b.at(940), "magPouch")
    .left(b.at(970), b.at(1200), "spare")
    .thing(SPARE, b.at(1200), "track", OUT).thing(SPARE, b.at(1300), "track", HOOKED).thing(SPARE, b.at(1395), "track", HOOKED)
    .thing(SPARE, b.at(1490), "track", { fall: true }).thing(SPARE, b.at(1500), "hidden")
    .thing(MAG, b.at(1500), "track").thing(OLD_ROUNDS, b.at(1500), "track")
    .cue(b.at(1290), "magSlap", { gain: 0.5, rate: 1.15 }).cue(b.at(1480), "magIn").seated(b.at(1490))
    .push(b.at(1290), held(0, 1.5, 0, 0, 0.008, 0), 40, 120)
    .push(b.at(1485), LOCKS, 45, 230);

  // One hard pull, and the knob springs home out of the opened hand.
  b.left(b.at(1560), b.at(1790), "charging").left(b.at(2000), b.at(2045), "letGo")
    .part("bolt", 0, 0, b.at(1840), 0, b.at(1940), 1, b.at(2045), 1, b.at(2085), 0)
    .cue(b.at(1880), "chargingBack").cue(b.at(2070), "chargingForward")
    .push(b.at(2075), held(0, -2, 0, 0, -0.004, -0.012), 35, 160);
  return backToGrip(b, b.at(2060), b.at(2330)).done(b.at(2375));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(420), MAG_POSE).view(b.at(520), MAG_POSE).view(b.at(740), PULLED).view(b.at(1050), WAITING)
    .view(b.at(1370), WELL).view(b.at(1600), WELL).view(b.at(1780), WELL).view(b.at(2340), NO_POSE);

  b.left(b.at(60), b.at(380), "mag", [0.03, -0.05, 0]);
  pressCatch(b, b.at(460), b.at(610));
  b.thing(MAG, b.at(500), "track").thing(MAG, b.at(610), "track", HOOKED).thing(MAG, b.at(740), "track", OUT)
    .thing(MAG, b.at(800), "hand")
    .cue(b.at(480), "magRelease").cue(b.at(560), "magOut")
    .left(b.at(800), b.at(1050), "chest")
    .thing(MAG, b.at(1055), "hidden").cue(b.at(1050), "magPouch")
    .thing(MAG, b.at(1120), "hand", OUT)
    .left(b.at(1130), b.at(1390), "mag")
    .thing(MAG, b.at(1390), "track", OUT).thing(MAG, b.at(1500), "track", HOOKED).thing(MAG, b.at(1610), "track", HOOKED)
    .thing(MAG, b.at(1720), "track", { fall: true })
    .cue(b.at(1490), "magSlap", { gain: 0.45, rate: 1.1 }).cue(b.at(1710), "magIn").seated(b.at(1720))
    .push(b.at(1490), held(0, 1.5, 0, 0, 0.008, 0), 45, 130)
    .push(b.at(1715), LOCKS, 50, 260);
  return backToGrip(b, b.at(1860), b.at(2180)).done(b.at(2340));
}

export const forge: GunReload = {
  stations: {
    mag: {
      node: MAG, at: [0.021, -0.052, 0.128], turns: true,
      palm: { fingers: [-0.12, 0.45, 0.88], palm: [-0.99, 0, -0.13] }, fingers: ROUND_MAG,
    },
    spare: {
      node: SPARE, at: [0.021, -0.052, 0.128], turns: true,
      palm: { fingers: [-0.12, 0.45, 0.88], palm: [-0.99, 0, -0.13] }, fingers: ROUND_MAG,
    },
    // Beside the receiver, the fingers across in front of the knob.
    charging: {
      node: "part_charge", at: [0.058, 0.0795, 0.151],
      palm: { fingers: [-0.12, 0.3, 0.95], palm: [-0.98, -0.1, -0.1] }, fingers: ON_KNOB,
    },
    // Where the pull ends (HAND_TRAVEL_M back), the fingers just off the knob.
    letGo: {
      at: [0.068, 0.0795, 0.151 - HAND_TRAVEL_M - 0.006],
      palm: { fingers: [-0.12, 0.3, 0.95], palm: [-0.98, -0.1, -0.1] }, fingers: OFF_KNOB,
    },
    // The same knob from above, for the look at the round: the gun lies on its left side.
    pressCheck: {
      node: "part_charge", at: [0.054, 0.1225, 0.156],
      palm: { fingers: [-0.3, -0.1, 0.95], palm: [-0.6, -0.8, 0] }, fingers: ON_KNOB,
    },
  },
  empty,
  tactical,
  inspect,
  inspectMs: INSPECT_MS,
  magDropM: DROP_M,
  spareMag: true,
};

const WEIGHED = held(-8, 12, 57, -0.05, 0.01, -0.03);
const WEIGHED_LOW = held(-10, 9, 58, -0.05, -0.008, -0.026);
const PORT = held(-91, 24, 37, -0.09, 0.068, -0.012);
const PORT_NEAR = held(-99, 27, 37, -0.088, 0.074, -0.004);

/** The hand passes the receiver on its left, not over the top. */
const ROUND_THE_GUN = [0.07, -0.04, 0] as const;

/** Weighed on the left hand, then rolled over: the bolt is drawn back for a look at the round. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.55);
  b.view(0, NO_POSE).view(b.at(480), WEIGHED).view(b.at(700), WEIGHED_LOW).view(b.at(960), WEIGHED).view(b.at(1300), WEIGHED)
    .view(b.at(1800), PORT).view(b.at(2450), PORT_NEAR).view(b.at(2800), PORT).view(b.at(3500), NO_POSE);
  b.left(b.at(1300), b.at(1720), "pressCheck", ROUND_THE_GUN)
    .thing("part_round", 0, "hidden").thing("part_round", b.at(1850), "track").thing("part_round", b.at(2830), "hidden")
    .part("bolt", 0, 0, b.at(1900), 0, b.at(2250), 0.62, b.at(2700), 0.62, b.at(2745), 0)
    .cue(b.at(1980), "chargingBack", { gain: 0.5, rate: 0.8 }).cue(b.at(2735), "chargingForward", { gain: 0.8 })
    .push(b.at(2740), held(0, -1.5, 0, 0, -0.004, -0.008), 35, 150);
  return b.left(b.at(2800), b.at(3250), "grip", ROUND_THE_GUN).done(b.at(3500));
}
