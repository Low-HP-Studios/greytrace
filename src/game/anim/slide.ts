import * as THREE from "three";
import { footDepth, type HumanBody } from "./human-body";
import type { FootPose, HumanPose } from "./human-pose";

/**
 * The slide: low on the right hip, the left leg out in front with its heel on the
 * ground, the right leg folded across under it, the chest curled up so the gun stays on the aim.
 */
const DEG = Math.PI / 180;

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

/** Fills hips and chest; the head, the aim and the gun are laid over it by the caller. */
export function slideTrunk(body: HumanBody, legYaw: number, seconds: number, speed: number, pistol: number, pose: HumanPose): void {
  const shake = SHAKE * Math.min(1, speed / 10) * (Math.sin(seconds * 61) + 0.6 * Math.sin(seconds * 97 + 1));
  pose.hipHeight = HIP_HEIGHT * (body.hipHeight / 0.86) + shake;
  pose.hips.yaw = HIPS.yaw + legYaw * HIP_SHARE;
  pose.hips.side = HIPS.side;
  pose.hips.front = HIPS.front;
  pose.chest.yaw = (CHEST.yaw + legYaw * CHEST_SHARE) * (1 - pistol);
  pose.chest.side = CHEST.side;
  pose.chest.front = CHEST.front;
}

/** After `body.placeTrunk`. */
export function slideLegs(body: HumanBody, legYaw: number, feet: readonly [FootPose, FootPose]): void {
  const sin = Math.sin(legYaw);
  const cos = Math.cos(legYaw);
  const size = body.hipHeight / 0.86;
  for (let i = 0; i < 2; i += 1) {
    const leg = body.legs[i];
    const place = i === 0 ? LEAD : UNDER;
    const foot = feet[i];
    const along = place.along * size;
    const left = place.left + leg.side * body.hipHalf;
    foot.x = body.hips.x + sin * along + cos * left;
    foot.z = body.hips.z + cos * along - sin * left;
    foot.pitch = place.pitch;
    foot.toePitch = place.pitch;
    foot.yaw = legYaw + place.yaw;
    foot.kneeYaw = legYaw + place.kneeYaw;
    foot.y = footDepth(leg, place.pitch) + place.up;
  }
}

export const slideYawOf = (x: number, z: number) =>
  THREE.MathUtils.clamp(Math.atan2(x, z), -SLIDE_MOST_YAW, SLIDE_MOST_YAW);
