import {
  type GunPose, held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, type ThingMode,
} from "./plan";

/**
 * The reloads that guns still share, six kinds of them. A gun leaves its family
 * by getting plans of its own in its file; a family nobody uses can go.
 */

/** How far down the magazine has to be to be clear of the well (GunReload.magDropM). */
type Drop = number;

/**
 * A pose as the first reloads had it: turned to the right, up and to the body
 * in degrees, then metres towards the middle of the body, up and forward, meant
 * for the third person. In first person less of it is on the gun, and it comes up.
 */
class FamilyPlan extends PlanBuilder {
  pose(t: number, pose: GunPose) {
    const w = pose === NO_POSE ? 0 : 1;
    const { roll, pitch, yaw, right, up } = pose;
    this.body(t, pose, w);
    return this.view(t, {
      roll: roll * 0.7,
      pitch: pitch * 0.5 + VIEW_PITCH.pitch * w,
      yaw: yaw * 0.3,
      right: right * 0.5 - 0.02 * w,
      up: up * 0.3 + 0.06 * w,
      back: -0.04 * w,
    }, w);
  }

  mag(t: number, mode: ThingMode, down = 0, fall = false) {
    return this.thing(MAG, t, mode, { at: [0, -down, 0], fall });
  }

  /** An empty magazine shows no rounds between its lips; the fresh one, from `t` on, does. */
  emptyUntil(t: number) {
    return this.plan.kind === "empty" ? this.thing(ROUNDS, 0, "hidden").thing(ROUNDS, t, "track") : this;
  }
}
const VIEW_PITCH = held(0, 6, 0);
const ROUNDS = "part_mag_rounds";
const shape = (roll: number, pitch: number, yaw: number, centre: number, up: number, forward: number) =>
  held(roll, pitch, yaw, -centre, up, -forward);

/** Forge, Viper, Hush, Arc, Tally. */
export function magRifle(kind: "empty" | "tactical", { ms }: PlanNeed, drop: Drop): Plan {
  const R = shape(32, 8, 15, 0.05, -0.1, -0.04);
  const b = new FamilyPlan(kind, ms)
    .pose(0, NO_POSE).pose(0.12, R)
    .emptyUntil(0.47)
    // Hand onto the magazine, release it and pull it out.
    .left(0.03, 0.12, "mag")
    .cue(0.12, "magRelease")
    .mag(0, "track").mag(0.14, "track").mag(0.26, "track", drop)
    .cue(0.17, "magOut")
    // Old magazine into the chest pouch, fresh one out.
    .mag(0.26, "hand", drop)
    .left(0.27, 0.4, "chest")
    .mag(0.41, "hidden").cue(0.42, "magPouch").mag(0.47, "hand", drop)
    // Up into the well and seat it.
    .left(0.48, 0.6, "mag")
    .mag(0.6, "track", drop).mag(0.68, "track")
    .cue(0.66, "magIn").seated(0.66)
    .cue(0.72, "magSlap");
  if (kind === "tactical") return b.left(0.74, 0.84, "grip").pose(0.7, R).pose(0.86, NO_POSE).done(0.86);
  // Empty: rack the charging handle.
  return b
    .left(0.73, 0.81, "charging")
    .part("bolt", 0, 0, 0.83, 0, 0.88, 1, 0.895, 1, 0.91, 0)
    .cue(0.86, "chargingBack").cue(0.905, "chargingForward")
    .left(0.91, 0.98, "grip")
    .pose(0.88, R).pose(0.99, NO_POSE)
    .done(0.99);
}

/** Wren, Hornet, Lancer. The slide is locked back from the shot that emptied the gun. */
export function pistol(kind: "empty" | "tactical", { ms }: PlanNeed, drop: Drop): Plan {
  const R = shape(22, 14, 16, 0.03, -0.04, -0.05);
  const b = new FamilyPlan(kind, ms)
    .pose(0, NO_POSE).pose(0.12, R)
    .emptyUntil(0.3)
    .cue(0.07, "magRelease")
    // The magazine drops free and falls away.
    .mag(0, "track").mag(0.08, "track").mag(0.2, "track", 4 * drop, true).mag(0.2, "hidden")
    .cue(0.1, "magOut")
    // Fresh magazine from the belt.
    .left(0.06, 0.24, "belt")
    .cue(0.27, "magPouch")
    .mag(0.3, "hand", drop)
    .left(0.31, 0.48, "mag")
    .mag(0.48, "track", drop).mag(0.58, "track")
    .cue(0.55, "magIn").seated(0.55)
    .cue(0.62, "magSlap");
  if (kind === "tactical") return b.left(0.64, 0.76, "grip").pose(0.62, R).pose(0.8, NO_POSE).done(0.8);
  return b
    .part("bolt", 0, 1, 0.78, 1, 0.81, 0)
    .left(0.64, 0.74, "slide")
    .cue(0.78, "slideRelease")
    .left(0.81, 0.92, "grip")
    .pose(0.8, R).pose(0.95, NO_POSE)
    .done(0.95);
}

/** Kestrel, Pike: the bolt opens, the magazine is swapped, the bolt closes. */
export function boltAction(kind: "empty" | "tactical", { ms, open }: PlanNeed, drop: Drop): Plan {
  const R = shape(16, 6, 10, 0.04, -0.09, -0.04);
  const b = new FamilyPlan(kind, ms).pose(0, NO_POSE).pose(0.1, R);
  if (kind === "tactical") {
    // A round is in the chamber: only the magazine is changed, the bolt stays shut.
    return b
      .left(0.04, 0.17, "mag")
      .mag(0, "track").mag(0.2, "track").mag(0.31, "track", drop)
      .cue(0.22, "magOut")
      .mag(0.31, "hand", drop)
      .left(0.31, 0.43, "chest")
      .mag(0.44, "hidden").cue(0.45, "magPouch").mag(0.51, "hand", drop)
      .left(0.52, 0.65, "mag")
      .mag(0.65, "track", drop).mag(0.75, "track")
      .cue(0.73, "magIn").seated(0.73)
      .left(0.78, 0.9, "grip")
      .pose(0.8, R).pose(0.94, NO_POSE)
      .done(0.94);
  }
  // The one bolt stroke after the last shot: it opens here and closes on the new magazine.
  if (open) {
    b.part("boltLift", 0, 1, 0.89, 1, 0.92, 0).part("bolt", 0, 1, 0.84, 1, 0.88, 0).left(0.02, 0.34, "mag");
  } else {
    b.left(0.02, 0.12, "bolt")
      .part("boltLift", 0, 0, 0.12, 0, 0.17, 1, 0.89, 1, 0.92, 0)
      .part("bolt", 0, 0, 0.18, 0, 0.25, 1, 0.84, 1, 0.88, 0)
      .cue(0.14, "boltUp").cue(0.21, "boltBack")
      .left(0.26, 0.34, "mag");
  }
  return b
    .opensAt(0.25)
    .emptyUntil(0.57)
    .mag(0, "track").mag(0.35, "track").mag(0.43, "track", drop)
    .cue(0.37, "magOut")
    .mag(0.43, "hand", drop)
    .left(0.43, 0.52, "chest")
    .mag(0.52, "hidden").cue(0.53, "magPouch").mag(0.57, "hand", drop)
    .left(0.58, 0.68, "mag")
    .mag(0.68, "track", drop).mag(0.75, "track")
    .cue(0.73, "magIn").seated(0.73)
    .left(0.76, 0.83, "bolt")
    .cue(0.86, "boltForward").cue(0.905, "boltDown")
    .left(0.92, 0.99, "grip")
    .pose(0.9, R).pose(1, NO_POSE)
    .done(1);
}

/** Breach: one shell per missing round, pushed up into the loading port. */
export function shotgun(kind: "empty" | "tactical", { ms, rounds }: PlanNeed, drop: Drop): Plan {
  const n = Math.max(1, rounds);
  const R = shape(55, 4, 12, 0.05, -0.08, -0.04);
  const s0 = 0.08;
  const s1 = kind === "empty" ? 0.78 : 0.88;
  const per = (s1 - s0) / n;
  const b = new FamilyPlan(kind, ms)
    .pose(0, NO_POSE).pose(0.1, R)
    // The stand-in shell in the port is "in the tube".
    .mag(0, "track").mag(s0, "hidden");
  // A moment at which every shell is in the port the same way, and the gun still in its pose.
  const same = clampTo(1 - 0.02 / per, 0.9, 0.95);
  const after: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const t = s0 + i * per;
    // The first time the hand sets off with the gun: it cannot stay on the pump once the gun is up.
    b.left(i === 0 ? 0.02 : t, t + per * 0.38, "belt")
      .mag(t + per * 0.4, "hand", drop)
      .left(t + per * 0.42, t + per * 0.72, "mag")
      .mag(t + per * 0.72, "track", drop).mag(t + per * 0.88, "track")
      .cue(t + per * 0.86, "shellInsert").seated(t + per * 0.86);
    // Pushed on into the tube; the last one stays in the port.
    if (i < n - 1) b.mag(t + per * 0.96, "hidden");
    after.push(t + per * same);
  }
  b.stop(after, after[n - 1]);
  if (kind === "tactical") {
    return b.left(s1, s1 + 0.08, "grip").pose(s1 - 0.02, R).pose(s1 + 0.1, NO_POSE).done(s1 + 0.1);
  }
  // Empty: rack the pump (the stance's left hand already rides it).
  return b
    .left(0.78, 0.84, "grip")
    .pose(0.78, R).pose(0.86, NO_POSE)
    .part("pump", 0, 0, 0.86, 0, 0.9, 1, 0.92, 1, 0.95, 0)
    .cue(0.88, "pumpBack").cue(0.935, "pumpForward")
    .done(0.95);
}
const clampTo = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** Anvil: the cylinder swings out on its crane, empties, takes a speedloader, closes. */
export function revolver(kind: "empty" | "tactical", { ms }: PlanNeed): Plan {
  const open = shape(35, 10, 15, 0.03, -0.02, -0.04);
  const eject = shape(20, 65, 10, 0.03, 0.0, -0.05);
  const load = shape(25, -35, 15, 0.03, -0.04, -0.04);
  const close = shape(30, 5, 12, 0.03, -0.02, -0.04);
  const b = new FamilyPlan(kind, ms);
  // The chambers are empty from the push on the ejector until the new rounds are in.
  for (let i = 1; i <= 6; i += 1) b.thing(`part_round_${i}`, 0.27, "hidden").thing(`part_round_${i}`, 0.64, "track");
  return b
    .pose(0, NO_POSE).pose(0.12, open).pose(0.18, open)
    .left(0.04, 0.11, "cylinder")
    .part("crane", 0, 0, 0.11, 0, 0.17, 1, 0.74, 1, 0.8, 0)
    .cue(0.12, "cylinderOpen")
    // Muzzle up, shells out.
    .pose(0.26, eject).pose(0.3, eject)
    .cue(0.27, "shellsEject")
    // Speedloader from the belt into the cylinder, muzzle down.
    .left(0.3, 0.44, "belt")
    .pose(0.44, load).pose(0.7, load)
    .left(0.46, 0.62, "loader")
    .cue(0.64, "speedloaderIn").seated(0.64)
    .left(0.66, 0.72, "cylinder")
    .pose(0.8, close).pose(0.84, close)
    .cue(0.79, "cylinderClose")
    .left(0.82, 0.94, "grip")
    .pose(0.95, NO_POSE)
    .done(0.95);
}

/** Grinder: top cover up, box swapped, belt laid on the feed tray, cover down. */
export function heavy(kind: "empty" | "tactical", { ms }: PlanNeed, drop: Drop): Plan {
  const R = shape(16, 4, 10, 0.04, -0.06, -0.03);
  const b = new FamilyPlan(kind, ms)
    .pose(0, NO_POSE).pose(0.1, R)
    .left(0.03, 0.1, "cover")
    .part("cover", 0, 0, 0.11, 0, 0.17, 1, 0.76, 1, 0.8, 0)
    .cue(0.12, "coverOpen")
    .left(0.18, 0.25, "mag")
    .mag(0, "track").mag(0.26, "track").mag(0.33, "track", drop)
    .cue(0.28, "boxOut")
    .mag(0.33, "hand", drop)
    .left(0.33, 0.43, "hip")
    .mag(0.43, "hidden").cue(0.43, "magPouch").mag(0.47, "hand", drop)
    .left(0.47, 0.57, "mag")
    .mag(0.57, "track", drop).mag(0.62, "track")
    .cue(0.61, "boxIn")
    .left(0.63, 0.68, "feed")
    .cue(0.69, "beltLay").seated(0.69)
    .left(0.7, 0.75, "cover")
    .cue(0.78, "coverClose");
  if (kind === "tactical") return b.left(0.81, 0.9, "grip").pose(0.8, R).pose(0.92, NO_POSE).done(0.92);
  return b
    .left(0.81, 0.86, "charging")
    .part("bolt", 0, 0, 0.87, 0, 0.9, 1, 0.905, 1, 0.925, 0)
    .cue(0.88, "chargingBack").cue(0.92, "chargingForward")
    .left(0.93, 0.99, "grip")
    .pose(0.92, R).pose(1, NO_POSE)
    .done(1);
}
