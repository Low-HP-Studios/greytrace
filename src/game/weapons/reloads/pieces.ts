import { type GunPose, held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, SPARE, type Vec3 } from "./plan";

/**
 * Building blocks for a gun's plans. Every time is a share of the plan, every
 * piece can be left out or replaced: a gun is not made of the same six moves.
 */

type Hand = "left" | "right";
const toStation = (b: PlanBuilder, hand: Hand, from: number, to: number, station: string, bend: Vec3 | null = null) =>
  hand === "left" ? b.left(from, to, station, bend) : b.right(from, to, station, bend);

/**
 * Where a thing is that is turned by `deg` about the gun's crosswise axis (+: its
 * lower end back) at the point `about`, and then moved by `by`. `rest` is its
 * own place in the gun, all in the gun's frame.
 */
export function tipped(deg: number, about: Vec3, rest: Vec3, by: Vec3 = [0, 0, 0]): { at: Vec3; turn: Vec3 } {
  const cos = Math.cos((deg * Math.PI) / 180);
  const sin = Math.sin((deg * Math.PI) / 180);
  const up = rest[1] - about[1];
  const along = rest[2] - about[2];
  return {
    at: [by[0], by[1] + up * (cos - 1) - along * sin, by[2] + up * sin + along * (cos - 1)],
    turn: [deg, 0, 0],
  };
}

/**
 * Takes the old magazine out: the hand sets off at `go`, has it at `grab`, it
 * is clear of the well at `out` (`drop` metres down) and gone in the pouch at `away`.
 */
export function takeOut(
  b: PlanBuilder,
  { go, grab, out, away }: { go: number; grab: number; out: number; away: number },
  { drop, pouch = "chest", turn = [0, 0, 0] }: { drop: number; pouch?: string; turn?: Vec3 },
) {
  const pull = grab + (out - grab) * 0.15;
  return b
    .left(go, grab, "mag")
    .thing(MAG, 0, "track").thing(MAG, pull, "track").thing(MAG, out, "track", { at: [0, -drop, 0], turn })
    .cue(grab, "magRelease").cue(pull + (out - pull) * 0.25, "magOut")
    .thing(MAG, out, "hand", { at: [0, -drop, 0], turn })
    .left(out, away, pouch)
    .thing(MAG, away, "hidden").cue(away, "magPouch");
}

/**
 * The old magazine leaves by itself: `by` is how fast it is thrown (metres a
 * second to the left, up and forward), `spin` how it turns (degrees a second).
 * With [0, 0, 0] it only falls. It is gone `ms` later.
 */
export function throwOut(
  b: PlanBuilder,
  at: number,
  { by = [0, 0, 0], spin = [0, 0, 0], ms = 450, node = MAG }: { by?: Vec3; spin?: Vec3; ms?: number; node?: string } = {},
) {
  return b.thing(node, at, "thrown", { throwBy: by, spin }).thing(node, Math.min(1, at + b.share(ms)), "hidden");
}

/**
 * Brings the new one in: the hand has it at `take`, in the pouch it is at or
 * goes to, sets off at `go` and is at the well at `well`. As the magazine itself,
 * or as the copy (`node: SPARE`) while the old one is still to be seen.
 */
export function bringIn(
  b: PlanBuilder,
  { take, go, well }: { take: number; go: number; well: number },
  { drop, node = MAG, bend = null, turn = [0, 0, 0] }: { drop: number; node?: typeof MAG | typeof SPARE; bend?: Vec3 | null; turn?: Vec3 },
) {
  if (node === SPARE) b.thing(SPARE, 0, "hidden");
  return b
    .thing(node, take, "hand", { at: [0, -drop, 0], turn })
    .left(go, well, node === SPARE ? "spare" : "mag", bend);
}

/**
 * Pushes it home between `from` and `to`: the click, the rounds and the push on
 * the gun come at the same moment. The copy changes places with the magazine there.
 */
export function seat(
  b: PlanBuilder,
  { from, to }: { from: number; to: number },
  { drop, node = MAG, push = held(0, 2.5, 0, 0, 0.012), turn = [0, 0, 0] }: {
    drop: number;
    node?: typeof MAG | typeof SPARE;
    push?: GunPose | null;
    /** How it stands before it goes in (a magazine that is hooked in and rocked back). */
    turn?: Vec3;
  },
) {
  const click = from + (to - from) * 0.8;
  b.thing(node, from, "track", { at: [0, -drop, 0], turn }).thing(node, to, "track").cue(click, "magIn").seated(click);
  if (node === SPARE) b.thing(SPARE, to, "hidden").thing(MAG, to, "track");
  if (push) b.push(click, push);
  return b;
}

/**
 * One pull of a handle, bolt or slide: the hand sets off at `go`, has it at
 * `grab`, it is back at `back`, is held there until `letGo` and home at `home`.
 */
export function pull(
  b: PlanBuilder,
  { go, grab, back, letGo, home }: { go: number; grab: number; back: number; letGo: number; home: number },
  { station = "charging", hand = "left" }: { station?: string; hand?: Hand } = {},
) {
  toStation(b, hand, go, grab, station);
  return b
    .part("bolt", 0, 0, grab, 0, back, 1, letGo, 1, home, 0)
    .cue((grab + back) / 2, "chargingBack").cue((letGo + home) / 2, "chargingForward");
}

/** The hand goes back to its hold. */
export const backToGrip = (b: PlanBuilder, from: number, to: number, hand: Hand = "left") => toStation(b, hand, from, to, "grip");

/** Shows the gun as `pose` holds it from `from` to `to`; the ways there and on are the times in between. */
export const look = (b: PlanBuilder, from: number, to: number, pose: GunPose) => b.view(from, pose).view(to, pose);

// ── The inspect every gun has until it gets its own ──

/** Third person: smaller, the gun is far from the camera. */
const INSPECT_IN_THIRD_PERSON = 0.55;

/** A look at the left side with both hands on the gun, then at the right side, for which the left hand lets go. */
export function lookBothSides({ ms }: PlanNeed, left: GunPose, right: GunPose, letsGo = true): Plan {
  const b = new PlanBuilder("inspect", ms).inThirdPerson(INSPECT_IN_THIRD_PERSON).view(0, NO_POSE);
  look(b, 0.13, 0.42, left);
  look(b, 0.6, 0.86, right);
  if (letsGo) b.left(0.42, 0.56, "hip").left(0.85, 0.96, "grip");
  return b.view(1, NO_POSE).done();
}
/** The muzzle to the left, low in the picture: the middle stays free. */
export const LONG_GUN_LEFT = held(-12, 9, 60, -0.05, 0.01, -0.03);
/** Rolled over to the left. Pointed to the right instead, it would break the wrist and need the left arm across the picture. */
export const LONG_GUN_RIGHT = held(-75, 15, 25, -0.06, 0.04, -0.06);
export const PISTOL_LEFT = held(-10, 8, 55, -0.06, 0.02, 0);
export const PISTOL_RIGHT = held(-55, 22, -8, -0.08, 0.04, 0);
