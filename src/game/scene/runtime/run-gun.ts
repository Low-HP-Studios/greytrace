import * as THREE from "three";
import { freeArmAt } from "../../anim/free-arms";
import type { ArmPose } from "../../anim/human-pose";
import type { GunPlace } from "../../anim/run-carry";
import { palmQuaternion } from "./arm-ik";
import { HandTurn } from "./hand-turn";
import { getChestFrame, type GunHandTargets, type StanceSkeleton } from "./weapon-stance";

const BARREL = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(0, 0, 1);
const DEG = Math.PI / 180;
const _turn = new THREE.Quaternion();
const _offset = new THREE.Vector3();
const _chest = new THREE.Quaternion();
const _shoulder = new THREE.Vector3();
const _upper = new THREE.Vector3();
const _fore = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const _between = new THREE.Vector3();
const _hand = new THREE.Quaternion();
/**
 * Between the gun and its run the left hand is drawn to here: from the shoulder in lengths of the arm,
 * and how the hand lies there (chest: left, up, ahead).
 */
const BETWEEN = new THREE.Vector3(0.12, -0.7, 0.6);
const BETWEEN_FINGERS = new THREE.Vector3(-0.2, -0.1, 1).normalize();
const BETWEEN_PALM = new THREE.Vector3(-0.8, 0.6, 0).normalize();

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

/** The left hand's turn on its way: from the gun, to its run, and between the two. */
const turns = [new HandTurn(), new HandTurn(), new HandTurn()];

/** The left hand is all on the gun, or all somewhere else: its next way between gun and run is a new one. */
export function keepLeftHand(): void {
  for (const turn of turns) turn.begin();
}

/**
 * Before the arms are solved: takes the left hand off the gun and into its run beside him, by `share`
 * 0-1. `targets` has it on the gun and leaves with where it goes, `elbow` with the way its elbow bends
 * there. The way leads through a place low in front of him that belongs to his chest alone. Whatever
 * gun and arm do meanwhile, as over a block, it can so never lead through the shoulder or behind him,
 * and no turn on it is near half a turn, where the shorter way round changes from one frame to the next.
 * In a frame without it call `keepLeftHand`.
 */
export function letLeftHandRun(
  skeleton: StanceSkeleton, arm: ArmPose, share: number, targets: GunHandTargets, elbow: THREE.Vector3,
): void {
  const { left } = skeleton;
  if (!left || !getChestFrame(skeleton, _offset, _chest)) return;
  if (!freeArmAt(left, arm, _chest, _upper, _fore, _hand)) return;
  _shoulder.setFromMatrixPosition(left.upper.matrixWorld);
  const scale = left.upper.matrixWorld.getMaxScaleOnAxis();
  _upper.multiplyScalar(left.foreOffset * scale);
  _wrist.copy(_upper).addScaledVector(_fore, left.handOffset * scale);
  // Square to the line from the shoulder to the hand.
  elbow.copy(_upper).addScaledVector(_wrist, -_upper.dot(_wrist) / _wrist.lengthSq()).normalize();
  _wrist.add(_shoulder);
  if (share === 1 || !targets.hasLeft) {
    keepLeftHand();
    targets.leftWrist.copy(_wrist);
    targets.leftQuat.copy(_hand);
  } else {
    const reach = (left.foreOffset + left.handOffset) * scale;
    _between.copy(BETWEEN).multiplyScalar(reach).applyQuaternion(_chest).add(_shoulder);
    targets.leftWrist.lerp(_between, share).lerp(_between.lerp(_wrist, share), share);
    palmQuaternion(left, _fore.copy(BETWEEN_FINGERS).applyQuaternion(_chest), _upper.copy(BETWEEN_PALM).applyQuaternion(_chest), _turn);
    turns[0].turn(targets.leftQuat, _turn, share);
    turns[1].turn(_turn, _hand, share);
    turns[2].turn(targets.leftQuat, _turn, share);
  }
  targets.leftPivot.copy(targets.leftWrist);
  targets.leftComfort = false;
  targets.hasLeft = true;
}
