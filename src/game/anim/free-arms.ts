import * as THREE from "three";
import { type ArmChain, palmQuaternion, turnArm } from "../scene/runtime/arm-ik";
import type { FingerBends } from "../weapons/reloads/finger-shapes";
import type { ArmPose, HumanPose } from "./human-pose";
import { smoothstep } from "./ease";

type Arms = Pick<HumanPose, "arms">;

/**
 * The arms of a body with nothing in its hands, as joint angles from the chest:
 * hanging, swinging with the steps, out for balance in the air, one back to the
 * ground in a slide. `poseFreeArm` puts one on the bones.
 */
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const { lerp } = THREE.MathUtils;

const angles = (swing: number, out: number, turn: number, bend: number, palm: number): ArmPose =>
  ({ swing: swing * DEG, out: out * DEG, turn: turn * DEG, bend: bend * DEG, palm: palm * DEG });

/** At ease, and low behind the knees. */
const HANG = angles(3, 9, 14, 17, 26);
const LOW = angles(16, 15, 24, 58, 16);
/** On the way up and at the top of a jump, and with the ground coming. */
const RISE = angles(16, 30, 18, 58, 14);
const FALL = angles(8, 46, 8, 44, 34);
const BRACE = angles(22, 58, 4, 48, 40);
/** Thrown off a ledge both arms swing up ahead of him. */
const THROWN = [angles(74, 17, 12, 58, 6), angles(62, 20, 12, 66, 6)] as const;
/** Before his own eyes they come this much higher. */
const THROWN_SEEN = 12 * DEG;
/** Low on the right hip: that arm goes back to the ground, the left one is loose in front. */
const SLIDE = [angles(46, 22, 14, 62, 20), angles(-52, 27, -8, 20, 62)] as const;

/** Laid back, as others see it: the right hand close over the ground behind him, the left one ahead and out to the side. */
const SLIDE_LAID = [angles(-12, 58, 0, 25, 36), angles(-62, 36, -8, 16, 66)] as const;

/** The swing with the steps: its middle, how far it goes to each side, and the bend at its front and back end. */
type Swing = { middle: number; swing: number; out: number; turn: number; front: number; back: number; palm: number };
const swingOf = (middle: number, swing: number, out: number, turn: number, front: number, back: number, palm: number): Swing =>
  ({ middle: middle * DEG, swing: swing * DEG, out: out * DEG, turn: turn * DEG, front: front * DEG, back: back * DEG, palm: palm * DEG });
const WALK = swingOf(0, 19, 9, 16, 34, 14, 22);
const JOG = swingOf(-9, 27, 14, 26, 92, 74, 8);
/** Flat out: from behind the hip to the cheek, the elbow opening a little as it goes by the hip. */
const DASH = swingOf(-3, 56, 13, 13, 112, 82, 2);
/** The same before the player's own eyes: the hands come up low at both sides of the picture, never into its middle. */
const DASH_SEEN = swingOf(17, 55, 15, -4, 74, 86, 6);
const CROUCHED = swingOf(14, 13, 16, 24, 64, 50, 16);
const SWINGS = [WALK, JOG, DASH, CROUCHED] as const;
const _dash = { ...DASH };
/** The run flat out, as others see it (0) to as he sees it himself (1). */
function dashFor(own: number): Swing {
  if (own <= 0) return DASH;
  if (own >= 1) return DASH_SEEN;
  _dash.middle = lerp(DASH.middle, DASH_SEEN.middle, own);
  _dash.swing = lerp(DASH.swing, DASH_SEEN.swing, own);
  _dash.out = lerp(DASH.out, DASH_SEEN.out, own);
  _dash.turn = lerp(DASH.turn, DASH_SEEN.turn, own);
  _dash.front = lerp(DASH.front, DASH_SEEN.front, own);
  _dash.back = lerp(DASH.back, DASH_SEEN.back, own);
  _dash.palm = lerp(DASH.palm, DASH_SEEN.palm, own);
  return _dash;
}
/** The arms come a little after the legs (share of the cycle). */
const ARM_LAG = 0.03;

/** What the fingers do: at ease, and lightly closed in a run. */
export const EASY_HAND: FingerBends = {
  Thumb: [34, 10, 4, 12, 14], Index: [3, 20, 26, 14], Middle: [0, 27, 31, 17], Ring: [-2, 33, 35, 19], Pinky: [-5, 38, 36, 19],
};
/** Open beside a knife: the fingers apart and nearly straight, the thumb well away from them. */
export const SPREAD_HAND: FingerBends = {
  Thumb: [2, -10, 0, 8, 10], Index: [13, 9, 15, 8], Middle: [2, 7, 13, 8], Ring: [-8, 11, 17, 9], Pinky: [-19, 15, 20, 11],
};
/** ... about to take its grip: the thumb stays behind it, out of the way of what comes into the palm. */
export const CUPPED_HAND: FingerBends = { ...SPREAD_HAND, Thumb: [26, -34, 15, 4, 6] };
export const RUNNING_HAND: FingerBends = {
  Thumb: [46, 26, 8, 30, 34], Index: [1, 60, 76, 38], Middle: [0, 66, 80, 42], Ring: [-1, 70, 82, 42], Pinky: [-3, 72, 80, 40],
};

function put(arm: ArmPose, from: ArmPose, share: number): void {
  arm.swing = lerp(arm.swing, from.swing, share);
  arm.out = lerp(arm.out, from.out, share);
  arm.turn = lerp(arm.turn, from.turn, share);
  arm.bend = lerp(arm.bend, from.bend, share);
  arm.palm = lerp(arm.palm, from.palm, share);
}

/** Standing, crouched or not. `breath` -1 to 1. */
export function hangArms(pose: Arms, crouch: number, breath: number): void {
  for (const arm of pose.arms) {
    put(arm, HANG, 1);
    put(arm, LOW, smoothstep(crouch));
    arm.out += 0.8 * DEG * breath;
  }
}

/** What the steps are like, 0-1 each; a walk, a run flat out and a crouch are laid over the jog in that order. */
export type SwingInput = { phase: number; way: 1 | -1; sideways: number; walk: number; dash: number; crouch: number; firstPerson: number };

/** Each arm goes with the other side's leg. */
export function swingArms(pose: Arms, steps: SwingInput): void {
  const beat = -Math.cos(TAU * (steps.phase - ARM_LAG)) * steps.way;
  const wide = 1 - 0.45 * steps.sideways;
  for (let i = 0; i < 2; i += 1) {
    const arm = pose.arms[i];
    const at = i === 0 ? beat : -beat;
    for (const n of ORDER) {
      const share = n === 0 ? steps.walk : n === 1 ? 1 : n === 2 ? steps.dash : steps.crouch;
      if (share <= 0) continue;
      const one = n === 2 ? dashFor(steps.firstPerson) : SWINGS[n];
      _arm.swing = one.middle + one.swing * at * wide;
      _arm.out = one.out + 6 * DEG * steps.sideways;
      // In front the hand comes in towards the middle, behind it goes by the hip.
      _arm.turn = one.turn * (0.75 + 0.5 * at);
      _arm.bend = lerp(one.back, one.front, 0.5 + 0.5 * at);
      _arm.palm = one.palm;
      put(arm, _arm, share);
    }
  }
}
/** The jog is under everything else. */
const ORDER = [1, 0, 2, 3] as const;
const _arm: ArmPose = { swing: 0, out: 0, turn: 0, bend: 0, palm: 0 };

/** Off the ground: `up` 1 rising to 0 falling; out of a run the arm across from the leg in front (`lead`) stays ahead. */
export function flyArms(pose: Arms, up: number, brace: number, running: number, lead: 0 | 1): void {
  for (let i = 0; i < 2; i += 1) {
    const arm = pose.arms[i];
    put(arm, FALL, 1);
    put(arm, RISE, smoothstep(up));
    const ahead = i === lead ? -1 : 1;
    arm.swing += running * ahead * lerp(24, 30, up) * DEG;
    arm.bend += running * 22 * DEG;
    put(arm, BRACE, brace);
  }
}

/** Over the finished pose: the arms of a throw off a ledge, by `share`. */
export function throwArms(pose: Arms, share: number, firstPerson: number): void {
  for (let i = 0; i < 2; i += 1) {
    const arm = pose.arms[i];
    put(arm, THROWN[i], share);
    arm.swing += THROWN_SEEN * share * firstPerson;
  }
}

/** `laid`: 0-1, how far he lies back. */
export function slideArms(pose: Arms, seconds: number, laid = 0): void {
  // Loose: the ground shakes them a little.
  const shake = Math.sin(seconds * 23) * Math.exp(-seconds * 1.2);
  for (let i = 0; i < 2; i += 1) {
    const arm = pose.arms[i];
    put(arm, SLIDE[i], 1);
    put(arm, SLIDE_LAID[i], laid);
    arm.bend += 2.5 * DEG * shake;
    arm.out += 1.5 * DEG * shake;
  }
}

const _upper = new THREE.Vector3();
const _front = new THREE.Vector3();
const _fore = new THREE.Vector3();
const _hinge = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _hand = new THREE.Quaternion();

/**
 * Turns one arm to `pose`. `chest`: the world rotation of the chest's own frame
 * (+X left, +Y up, +Z forward). `share`: how much of it, over what is on the bones.
 * The matrices down to the hand have to be current; the arm's are when this returns.
 */
export function poseFreeArm(chain: ArmChain, pose: ArmPose, chest: THREE.Quaternion, share: number): void {
  const { sign } = chain;
  freeArmWay(pose, sign, _upper, _fore);
  _palm.copy(_hinge).multiplyScalar(sign).applyAxisAngle(_fore, sign * pose.palm);
  _upper.applyQuaternion(chest);
  _fore.applyQuaternion(chest);
  _hinge.applyQuaternion(chest);
  _palm.applyQuaternion(chest);
  if (palmQuaternion(chain, _fore, _palm, _hand)) turnArm(chain, _upper, _fore, _hinge, _hand, share);
}

/** The way of the upper arm and the forearm in the chest's frame, each of length 1. `sign`: 1 left, -1 right. */
export function freeArmWay(pose: ArmPose, sign: number, upper: THREE.Vector3, fore: THREE.Vector3): void {
  const sinOut = Math.sin(pose.out);
  const cosOut = Math.cos(pose.out);
  const sin = Math.sin(pose.swing);
  const cos = Math.cos(pose.swing);
  // Out to the side, then forward; and the way the elbow bends, square to it.
  upper.set(sign * sinOut, -cosOut * cos, cosOut * sin);
  _front.set(0, sin, cos);
  _hinge.crossVectors(upper, _front);
  // In towards the middle: `_hinge` points to the body's right on both sides.
  _front.multiplyScalar(Math.cos(pose.turn)).addScaledVector(_hinge, sign * Math.sin(pose.turn)).normalize();
  _hinge.crossVectors(upper, _front);
  fore.copy(upper).multiplyScalar(Math.cos(pose.bend)).addScaledVector(_front, Math.sin(pose.bend));
}
