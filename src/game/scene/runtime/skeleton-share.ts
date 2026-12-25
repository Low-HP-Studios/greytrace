import * as THREE from "three";

const BONE_INVERSE_EPSILON = 1e-5;

function sameSkeleton(a: THREE.Skeleton, b: THREE.Skeleton) {
  if (a === b) return true;
  if (a.bones.length !== b.bones.length) return false;
  for (let i = 0; i < a.bones.length; i += 1) {
    if (a.bones[i] !== b.bones[i]) return false;
    const ea = a.boneInverses[i].elements;
    const eb = b.boneInverses[i].elements;
    for (let j = 0; j < 16; j += 1) {
      if (Math.abs(ea[j] - eb[j]) > BONE_INVERSE_EPSILON) return false;
    }
  }
  return true;
}

/** Frees the bone textures of a character. Drawn again, it makes new ones. */
export function disposeSkeletons(root: THREE.Object3D): void {
  root.traverse((child) => {
    (child as THREE.SkinnedMesh).skeleton?.dispose();
  });
}

/**
 * Makes the skinned meshes of one character use one Skeleton.
 *
 * GLTFLoader and SkeletonUtils.clone give every skinned mesh its own Skeleton,
 * even when the meshes are bound to the same bones with the same bind pose.
 * three.js then recomputes the bone matrices and re-uploads the bone texture
 * once per mesh per frame (7 times per character for our models). Sharing one
 * Skeleton does that work once per character. Meshes with a different bone
 * list or bind pose keep their own Skeleton. Returns the unique skeletons.
 */
export function shareCharacterSkeletons(root: THREE.Object3D): THREE.Skeleton[] {
  const unique: THREE.Skeleton[] = [];
  root.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.skeleton) return;
    const match = unique.find((skeleton) => sameSkeleton(skeleton, mesh.skeleton));
    if (!match) {
      unique.push(mesh.skeleton);
      return;
    }
    if (match !== mesh.skeleton) {
      const replaced = mesh.skeleton;
      mesh.skeleton = match;
      // Only frees a bone texture that was already uploaded.
      replaced.dispose();
    }
  });
  return unique;
}
