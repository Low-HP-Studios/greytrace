import * as THREE from "three";
import { type HumanBody, rollAnkle } from "./human-body";
import type { FootPose } from "./human-pose";
import { smoothstep } from "./ease";

/**
 * How the body stands. Metres on the 1.65 m body, body frame (+X left, +Z forward),
 * radians; `hipHeight` as a share of the leg.
 */
const DEG = Math.PI / 180;

/** Standing, left foot forward; crouched, the right foot has stepped back and stands on its ball. */
export const STAND = {
  hipHeight: 0.962, hipYaw: -20 * DEG, chestYaw: -20 * DEG, hipLean: 4 * DEG, chestLean: 8 * DEG,
  feet: [
    { x: 0.165, z: 0.075, yaw: 5 * DEG, pitch: 0 },
    { x: -0.165, z: -0.215, yaw: -34 * DEG, pitch: 0 },
  ],
} as const;
export const CROUCH = {
  hipHeight: 0.635, hipYaw: -20 * DEG, chestYaw: -20 * DEG, hipLean: 12 * DEG, chestLean: 24 * DEG,
  feet: [
    { x: 0.155, z: 0.09, yaw: 6 * DEG, pitch: 0 },
    { x: -0.15, z: -0.36, yaw: -16 * DEG, pitch: 50 * DEG },
  ],
} as const;
/** ... lifted this much on its way (metres). */
const STEP_LIFT = 0.035;

const _ankle = new THREE.Vector3();
const { lerp } = THREE.MathUtils;

/**
 * One foot of the standing body. `turn`: its place turned about the middle of the
 * player (radians, + left). `heel`: the heel is up at least this far (radians).
 */
export function stanceFoot(
  body: HumanBody, index: number, crouch: number, turn: number, heel: number, foot: FootPose,
): void {
  const from = STAND.feet[index];
  const to = CROUCH.feet[index];
  const down = smoothstep(crouch);
  const sin = Math.sin(turn);
  const cos = Math.cos(turn);
  const x = lerp(from.x, to.x, down);
  const z = lerp(from.z, to.z, down);
  const yaw = lerp(from.yaw, to.yaw, down);
  foot.yaw = yaw + turn;
  foot.kneeYaw = (yaw + turn) * 0.8;
  foot.pitch = Math.max(lerp(from.pitch, to.pitch, down), heel);
  foot.toePitch = Math.min(0, foot.pitch);
  rollAnkle(body.legs[index], x * cos + z * sin, z * cos - x * sin, foot.yaw, foot.pitch, _ankle);
  foot.x = _ankle.x;
  foot.y = _ankle.y + (index === 1 ? STEP_LIFT * 4 * crouch * (1 - crouch) : 0);
  foot.z = _ankle.z;
}
