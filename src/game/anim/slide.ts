import * as THREE from "three";
import { footDepth, type HumanBody } from "./human-body";
import type { FootPose, HumanPose } from "./human-pose";

/**
 * The slide: low on the right hip, the left leg out in front with its heel on the
 * ground, the right leg folded across under it, the chest curled up so the gun stays on the aim.
 * That is how he sees himself. From outside the left leg is drawn out long and the right one folded
 * under it, and with nothing in his hands he also sits on the ground and lies back, one hand low behind him.
 */
const DEG = Math.PI / 180;
const { lerp } = THREE.MathUtils;
const _hip = new THREE.Vector3();

/** Hip joints over the ground (metres on the 1.65 m body). */
const HIP_HEIGHT = 0.195;
const HIPS = { yaw: -22 * DEG, side: -8 * DEG, front: -28 * DEG };
const CHEST = { yaw: -20 * DEG, side: -3 * DEG, front: -1 * DEG };
/** The legs point where the slide goes, but no further round than this from the aim; the hips take this share. */
export const SLIDE_MOST_YAW = 75 * DEG;
const HIP_SHARE = 0.55;
const CHEST_SHARE = 0.12;
/** Ankles from the hips along the slide and to its left, and over the ground. */
const LEAD = { along: 0.7, left: 0.05, up: 0.004, pitch: -32 * DEG, yaw: 4 * DEG, kneeYaw: 8 * DEG };
const UNDER = { along: 0.2, left: 0.13, up: 0.004, pitch: 24 * DEG, yaw: 72 * DEG, kneeYaw: -58 * DEG };
/** The ground shakes the body, by the speed (metres at 10 m/s). */
const SHAKE = 0.0035;

/**
 * Laid back, as others see him with nothing in his hands: the trunk leans away from the way he goes,
 * the head stays up. `back`: the head this far behind the middle of the player (metres).
 */
const LAID = {
  height: 0.126, back: 0.24, hipYaw: -28 * DEG, chestYaw: -42 * DEG,
  hipSide: -7 * DEG, chestSide: 2 * DEG, hipLean: -50 * DEG, chestLean: -38 * DEG,
};
/** The lean goes round with the legs by this share; to his right, over the low arm, it is this much less. */
const LEAN_SHARE = 0.7;
const LESS_TO_RIGHT = 0.4;
/**
 * The legs as others see them, each from its own hip: the left one drawn out to this share of its
 * length, on its heel; the right one folded under it, its knee out to the side.
 */
const LONG = { reach: 0.972, left: 0.07, up: 0.006, pitch: -46 * DEG, yaw: 10 * DEG, kneeOut: 16 * DEG };
const FOLDED = { along: 0.19, left: 0.1, up: 0.004, pitch: 16 * DEG, yaw: 92 * DEG, kneeYaw: -70 * DEG };
/** The same behind a gun, where the hips are higher: under them. */
const TUCKED = { along: 0.16, left: 0.1, up: 0.004, pitch: 20 * DEG, yaw: 98 * DEG, kneeYaw: -74 * DEG };

/** The fingers of the hand behind him stay this high over the ground (metres). */
const HAND_OVER_GROUND = 0.055;
/** To get there the arm goes out to the side by up to this, and forward by this share of it. */
const MOST_HAND_OUT = 54 * DEG;
const HAND_FORWARD = 0.7;

const FOLD_KEYS = Object.keys(FOLDED) as (keyof typeof FOLDED)[];
const _fold = { ...FOLDED };
function mixFold(laid: number): typeof _fold {
  for (const key of FOLD_KEYS) _fold[key] = lerp(TUCKED[key], FOLDED[key], laid);
  return _fold;
}

/** Fills hips and chest; the head, the aim and the gun are laid over it by the caller. `laid`: 0-1, how far he lies back. */
export function slideTrunk(
  body: HumanBody, legYaw: number, seconds: number, speed: number, pistol: number, laid: number, pose: HumanPose,
): void {
  const shake = SHAKE * Math.min(1, speed / 10) * (Math.sin(seconds * 61) + 0.6 * Math.sin(seconds * 97 + 1));
  pose.hipHeight = lerp(HIP_HEIGHT, LAID.height, laid) * (body.hipHeight / 0.86) + shake;
  const sin = Math.sin(legYaw * LEAN_SHARE);
  const cos = Math.cos(legYaw * LEAN_SHARE);
  const lean = 1 - LESS_TO_RIGHT * Math.max(0, sin);
  const hipLean = LAID.hipLean * lean;
  const chestLean = LAID.chestLean * lean;
  pose.hips.yaw = lerp(HIPS.yaw, LAID.hipYaw, laid) + legYaw * HIP_SHARE;
  pose.hips.side = lerp(HIPS.side, LAID.hipSide * cos + hipLean * sin, laid);
  pose.hips.front = lerp(HIPS.front, hipLean * cos - LAID.hipSide * sin, laid);
  pose.chest.yaw = lerp((CHEST.yaw + legYaw * CHEST_SHARE) * (1 - pistol), LAID.chestYaw + legYaw * CHEST_SHARE, laid);
  pose.chest.side = lerp(CHEST.side, LAID.chestSide * cos + chestLean * sin, laid);
  pose.chest.front = lerp(CHEST.front, chestLean * cos - LAID.chestSide * sin, laid);
  pose.head.x = -LAID.back * laid * Math.sin(legYaw);
  pose.head.z = -LAID.back * laid * Math.cos(legYaw);
}

/**
 * After `body.placeTrunk`. `seen`: 0 as he sees his own legs, 1 as the others do; `laid` as above.
 * `grade`: how much the ground rises for each metre of his way.
 */
export function slideLegs(
  body: HumanBody, legYaw: number, seen: number, laid: number, grade: number, feet: readonly [FootPose, FootPose],
): void {
  const sin = Math.sin(legYaw);
  const cos = Math.cos(legYaw);
  const size = body.hipHeight / 0.86;
  const slope = Math.atan(grade);
  for (let i = 0; i < 2; i += 1) {
    const leg = body.legs[i];
    const place = i === 0 ? LEAD : UNDER;
    const other = i === 0 ? LONG : mixFold(seen > 0 ? laid / seen : 0);
    const foot = feet[i];
    let along = place.along * size;
    let left = place.left + leg.side * body.hipHalf;
    foot.x = body.hips.x + sin * along + cos * left;
    foot.z = body.hips.z + cos * along - sin * left;
    foot.pitch = lerp(place.pitch, other.pitch - slope, seen);
    foot.toePitch = foot.pitch;
    foot.yaw = legYaw + lerp(place.yaw, other.yaw, seen);
    const hip = body.hipJoint(leg, _hip);
    const from = hip.x * sin + hip.z * cos;
    along = i === 0 ? LONG.reach * leg.length : _fold.along * size;
    left = other.left * size;
    foot.y = footDepth(leg, foot.pitch) + lerp(place.up, other.up + grade * (from + along), seen);
    if (i === 0) along = Math.sqrt(along * along - left * left - (hip.y - foot.y) ** 2);
    foot.kneeYaw = legYaw + lerp(place.kneeYaw, i === 0 ? Math.atan2(left, along) + LONG.kneeOut : _fold.kneeYaw, seen);
    foot.x = lerp(foot.x, hip.x + sin * along + cos * left, seen);
    foot.z = lerp(foot.z, hip.z + cos * along - sin * left, seen);
  }
}

/** Raises the arm that goes back until its hand is over the ground. After `body.placeTrunk`. */
export function slideHand(body: HumanBody, legYaw: number, laid: number, grade: number, pose: HumanPose): void {
  if (laid <= 0) return;
  const arm = pose.arms[1];
  const { out, swing } = arm;
  const sin = Math.sin(legYaw);
  const cos = Math.cos(legYaw);
  let low = 0;
  let high = MOST_HAND_OUT;
  for (let i = 0; i < 9; i += 1) {
    const raised = i === 0 ? 0 : (low + high) / 2;
    arm.out = out + raised;
    arm.swing = swing + raised * HAND_FORWARD;
    const hand = body.freeFingers(1, arm, _hip);
    const over = hand.y - grade * (hand.x * sin + hand.z * cos) > HAND_OVER_GROUND;
    if (i === 0 && over) return;
    if (over) high = raised;
    else low = raised;
  }
  arm.out = out + high * laid;
  arm.swing = swing + high * HAND_FORWARD * laid;
}

export const slideYawOf = (x: number, z: number) =>
  THREE.MathUtils.clamp(Math.atan2(x, z), -SLIDE_MOST_YAW, SLIDE_MOST_YAW);
