import * as THREE from "three";

/** Our bodies' bones carry Mixamo's names; the prefix differs from file to file. */
export function plainBoneName(name: string): string {
  return name.replace(/^mixamorig[:_]?/i, "").toLowerCase();
}

/** Where a joint is in the rest pose; the origin without that bone. */
export function restJoint(skeleton: THREE.Skeleton, name: string): THREE.Vector3 {
  const i = skeleton.bones.findIndex((bone) => plainBoneName(bone.name) === name);
  const at = new THREE.Vector3();
  return i < 0 ? at : at.setFromMatrixPosition(skeleton.boneInverses[i].clone().invert());
}
