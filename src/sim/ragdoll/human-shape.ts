import type { Vec3 } from "../contracts";

/**
 * The body a ragdoll has: its parts, joints and what of it touches the ground, worked out from where
 * the joints of a body are in its rest pose. Metres in the game, seen from the front of the body:
 * +X its left, +Y up, +Z ahead, the arms held out and down.
 */

export const PARTS = [
  "pelvis", "chest", "head", "upperArmL", "upperArmR", "foreArmL", "foreArmR", "thighL", "thighR", "shinL", "shinR",
  "footL", "footR", "gun",
] as const;
export type PartName = (typeof PARTS)[number];
export const PART = Object.fromEntries(PARTS.map((name, i) => [name, i])) as Record<PartName, number>;
export const GUN = PART.gun;

/** The joints that have to be known, as the bones of our bodies are called. */
export const REST_JOINTS = [
  "Hips", "Spine1", "Spine2", "Neck", "Head", "LeftArm", "RightArm", "LeftForeArm", "RightForeArm", "LeftHand", "RightHand",
  "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase",
] as const;
export type RestJoint = (typeof REST_JOINTS)[number];
export type RestPose = Readonly<Record<RestJoint, Vec3>>;

/** The bone a part is placed by. */
export const PART_JOINT: Readonly<Record<Exclude<PartName, "gun">, RestJoint>> = {
  pelvis: "Hips", chest: "Spine2", head: "Head", upperArmL: "LeftArm", upperArmR: "RightArm", foreArmL: "LeftForeArm",
  foreArmR: "RightForeArm", thighL: "LeftUpLeg", thighR: "RightUpLeg", shinL: "LeftLeg", shinR: "RightLeg", footL: "LeftFoot",
  footR: "RightFoot",
};

export type BodyPart = {
  /** Its middle, from its joint. */
  middle: Vec3;
  /** 1 / mass, and 1 / how hard it is to turn about each axis of the rest pose. */
  lightMass: number;
  light: Vec3;
  /** The same as one number, for the drag of the joints. */
  lazy: number;
};

export type JointGroup = "legs" | "trunk" | "arms";
export type BodyJoint = {
  parent: number;
  child: number;
  group: JointGroup;
  /** 1 left, -1 right, 0 the middle. */
  side: number;
  /** Its place, from the middle of each part. */
  onParent: Vec3;
  onChild: Vec3;
  /** Its frame on each part (x, y, z, w): Y along the bone, X the axis it bends about. */
  parentFrame: readonly number[];
  childFrame: readonly number[];
  /** Bend, twist, sideways (radians). */
  least: Vec3;
  most: Vec3;
  /** Bend and sideways share one limit, as in a ball joint. */
  round: boolean;
  /** How much of the hold and of the drag of RAGDOLL it has. */
  holds: number;
  lasts: number;
  drags: number;
  /** How hard it stops at its limits: 1 at once. A shoulder is soft: an arm under him must not lift him. */
  stops: number;
};

/** A ball on a part (from its middle) that touches floor and blocks. */
export type BodyBall = { part: number; at: Vec3; radius: number };
/** Two bones that do not go through each other. */
export type BodyPair = { a: number; b: number; a0: Vec3; a1: Vec3; b0: Vec3; b1: Vec3; apart: number; gun: boolean };

export type RagdollShape = {
  parts: readonly BodyPart[];
  joints: readonly BodyJoint[];
  balls: readonly BodyBall[];
  pairs: readonly BodyPair[];
  /** The balls of the hands, left and right, whose place is measured at the start. */
  handBalls: readonly [number, number];
};

/** Kilograms. */
const MASS: Readonly<Record<PartName, number>> = {
  pelvis: 15, chest: 25, head: 5.5, upperArmL: 2.4, upperArmR: 2.4, foreArmL: 2, foreArmR: 2, thighL: 8.5, thighR: 8.5,
  shinL: 4, shinR: 4, footL: 1.4, footR: 1.4, gun: 3,
};

/** The Forge the bots carry: from its grip, along its barrel (+Z) and up. */
const GUN_BUTT: Vec3 = [0, 0.03, -0.25];
const GUN_MUZZLE: Vec3 = [0, 0.09, 0.61];
const GUN_FOOT: Vec3 = [0, -0.11, 0.12];
const GUN_TOP: Vec3 = [0, 0.13, 0.02];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => add(scale(a, 1 - t), scale(b, t));
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => scale(a, 1 / Math.hypot(...a));

/** The turn whose axes are these three (x, y, z, w). */
function fromAxes(x: Vec3, y: Vec3, z: Vec3): number[] {
  const trace = x[0] + y[1] + z[2];
  const w = Math.sqrt(Math.max(0, 1 + trace)) / 2;
  const i = Math.sqrt(Math.max(0, 1 + x[0] - y[1] - z[2])) / 2;
  const j = Math.sqrt(Math.max(0, 1 - x[0] + y[1] - z[2])) / 2;
  const k = Math.sqrt(Math.max(0, 1 - x[0] - y[1] + z[2])) / 2;
  const most = Math.max(w, i, j, k);
  if (most === w) return [(y[2] - z[1]) / (4 * w), (z[0] - x[2]) / (4 * w), (x[1] - y[0]) / (4 * w), w];
  if (most === i) return [i, (y[0] + x[1]) / (4 * i), (z[0] + x[2]) / (4 * i), (y[2] - z[1]) / (4 * i)];
  if (most === j) return [(y[0] + x[1]) / (4 * j), j, (z[1] + y[2]) / (4 * j), (z[0] - x[2]) / (4 * j)];
  return [(z[0] + x[2]) / (4 * k), (z[1] + y[2]) / (4 * k), k, (x[1] - y[0]) / (4 * k)];
}

/** Y along the bone, X the axis about which it bends toward `ahead`. */
function jointFrame(bone: Vec3, ahead: Vec3): number[] {
  const y = unit(bone);
  const x = unit(cross(y, ahead));
  return fromAxes(x, y, cross(x, y));
}

/** The same frame after the bone was swung the short way to `middle`. */
function swungFrame(bone: Vec3, ahead: Vec3, middle: Vec3): number[] {
  const from = unit(bone);
  const to = unit(middle);
  const axis = cross(from, to);
  const w = 1 + dot(from, to);
  const l = Math.hypot(...axis, w);
  const [ax, ay, az, aw] = [axis[0] / l, axis[1] / l, axis[2] / l, w / l];
  const [bx, by, bz, bw] = jointFrame(bone, ahead);
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by + ay * bw + az * bx - ax * bz,
    aw * bz + az * bw + ax * by - ay * bx,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** Where the trunk ends ahead and behind at a height (z of the rest pose), with its clothes. */
export type TrunkDepth = (y: number) => readonly [front: number, back: number];

/** How deep a trunk is let into the sand. */
const INTO_SAND = 0.008;

/** `thick`: how thick this body is, 1 for the male one. */
export function makeHumanShape(rest: RestPose, thick = 1, depth: TrunkDepth = () => [0.09, -0.15]): RagdollShape {
  const middles = {} as Record<PartName, Vec3>;
  const parts: BodyPart[] = [];
  /** `half`: half its size along x, y, z. A thin bone turns about itself no easier than a third of the other ways. */
  const part = (name: PartName, joint: Vec3, middle: Vec3, half: Vec3, long = true) => {
    const mass = MASS[name];
    const [x, y, z] = half.map((h) => h * h);
    const hard = [(mass * (y + z)) / 3, (mass * (x + z)) / 3, (mass * (x + y)) / 3];
    const least = Math.max(...hard) * (long ? 0.35 : 0);
    const light = hard.map((h) => 1 / Math.max(h, least)) as unknown as Vec3;
    middles[name] = middle;
    parts.push({ middle: sub(middle, joint), lightMass: 1 / mass, light, lazy: (light[0] + light[1] + light[2]) / 3 });
  };
  const hipMiddle = mix(rest.LeftUpLeg, rest.RightUpLeg, 0.5);
  const waist = mix(rest.Spine1, rest.Spine2, 0.3);
  const neck = mix(rest.Neck, rest.Head, 0.35);
  const armMiddle = mix(rest.LeftArm, rest.RightArm, 0.5);
  part("pelvis", rest.Hips, add(hipMiddle, [0, 0.03, 0.01]), [0.15, 0.11, 0.1], false);
  part("chest", rest.Spine2, mix(waist, armMiddle, 0.55), [0.17, 0.17, 0.11], false);
  part("head", rest.Head, add(rest.Head, [0, 0.07, 0.015]), [0.08, 0.12, 0.09], false);
  for (const [name, from, to] of [
    ["upperArmL", "LeftArm", "LeftForeArm"], ["upperArmR", "RightArm", "RightForeArm"],
    ["foreArmL", "LeftForeArm", "LeftHand"], ["foreArmR", "RightForeArm", "RightHand"],
  ] as const) {
    const length = Math.hypot(...sub(rest[to], rest[from]));
    // Held out aslant in the rest pose, so it turns alike about all axes.
    const half = (name.startsWith("fore") ? 0.8 : 0.62) * length;
    part(name, rest[from], mix(rest[from], rest[to], name.startsWith("fore") ? 0.6 : 0.5), [half * 0.6, half * 0.6, half * 0.6]);
  }
  for (const [name, from, to] of [
    ["thighL", "LeftUpLeg", "LeftLeg"], ["thighR", "RightUpLeg", "RightLeg"],
    ["shinL", "LeftLeg", "LeftFoot"], ["shinR", "RightLeg", "RightFoot"],
  ] as const) {
    const length = Math.hypot(...sub(rest[to], rest[from]));
    part(name, rest[from], mix(rest[from], rest[to], 0.45), [0.06, length / 2, 0.06]);
  }
  for (const [name, from, to] of [["footL", "LeftFoot", "LeftToeBase"], ["footR", "RightFoot", "RightToeBase"]] as const) {
    part(name, rest[from], mix(rest[from], rest[to], 0.45), [0.05, 0.04, 0.12]);
  }
  part("gun", [0, 0, 0], [0, 0.06, 0.12], [0.03, 0.07, 0.3]);

  const joints: BodyJoint[] = [];
  const joint = (
    parent: PartName, child: PartName, group: JointGroup, at: Vec3, childFrame: number[], parentFrame: number[],
    least: Vec3, most: Vec3, round: boolean, holds: number, lasts: number, drags: number, stops: number,
  ) => {
    joints.push({
      parent: PART[parent], child: PART[child], group, side: child.endsWith("L") ? 1 : child.endsWith("R") ? -1 : 0,
      onParent: sub(at, middles[parent]), onChild: sub(at, middles[child]), parentFrame, childFrame, least, most, round, holds, lasts, drags, stops,
    });
  };
  const AHEAD: Vec3 = [0, 0, 1];
  const BACK: Vec3 = [0, 0, -1];
  const UP: Vec3 = [0, 1, 0];
  const DOWN: Vec3 = [0, -1, 0];
  const up = jointFrame(UP, AHEAD);
  joint("pelvis", "chest", "trunk", waist, up, up, [-0.4, -0.55, -0.4], [0.75, 0.55, 0.4], true, 1, 1.4, 1.4, 1);
  joint("chest", "head", "trunk", neck, up, up, [-0.7, -0.9, -0.55], [0.75, 0.9, 0.55], true, 0.6, 0.8, 1.2, 0.6);
  for (const [s, side, arm, fore] of [[1, "L", "LeftArm", "LeftForeArm"], [-1, "R", "RightArm", "RightForeArm"]] as const) {
    const upper = sub(rest[fore], rest[arm]);
    // An elbow bends ahead and a little up while the arm is held out like this.
    const ahead: Vec3 = [0, 0.3, 1];
    joint(
      "chest", `upperArm${side}`, "arms", rest[arm], jointFrame(upper, ahead), swungFrame(upper, ahead, [0.55 * s, -0.65, 0.5]),
      [-1.4, -1.1, -1.4], [1.4, 1.1, 1.4], true, 0.8, 1, 1.1, 0.15,
    );
    const bend = jointFrame(upper, ahead);
    joint(`upperArm${side}`, `foreArm${side}`, "arms", rest[fore], bend, bend, [0.03, -1.2, -0.08], [2.5, 1.2, 0.08], false, 0.8, 1, 0.8, 0.6);
  }
  for (const [s, side, thigh, shin, foot] of [
    [1, "L", "LeftUpLeg", "LeftLeg", "LeftFoot"], [-1, "R", "RightUpLeg", "RightLeg", "RightFoot"],
  ] as const) {
    const inward = -0.3;
    const outward = 0.75;
    const hip = jointFrame(DOWN, AHEAD);
    joint(
      "pelvis", `thigh${side}`, "legs", rest[thigh], hip, hip,
      [-0.3, -0.6, s > 0 ? inward : -outward], [1.95, 0.6, s > 0 ? outward : -inward], true, 1, 2.2, 1.3, 1,
    );
    const knee = jointFrame(DOWN, BACK);
    joint(`thigh${side}`, `shin${side}`, "legs", rest[shin], knee, knee, [0.02, -0.12, -0.06], [2.45, 0.12, 0.06], false, 1, 1, 1.1, 1);
    // Bend is the toes going down.
    joint(`shin${side}`, `foot${side}`, "legs", rest[foot], knee, knee, [-0.6, -0.3, -0.35], [0.8, 0.3, 0.35], false, 0.25, 1, 1, 0.8);
  }

  const balls: BodyBall[] = [];
  const ball = (name: PartName, at: Vec3, radius: number) => {
    balls.push({ part: PART[name], at: sub(at, middles[name]), radius });
    return balls.length - 1;
  };
  const t = thick;
  const between = (a: RestJoint, b: RestJoint, share: number) => mix(rest[a], rest[b], share);
  const [, hipY, hipZ] = hipMiddle;
  /** As thick as the body is there. */
  const trunkBall = (name: "pelvis" | "chest", x: number, y: number) => {
    const [front, back] = depth(y);
    ball(name, [x * t, y, (front + back) / 2], (front - back) / 2 - INTO_SAND);
  };
  for (const s of [1, -1]) {
    trunkBall("pelvis", s * 0.062, hipY - 0.01);
    trunkBall("chest", s * 0.068, armMiddle[1] - 0.075);
    trunkBall("chest", s * 0.05, waist[1] + 0.09);
  }
  trunkBall("pelvis", 0, waist[1] - 0.02);
  ball("head", add(rest.Head, [0, 0.085, 0.02]), 0.09);
  ball("head", add(rest.Head, [0, 0.02, 0.025]), 0.07);
  const hands: number[] = [];
  for (const side of ["Left", "Right"] as const) {
    const s = side === "Left" ? "L" : "R";
    ball(`upperArm${s}`, between(`${side}Arm`, `${side}ForeArm`, 0.1), 0.055 * t);
    ball(`foreArm${s}`, rest[`${side}ForeArm`], 0.043 * t);
    ball(`foreArm${s}`, rest[`${side}Hand`], 0.03 * t);
    hands.push(ball(`foreArm${s}`, mix(rest[`${side}ForeArm`], rest[`${side}Hand`], 1.4), 0.036));
    ball(`thigh${s}`, between(`${side}UpLeg`, `${side}Leg`, 0.4), 0.083 * t);
    ball(`thigh${s}`, between(`${side}UpLeg`, `${side}Leg`, 0.72), 0.068 * t);
    ball(`shin${s}`, add(rest[`${side}Leg`], [0, 0, 0.004]), 0.056 * t);
    ball(`shin${s}`, between(`${side}Leg`, `${side}Foot`, 0.4), 0.053 * t);
    ball(`shin${s}`, between(`${side}Leg`, `${side}Foot`, 0.88), 0.04 * t);
    const [, ankleY, ankleZ] = rest[`${side}Foot`];
    const [toeX, , toeZ] = rest[`${side}ToeBase`];
    const side1 = side === "Left" ? 1 : -1;
    ball(`foot${s}`, [rest[`${side}Foot`][0], Math.min(ankleY, 0.032), ankleZ - 0.02], 0.032);
    ball(`foot${s}`, [toeX - side1 * 0.02, 0.025, toeZ], 0.025);
    ball(`foot${s}`, [toeX + side1 * 0.025, 0.025, toeZ - 0.01], 0.025);
    ball(`foot${s}`, [toeX, 0.022, toeZ + 0.06], 0.022);
  }
  ball("gun", GUN_BUTT, 0.03);
  ball("gun", GUN_MUZZLE, 0.02);
  ball("gun", GUN_FOOT, 0.02);
  ball("gun", GUN_TOP, 0.025);
  ball("gun", [0.02, 0.02, 0.2], 0.02);
  ball("gun", [-0.02, 0.02, 0.2], 0.02);

  const pairs: BodyPair[] = [];
  const pair = (a: PartName, a0: Vec3, a1: Vec3, b: PartName, b0: Vec3, b1: Vec3, apart: number) => {
    pairs.push({
      a: PART[a], b: PART[b], a0: sub(a0, middles[a]), a1: sub(a1, middles[a]), b0: sub(b0, middles[b]), b1: sub(b1, middles[b]),
      apart, gun: a === "gun" || b === "gun",
    });
  };
  const chest: [Vec3, Vec3] = [
    [0.07, armMiddle[1] - 0.09, armMiddle[2] + 0.05], [-0.07, armMiddle[1] - 0.09, armMiddle[2] + 0.05],
  ];
  const pelvis: [Vec3, Vec3] = [[0.06, hipY + 0.03, hipZ + 0.01], [-0.06, hipY + 0.03, hipZ + 0.01]];
  const spine: [Vec3, Vec3] = [[0, waist[1], waist[2] + 0.02], [0, armMiddle[1] - 0.06, armMiddle[2] + 0.05]];
  const thighs = { L: ["LeftUpLeg", "LeftLeg"], R: ["RightUpLeg", "RightLeg"] } as const;
  const shins = { L: ["LeftLeg", "LeftFoot"], R: ["RightLeg", "RightFoot"] } as const;
  const bone = ([from, to]: readonly [RestJoint, RestJoint], a: number, b: number): [Vec3, Vec3] => [between(from, to, a), between(from, to, b)];
  pair("thighL", ...bone(thighs.L, 0.3, 1), "thighR", ...bone(thighs.R, 0.3, 1), 0.13 * t);
  pair("shinL", ...bone(shins.L, 0, 1), "shinR", ...bone(shins.R, 0, 1), 0.095 * t);
  pair("shinL", ...bone(shins.L, 0.15, 1), "thighR", ...bone(thighs.R, 0.35, 1), 0.12 * t);
  pair("shinR", ...bone(shins.R, 0.15, 1), "thighL", ...bone(thighs.L, 0.35, 1), 0.12 * t);
  pair("footL", rest.LeftFoot, rest.LeftToeBase, "shinR", ...bone(shins.R, 0.2, 1), 0.08);
  pair("footR", rest.RightFoot, rest.RightToeBase, "shinL", ...bone(shins.L, 0.2, 1), 0.08);
  for (const side of ["Left", "Right"] as const) {
    const s = side === "Left" ? "L" : "R";
    const other = side === "Left" ? "R" : "L";
    const lower = [`${side}ForeArm`, `${side}Hand`] as const;
    const hand = bone(lower, 0, 1.35);
    pair(`foreArm${s}`, ...hand, "chest", ...chest, 0.15 * t);
    pair(`foreArm${s}`, ...hand, "chest", ...spine, 0.145 * t);
    pair(`foreArm${s}`, ...hand, "pelvis", ...pelvis, 0.14 * t);
    pair(`foreArm${s}`, ...hand, `thigh${s}`, ...bone(thighs[s], 0.1, 1), 0.115 * t);
    pair(`foreArm${s}`, ...hand, `thigh${other}`, ...bone(thighs[other], 0.1, 1), 0.115 * t);
    pair(`foreArm${s}`, ...hand, "head", add(rest.Head, [0, 0, 0.02]), add(rest.Head, [0, 0.09, 0.02]), 0.125);
    pair(`upperArm${s}`, ...bone([`${side}Arm`, `${side}ForeArm`], 0.55, 1), "chest", ...spine, 0.16 * t);
    pair(`thigh${s}`, ...bone(thighs[s], 0.5, 1), "chest", ...chest, 0.14 * t);
    pair("gun", GUN_BUTT, GUN_MUZZLE, `thigh${s}`, ...bone(thighs[s], 0.1, 1), 0.1 * t);
    pair("gun", GUN_BUTT, GUN_MUZZLE, `shin${s}`, ...bone(shins[s], 0, 1), 0.075 * t);
  }
  pair("foreArmL", ...bone(["LeftForeArm", "LeftHand"], 0, 1.35), "foreArmR", ...bone(["RightForeArm", "RightHand"], 0, 1.35), 0.075 * t);
  pair("gun", GUN_BUTT, GUN_MUZZLE, "chest", ...spine, 0.13 * t);
  pair("gun", GUN_BUTT, GUN_MUZZLE, "pelvis", ...pelvis, 0.13 * t);
  return { parts, joints, balls, pairs, handBalls: [hands[0], hands[1]] };
}
