import * as THREE from "three";
import { type TargetRaycastHit } from "../../target-logic";
import { type WorldRaycastHit } from "../scene-constants";
import { resolveWeaponDamage, type WeaponId } from "../../weapons/catalog";

export function resolveShotDamage(weaponId: WeaponId, targetHit: TargetRaycastHit): number {
  return resolveWeaponDamage(weaponId, targetHit.zone, targetHit.distance);
}

/** Marks the group of a world (WorldGroup.tsx). */
export const WORLD_USER_DATA = { isWorld: true };

/** Every mesh that stops bullets, without those of worlds that are not the one played. */
export function collectBulletHittables(object: THREE.Object3D, meshes: THREE.Object3D[] = []): THREE.Object3D[] {
  if (object.userData.isWorld === true && !object.visible) return meshes;
  if ((object as THREE.Mesh).isMesh && object.userData.bulletHittable === true) meshes.push(object);
  for (const child of object.children) collectBulletHittables(child, meshes);
  return meshes;
}

export function raycastBulletWorld(
  hittables: THREE.Object3D[],
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  raycaster: THREE.Raycaster,
  tempNormal: THREE.Vector3,
  tempNormalMatrix: THREE.Matrix3,
  maxDistance = Number.POSITIVE_INFINITY,
): WorldRaycastHit | null {
  if (maxDistance <= 0 || hittables.length === 0) {
    return null;
  }

  raycaster.near = 0;
  raycaster.far = maxDistance;
  raycaster.set(origin, direction);
  const intersections = raycaster.intersectObjects(hittables, false);

  for (const intersection of intersections) {
    if (intersection.distance <= 0 || intersection.distance > maxDistance) {
      continue;
    }

    const object = intersection.object;
    if (intersection.face) {
      tempNormal.copy(intersection.face.normal);
      tempNormalMatrix.getNormalMatrix(object.matrixWorld);
      tempNormal.applyMatrix3(tempNormalMatrix).normalize();
    } else {
      tempNormal.set(0, 1, 0);
    }

    return {
      point: intersection.point,
      normal: tempNormal,
      distance: intersection.distance,
      object,
      face: intersection.face,
    };
  }

  return null;
}

/** A bullet-hittable mesh that wants to know it was shot (playground activator plates). */
export type BulletHitListener = (point: THREE.Vector3) => void;

/** Tells the mesh a bullet stopped on it, via `userData.onBulletHit`. */
export function notifyBulletHit(hit: WorldRaycastHit) {
  const listener = hit.object?.userData.onBulletHit as BulletHitListener | undefined;
  if (typeof listener === "function") listener(hit.point);
}
