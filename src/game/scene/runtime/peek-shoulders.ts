import * as THREE from "three";
import { getChestFrame, type StanceSkeleton } from "./weapon-stance";

/**
 * First person with our own body motion: out to the right the chest tips over
 * and takes the left shoulder away from a long gun, which would have to come
 * back into the player's face to stay in that hand. The left shoulder comes
 * round instead, and further for a reload, when the hand works close to the body.
 *
 * That shoulder would stand in the left of the picture, more so on a wide one, and
 * swing with the steps. The picture is drawn without it, as down the sights
 * (`armFade` in fp-body.ts): forearm and hand come in from the edge. The body's
 * shadow and the hand's reach keep it.
 */

/** The chest's turn fully out, and what a reload adds (radians, about the spine). */
const PEEK_TURN = THREE.MathUtils.degToRad(14);
const RELOAD_TURN = THREE.MathUtils.degToRad(30);

/**
 * The furthest a gun slides back to stay in both hands (metres). The heaviest
 * gun needs 0.36 on the walk; past this it would leave the picture, so the hand
 * rather lets go.
 */
export const PEEK_MAX_PULL = 0.4;

/** By this far out (0-1) the shoulder is all out of the picture. */
const SHOULDER_GONE_AT = 0.5;

const _position = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _chest = new THREE.Quaternion();
const _bone = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _turn = new THREE.Quaternion();

/** How much of the shoulder is kept out of the picture (0-1); `out` as below. */
export function shoulderOutOfView(out: number): number {
  return THREE.MathUtils.smoothstep(out, 0, SHOULDER_GONE_AT);
}

/**
 * `out`: how far the body is out to the right (0-1), `reload`: how far the
 * reload pose is in (0-1). Neck and head stay where they are. Run before the
 * gun is fitted to the arms' reach.
 */
export function turnShouldersInPeek(skeleton: StanceSkeleton, out: number, reload: number): void {
  const { chest } = skeleton;
  if (!chest?.parent || out < 1e-4 || !getChestFrame(skeleton, _position, _chest)) return;
  _axis.set(0, 1, 0).applyQuaternion(_chest);
  _turn.setFromAxisAngle(_axis, -(PEEK_TURN + RELOAD_TURN * reload) * out);
  chest.matrixWorld.decompose(_position, _bone, _scale);
  chest.parent.matrixWorld.decompose(_position, _parent, _scale);
  chest.quaternion.copy(_parent).invert().multiply(_turn).multiply(_bone);
  chest.updateMatrixWorld(true);
}
