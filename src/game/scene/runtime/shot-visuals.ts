import * as THREE from "three";
import { viewModelOnBeforeCompile, viewModelProgramKey } from "./view-model";

/** Shared by the gun and the warm-up, so what is drawn early is what a shot shows. */
export const muzzleFlashGeometry = new THREE.SphereGeometry(0.05, 8, 8);
export const muzzleFlashMaterial = new THREE.MeshBasicMaterial({
  color: "#ffd085",
  transparent: true,
  opacity: 0.9,
});
muzzleFlashMaterial.onBeforeCompile = viewModelOnBeforeCompile;
muzzleFlashMaterial.customProgramCacheKey = viewModelProgramKey;

/** One metre long; the runtime stretches it from the muzzle to the impact. */
export const tracerGeometry = new THREE.BoxGeometry(0.004, 0.004, 1);
export const tracerMaterial = new THREE.MeshBasicMaterial({
  color: "#ffeaba",
  transparent: true,
  opacity: 0.12,
  depthWrite: false,
  toneMapped: false,
});
