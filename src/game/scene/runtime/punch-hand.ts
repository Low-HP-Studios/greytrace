import * as THREE from "three";
import type { MeleeView } from "../../melee/melee";
import { solveArmIK } from "./arm-ik";
import type { StanceSkeleton } from "./weapon-stance";

/**
 * A plain stand-in for the picture of a punch: the hand goes straight out to where the
 * fist lands and comes back, as far as the arm is long. The body knows nothing of it yet.
 */

/** From the wrist to the knuckles of a fist (metres on a body of our height). */
const WRIST_TO_KNUCKLES = 0.09;
/** Never quite straight. */
const REACH_SHARE = 0.985;
/** The hand stays there up to this share of the way back, and is back at the other one. */
const STAYS = 0.12;
const BACK_AT = 0.85;

const _shoulder = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _size = new THREE.Vector3();
const _place = new THREE.Vector3();
const _pole = new THREE.Vector3();

const smooth = (t: number) => THREE.MathUtils.smoothstep(t, 0, 1);

/** How far the hand is out: 0 where it was, 1 on the spot. */
export function punchOut(view: MeleeView): number {
  if (!view.active) return 0;
  const { phase, landsAt } = view;
  if (phase < landsAt) return smooth(phase / landsAt) * view.share;
  const back = (phase - landsAt) / (1 - landsAt);
  return (1 - smooth((back - STAYS) / (BACK_AT - STAYS))) * view.share;
}

/** After everything else that places the arms. */
export function placePunchHand(skeleton: StanceSkeleton, view: MeleeView, yaw: number): void {
  const out = punchOut(view);
  const chain = view.hand === "left" ? skeleton.left : skeleton.right;
  if (out <= 0 || !chain) return;
  chain.hand.updateWorldMatrix(true, false);
  chain.hand.matrixWorld.decompose(_wrist, _quat, _size);
  _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
  _place.subVectors(view.aim, _shoulder);
  const reach = (chain.foreOffset + chain.handOffset) * chain.upper.matrixWorld.getMaxScaleOnAxis() * REACH_SHARE;
  _place.setLength(Math.min(reach, Math.max(0.1, _place.length() - WRIST_TO_KNUCKLES))).add(_shoulder);
  _wrist.lerp(_place, out);
  const outward = view.hand === "left" ? -0.5 : 0.5;
  _pole.set(outward * Math.cos(yaw), -0.75, -outward * Math.sin(yaw));
  solveArmIK(chain, _wrist, _quat, _pole, 1, 1 - out);
}
