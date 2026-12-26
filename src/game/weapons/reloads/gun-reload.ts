import type { FingerShape } from "./finger-shapes";
import type { Plan, PlanNeed, Vec3 } from "./plan";

/** What a gun's own file (forge.ts, wren.ts ...) says about its reloads and its inspect. */
export type GunReload = {
  /**
   * Places the hands go to, by the names the plans use. Every gun with a
   * magazine also has "mag", under the middle of its floor, and with `spareMag`
   * "spare" on the copy; an entry of that name here changes how it is held.
   */
  stations: Readonly<Record<string, StationSpec>>;
  empty(need: PlanNeed): Plan;
  tactical(need: PlanNeed): Plan;
  /** After a reload stopped with the rounds in: a plan that takes less than `need.ms`. Left out: the end of the `empty` one. */
  action?(need: PlanNeed): Plan;
  inspect(need: PlanNeed): Plan;
  inspectMs: number;
  /** A bolt worked by hand: the right hand and the bolt after a shot, over the `ms` until the next one. */
  stroke?(need: PlanNeed): Plan;
  /** The magazine is clear of the well this far down, metres. The gun is held where the left hand gets there. */
  magDropM?: number;
  /** The hand holds a magazine without geometry this far below socket_mag, metres. */
  magGrabDepth?: number;
  /** A second magazine can be seen next to the first (SPARE in the plans). */
  spareMag?: boolean;
  /** How far `boltLift` turns the bolt's handle, degrees. */
  boltLiftDeg?: number;
  /** How far `crane` swings the cylinder out and `cover` opens the cover, degrees. */
  craneDeg?: number;
  coverDeg?: number;
};

/** How the palm lies at a station: the ways the shared reloads use, or the two directions themselves. */
export type PalmStyle =
  | "under"
  | "side"
  | "rightSide"
  | "top"
  | "rear"
  | "chest"
  | "belt"
  | "hip"
  | {
    /** Where the fingers point, from the wrist to the middle knuckle, in the gun's frame. */
    fingers: Vec3;
    /** Where the palm looks: towards what it holds. */
    palm: Vec3;
  };

export type StationSpec = {
  /** The node it moves with. Left out: the gun itself. */
  node?: string;
  palm: PalmStyle;
  /** What the fingers do there (finger-shapes.ts). Left out: "open". */
  fingers?: FingerShape;
  /** The hand turns with the node too (a bolt handle that lifts), not only moves with it. */
  turns?: boolean;
  /** Further off by this (metres, the gun's frame) while the player aims in first person: here the hand would fill his view. */
  aimed?: Vec3;
  /** Further off by this (metres, the gun's frame) while the gun wears an optic, which stands where the hand would be. */
  withOptic?: Vec3;
} & (
  | {
    /** The palm's contact point in the gun's frame, every part at rest. */
    at: Vec3;
  }
  | {
    /** The same in the node's own frame. */
    inNode: Vec3;
  }
  | {
    /** The middle of the node's outermost 12 mm: 1 the gun's left, -1 its right (a bolt's knob). */
    tip: 1 | -1;
    /** Metres from there. */
    beside?: Vec3;
  }
);

/** (x, u, v) in mm as scripts/blender/make_review_guns.py has them, with the gun's grip at `origin`, in the gun's frame. */
export function authored(x: number, u: number, v: number, origin: readonly [number, number]): Vec3 {
  return [x / 1000, (v - origin[1]) / 1000, (u - origin[0]) / 1000];
}
