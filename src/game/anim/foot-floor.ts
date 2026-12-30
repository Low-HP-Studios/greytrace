import * as THREE from "three";
import { kneeBend, type Leg, thighLead } from "./human-body";

/**
 * A pose laid over another one keeps neither's feet: with straight legs from the one
 * and low hips from the other they go into the floor. Lifts such a foot out on its own
 * leg: the knee bends further in its plane, the foot keeps its turn.
 */

/** A leg with its knee out by less than this is all but straight: where the knee is says little about its plane (metres). */
const STRAIGHT_KNEE = 0.06;
/** A foot put lower stretches its leg to this share of its length at most: a locked knee snaps. */
const LONGEST_DOWN = 0.985;
/** On tiptoe the line from the ankle to the toe joint is at most this steep (sine). */
const STEEPEST_FOOT = 0.92;

const _hip = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _ankle = new THREE.Vector3();
const _to = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _out = new THREE.Vector3();
const _was = new THREE.Vector3();
const _now = new THREE.Vector3();
const _point = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _foot = new THREE.Quaternion();
const _sole = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _parent = new THREE.Quaternion();

/** The height in the world of a foot's lowest point: under the heel, the toe joint or the tip of the toes. */
export function lowestOfFoot(leg: Leg): number {
  const { upper, foot, toe } = leg;
  upper.bone.updateWorldMatrix(true, true);
  foot.bone.matrixWorld.decompose(_ankle, _foot, _scale);
  _sole.copy(foot.rest).invert().premultiply(_foot);
  let low = _ankle.y + _point.copy(leg.heel).applyQuaternion(_sole).y;
  toe.bone.matrixWorld.decompose(_point, _sole, _scale);
  low = Math.min(low, _point.y - leg.toeHeight);
  _sole.multiply(_turn.copy(toe.rest).invert());
  return Math.min(low, _point.y + _now.set(0, -leg.toeHeight, leg.toeLength).applyQuaternion(_sole).y);
}

/** `floorY`: in the world. */
export function keepFootOverFloor(leg: Leg, floorY: number): void {
  const low = lowestOfFoot(leg);
  if (low < floorY) raiseFoot(leg, floorY - low);
}

/** Puts the foot `by` metres higher on its own leg, or lower as far as the leg reaches. */
export function raiseFoot(leg: Leg, by: number): void {
  const { upper, lower, foot } = leg;
  upper.bone.updateWorldMatrix(true, true);
  foot.bone.matrixWorld.decompose(_ankle, _foot, _scale);
  _hip.setFromMatrixPosition(upper.bone.matrixWorld);
  _knee.setFromMatrixPosition(lower.bone.matrixWorld);
  _to.copy(_ankle);
  _to.y += by;
  // The knee goes on out the way it is; on a straight leg the way the thigh faces.
  _was.copy(_ankle).sub(_hip).normalize();
  _out.copy(_knee).sub(_hip);
  _out.addScaledVector(_was, -_out.dot(_was));
  _now.copy(_to).sub(_hip);
  const reach = Math.min(_now.length(), by > 0 ? leg.length : Math.max(_ankle.distanceTo(_hip), leg.length * LONGEST_DOWN));
  _now.normalize();
  upper.bone.matrixWorld.decompose(_point, _sole, _scale);
  _pole.set(0, 0, 1).applyQuaternion(_sole.multiply(_turn.copy(upper.rest).invert()));
  _pole.addScaledVector(_now, -_pole.dot(_now));
  if (_pole.lengthSq() < 1e-8) return;
  _pole.setLength(Math.max(0, STRAIGHT_KNEE - _out.length())).add(_out);
  _pole.addScaledVector(_now, -_pole.dot(_now));
  if (_pole.lengthSq() < 1e-8) return;
  _pole.normalize();
  const lead = thighLead(leg, kneeBend(leg, reach));
  _to.copy(_hip).addScaledVector(_now, reach);
  _was.copy(_knee).sub(_hip).normalize();
  _knee.copy(_hip).addScaledVector(_now, Math.cos(lead) * leg.thigh).addScaledVector(_pole, Math.sin(lead) * leg.thigh);
  turnBone(upper.bone, _was, _now.copy(_knee).sub(_hip).normalize());
  _was.setFromMatrixPosition(foot.bone.matrixWorld).sub(_knee).normalize();
  turnBone(lower.bone, _was, _now.copy(_to).sub(_knee).normalize());
  foot.bone.parent!.matrixWorld.decompose(_point, _parent, _scale);
  foot.bone.quaternion.copy(_parent.invert()).multiply(_foot);
  foot.bone.updateWorldMatrix(false, true);
}

/**
 * Puts the toe joint `by` metres lower with the foot's own turn: on tiptoe, the toes as flat as they were.
 * `trails`: a foot that is steeper already (kicked out behind) stays as it is.
 */
export function pointFoot(leg: Leg, by: number, trails = false): void {
  if (by < 1e-3) return;
  const { foot, toe } = leg;
  toe.bone.matrixWorld.decompose(_to, _sole, _scale);
  _ankle.setFromMatrixPosition(foot.bone.matrixWorld);
  _was.copy(_to).sub(_ankle);
  const length = _was.length();
  const flat = Math.hypot(_was.x, _was.z);
  if (flat < 1e-3) return;
  if (trails && _was.y < -length * STEEPEST_FOOT) return;
  const down = Math.max(-length * STEEPEST_FOOT, Math.min(_was.y, _was.y - by));
  const share = Math.sqrt(length * length - down * down) / flat;
  _now.set(_was.x * share, down, _was.z * share).normalize();
  turnBone(foot.bone, _was.normalize(), _now);
  foot.bone.matrixWorld.decompose(_point, _parent, _scale);
  toe.bone.quaternion.copy(_parent.invert()).multiply(_sole);
  toe.bone.updateWorldMatrix(false, true);
}

/** Turns a bone in the world by what takes `from` to `to` (both of length 1). Its parent's matrix is up to date. */
function turnBone(bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3): void {
  bone.parent!.matrixWorld.decompose(_point, _parent, _scale);
  _turn.setFromUnitVectors(from, to).multiply(_parent);
  bone.quaternion.premultiply(_turn.premultiply(_parent.invert()));
  bone.updateWorldMatrix(false, true);
}
