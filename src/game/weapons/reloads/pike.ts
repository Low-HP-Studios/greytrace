import { type BoltStroke, KNOB, workBolt } from "./bolt-stroke";
import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { backToGrip } from "./pieces";
import { held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, SPARE, type Vec3 } from "./plan";

/**
 * The Pike: light and quick. The last shot's bolt is snapped open, the small
 * magazine flicked out of the well and away, the new one goes in with a push
 * of the thumb. The left hand stays on it and carries the gun there while the
 * right one drives the bolt home in one straight line: tock. With rounds left
 * it is the magazine alone, out and in with one swing of the hand.
 */

/** The times in the plans below are milliseconds of a reload this long. */
const WRITTEN_FOR_MS = 2300;
const INSPECT_MS = 3400;
const DROP_M = 0.09;

/** A straight pull, laid over bolt.wav (430 ms, from 120 ms after the shot): back at 60-180, forward 200-240. */
const STROKE: BoltStroke = { back: [180, 300], forward: [320, 360] };

/** Over the handle: the first two fingers in front of it, the thumb behind. */
const OVER_KNOB: FingerBends = {
  Thumb: [30, 20, 0, 24, 20], Index: [2, 28, 34, 18], Middle: [0, 42, 58, 40], Ring: [-2, 56, 72, 42], Pinky: [-4, 66, 76, 40],
};
/** The small magazine between the thumb and the first fingers, the others under the stock. */
const HOLDING: FingerBends = {
  Thumb: [32, 8, 0, 10, 12], Index: [3, 14, 62, 42], Middle: [0, 24, 76, 44], Ring: [-2, 58, 72, 40], Pinky: [-4, 68, 72, 38],
};
/** The thumb flat under the magazine's floor. */
const THUMB_UP: FingerBends = {
  Thumb: [40, 16, 0, 2, 0], Index: [4, 20, 40, 26], Middle: [0, 34, 52, 32], Ring: [-2, 52, 60, 34], Pinky: [-6, 60, 62, 34],
};
/** Flat under the gun's left side. */
const UNDER_FLANK: FingerBends = {
  Thumb: [36, -2, 0, 2, 2], Index: [4, 4, 6, 4], Middle: [0, 5, 8, 4], Ring: [-2, 8, 10, 5], Pinky: [-6, 20, 30, 16],
};
const FROM_BELOW = { fingers: [-0.4, 0.3, 0.86], palm: [-0.34, 0.83, -0.45] } as const;

const ROUNDS = "part_mag_rounds";
const ROUND = "part_round";
const IN_HAND = { station: "magazine" } as const;
const OUT = { at: [0, -DROP_M, 0] } as const;
/** Its front edge out first: the finger flicks it. */
const TIPPED = { at: [0, -0.034, -0.004], turn: [12, 0, 0] } as const;
const AT_WELL = { at: [0, -0.034, 0.002], turn: [-6, 0, 0] } as const;

const SNAP_OPEN = held(-27, 1, 20, -0.062, 0.008, -0.036);
const ROLLING_OVER = held(8, 0, 4, -0.014, -0.028, -0.02);
const MAG_POSE = held(42, 21, 7, -0.042, 0.06, -0.01);
const FLICKED = held(54, 23, 3, -0.036, 0.062, -0.006);
const WAITING = held(38, 18, 8, -0.04, 0.052, -0.006);
const WELL = held(46, 21, 5, -0.04, 0.06, -0.01);
const CLOSING = held(-28, 4, 27, -0.088, 0.026, -0.05);
const COMING_BACK = held(-12, -3, 9, -0.025, -0.016, -0.02);

/** Out to the gun's right on the way between the grip and the knob. */
const ROUND_THE_STOCK: Vec3 = [-0.045, 0.01, -0.02];

/** From the new magazine in the hand to the seat: the magazine itself, or its copy while the old one still flies. */
function bringNew(b: PlanBuilder, node: typeof MAG | typeof SPARE, { take, well, seat }: { take: number; well: number; seat: number }) {
  const station = node === SPARE ? "fresh" : "magazine";
  b.thing(node, b.at(take), "hand", { ...OUT, station }).thing(ROUNDS, b.at(take), "track")
    .left(b.at(take + 10), b.at(well), station)
    .thing(node, b.at(well), "track", OUT).thing(node, b.at(well + 70), "track", AT_WELL).thing(node, b.at(seat - 55), "track", AT_WELL)
    .thing(node, b.at(seat + 5), "track", { fall: true })
    .left(b.at(well + 75), b.at(seat - 40), "thumb")
    .cue(b.at(seat - 10), "magIn", { rate: 1.12 }).seated(b.at(seat))
    .push(b.at(seat - 8), held(1.5, 2.5, 0, 0, 0.01, 0), 35, 170);
  if (node === SPARE) b.thing(SPARE, 0, "hidden").thing(SPARE, b.at(seat + 6), "hidden").thing(MAG, b.at(seat + 6), "track");
}

function empty({ ms, open }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE);
  if (open) {
    b.part("bolt", 0, 1).view(b.at(400), MAG_POSE).left(b.at(40), b.at(400), "magazine");
  } else {
    b.view(b.at(180), SNAP_OPEN, 0.7).view(b.at(265), SNAP_OPEN, 0.7).view(b.at(430), ROLLING_OVER, 0.8).view(b.at(640), MAG_POSE)
      .right(b.at(10), b.at(170), "handle", ROUND_THE_STOCK).part("bolt", 0, 0, b.at(180), 0, b.at(255), 1)
      .cue(b.at(225), "boltBack", { rate: 1.1 }).push(b.at(245), held(0, 2, 0, 0, 0.003, 0.01), 35, 130)
      .right(b.at(290), b.at(470), "grip", ROUND_THE_STOCK).left(b.at(350), b.at(600), "magazine");
  }
  b.opensAt(b.at(265)).thing(ROUNDS, 0, "hidden");
  // Tipped out with a finger, a turn of the gun, and it is gone.
  b.view(b.at(750), FLICKED).view(b.at(950), WAITING).view(b.at(1160), WELL).view(b.at(1262), WELL)
    .thing(MAG, b.at(625), "track").thing(MAG, b.at(705), "track", TIPPED).thing(MAG, b.at(706), "thrown", { ...TIPPED, throwBy: [0.7, -1.5, 0.5], spin: [160, 0, 420] })
    .thing(MAG, b.at(1160), "hidden")
    .cue(b.at(640), "magRelease", { rate: 1.1 }).cue(b.at(685), "magOut", { rate: 1.12 })
    .left(b.at(695), b.at(885), "chest");
  bringNew(b, SPARE, { take: 890, well: 1125, seat: 1285 });

  // The left hand stays at the magazine; one straight line home.
  b.view(b.at(1455), ROLLING_OVER).view(b.at(1640), CLOSING).view(b.at(1730), CLOSING).view(b.at(2010), COMING_BACK, 0.5).view(b.at(2240), NO_POSE)
    .left(b.at(1305), b.at(1410), "magazine")
    .right(b.at(1330), b.at(1590), "handle", ROUND_THE_STOCK)
    .part("bolt", b.at(1630), 1, b.at(1690), 0).cue(b.at(1675), "boltForward", { gain: 1.1, rate: 1.06 })
    .push(b.at(1682), held(-1, -2.5, 0, 0, -0.004, -0.016), 35, 170)
    .right(b.at(1750), b.at(1960), "grip", ROUND_THE_STOCK);
  return backToGrip(b, b.at(1830), b.at(2150)).done(b.at(2240));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(360), MAG_POSE).view(b.at(470), MAG_POSE).view(b.at(860), WAITING).view(b.at(1290), WELL).view(b.at(1440), WELL).view(b.at(2150), NO_POSE)
    .left(b.at(40), b.at(350), "magazine")
    .thing(MAG, b.at(400), "track").thing(MAG, b.at(520), "track", OUT).thing(MAG, b.at(530), "hand", { ...OUT, ...IN_HAND })
    .cue(b.at(385), "magRelease", { gain: 0.8, rate: 1.1 }).cue(b.at(440), "magOut", { gain: 0.85, rate: 1.1 })
    .left(b.at(530), b.at(790), "chest").thing(MAG, b.at(800), "hidden").cue(b.at(795), "magPouch", { gain: 0.8, rate: 1.1 });
  bringNew(b, MAG, { take: 900, well: 1210, seat: 1430 });
  return backToGrip(b, b.at(1540), b.at(1880)).done(b.at(2150));
}

const PORT = held(-34, 5, 28, -0.09, 0.03, -0.055);
/** Rolled on, the bolt open: the round in the port faces the player. */
const CHAMBER = held(-80, 12, 38, -0.1, 0.077, -0.085);
const CHAMBER_ON = held(-87, 14, 40, -0.102, 0.084, -0.077);
const LEFT_SIDE = held(-9, 6, 50, -0.05, -0.012, -0.03);
const LEFT_SIDE_ON = held(-13, 5, 46, -0.054, -0.008, -0.028);

/** Back in one line, a look at the round, home in one line; then the slim left side. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.55);
  b.view(0, NO_POSE).view(b.at(190), COMING_BACK, 0.5).view(b.at(480), PORT).view(b.at(640), PORT).view(b.at(1010), CHAMBER).view(b.at(1560), CHAMBER_ON)
    .view(b.at(1710), CHAMBER_ON).view(b.at(2210), LEFT_SIDE).view(b.at(2830), LEFT_SIDE_ON).view(b.at(3340), NO_POSE)
    .left(b.at(60), b.at(330), "carry").left(b.at(690), b.at(960), "flank").right(b.at(180), b.at(470), "handle", ROUND_THE_STOCK)
    .thing(ROUND, 0, "hidden").thing(ROUND, b.at(560), "track").thing(ROUND, b.at(1620), "hidden")
    .part("bolt", 0, 0, b.at(560), 0, b.at(690), 1, b.at(1510), 1, b.at(1590), 0)
    .cue(b.at(630), "boltBack", { gain: 0.7 }).cue(b.at(1570), "boltForward", { gain: 0.85 })
    .push(b.at(1582), held(-1, -2, 0, 0, -0.003, -0.012), 40, 180)
    .right(b.at(1670), b.at(1900), "grip", ROUND_THE_STOCK);
  return backToGrip(b, b.at(1800), b.at(2120)).done(b.at(3340));
}

export const pike: GunReload = {
  stations: {
    // Not called "mag": the gun would be held where the arm reaches it at its lowest in every pose.
    magazine: { node: MAG, at: [0.004, 0.004, 0.114], turns: true, palm: FROM_BELOW, fingers: HOLDING },
    fresh: { node: SPARE, at: [0.004, 0.004, 0.114], turns: true, palm: FROM_BELOW, fingers: HOLDING },
    thumb: { at: [0.012, -0.014, 0.106], palm: FROM_BELOW, fingers: THUMB_UP },
    // Under the stock in front of the magazine, where the gun balances.
    carry: { at: [0, 0.05, 0.19], palm: { fingers: [-0.6, 0.3, 0.75], palm: [0.1, 1, -0.1] }, fingers: "open" },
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
  spareMag: true,
};
