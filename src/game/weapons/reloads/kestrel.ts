import { type BoltStroke, KNOB, workBolt } from "./bolt-stroke";
import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { backToGrip } from "./pieces";
import { held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, type Vec3 } from "./plan";
import { hit } from "./touch";

/**
 * The Kestrel: slow and final. The right hand works the bolt, the left one
 * carries the gun under its balance point meanwhile. After the last shot the
 * bolt is drawn and stays open; the short magazine is changed without hurry,
 * with a pause at the well; then the one move that is its mark: forward, a
 * breath, and down into a deep click. With rounds left the bolt is never
 * touched, and the old magazine gets a look before it goes into the pouch.
 */

/** The times in the plans below are milliseconds of a reload this long. */
const WRITTEN_FOR_MS = 3200;
const INSPECT_MS = 4000;
const DROP_M = 0.1;

/** Laid over bolt.wav (890 ms, from 120 ms after the shot): it opens at 150-210, slides back 320-440, forward 590-680, locks 770-820. */
const STROKE: BoltStroke = { lift: [270, 330], back: [440, 560], forward: [710, 800], down: [890, 940] };

/** Over the handle: the first two fingers in front of it, the thumb behind. */
const OVER_KNOB: FingerBends = {
  Thumb: [30, 20, 0, 24, 20], Index: [2, 28, 34, 18], Middle: [0, 42, 58, 40], Ring: [-2, 56, 72, 42], Pinky: [-4, 66, 76, 40],
};
/** The magazine sits in the hand, its floor on the palm, the thumb along its side. */
const CUPPED: FingerBends = {
  Thumb: [28, 4, 0, 6, 8], Index: [3, 12, 66, 44], Middle: [0, 22, 80, 46], Ring: [-2, 60, 74, 40], Pinky: [-4, 70, 72, 38],
};
/** A flat hand under the gun, the fingers up on its far side. */
const CARRYING: FingerBends = {
  Thumb: [36, 0, 0, 2, 4], Index: [4, 6, 10, 8], Middle: [0, 30, 34, 22], Ring: [-2, 40, 40, 26], Pinky: [-6, 50, 48, 30],
};
const UNDER_FLANK: FingerBends = {
  Thumb: [36, -2, 0, 2, 2], Index: [4, 4, 6, 4], Middle: [0, 5, 8, 4], Ring: [-2, 8, 10, 5], Pinky: [-6, 20, 30, 16],
};
const CUP = { palm: { fingers: [-0.4, 0.3, 0.86], palm: [-0.34, 0.83, -0.45] }, fingers: CUPPED } as const;

const ROUNDS = "part_mag_rounds";
const ROUND = "part_round";
const CATCH = "part_mag_catch";
const OUT = { at: [0, -DROP_M, 0] } as const;
const IN_HAND = { station: "magazine" } as const;
/** The lips just in the well: here the new one waits. */
const AT_WELL = { at: [0, -0.05, 0.002], turn: [-4, 0, 0] } as const;

// How the gun is held: the bolt opened, the magazine, the hand away, the well, the bolt closed.
const OPENING = held(-34, 1, 22, -0.062, 0.02, -0.06);
/** Between the two sides the gun rolls over low, clear of the crosshair. */
const ROLLING_OVER = held(6, 0, 6, -0.016, -0.036, -0.03);
/** The ways from and to the carry dip a little, so the scope passes below the crosshair. */
const GOING = held(-13, -4, 7, -0.018, -0.018, -0.026);
const COMING_BACK = held(-16, -3, 10, -0.03, -0.018, -0.03);
const MAG_POSE = held(47, 24, 8, -0.047, 0.074, -0.01);
const PULLED = held(50, 22, 7, -0.05, 0.07, -0.005);
const WAITING = held(41, 19, 9, -0.044, 0.062, -0.005);
const WELL = held(51, 23, 5, -0.044, 0.074, -0.01);
const CLOSING = held(-32, 4, 30, -0.096, 0.032, -0.06);
const CLOSED = held(-42, 4, 30, -0.094, 0.042, -0.056);

/** Out to the gun's right on the way between the grip and the knob. */
const ROUND_THE_STOCK: Vec3 = [-0.045, 0.01, -0.02];

function pressCatch(b: PlanBuilder, t: number, until: number) {
  const s = b.share(50);
  b.thing(CATCH, 0, "track").thing(CATCH, t, "track").thing(CATCH, t + s, "track", { turn: [-9, 0, 0] })
    .thing(CATCH, until, "track", { turn: [-9, 0, 0] }).thing(CATCH, until + s, "track");
}

function empty({ ms, open }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE);
  if (open) {
    // It stands open already: straight to the magazine, and more time with it.
    b.part("boltLift", 0, 1).part("bolt", 0, 1);
    b.view(b.at(560), MAG_POSE).view(b.at(700), MAG_POSE).view(b.at(1000), PULLED).left(b.at(120), b.at(540), "magazine");
  } else {
    // What the shot began: up, back, and there it stays.
    b.view(b.at(155), GOING, 0.45).view(b.at(330), OPENING).view(b.at(500), OPENING).view(b.at(680), ROLLING_OVER).view(b.at(900), MAG_POSE).view(b.at(1120), PULLED)
      .left(b.at(30), b.at(260), "carry").right(b.at(40), b.at(235), "handle", ROUND_THE_STOCK)
      .part("boltLift", 0, 0, b.at(250), 0, b.at(325), 1).part("bolt", 0, 0, b.at(345), 0, b.at(450), 1)
      .cue(b.at(275), "boltUp").cue(b.at(400), "boltBack")
      .push(b.at(440), held(0, 2, 0, 0, 0.004, 0.01), 40, 160)
      .right(b.at(500), b.at(690), "grip", ROUND_THE_STOCK).left(b.at(610), b.at(800), "magazine");
  }
  const grab = open ? 600 : 850;
  const out = open ? 830 : 1050;
  b.opensAt(b.at(460));
  pressCatch(b, b.at(grab), b.at(grab + 90));
  b.thing(ROUNDS, 0, "hidden")
    .thing(MAG, b.at(grab + 40), "track").thing(MAG, b.at(out), "track", OUT).thing(MAG, b.at(out + 80), "hand", IN_HAND)
    .cue(b.at(grab + 20), "magRelease").cue(b.at(grab + 100), "magOut")
    .left(b.at(out + 80), b.at(1330), "chest").thing(MAG, b.at(1335), "hidden").cue(b.at(1330), "magPouch", { gain: 0.8 });

  // The new one: up to the well, a pause, and in with the palm.
  b.view(b.at(1340), WAITING).view(b.at(1680), WELL).view(b.at(1840), WELL).view(b.at(1965), WELL)
    .thing(MAG, b.at(1370), "hand", { ...OUT, ...IN_HAND }).thing(ROUNDS, b.at(1370), "track")
    .left(b.at(1380), b.at(1660), "magazine")
    .thing(MAG, b.at(1660), "track", OUT).thing(MAG, b.at(1760), "track", AT_WELL).thing(MAG, b.at(1890), "track", AT_WELL)
    .thing(MAG, b.at(1970), "track", { fall: true })
    .cue(b.at(1955), "magIn").seated(b.at(1965))
    .push(b.at(1960), held(2, 3, 0, 0, 0.014, 0), 45, 220);
  hit(b, 1760, "magSlap", { gain: 0.35, rate: 1.2 });

  // The mark: over, forward, a breath, down.
  b.view(b.at(2190), ROLLING_OVER).view(b.at(2400), CLOSING).view(b.at(2605), CLOSING).view(b.at(2735), CLOSED).view(b.at(2795), CLOSED).view(b.at(2990), COMING_BACK, 0.5).view(b.at(3190), NO_POSE)
    .left(b.at(2040), b.at(2240), "carry").right(b.at(2110), b.at(2375), "handle", ROUND_THE_STOCK)
    .part("bolt", b.at(2410), 1, b.at(2570), 0).part("boltLift", b.at(2645), 1, b.at(2745), 0)
    .cue(b.at(2520), "boltForward", { rate: 0.92 }).cue(b.at(2725), "boltDown", { gain: 1.15, rate: 0.86 })
    .push(b.at(2545), held(0, -1.5, 0, 0, -0.002, -0.012), 40, 150)
    .push(b.at(2735), held(-3, -1.5, 0, 0, -0.012, 0), 40, 200)
    .right(b.at(2790), b.at(3010), "grip", ROUND_THE_STOCK);
  return backToGrip(b, b.at(2880), b.at(3150)).done(b.at(3190));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  const LOOKED_AT = { at: [0.03, -0.068, -0.03], turn: [16, 0, 4] } as const;
  b.view(0, NO_POSE).view(b.at(480), MAG_POSE).view(b.at(640), MAG_POSE).view(b.at(900), PULLED).view(b.at(1450), WAITING)
    .view(b.at(1965), WELL).view(b.at(2160), WELL).view(b.at(2420), WELL).view(b.at(3120), NO_POSE);

  b.left(b.at(80), b.at(470), "magazine");
  pressCatch(b, b.at(540), b.at(650));
  b.thing(MAG, b.at(590), "track").thing(MAG, b.at(810), "track", OUT).thing(MAG, b.at(1010), "track", LOOKED_AT)
    .thing(MAG, b.at(1180), "hand", { ...LOOKED_AT, ...IN_HAND })
    .cue(b.at(560), "magRelease", { gain: 0.8 }).cue(b.at(660), "magOut", { gain: 0.8, rate: 0.95 })
    .left(b.at(1190), b.at(1520), "chest").thing(MAG, b.at(1530), "hidden").cue(b.at(1520), "magPouch");

  b.thing(MAG, b.at(1620), "hand", { ...OUT, ...IN_HAND }).left(b.at(1640), b.at(1990), "magazine")
    .thing(MAG, b.at(1990), "track", OUT).thing(MAG, b.at(2110), "track", AT_WELL).thing(MAG, b.at(2230), "track", AT_WELL)
    .thing(MAG, b.at(2340), "track", { fall: true })
    .cue(b.at(2325), "magIn", { gain: 0.9, rate: 0.95 }).seated(b.at(2335))
    .push(b.at(2325), held(2, 2.5, 0, 0, 0.011, 0), 55, 280);
  hit(b, 2110, "magSlap", { gain: 0.3, rate: 1.2 });
  return backToGrip(b, b.at(2520), b.at(2900)).done(b.at(3120));
}

const LEFT_SIDE = held(-10, 6, 52, -0.05, -0.015, -0.03);
const LEFT_SIDE_ON = held(-14, 5, 48, -0.056, -0.01, -0.028);
/** On its left side, the port up: the hand lies under it. */
const CHAMBER = held(-92, 11, 33, -0.09, 0.098, -0.08);
const CHAMBER_ON = held(-99, 14, 35, -0.09, 0.103, -0.07);

/** The slim left side, then the bolt: lifted, drawn slowly, a look at the round, and home over it. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.55);
  b.view(0, NO_POSE).view(b.at(190), GOING, 0.5).view(b.at(520), LEFT_SIDE).view(b.at(1040), LEFT_SIDE_ON)
    .view(b.at(1400), CLOSING).view(b.at(1800), CLOSING).view(b.at(2270), CHAMBER).view(b.at(2900), CHAMBER_ON).view(b.at(3280), CHAMBER)
    .view(b.at(3640), COMING_BACK, 0.5).view(b.at(3930), NO_POSE);
  b.left(b.at(1040), b.at(1290), "carry").right(b.at(1120), b.at(1400), "handle", ROUND_THE_STOCK).left(b.at(1890), b.at(2200), "flank")
    .thing(ROUND, 0, "hidden").thing(ROUND, b.at(1500), "track").thing(ROUND, b.at(3290), "hidden")
    .part("boltLift", 0, 0, b.at(1430), 0, b.at(1590), 1, b.at(3160), 1, b.at(3260), 0)
    .part("bolt", 0, 0, b.at(1630), 0, b.at(1930), 0.74, b.at(2830), 0.74, b.at(3080), 0)
    .cue(b.at(1490), "boltUp", { gain: 0.6, rate: 0.85 }).cue(b.at(1770), "boltBack", { gain: 0.5, rate: 0.8 })
    .cue(b.at(3010), "boltForward", { gain: 0.6, rate: 0.85 }).cue(b.at(3240), "boltDown", { gain: 0.9, rate: 0.86 })
    .push(b.at(3250), held(-3, -1.5, 0, 0, -0.008, 0), 40, 200)
    .right(b.at(3310), b.at(3540), "grip", ROUND_THE_STOCK);
  return backToGrip(b, b.at(3380), b.at(3760)).done(b.at(3930));
}

export const kestrel: GunReload = {
  stations: {
    // Not called "mag": the gun would be held where the arm reaches it at its lowest in every pose.
    magazine: { node: MAG, at: [0.004, -0.025, 0.113], turns: true, ...CUP },
    // Under the receiver in front of the magazine, where the gun balances.
    carry: { at: [0, 0.04, 0.185], palm: { fingers: [-0.6, 0.3, 0.75], palm: [0.1, 1, -0.1] }, fingers: CARRYING },
    // The gun lies on its left side in it.
    flank: { at: [0.021, 0.07, 0.175], palm: { fingers: [0, 0.1, 1], palm: [-1, 0, 0] }, fingers: UNDER_FLANK },
    // From above, the knob in the bent fingers: the wrist stays straight.
    handle: {
      node: "part_bolt", tip: -1, beside: [-0.0082, -0.0057, -0.0286],
      palm: { fingers: [0.2, 0.3, 0.93], palm: [0.54, -0.83, 0.15] }, fingers: OVER_KNOB,
    },
    // After a normal shot, with the gun at the shoulder.
    knob: KNOB,
  },
  empty,
  tactical,
  stroke: ({ ms }) => workBolt(ms, STROKE),
  inspect,
  inspectMs: INSPECT_MS,
  magDropM: DROP_M,
  boltLiftDeg: 60,
};
