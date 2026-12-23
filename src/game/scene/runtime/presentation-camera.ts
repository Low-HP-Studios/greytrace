import * as THREE from "three";
import type { ScenePresentation } from "../../types";
import {
  MENU_FOV,
  MENU_FRONT_DISTANCE,
  MENU_FRONT_HEIGHT,
  MENU_LOOK_DRIFT,
  MENU_LOOK_HEIGHT,
  MENU_LOOK_SHOULDER_OFFSET,
  MENU_SHOULDER_OFFSET,
  MENU_SIDE_DRIFT,
  MENU_VERTICAL_DRIFT,
} from "./pose-constants";

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const frontPos = new THREE.Vector3();
const frontLook = new THREE.Vector3();

export type PresentationCameraInput = {
  camera: THREE.Camera;
  presentation: ScenePresentation;
  playerPosition: THREE.Vector3;
  aimYaw: number;
  nowMs: number;
  delta: number;
  keyLight: THREE.PointLight | null;
  rimLight: THREE.PointLight | null;
};

/**
 * Drives the camera and the menu character's lights in the menu. During
 * `playing` it only turns the menu lights off; the player controller owns the
 * camera.
 */
export function updatePresentationCamera({
  camera,
  presentation,
  playerPosition: position,
  aimYaw: yaw,
  nowMs,
  delta,
  keyLight,
  rimLight,
}: PresentationCameraInput) {
  if (presentation.phase === "playing") {
    if (keyLight) {
      keyLight.visible = false;
      keyLight.intensity = 0;
    }
    if (rimLight) {
      rimLight.visible = false;
      rimLight.intensity = 0;
    }
    return;
  }

  forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  const swayX = Math.sin(nowMs * 0.00075);
  const swayY = Math.sin(nowMs * 0.00105);
  frontPos
    .copy(position)
    .addScaledVector(forward, MENU_FRONT_DISTANCE)
    .addScaledVector(right, MENU_SHOULDER_OFFSET + swayX * MENU_SIDE_DRIFT);
  frontPos.y = position.y + MENU_FRONT_HEIGHT + swayY * MENU_VERTICAL_DRIFT;
  frontLook.copy(position);
  frontLook.y = position.y + MENU_LOOK_HEIGHT;
  frontLook.addScaledVector(
    right,
    MENU_LOOK_SHOULDER_OFFSET + swayX * MENU_LOOK_DRIFT,
  );

  if (keyLight) {
    keyLight.visible = true;
    keyLight.intensity = 7.25;
    keyLight.position.copy(frontPos);
    keyLight.position.y += 0.2;
    keyLight.position.addScaledVector(right, 0.22);
    keyLight.position.addScaledVector(forward, 0.36);
  }

  if (rimLight) {
    rimLight.visible = true;
    rimLight.intensity = 1.2;
    rimLight.position.copy(position);
    rimLight.position.addScaledVector(forward, -1.22);
    rimLight.position.addScaledVector(right, -1.02);
    rimLight.position.y = position.y + 1.74;
  }

  camera.position.copy(frontPos);
  camera.lookAt(frontLook);

  if ("isPerspectiveCamera" in camera && camera.isPerspectiveCamera) {
    const perspectiveCamera = camera as THREE.PerspectiveCamera;
    const nextFov = THREE.MathUtils.damp(
      perspectiveCamera.fov,
      MENU_FOV,
      10,
      delta,
    );
    if (Math.abs(nextFov - perspectiveCamera.fov) > 0.01) {
      perspectiveCamera.fov = nextFov;
      perspectiveCamera.updateProjectionMatrix();
    }
  }
}
