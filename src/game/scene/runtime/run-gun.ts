import * as THREE from "three";
import { poseFreeArm } from "../../anim/free-arms";
import type { ArmPose } from "../../anim/human-pose";
import type { GunPlace } from "../../anim/run-carry";
import type { ArmChain } from "./arm-ik";
import { HandTurn } from "./hand-turn";
import { getChestFrame, type StanceSkeleton } from "./weapon-stance";

const BARREL = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(0, 0, 1);
const DEG = Math.PI / 180;
const _turn = new THREE.Quaternion();
const _offset = new THREE.Vector3();
const _chest = new THREE.Quaternion();
const _shoulder = new THREE.Quaternion();
/** The left arm's joints between the gun, or an edge, and its run: each stays on the side it set off on. */
const joints = [new HandTurn(), new HandTurn(), new HandTurn()];

/**
 * Takes the weapon group (grip at its origin, barrel +X, top +Y, the gun's right +Z) from where
 * it lies on the aim to its place in a run. Before the arms are solved, so both hands go with it.
 * `scale`: of the body it is seen on. `share`: how much of it.
 */
export function placeRunGun(gun: THREE.Object3D, place: GunPlace, scale: number, share: number): void {
  _offset.set(place.ahead, place.up, place.right).multiplyScalar(scale * share).applyQuaternion(gun.quaternion);
  gun.position.add(_offset);
  gun.quaternion
    .multiply(_turn.setFromAxisAngle(UP, place.yaw * DEG * share))
    .multiply(_turn.setFromAxisAngle(RIGHT, place.pitch * DEG * share))
    .multiply(_turn.setFromAxisAngle(BARREL, -place.roll * DEG * share));
}

/** Before the arms are solved: the left shoulder as the body has it, which the reach for the gun turns. */
export function keepShoulder(left: ArmChain | null): void {
  if (left?.upper.parent) _shoulder.copy(left.upper.parent.quaternion);
}

/** The left arm is all on the gun, or all in its run: its next way between them is a new one. */
export function keepLeftArm(): void {
  for (const joint of joints) joint.begin();
}

/**
 * After it: the left arm leaves the gun and runs beside him, by `share` 0-1. All its joints turn at
 * once, as an arm does, so on the way the hand goes round in front of him and not through the gun.
 * In a frame without it call `keepLeftArm`.
 */
export function letLeftArmRun(skeleton: StanceSkeleton, arm: ArmPose, share: number): void {
  const { left } = skeleton;
  if (share === 1) keepLeftArm();
  if (!left || !getChestFrame(skeleton, _offset, _chest)) return;
  left.upper.parent?.quaternion.slerp(_shoulder, share);
  if (left.stretch !== 1) {
    // What the arm was drawn out for the gun goes with it.
    const length = 1 + (left.stretch - 1) * (1 - share);
    left.fore.position.setLength(left.foreOffset * length);
    left.hand.position.setLength(left.handOffset * length);
  }
  (left.upper.parent ?? left.upper).updateMatrixWorld(true);
  poseFreeArm(left, arm, _chest, share, share < 1 ? joints : null);
}
