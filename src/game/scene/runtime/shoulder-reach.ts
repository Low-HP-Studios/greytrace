import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import type { ArmChain } from "./arm-ik";

/**
 * What an arm lacks for a blow its shoulder goes ahead, most of all before his own eyes, where his head cannot go
 * along: it is under and beside the picture there. For a fist and for a knife.
 */

/** Straighter than this the elbow would lock. */
const STRAIGHT = 0.965;
/** The further ahead the shoulder comes the lower and the more to the side, or he would look along his sleeve. */
const OWN_ASIDE = { down: 1.35, out: 0.5 };
const SLEEVE_BY = 0.3;

const _shoulder = new THREE.Vector3();
const _shift = new THREE.Vector3();
const _size = new THREE.Vector3();
const _parent = new THREE.Quaternion();
const _turn = new THREE.Quaternion();

/**
 * Brings the shoulder ahead by what the arm is too short for `to` (metres, at most `most`), and `down`. `right`: his
 * right in the world, `out`: 1 for the left arm, -1 for the right one. `own` 0-1: seen by himself. Whoever calls it keeps
 * `upper.position` and puts it back before the next frame. Returns how much of the sleeve has to go out of the picture
 * (0-1), or null when it did not come ahead.
 */
export function bringShoulder(chain: ArmChain, right: THREE.Vector3, out: 1 | -1, to: THREE.Vector3, most: number, down: number, own: number): number | null {
  const { upper } = chain;
  chain.hand.matrixWorld.decompose(_shoulder, _turn, _size);
  _shoulder.setFromMatrixPosition(upper.matrixWorld);
  const reach = (chain.foreOffset + chain.handOffset) * _size.x * STRAIGHT;
  _shoulder.y -= down;
  _shift.subVectors(to, _shoulder);
  const lacks = Math.max(0, _shift.length() - reach);
  if (lacks + down <= 0 || !upper.parent) return null;
  // One arm behind the hand, on a way that is steeper the further it is.
  const aside = lacks * own;
  if (lacks > 0) {
    _shift.y += aside * OWN_ASIDE.down;
    _shift.addScaledVector(right, aside * OWN_ASIDE.out * out);
    _shift.multiplyScalar(-reach / _shift.length()).add(to).sub(_shoulder);
    _shift.clampLength(0, most);
  } else _shift.set(0, 0, 0);
  _shift.y -= down;
  upper.parent.matrixWorld.decompose(_shoulder, _parent, _size);
  _shift.multiplyScalar(1 / _size.x).applyQuaternion(_parent.invert());
  upper.position.add(_shift);
  upper.updateMatrixWorld(true);
  return lacks > 0 ? smoothstep(aside / SLEEVE_BY) : null;
}
