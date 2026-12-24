import * as THREE from "three";
import type { WeaponHandAttach } from "./weapon-visuals";
import type { LoadedGun } from "../WeaponModels";
import { computeGunHandTargets, fitGunToReach, type GunHandTargets, type StanceSkeleton, swingGunToReach } from "./weapon-stance";

const _position = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _forward = new THREE.Vector3();

/**
 * Where the muzzle would be had the player not been looking at his gun
 * (weapons/inspect.ts), for the one frame in which a shot ends that. `rest` is
 * the place of the weapon group before the inspect moved it; `view` the
 * camera's rotation in first person, or null; the rest are the limits the frame
 * loop fits the gun with. The group is put back.
 */
export function muzzleWithoutInspect(
  skeleton: StanceSkeleton,
  gun: LoadedGun,
  weaponGroup: THREE.Object3D,
  handAttach: WeaponHandAttach,
  scale: number,
  rest: { position: THREE.Vector3; quaternion: THREE.Quaternion },
  view: THREE.Quaternion | null,
  { share, maxPull, reachShare, maxSwing }: { share: number; maxPull: number; reachShare?: number; maxSwing: number },
  muzzle: THREE.Object3D,
  targets: GunHandTargets,
  out: THREE.Vector3,
): THREE.Vector3 {
  _position.copy(weaponGroup.position);
  _quaternion.copy(weaponGroup.quaternion);
  weaponGroup.position.copy(rest.position);
  weaponGroup.quaternion.copy(rest.quaternion);
  weaponGroup.updateMatrixWorld(true);
  computeGunHandTargets(skeleton, gun, weaponGroup, handAttach, scale, null, targets);
  if (view) _forward.set(0, 0, -1).applyQuaternion(view);
  else _forward.set(1, 0, 0).applyQuaternion(weaponGroup.quaternion);
  fitGunToReach(skeleton, gun, weaponGroup, handAttach, scale, null, _forward, share, targets, maxPull, reachShare);
  if (maxSwing > 0) swingGunToReach(skeleton, gun, weaponGroup, handAttach, scale, null, targets, maxSwing);
  muzzle.getWorldPosition(out);
  weaponGroup.position.copy(_position);
  weaponGroup.quaternion.copy(_quaternion);
  weaponGroup.updateMatrixWorld(true);
  return out;
}
