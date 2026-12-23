import * as THREE from "three";
import { normalizeBoneName } from "../CharacterModel";

/**
 * The spine as one bend: lean, aim pitch and yaw, and the other torso
 * corrections are added up into one rotation and shared over the spine bones,
 * so the back curves instead of folding at the waist.
 *
 * The top bone (which carries the chest, shoulders and head) ends up turned by
 * exactly the whole rotation, whatever the shares: only the way there curves.
 */
export type SpineChain = {
  /** Lowest first (gt_rig: Spine, Spine1, Spine2). */
  bones: THREE.Bone[];
  shares: number[];
  /** The clip's own rotations, without the bend. */
  clip: THREE.Quaternion[];
};

const SPINE_BONE = /^(spine(_?0?\d)?|chest|upper_?chest)$/;
const MAX_BONES = 3;
/** Share of each bone, lowest first; the waist bends a little more. */
const SHARES: readonly (readonly number[])[] = [[], [1], [0.55, 0.45], [0.4, 0.3, 0.3]];

/** The top spine bones under the neck, or null if the rig names none. */
export function createSpineChain(model: THREE.Object3D): SpineChain | null {
  let bones: THREE.Bone[] = [];
  model.traverse((child) => {
    if (!(child as THREE.Bone).isBone) return;
    if (!SPINE_BONE.test(normalizeBoneName(child.name).toLowerCase())) return;
    // Parents come first; keep one unbroken line of bones.
    if (bones.length === 0 || child.parent === bones[bones.length - 1]) {
      bones.push(child as THREE.Bone);
    }
  });
  if (bones.length === 0) return null;
  bones = bones.slice(-MAX_BONES);
  return {
    bones,
    shares: [...SHARES[bones.length]],
    clip: bones.map((bone) => bone.quaternion.clone()),
  };
}

/**
 * Puts the clip's rotations back, before the mixer runs: it only writes a bone
 * whose clip value changed, so last frame's bend would stay on a held pose.
 */
export function restoreSpine(chain: SpineChain): void {
  for (let i = 0; i < chain.bones.length; i += 1) {
    chain.bones[i].quaternion.copy(chain.clip[i]);
  }
}

/** Remembers the clip's rotations, after the mixer ran. */
export function captureSpine(chain: SpineChain): void {
  for (let i = 0; i < chain.bones.length; i += 1) {
    chain.clip[i].copy(chain.bones[i].quaternion);
  }
}

const _identity = new THREE.Quaternion();
const _part = new THREE.Quaternion();
const _frame = new THREE.Quaternion();
const _frameInverse = new THREE.Quaternion();

/** Turns the top of the spine by `bend` (in the frame of the hips), shared over the bones. */
export function bendSpine(chain: SpineChain, bend: THREE.Quaternion): void {
  _frame.identity();
  for (let i = 0; i < chain.bones.length; i += 1) {
    const bone = chain.bones[i];
    // This bone's share about the same axis, seen from its own parent.
    _part.slerpQuaternions(_identity, bend, chain.shares[i]);
    _frameInverse.copy(_frame).invert();
    _part.premultiply(_frameInverse).multiply(_frame);
    bone.quaternion.premultiply(_part);
    _frame.multiply(bone.quaternion);
  }
}
