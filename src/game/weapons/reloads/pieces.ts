import type { StationSpec } from "./gun-reload";
import { MAG, type PlanBuilder, type Vec3 } from "./plan";

// Building blocks more than one gun's plans use. Every time is a share of the plan.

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
 * No place to go to, only a palm to turn by (`turnBy`): flat to the gun's left side, the fingers ahead. A hand
 * with its palm down that has to end under the barrel turns the wrong way round without it, and wrings the forearm.
 */
export const PALM_TO_GUN: StationSpec = { at: [0.06, 0.09, 0.2], palm: { fingers: [-0.15, 0.1, 0.98], palm: [-1, 0, -0.15] }, fingers: "flat" };

/** The left hand goes back to its hold. */
export const backToGrip = (b: PlanBuilder, from: number, to: number) => b.left(from, to, "grip");
