import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { backToGrip } from "./pieces";
import { held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, type Vec3 } from "./plan";

/**
 * The Breach: shells, one after the other. Shot empty, its pump stays back: the
 * right hand lays the first shell into the opening on the side, the left one
 * pushes the pump over it, and the gun could fire. The rest go in from below,
 * two in the hand at a time, which gives the reload its beat: one-two, one-two.
 * With shells left the pump is not touched. A click ends it after the shell on
 * its way in.
 */

const INSPECT_MS = 3600;

/** A shell on the fingers, the thumb on its side. */
const TRAY: FingerBends = {
  Thumb: [40, 14, 0, 12, 16], Index: [4, 28, 36, 26], Middle: [0, 34, 46, 28], Ring: [-2, 44, 48, 26], Pinky: [-6, 50, 50, 28],
};
/** From below, shells between the thumb and the first fingers; then the thumb drives one in. */
const FEEDING: FingerBends = {
  Thumb: [46, 14, 4, 12, 18], Index: [3, 40, 38, 16], Middle: [0, 44, 40, 18], Ring: [-2, 54, 50, 26], Pinky: [-6, 58, 54, 28],
};
const DRIVING: FingerBends = {
  Thumb: [34, 6, 0, 2, 4], Index: [4, 26, 26, 12], Middle: [0, 32, 30, 14], Ring: [-2, 44, 42, 22], Pinky: [-6, 50, 46, 24],
};
const FROM_BELOW = { fingers: [-0.5, 0.25, 0.83], palm: [-0.3, 0.93, -0.2] } as const;

/** The shell that lies in the lower port is MAG; the one on the bolt's face goes in first when two are in the hand. */
const FIRST = "part_round";
/** From FIRST's own place to MAG's. */
const TO_PORT: Vec3 = [0, -0.024, -0.059];
const offset = (by: Vec3, from: Vec3 = [0, 0, 0]): Vec3 => [from[0] + by[0], from[1] + by[1], from[2] + by[2]];

/** Beside the opening, over its edge, in the chamber's line, and pushed home by the pump. */
const BESIDE = { at: [-0.052, 0.034, 0] } as const;
const OVER_EDGE = { at: [-0.02, 0.027, 0] } as const;
const DROPPED = { at: [0, 0.024, 0] } as const;
const CHAMBERED = { at: [0, 0.024, 0.06] } as const;
/** Below the lower port in the fingers, the second one behind it, and on into the tube. */
const BELOW: Vec3 = [0, -0.036, -0.004];
const IN_PALM: Vec3 = [0.004, -0.05, -0.03];
const IN_TUBE: Vec3 = [0, 0.004, 0.055];

const GOING = held(-12, -3, 8, -0.02, -0.012, -0.02);
const SIDE = held(-35, 5, 22, -0.07, 0.006, 0.036);
/** The pump goes forward and the gun comes back a little: both arms do it. */
const SIDE_SHUT = held(-27, 4, 16, -0.046, -0.004, 0.064);
/** Not quite 1: the left hand is on the pump in it, and the gun would be held within the pump's reach from below too. */
const SIDE_W = 0.98;
/** On the way from the side to below, and on the way home: a click after the first shell goes from the one to the other. */
const ACROSS = held(6, -1, 1, -0.012, -0.014, 0.022);
const LOAD = held(46, 23, 7, -0.044, 0.062, -0.012);
const LOAD_LOW = held(43, 21.5, 7.5, -0.042, 0.056, -0.012);
const KNOCK = held(1, 2.2, 0, 0, 0.007, 0);

/** Out to the gun's right, round the stock. */
const ROUND_THE_STOCK: Vec3 = [-0.05, -0.02, 0];

/** One push, the way home, and the first shell from below with shells left, ms. */
const PUSH_MS = 80;
const HOME_MS = 285;
/** The end of the plan from ACROSS on. */
const ACROSS_MS = 85;
const FIRST_IN_MS = 530;
/** The second shell in the hand follows after this share of the time a way to the pouch takes. */
const SECOND_BEAT = 0.6;

/** How many the hand brings each time: two, and a single one first if there is one over. */
const handfuls = (count: number) => Array.from({ length: Math.ceil(count / 2) }, (_, i) => (i === 0 && count % 2 === 1 ? 1 : 2));

/**
 * Loads `count` shells from below between `from` and `to` (ms), the first one
 * in at `first` if that is given. Returns when each of them is in and the hand
 * is at rest.
 */
function feed(b: PlanBuilder, from: number, to: number, count: number, first?: number): number[] {
  const at = (ms: number) => b.share(ms);
  const after: number[] = [];
  const trips = handfuls(count);
  const beats = (list: readonly number[]) => list.reduce((sum, shells) => sum + 1 + (shells - 1) * SECOND_BEAT, 0);
  // What one way to the pouch and back takes, with the push at its end.
  const trip = first === undefined ? (to - from) / beats(trips) : (to - first) / Math.max(SECOND_BEAT, beats(trips) - 1);
  const push = (t: number, node: string, last: boolean, rate: number) => {
    const rest: Vec3 = node === FIRST ? TO_PORT : [0, 0, 0];
    b.left(at(t), at(t + PUSH_MS * 0.8), "drive")
      .thing(node, at(t), "track", { at: offset(BELOW, rest) }).thing(node, at(t + PUSH_MS * 0.8), "track", { at: rest })
      .cue(at(t + PUSH_MS * 0.62), "shellInsert", { rate }).seated(at(t + PUSH_MS * 0.8))
      .push(at(t + PUSH_MS * 0.6), KNOCK, 35, 130);
    if (last) b.thing(node, at(t + PUSH_MS), "track");
    else b.thing(node, at(t + PUSH_MS), "track", { at: rest }).thing(node, at(t + PUSH_MS + 45), "track", { at: offset(IN_TUBE, rest) }).thing(node, at(t + PUSH_MS + 45), "hidden");
    after.push(at(t + PUSH_MS));
  };
  let start = from;
  trips.forEach((shells, i) => {
    const last = i === trips.length - 1;
    const inAt = (i === 0 && first !== undefined ? (count === 1 ? to : first) : start + trip) - PUSH_MS;
    const end = shells === 2 ? inAt + PUSH_MS + trip * SECOND_BEAT : inAt + PUSH_MS;
    const pouch = start + (inAt - start) * 0.42;
    b.left(at(start), at(pouch), "belt").left(at(pouch + 12), at(inAt), "below");
    // The gun sinks a little while the hand is away, and is held against the push.
    if (i > 0) b.view(at(start), LOAD).view(at(pouch), LOAD_LOW);
    b.view(at(inAt), LOAD);
    if (shells === 2) {
      b.thing(FIRST, at(pouch), "hand", { at: offset(BELOW, TO_PORT), station: "below" }).thing(MAG, at(pouch), "hand", { at: IN_PALM, station: "below" });
      push(inAt, FIRST, false, 1);
      b.left(at(inAt + PUSH_MS + 8), at(end - PUSH_MS), "below").thing(MAG, at(end - PUSH_MS - 60), "track", { at: IN_PALM });
      push(end - PUSH_MS, MAG, last, 1.05);
    } else {
      b.thing(MAG, at(pouch), "hand", { at: BELOW, station: "below" });
      push(inAt, MAG, last, 1.02);
    }
    start = end;
  });
  return after;
}

/** From the last shell on: the hand to the pump, the gun up. */
function home(b: PlanBuilder, from: number): Plan {
  const { ms } = b;
  const at = (t: number) => b.share(t);
  const across = ms - ACROSS_MS;
  b.view(at(from), LOAD).view(at(across), ACROSS, 0.4).view(1, NO_POSE);
  backToGrip(b, at(from + 5), at(across - 5));
  return b.done(at(ms - 10));
}

function empty({ ms, rounds }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms);
  const at = (t: number) => b.share(t);
  const n = Math.max(1, rounds);
  // One shell alone has less time than the first of five.
  const pace = Math.min(1, (ms - 250) / 650);
  const on = (t: number) => at(t * pace);

  b.view(0, NO_POSE).view(on(90), GOING, 0.5).view(on(240), SIDE, SIDE_W).view(on(475), SIDE, SIDE_W).view(on(580), SIDE_SHUT, SIDE_W)
    .right(on(5), on(165), "waist").right(on(180), on(385), "side", ROUND_THE_STOCK)
    .thing(FIRST, 0, "hidden").thing(MAG, 0, "hidden").thing(MAG, on(165), "hand", { ...BESIDE, station: "side", hand: "right" })
    .thing(MAG, on(385), "track", BESIDE).thing(MAG, on(425), "track", OVER_EDGE).thing(MAG, on(455), "track", { ...DROPPED, fall: true })
    .cue(on(440), "shellInsert", { gain: 0.9, rate: 0.88 }).seated(on(455))
    .right(on(462), on(670), "grip", ROUND_THE_STOCK)
    .part("pump", 0, 1, on(485), 1, on(570), 0).thing(MAG, on(485), "track", DROPPED).thing(MAG, on(570), "track", CHAMBERED).thing(MAG, on(572), "hidden")
    .cue(on(535), "pumpForward").push(on(560), held(-1, -2, 0, 0, -0.004, -0.014), 40, 150).worked(on(575));
  if (n === 1) {
    b.thing(MAG, at(ms - 60), "track").view(1, NO_POSE).stop([1], 1);
    return b.done(at(ms - 10));
  }
  const crossed = 720;
  const last = ms - HOME_MS;
  b.view(at(crossed), ACROSS, 0.4);
  const after = feed(b, crossed, last, n - 1);
  b.stop([at(crossed), ...after], [at(ms - ACROSS_MS), ...after.map(() => after[after.length - 1])]);
  return home(b, last);
}

function tactical({ ms, rounds }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms);
  const at = (t: number) => b.share(t);
  const last = ms - HOME_MS;
  b.view(0, NO_POSE).view(at(270), LOAD).thing(FIRST, 0, "hidden").thing(MAG, at(150), "track").thing(MAG, at(155), "hidden");
  const after = feed(b, 20, last, Math.max(1, rounds), FIRST_IN_MS);
  b.stop(after, after[after.length - 1]);
  return home(b, last);
}

/** A shell is in the chamber's line and the pump still back: push it home. */
function action({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("action", Math.min(480, ms * 0.45), 480);
  return b.view(0, NO_POSE).view(b.at(175), SIDE, SIDE_W).view(b.at(265), SIDE_SHUT, SIDE_W).view(b.at(472), NO_POSE)
    .part("pump", 0, 1, b.at(165), 1, b.at(250), 0).cue(b.at(215), "pumpForward")
    .push(b.at(240), held(-1, -2, 0, 0, -0.004, -0.014), 40, 150)
    .done(b.at(476));
}

/** The muzzle goes round first: rolled with it still ahead, the gun would come nearer to the face. */
const TURNING = held(-30, 5, 34, -0.07, 0.002, -0.06);
/** On its left side, so the opening and the shell in it face the player. */
const PORT = held(-78, 13, 46, -0.1, 0.05, -0.08);
const PORT_ON = held(-84, 15, 46, -0.1, 0.057, -0.076);
const LEFT_SIDE = held(-8, 6, 44, -0.045, 0.002, -0.025);

/** The opening turned up, the pump drawn halfway: there is one in. Then the clean left side. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.55);
  return b.view(0, NO_POSE).view(b.at(290), TURNING, 0.7).view(b.at(580), PORT).view(b.at(820), PORT).view(b.at(1300), PORT_ON).view(b.at(1950), PORT_ON).view(b.at(2200), PORT)
    .view(b.at(2700), LEFT_SIDE).view(b.at(3130), LEFT_SIDE).view(b.at(3560), NO_POSE)
    .thing(FIRST, 0, "hidden").thing(FIRST, b.at(850), "track").thing(FIRST, b.at(2190), "hidden")
    .part("pump", 0, 0, b.at(860), 0, b.at(1230), 0.55, b.at(2030), 0.55, b.at(2170), 0)
    .cue(b.at(1040), "pumpBack", { gain: 0.5, rate: 0.85 }).cue(b.at(2115), "pumpForward", { gain: 0.8, rate: 0.95 })
    .push(b.at(2155), held(-1, -2, 0, 0, -0.004, -0.012), 40, 180)
    .done(b.at(3580));
}

export const breach: GunReload = {
  stations: {
    // The right hand down by the belt, out of the picture.
    waist: { at: [-0.1, -0.2, -0.02], palm: { fingers: [0.2, -0.75, 0.62], palm: [0.85, -0.2, -0.45] }, fingers: TRAY },
    // With the first shell at the opening on the right, and in after it.
    side: { node: MAG, at: [-0.01, 0.049, 0.125], palm: { fingers: [0.3, 0.1, 0.95], palm: [0.82, 0.53, -0.31] }, fingers: TRAY },
    below: { at: [0.004, 0.024, 0.165], palm: FROM_BELOW, fingers: FEEDING },
    drive: { at: [0.004, 0.036, 0.165], palm: FROM_BELOW, fingers: DRIVING },
  },
  empty,
  tactical,
  action,
  inspect,
  inspectMs: INSPECT_MS,
  magGrabDepth: 0.012,
};
