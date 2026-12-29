import * as THREE from "three";
import type { GunPlace } from "../../anim/run-carry";

const BARREL = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(0, 0, 1);
const DEG = Math.PI / 180;
const _turn = new THREE.Quaternion();
const _offset = new THREE.Vector3();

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
