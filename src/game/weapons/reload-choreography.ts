import * as THREE from "three";
import type { WeaponId } from "./catalog";

/**
 * Per-gun reload choreography: a timeline over the normalized reload time
 * (0-1 of the gun's reloadMs, so gameplay timing never changes) that drives
 *
 *  (a) an offset of the gun from its stance pose (rolled and tilted towards
 *      the body, lowered and pulled in),
 *  (b) where the left hand goes (a point on the gun, or a pouch on the body)
 *      and how the palm faces,
 *  (c) the gun's moving parts (magazine, bolt or slide, pump, crane, cover),
 *
 * and fires named cue events at the moments sounds should play.
 *
 * The plan is pure data built once per (style, empty, shells) and cached;
 * evaluating it each frame writes into one reused ReloadFrame, no allocations.
 *
 * Gun points are in the gun's GLB frame (scripts/blender/make_review_guns.py):
 * metres, origin on the grip, +X the gun's left, +Y up, +Z along the barrel.
 * Body points are in the chest's character frame (Spine2): +X the body's
 * left, +Y up, +Z forward, metres before the character scale.
 */

export type ReloadStyle = "magRifle" | "pistol" | "boltAction" | "shotgun" | "revolver" | "heavy";

const RELOAD_STYLES: Record<WeaponId, ReloadStyle> = {
  forge: "magRifle",
  viper: "magRifle",
  hush: "magRifle",
  arc: "magRifle",
  tally: "magRifle",
  wren: "pistol",
  hornet: "pistol",
  lancer: "pistol",
  kestrel: "boltAction",
  pike: "boltAction",
  breach: "shotgun",
  anvil: "revolver",
  grinder: "heavy",
};

export function getReloadStyle(id: WeaponId): ReloadStyle {
  return RELOAD_STYLES[id];
}

/** Cue names, shared with the audio side (one sound file per cue and gun). */
export const RELOAD_CUES = [
  "magRelease", "magOut", "magPouch", "magIn", "magSlap",
  "chargingBack", "chargingForward",
  "slideRelease",
  "boltUp", "boltBack", "boltForward", "boltDown",
  "shellInsert", "pumpBack", "pumpForward",
  "cylinderOpen", "shellsEject", "speedloaderIn", "cylinderClose",
  "coverOpen", "boxOut", "boxIn", "beltLay", "coverClose",
] as const;
export type ReloadCue = (typeof RELOAD_CUES)[number];

/** Points on the gun the left hand can go to. "grip" is the stance's own left-hand hold. */
export type GunAnchor =
  | "grip"
  | "mag"
  | "charging"
  | "slide"
  | "bolt"
  | "cylinder"
  | "loader"
  | "cover"
  | "feed";
/** Points on the body (from Spine2, which sits at the lower chest): chest rig pouch, belt pouch (front left), hip pouch (left side). */
export type BodyAnchor = "chest" | "belt" | "hip";
export type HandAnchor = GunAnchor | BodyAnchor;

export function isBodyAnchor(anchor: HandAnchor): anchor is BodyAnchor {
  return anchor === "chest" || anchor === "belt" || anchor === "hip";
}

/**
 * Magazine (or the Breach's shell, or the Grinder's box) state:
 * "track" sits `magDrop` below its seat (0 seated), "hidden" is in a pouch,
 * "hand" travels with the left hand.
 */
export type MagMode = "track" | "hidden" | "hand";

// ── Plan data ──

type ScalarKey = { t: number; v: number };
type PoseKey = {
  t: number;
  /** Radians: top towards the gun's right (+), muzzle up (+), muzzle towards the body (+). */
  roll: number;
  pitch: number;
  yaw: number;
  /** Metres: towards the body's centre line, up, forward (along the view or chest). */
  center: number;
  up: number;
  forward: number;
  /** How "in reload" the pose is (first-person lift, head look-down). */
  w: number;
};
type HandMove = { from: number; to: number; anchor: HandAnchor };
type MagKey = { t: number; mode: MagMode; drop: number; fall: boolean };
type CueKey = { t: number; cue: ReloadCue };

export type ReloadPlan = {
  style: ReloadStyle;
  empty: boolean;
  shells: number;
  hand: HandMove[];
  pose: PoseKey[];
  bolt: ScalarKey[];
  boltLift: ScalarKey[];
  pump: ScalarKey[];
  crane: ScalarKey[];
  cover: ScalarKey[];
  mag: MagKey[];
  cues: CueKey[];
  /** Normalized time when everything is back at rest (tactical reloads finish early, then hold). */
  settled: number;
  /** The points on the gun (besides the grip) the left hand goes to: the gun stays where it can reach them all. */
  reach: GunAnchor[];
};

const DEG = Math.PI / 180;

type PoseShape = { roll: number; pitch: number; yaw: number; center: number; up: number; forward: number };
const REST_POSE: PoseShape = { roll: 0, pitch: 0, yaw: 0, center: 0, up: 0, forward: 0 };

function shape(rollDeg: number, pitchDeg: number, yawDeg: number, center: number, up: number, forward: number): PoseShape {
  return { roll: rollDeg * DEG, pitch: pitchDeg * DEG, yaw: yawDeg * DEG, center, up, forward };
}

class PlanBuilder {
  readonly plan: ReloadPlan;

  constructor(style: ReloadStyle, empty: boolean, shells: number) {
    this.plan = {
      style,
      empty,
      shells,
      hand: [],
      pose: [],
      bolt: [],
      boltLift: [],
      pump: [],
      crane: [],
      cover: [],
      mag: [],
      cues: [],
      settled: 1,
      reach: [],
    };
  }

  /** Left hand travels to `anchor` during [from, to] and stays there. */
  move(from: number, to: number, anchor: HandAnchor) {
    const { hand, reach } = this.plan;
    hand.push({ from, to, anchor });
    if (anchor !== "grip" && !isBodyAnchor(anchor) && !reach.includes(anchor)) reach.push(anchor);
    return this;
  }

  pose(t: number, p: PoseShape, w = p === REST_POSE ? 0 : 1) {
    this.plan.pose.push({ t, ...p, w });
    return this;
  }

  cue(t: number, cue: ReloadCue) {
    this.plan.cues.push({ t, cue });
    return this;
  }

  mag(t: number, mode: MagMode, drop = 0, fall = false) {
    this.plan.mag.push({ t, mode, drop, fall });
    return this;
  }

  key(track: "bolt" | "boltLift" | "pump" | "crane" | "cover", ...pairs: number[]) {
    for (let i = 0; i + 1 < pairs.length; i += 2) this.plan[track].push({ t: pairs[i], v: pairs[i + 1] });
    return this;
  }

  done(settled: number): ReloadPlan {
    this.plan.settled = settled;
    this.plan.cues.sort((a, b) => a.t - b.t);
    this.plan.mag.sort((a, b) => a.t - b.t);
    this.plan.hand.sort((a, b) => a.from - b.from);
    return this.plan;
  }
}

// ── Timelines (fractions of the reload) ──

/** Forge, Viper, Hush, Arc, Tally. */
function magRiflePlan(empty: boolean): ReloadPlan {
  const R = shape(32, 8, 15, 0.05, -0.1, -0.04);
  const b = new PlanBuilder("magRifle", empty, 0)
    .pose(0, REST_POSE).pose(0.12, R)
    // Hand onto the magazine, release it and pull it out.
    .move(0.03, 0.12, "mag")
    .cue(0.12, "magRelease")
    .mag(0, "track", 0).mag(0.14, "track", 0).mag(0.26, "track", 1)
    .cue(0.17, "magOut")
    // Old magazine into the chest pouch, fresh one out.
    .mag(0.26, "hand", 1)
    .move(0.27, 0.4, "chest")
    .mag(0.41, "hidden").cue(0.42, "magPouch").mag(0.47, "hand", 1)
    // Up into the well and seat it.
    .move(0.48, 0.6, "mag")
    .mag(0.6, "track", 1).mag(0.68, "track", 0)
    .cue(0.66, "magIn")
    .cue(0.72, "magSlap");
  if (!empty) {
    return b.move(0.74, 0.84, "grip").pose(0.7, R).pose(0.86, REST_POSE).done(0.86);
  }
  // Empty: rack the charging handle.
  return b
    .move(0.73, 0.81, "charging")
    .key("bolt", 0, 0, 0.83, 0, 0.88, 1, 0.895, 1, 0.91, 0)
    .cue(0.86, "chargingBack").cue(0.905, "chargingForward")
    .move(0.91, 0.98, "grip")
    .pose(0.88, R).pose(0.99, REST_POSE)
    .done(0.99);
}

/** Wren, Hornet, Lancer. The slide is locked back from the shot that emptied the gun. */
function pistolPlan(empty: boolean): ReloadPlan {
  const R = shape(22, 14, 16, 0.03, -0.04, -0.05);
  const b = new PlanBuilder("pistol", empty, 0)
    .pose(0, REST_POSE).pose(0.12, R)
    .cue(0.07, "magRelease")
    // The magazine drops free and falls away.
    .mag(0, "track", 0).mag(0.08, "track", 0).mag(0.2, "track", 4, true).mag(0.2, "hidden")
    .cue(0.1, "magOut")
    // Fresh magazine from the belt.
    .move(0.06, 0.24, "belt")
    .cue(0.27, "magPouch")
    .mag(0.3, "hand", 1)
    .move(0.31, 0.48, "mag")
    .mag(0.48, "track", 1).mag(0.58, "track", 0)
    .cue(0.55, "magIn")
    .cue(0.62, "magSlap");
  if (!empty) {
    return b.move(0.64, 0.76, "grip").pose(0.62, R).pose(0.8, REST_POSE).done(0.8);
  }
  return b
    .key("bolt", 0, 1, 0.78, 1, 0.81, 0)
    .move(0.64, 0.74, "slide")
    .cue(0.78, "slideRelease")
    .move(0.81, 0.92, "grip")
    .pose(0.8, R).pose(0.95, REST_POSE)
    .done(0.95);
}

/** Kestrel, Pike: the bolt opens, the magazine is swapped, the bolt closes. */
function boltActionPlan(empty: boolean): ReloadPlan {
  const R = shape(16, 6, 10, 0.04, -0.09, -0.04);
  if (!empty) {
    // A round is in the chamber: only the magazine is changed, the bolt stays shut.
    return new PlanBuilder("boltAction", empty, 0)
      .pose(0, REST_POSE).pose(0.1, R)
      .move(0.04, 0.17, "mag")
      .mag(0, "track", 0).mag(0.2, "track", 0).mag(0.31, "track", 1)
      .cue(0.22, "magOut")
      .mag(0.31, "hand", 1)
      .move(0.31, 0.43, "chest")
      .mag(0.44, "hidden").cue(0.45, "magPouch").mag(0.51, "hand", 1)
      .move(0.52, 0.65, "mag")
      .mag(0.65, "track", 1).mag(0.75, "track", 0)
      .cue(0.73, "magIn")
      .move(0.78, 0.9, "grip")
      .pose(0.8, R).pose(0.94, REST_POSE)
      .done(0.94);
  }
  // The one bolt stroke after the last shot: it opens here and closes on the new magazine.
  return new PlanBuilder("boltAction", empty, 0)
    .pose(0, REST_POSE).pose(0.1, R)
    .move(0.02, 0.12, "bolt")
    .key("boltLift", 0, 0, 0.12, 0, 0.17, 1, 0.89, 1, 0.92, 0)
    .key("bolt", 0, 0, 0.18, 0, 0.25, 1, 0.84, 1, 0.88, 0)
    .cue(0.14, "boltUp").cue(0.21, "boltBack")
    .move(0.26, 0.34, "mag")
    .mag(0, "track", 0).mag(0.35, "track", 0).mag(0.43, "track", 1)
    .cue(0.37, "magOut")
    .mag(0.43, "hand", 1)
    .move(0.43, 0.52, "chest")
    .mag(0.52, "hidden").cue(0.53, "magPouch").mag(0.57, "hand", 1)
    .move(0.58, 0.68, "mag")
    .mag(0.68, "track", 1).mag(0.75, "track", 0)
    .cue(0.73, "magIn")
    .move(0.76, 0.83, "bolt")
    .cue(0.86, "boltForward").cue(0.905, "boltDown")
    .move(0.92, 0.99, "grip")
    .pose(0.9, R).pose(1, REST_POSE)
    .done(1);
}

/** Breach: one shell per missing round, pushed up into the loading port. */
function shotgunPlan(empty: boolean, shells: number): ReloadPlan {
  const n = Math.max(1, shells);
  const R = shape(55, 4, 12, 0.05, -0.08, -0.04);
  const s0 = 0.08;
  const s1 = empty ? 0.78 : 0.88;
  const per = (s1 - s0) / n;
  const b = new PlanBuilder("shotgun", empty, n)
    .pose(0, REST_POSE).pose(0.1, R)
    // The stand-in shell in the port is "in the tube".
    .mag(0, "track", 0).mag(s0, "hidden");
  for (let i = 0; i < n; i += 1) {
    const t = s0 + i * per;
    // The first time the hand sets off with the gun: it cannot stay on the pump once the gun is up.
    b.move(i === 0 ? 0.02 : t, t + per * 0.38, "belt")
      .mag(t + per * 0.4, "hand", 1)
      .move(t + per * 0.42, t + per * 0.72, "mag")
      .mag(t + per * 0.72, "track", 1).mag(t + per * 0.88, "track", 0)
      .cue(t + per * 0.86, "shellInsert");
    // Pushed on into the tube; the last one stays in the port.
    if (i < n - 1) b.mag(t + per * 0.96, "hidden");
  }
  if (!empty) {
    return b.move(s1, s1 + 0.08, "grip").pose(s1 - 0.02, R).pose(s1 + 0.1, REST_POSE).done(s1 + 0.1);
  }
  // Empty: rack the pump (the stance's left hand already rides it).
  return b
    .move(0.78, 0.84, "grip")
    .pose(0.78, R).pose(0.86, REST_POSE)
    .key("pump", 0, 0, 0.86, 0, 0.9, 1, 0.92, 1, 0.95, 0)
    .cue(0.88, "pumpBack").cue(0.935, "pumpForward")
    .done(0.95);
}

/** Anvil: the cylinder swings out on its crane, empties, takes a speedloader, closes. */
function revolverPlan(empty: boolean): ReloadPlan {
  const open = shape(35, 10, 15, 0.03, -0.02, -0.04);
  const eject = shape(20, 65, 10, 0.03, 0.0, -0.05);
  const load = shape(25, -35, 15, 0.03, -0.04, -0.04);
  const close = shape(30, 5, 12, 0.03, -0.02, -0.04);
  return new PlanBuilder("revolver", empty, 0)
    .pose(0, REST_POSE).pose(0.12, open).pose(0.18, open)
    .move(0.04, 0.11, "cylinder")
    .key("crane", 0, 0, 0.11, 0, 0.17, 1, 0.74, 1, 0.8, 0)
    .cue(0.12, "cylinderOpen")
    // Muzzle up, shells out.
    .pose(0.26, eject).pose(0.3, eject)
    .cue(0.27, "shellsEject")
    // Speedloader from the belt into the cylinder, muzzle down.
    .move(0.3, 0.44, "belt")
    .pose(0.44, load).pose(0.7, load)
    .move(0.46, 0.62, "loader")
    .cue(0.64, "speedloaderIn")
    .move(0.66, 0.72, "cylinder")
    .pose(0.8, close).pose(0.84, close)
    .cue(0.79, "cylinderClose")
    .move(0.82, 0.94, "grip")
    .pose(0.95, REST_POSE)
    .done(0.95);
}

/** Grinder: top cover up, box swapped, belt laid on the feed tray, cover down. */
function heavyPlan(empty: boolean): ReloadPlan {
  const R = shape(16, 4, 10, 0.04, -0.06, -0.03);
  const b = new PlanBuilder("heavy", empty, 0)
    .pose(0, REST_POSE).pose(0.1, R)
    .move(0.03, 0.1, "cover")
    .key("cover", 0, 0, 0.11, 0, 0.17, 1, 0.76, 1, 0.8, 0)
    .cue(0.12, "coverOpen")
    .move(0.18, 0.25, "mag")
    .mag(0, "track", 0).mag(0.26, "track", 0).mag(0.33, "track", 1)
    .cue(0.28, "boxOut")
    .mag(0.33, "hand", 1)
    .move(0.33, 0.43, "hip")
    .mag(0.43, "hidden").cue(0.43, "magPouch").mag(0.47, "hand", 1)
    .move(0.47, 0.57, "mag")
    .mag(0.57, "track", 1).mag(0.62, "track", 0)
    .cue(0.61, "boxIn")
    .move(0.63, 0.68, "feed")
    .cue(0.69, "beltLay")
    .move(0.7, 0.75, "cover")
    .cue(0.78, "coverClose");
  if (!empty) {
    return b.move(0.81, 0.9, "grip").pose(0.8, R).pose(0.92, REST_POSE).done(0.92);
  }
  return b
    .move(0.81, 0.86, "charging")
    .key("bolt", 0, 0, 0.87, 0, 0.9, 1, 0.905, 1, 0.925, 0)
    .cue(0.88, "chargingBack").cue(0.92, "chargingForward")
    .move(0.93, 0.99, "grip")
    .pose(0.92, R).pose(1, REST_POSE)
    .done(1);
}

const planCache = new Map<string, ReloadPlan>();

/** The cached timeline for one reload (built on first use). */
export function getReloadPlan(style: ReloadStyle, empty: boolean, shells: number): ReloadPlan {
  const key = `${style}|${empty ? 1 : 0}|${style === "shotgun" ? shells : 0}`;
  let plan = planCache.get(key);
  if (!plan) {
    switch (style) {
      case "magRifle": plan = magRiflePlan(empty); break;
      case "pistol": plan = pistolPlan(empty); break;
      case "boltAction": plan = boltActionPlan(empty); break;
      case "shotgun": plan = shotgunPlan(empty, shells); break;
      case "revolver": plan = revolverPlan(empty); break;
      case "heavy": plan = heavyPlan(empty); break;
    }
    planCache.set(key, plan);
  }
  return plan;
}

// ── Evaluation ──

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (t: number) => t * t * (3 - 2 * t);
const easeIn = (t: number) => t * t;

function evalScalar(keys: readonly ScalarKey[], t: number): number {
  if (keys.length === 0) return 0;
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i += 1) {
    const b = keys[i];
    if (t < b.t) {
      const a = keys[i - 1];
      return a.v + (b.v - a.v) * smooth(clamp01((t - a.t) / Math.max(1e-4, b.t - a.t)));
    }
  }
  return keys[keys.length - 1].v;
}

/** What the visuals read each frame. Written in place by ReloadChoreographer. */
export type ReloadFrame = {
  active: boolean;
  weaponId: WeaponId | null;
  style: ReloadStyle;
  empty: boolean;
  /** 0-1 of the reload. */
  progress: number;
  /** 0 at rest, 1 fully in the reload pose. */
  weight: number;
  roll: number;
  pitch: number;
  yaw: number;
  center: number;
  up: number;
  forward: number;
  /** Left hand: between `handFrom` and `handTo`, `handBlend` of the way. */
  handFrom: HandAnchor;
  handTo: HandAnchor;
  handBlend: number;
  /** Parts, 0-1: bolt/slide/charging handle back, bolt handle lifted, pump back, crane out, cover open. */
  bolt: number;
  boltLift: number;
  pump: number;
  crane: number;
  cover: number;
  magMode: MagMode;
  /** Below the seat, in units of the gun's magazine drop distance. */
  magDrop: number;
  /** 0 while reloading; up to 1 while a reload that was cut short lets go: the left hand is this far back on the grip. */
  release: number;
  /** ReloadPlan.reach of the reload being shown. */
  reach: readonly GunAnchor[];
  /** Cues crossed this frame, in order (cleared every update). */
  cues: ReloadCue[];
};

export function createReloadFrame(): ReloadFrame {
  return {
    active: false,
    weaponId: null,
    style: "magRifle",
    empty: false,
    progress: 0,
    weight: 0,
    roll: 0,
    pitch: 0,
    yaw: 0,
    center: 0,
    up: 0,
    forward: 0,
    handFrom: "grip",
    handTo: "grip",
    handBlend: 0,
    bolt: 0,
    boltLift: 0,
    pump: 0,
    crane: 0,
    cover: 0,
    magMode: "track",
    magDrop: 0,
    release: 0,
    reach: [],
    cues: [],
  };
}

function evalPose(plan: ReloadPlan, t: number, out: ReloadFrame) {
  const keys = plan.pose;
  let a = keys[0];
  let b = keys[0];
  let s = 0;
  if (t >= keys[keys.length - 1].t) {
    a = b = keys[keys.length - 1];
  } else {
    for (let i = 1; i < keys.length; i += 1) {
      if (t < keys[i].t) {
        a = keys[i - 1];
        b = keys[i];
        s = smooth(clamp01((t - a.t) / Math.max(1e-4, b.t - a.t)));
        break;
      }
    }
  }
  out.roll = a.roll + (b.roll - a.roll) * s;
  out.pitch = a.pitch + (b.pitch - a.pitch) * s;
  out.yaw = a.yaw + (b.yaw - a.yaw) * s;
  out.center = a.center + (b.center - a.center) * s;
  out.up = a.up + (b.up - a.up) * s;
  out.forward = a.forward + (b.forward - a.forward) * s;
  out.weight = a.w + (b.w - a.w) * s;
}

function evalHand(plan: ReloadPlan, t: number, out: ReloadFrame) {
  let current: HandAnchor = "grip";
  out.handFrom = "grip";
  out.handTo = "grip";
  out.handBlend = 0;
  for (const move of plan.hand) {
    if (t >= move.to) {
      current = move.anchor;
      continue;
    }
    if (t > move.from) {
      out.handFrom = current;
      out.handTo = move.anchor;
      out.handBlend = smooth(clamp01((t - move.from) / Math.max(1e-4, move.to - move.from)));
      return;
    }
    break;
  }
  out.handFrom = current;
  out.handTo = current;
}

function evalMag(plan: ReloadPlan, t: number, out: ReloadFrame) {
  const keys = plan.mag;
  out.magMode = "track";
  out.magDrop = 0;
  if (keys.length === 0) return;
  let index = -1;
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i].t <= t) index = i;
    else break;
  }
  if (index < 0) {
    out.magMode = keys[0].mode;
    out.magDrop = keys[0].drop;
    return;
  }
  const a = keys[index];
  out.magMode = a.mode;
  out.magDrop = a.drop;
  const b = keys[index + 1];
  if (a.mode === "track" && b && b.mode === "track" && b.t > a.t) {
    const s = clamp01((t - a.t) / (b.t - a.t));
    out.magDrop = a.drop + (b.drop - a.drop) * (b.fall ? easeIn(s) : smooth(s));
  }
}

/** Fills `out` for normalized time `t` of `plan` (cues are left alone). */
export function evaluateReloadPlan(plan: ReloadPlan, t: number, out: ReloadFrame) {
  out.style = plan.style;
  out.empty = plan.empty;
  out.progress = t;
  evalPose(plan, t, out);
  evalHand(plan, t, out);
  evalMag(plan, t, out);
  out.bolt = evalScalar(plan.bolt, t);
  out.boltLift = evalScalar(plan.boltLift, t);
  out.pump = evalScalar(plan.pump, t);
  out.crane = evalScalar(plan.crane, t);
  out.cover = evalScalar(plan.cover, t);
  out.release = 0;
  out.reach = plan.reach;
}

/** Takes a frame `released` (0-1) of the way back to the gun's normal carry. */
function releaseReloadFrame(out: ReloadFrame, released: number) {
  const keep = 1 - released;
  out.release = released;
  out.weight *= keep;
  out.roll *= keep;
  out.pitch *= keep;
  out.yaw *= keep;
  out.center *= keep;
  out.up *= keep;
  out.forward *= keep;
  out.bolt *= keep;
  out.boltLift *= keep;
  out.pump *= keep;
  out.crane *= keep;
  out.cover *= keep;
  // A magazine still by its well slides home; one in the hand or a pouch is back when the gun is.
  if (out.magMode === "track") out.magDrop *= keep;
}

/** The reload as WeaponSystem reports it (see WeaponReloadState). */
export type ReloadInput = {
  active: boolean;
  weaponId: WeaponId | null;
  empty: boolean;
  roundsToLoad: number;
  serial: number;
  progress: number;
  remainingMs: number;
};

/**
 * A reload cut short eases back to the normal carry over this. Shorter than
 * the 200 ms a gun takes to go down in a switch, so it is done before the next one shows.
 */
const RELEASE_MS = 180;
/** A pose this small (ReloadFrame.weight) is simply dropped. */
const RELEASE_MIN_WEIGHT = 0.02;
/** A reload that had to wait for the one before it catches up over this share of its time. */
const CATCH_UP_SHARE = 0.3;

/**
 * Follows the weapon's reload, evaluates its plan into `frame` and collects
 * the cues crossed since the last update. A reload that ends early
 * (cancelled) is let go over RELEASE_MS, with no more cues, and only then the
 * frame goes inactive. One that completes flushes its remaining cues. A new
 * reload of a gun that came straight back up waits for that, then catches up.
 */
export class ReloadChoreographer {
  readonly frame: ReloadFrame = createReloadFrame();
  private plan: ReloadPlan | null = null;
  private serial = -1;
  private lastProgress = 0;
  /** When the reload being let go was cut short, or null. */
  private releasedAtMs: number | null = null;
  /** How far the reload had come when it could start here (0: it did not wait). */
  private lateBy = 0;

  /**
   * `input` is the raised gun's reload, or null when it is not the gun in the
   * hands; `completedSerial` is the serial of the last reload that finished.
   */
  update(input: ReloadInput | null, completedSerial: number, nowMs: number): ReloadFrame {
    const frame = this.frame;
    frame.cues.length = 0;

    const active = input !== null && input.active && input.weaponId !== null;
    if (this.plan && this.releasedAtMs === null && (!active || input.serial !== this.serial)) {
      // The previous reload ended: if it completed, play out its last cues.
      if (completedSerial === this.serial) this.collectCues(this.lastProgress, 1.0001);
      this.releasedAtMs = nowMs;
    }
    const waited = this.releasedAtMs !== null;
    if (this.plan && this.releasedAtMs !== null) {
      const released = (nowMs - this.releasedAtMs) / RELEASE_MS;
      evaluateReloadPlan(this.plan, this.lastProgress, frame);
      if (released < 1 && frame.weight >= RELEASE_MIN_WEIGHT) {
        releaseReloadFrame(frame, smooth(clamp01(released)));
        return frame;
      }
      this.plan = null;
      this.releasedAtMs = null;
    }
    if (!active) {
      frame.active = false;
      return frame;
    }

    let t = clamp01(input.progress);
    if (!this.plan) {
      this.plan = getReloadPlan(getReloadStyle(input.weaponId!), input.empty, input.roundsToLoad);
      this.serial = input.serial;
      this.lastProgress = -1;
      this.lateBy = waited ? t : 0;
    }
    if (this.lateBy > 0) t -= this.lateBy * (1 - smooth(clamp01((t - this.lateBy) / CATCH_UP_SHARE)));
    frame.active = true;
    frame.weaponId = input.weaponId;
    evaluateReloadPlan(this.plan, t, frame);
    this.collectCues(this.lastProgress, t);
    this.lastProgress = t;
    return frame;
  }

  /** Forget the current reload without playing its cues. */
  reset() {
    this.plan = null;
    this.serial = -1;
    this.releasedAtMs = null;
    this.frame.active = false;
    this.frame.cues.length = 0;
  }

  private collectCues(from: number, to: number) {
    if (!this.plan) return;
    for (const key of this.plan.cues) {
      if (key.t > from && key.t <= to) this.frame.cues.push(key.cue);
    }
  }
}

// ── Where the hand goes on each gun ──

/** Palm orientation at an anchor. Gun styles use the gun's axes, body styles the chest's. */
export type PalmStyle =
  | "under"
  | "side"
  | "rightSide"
  | "top"
  | "rear"
  | "chest"
  | "belt"
  | "hip";

export type ReloadAnchorPoint = {
  /** The node it rides on (null: the gun root). */
  node: THREE.Object3D | null;
  /** Position in that node's local frame (gun frame for the root). */
  local: THREE.Vector3;
  /** The same point in the gun's frame, every part at rest. */
  rest: THREE.Vector3;
  palm: PalmStyle;
  /** Slides back with the bolt track (a charging handle on the receiver). */
  followsBolt: boolean;
};

export type GunReloadRig = {
  style: ReloadStyle;
  anchors: Partial<Record<GunAnchor, ReloadAnchorPoint>>;
  /** The hand holds the magazine this far below socket_mag (when the magazine has no geometry to read). */
  magGrabDepth: number;
  /**
   * Where the palm holds the magazine (the Breach's shell, the Grinder's
   * box): the middle of its bottom face, in the gun's frame with the
   * magazine seated (null: socket_mag less magGrabDepth). The palm cups it
   * from below, so it is never inside the magazine.
   */
  magGrab: THREE.Vector3 | null;
  /** One unit of ReloadFrame.magDrop, metres. */
  magDropM: number;
  /** How far the crane swings the cylinder out (radians, about the barrel; + to the gun's left). */
  craneSwing: number;
  /** Top cover opening angle (radians, rear edge up). */
  coverOpen: number;
  /** Bolt handle lift (radians about the barrel; + raises a handle on the right). */
  boltLift: number;
};

export const BODY_ANCHORS: Record<BodyAnchor, { offset: THREE.Vector3; palm: PalmStyle }> = {
  // Magazine pouch on the chest rig, a little left of centre.
  chest: { offset: new THREE.Vector3(0.06, -0.02, 0.17), palm: "chest" },
  // Belt pouch, front left.
  belt: { offset: new THREE.Vector3(0.13, -0.2, 0.12), palm: "belt" },
  // Hip pouch on the left side (the Grinder's spare box).
  hip: { offset: new THREE.Vector3(0.19, -0.22, 0.03), palm: "hip" },
};

/** Authoring (x, u, v) mm from make_review_guns.py with the gun's grip ORIGIN (u, v) -> GLB metres. */
function authored(x: number, u: number, v: number, origin: readonly [number, number]) {
  return new THREE.Vector3(x / 1000, (v - origin[1]) / 1000, (u - origin[0]) / 1000);
}

type AnchorSpec =
  | { node: string | null; gun: THREE.Vector3; palm: PalmStyle; followsBolt?: boolean }
  | { node: string; local: THREE.Vector3; palm: PalmStyle }
  | { node: string; extremeX: -1 | 1; palm: PalmStyle };

type GunSpec = {
  anchors: Partial<Record<GunAnchor, AnchorSpec>>;
  magGrabDepth?: number;
  magDropM?: number;
};

/** A pistol's fresh magazine is brought in this far below its seat (within the support arm's reach under the strong hand), then pushed home. */
const PISTOL_MAG_DROP_M = 0.06;

/**
 * Charging handles, slides, bolt handles and the like, read off each
 * builder in make_review_guns.py (final picks: forge r1, anvil v2, viper v1,
 * kestrel v2, hornet v2, lancer v1, hush v1, breach v1, arc v3, tally v3,
 * pike v3, grinder v2).
 */
const GUN_SPECS: Record<WeaponId, GunSpec> = {
  // Side charger knob on the receiver's left (x 21-35, u 204, v 12.5); it doesn't move, the hand pulls it back.
  forge: {
    anchors: { charging: { node: null, gun: authored(30, 204, 12.5, [18, -92]), palm: "side", followsBolt: true } },
  },
  // Charging knob on the bolt, left side (u 142, v 11.5).
  viper: { anchors: { charging: { node: "part_bolt", gun: authored(28, 142, 11.5, [28, -86]), palm: "side" } } },
  hush: { anchors: { charging: { node: "part_bolt", gun: authored(28, 142, 9.7, [28, -86]), palm: "side" } } },
  arc: { anchors: { charging: { node: "part_bolt", gun: authored(28, 205, 1, [28, -86]), palm: "side" } } },
  tally: { anchors: { charging: { node: "part_bolt", gun: authored(25, 182, 11.5, [34, -90]), palm: "side" } } },
  // Slide serrations at the rear, over the top.
  wren: { anchors: { slide: { node: "part_bolt", gun: authored(0, -38, 22, [-30, -62]), palm: "top" } }, magGrabDepth: 0.02, magDropM: PISTOL_MAG_DROP_M },
  hornet: { anchors: { slide: { node: "part_bolt", gun: authored(0, -38, 22, [-28, -62]), palm: "top" } }, magGrabDepth: 0.02, magDropM: PISTOL_MAG_DROP_M },
  // Charging knob on the left of the bolt (u 58, v 21.7).
  lancer: { anchors: { slide: { node: "part_bolt", gun: authored(22, 58, 21.7, [-30, -62]), palm: "side" } }, magGrabDepth: 0.02, magDropM: PISTOL_MAG_DROP_M },
  // Bolt handle: the right-most point of part_bolt (the knob).
  kestrel: { anchors: { bolt: { node: "part_bolt", extremeX: -1, palm: "top" } } },
  pike: { anchors: { bolt: { node: "part_bolt", extremeX: -1, palm: "top" } } },
  // The loose shell under the loading port: the hand pushes it up from just below socket_mag.
  breach: { anchors: {}, magGrabDepth: 0.012, magDropM: 0.1 },
  // Cylinder (r 22 mm, node on its axis): left side, and behind its rear face for the speedloader.
  anvil: {
    anchors: {
      cylinder: { node: "part_cylinder", local: new THREE.Vector3(0.03, 0, -0.004), palm: "side" },
      loader: { node: "part_cylinder", local: new THREE.Vector3(0, 0, -0.06), palm: "rear" },
    },
  },
  // Cover latch at the cover's rear (u 13-22, top v 47), feed tray lip on the left (u 92-172, v 22),
  // charging handle on the right of the bolt (x -35..-23, u 196-207, v -3..9).
  grinder: {
    anchors: {
      cover: { node: "part_cover", gun: authored(0, 17.5, 49, [28, -94]), palm: "top" },
      feed: { node: null, gun: authored(28, 132, 30, [28, -94]), palm: "top" },
      charging: { node: "part_bolt", gun: authored(-36, 201, 3, [28, -94]), palm: "rightSide" },
    },
    magGrabDepth: 0.105,
  },
};

const DEFAULT_MAG_GRAB_DEPTH = 0.09;
/** Clear of every well (the deepest holds 5 cm of its magazine), and still within the arm's reach. */
const DEFAULT_MAG_DROP_M = 0.1;
const CRANE_SWING_RAD = 80 * DEG;
const COVER_OPEN_RAD = 70 * DEG;
const BOLT_LIFT_RAD: Partial<Record<WeaponId, number>> = { kestrel: 60 * DEG };

const _m = new THREE.Matrix4();
const _local = new THREE.Matrix4();

/** The node's transform relative to `root` from the rest pose (local matrices up the chain). */
function restMatrixToRoot(node: THREE.Object3D, root: THREE.Object3D, out: THREE.Matrix4) {
  out.identity();
  for (let n: THREE.Object3D | null = node; n && n !== root; n = n.parent) {
    _local.compose(n.position, n.quaternion, n.scale);
    out.premultiply(_local);
  }
  return out;
}

/** Average of the node's mesh vertices within 12 mm of its extreme in X (sign -1: the gun's right). */
function extremeXPoint(node: THREE.Object3D, sign: -1 | 1): THREE.Vector3 | null {
  const points: THREE.Vector3[] = [];
  node.updateMatrixWorld(true);
  const toNode = new THREE.Matrix4().copy(node.matrixWorld).invert();
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const position = mesh.geometry.getAttribute("position");
    if (!position) return;
    const toLocal = new THREE.Matrix4().multiplyMatrices(toNode, mesh.matrixWorld);
    for (let i = 0; i < position.count; i += 1) {
      points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toLocal));
    }
  });
  if (points.length === 0) return null;
  let extreme = -Infinity;
  for (const p of points) extreme = Math.max(extreme, p.x * sign);
  const sum = new THREE.Vector3();
  let count = 0;
  for (const p of points) {
    if (p.x * sign >= extreme - 0.012) {
      sum.add(p);
      count += 1;
    }
  }
  return sum.divideScalar(Math.max(1, count));
}

/**
 * Middle of a part's bottom face in `root`'s frame at rest: the mean of its
 * vertices within FLOOR_BAND of its lowest point (the gun's -Y).
 */
function floorPoint(node: THREE.Object3D, root: THREE.Object3D): THREE.Vector3 | null {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const points: THREE.Vector3[] = [];
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const position = mesh.geometry.getAttribute("position");
    if (!position) return;
    const toLocal = new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld);
    for (let i = 0; i < position.count; i += 1) {
      points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toLocal));
    }
  });
  if (points.length === 0) return null;
  let lowest = Infinity;
  for (const p of points) lowest = Math.min(lowest, p.y);
  const sum = new THREE.Vector3();
  let count = 0;
  for (const p of points) {
    if (p.y > lowest + FLOOR_BAND) continue;
    sum.add(p);
    count += 1;
  }
  return sum.divideScalar(Math.max(1, count));
}
const FLOOR_BAND = 0.004;

/** Resolves a gun's reload anchors against its model instance (run once per gun). */
export function createGunReloadRig(root: THREE.Object3D, id: WeaponId): GunReloadRig {
  const spec = GUN_SPECS[id];
  const anchors: Partial<Record<GunAnchor, ReloadAnchorPoint>> = {};
  for (const [name, anchor] of Object.entries(spec.anchors) as [GunAnchor, AnchorSpec][]) {
    const node = anchor.node ? root.getObjectByName(anchor.node) ?? null : null;
    if (anchor.node && !node) {
      console.warn(`[Reload] ${id}: no ${anchor.node} for the ${name} anchor`);
      continue;
    }
    let local: THREE.Vector3 | null;
    if ("local" in anchor) {
      local = anchor.local.clone();
    } else if ("extremeX" in anchor) {
      local = node ? extremeXPoint(node, anchor.extremeX) : null;
    } else {
      local = anchor.gun.clone();
      if (node) local.applyMatrix4(_m.copy(restMatrixToRoot(node, root, _m)).invert());
    }
    if (!local) continue;
    const rest = local.clone();
    if (node) rest.applyMatrix4(restMatrixToRoot(node, root, _m));
    anchors[name] = {
      node,
      local,
      rest,
      palm: anchor.palm,
      followsBolt: "followsBolt" in anchor && anchor.followsBolt === true,
    };
  }
  const magNode = root.getObjectByName("part_mag");
  return {
    style: getReloadStyle(id),
    anchors,
    magGrabDepth: spec.magGrabDepth ?? DEFAULT_MAG_GRAB_DEPTH,
    magGrab: magNode ? floorPoint(magNode, root) : null,
    magDropM: spec.magDropM ?? DEFAULT_MAG_DROP_M,
    craneSwing: CRANE_SWING_RAD,
    coverOpen: COVER_OPEN_RAD,
    boltLift: BOLT_LIFT_RAD[id] ?? 0,
  };
}
