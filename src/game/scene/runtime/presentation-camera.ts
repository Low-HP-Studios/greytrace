import * as THREE from "three";
import type { ScenePresentation } from "../../types";
import { clamp01, easeInOutCubic } from "./locomotion";
import {
  BOOT_REVEAL_BACK_DISTANCE,
  BOOT_REVEAL_BACK_HEIGHT,
  BOOT_REVEAL_LOOK_DISTANCE,
  BOOT_REVEAL_LOOK_HEIGHT,
  BOOT_REVEAL_SHOULDER,
  MENU_FOV,
  MENU_FRONT_DISTANCE,
  MENU_FRONT_HEIGHT,
  MENU_LOOK_DRIFT,
  MENU_LOOK_HEIGHT,
  MENU_LOOK_SHOULDER_OFFSET,
  MENU_SHOULDER_OFFSET,
  MENU_SIDE_DRIFT,
  MENU_VERTICAL_DRIFT,
  TRANSITION_BACK_DISTANCE,
  TRANSITION_BACK_HEIGHT,
  TRANSITION_LOOK_DISTANCE,
  TRANSITION_SHOULDER,
} from "./pose-constants";

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const frontPos = new THREE.Vector3();
const frontLook = new THREE.Vector3();
const backPos = new THREE.Vector3();
const backLook = new THREE.Vector3();
const bootRevealBackPos = new THREE.Vector3();
const bootRevealBackLook = new THREE.Vector3();
const lookTarget = new THREE.Vector3();

export type PresentationCameraInput = {
  camera: THREE.Camera;
  presentation: ScenePresentation;
  playerPosition: THREE.Vector3;
  aimYaw: number;
  nowMs: number;
  delta: number;
  gameplayFov: number;
  keyLight: THREE.PointLight | null;
  rimLight: THREE.PointLight | null;
  returningFreezePos: THREE.Vector3;
  returningFreezeLook: THREE.Vector3;
};

/**
 * Drives the camera and menu character lights for the non-playing phases
 * (boot reveal, menu, entering, returning). During `playing` it only turns
 * the menu lights off; the player controller owns the camera.
 */
export function updatePresentationCamera({
  camera,
  presentation,
  playerPosition: position,
  aimYaw: yaw,
  nowMs,
  delta,
  gameplayFov: fov,
  keyLight,
  rimLight,
  returningFreezePos,
  returningFreezeLook,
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

  const phaseProgress = clamp01(presentation.phaseProgress);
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
  backPos
    .copy(position)
    .addScaledVector(forward, -TRANSITION_BACK_DISTANCE)
    .addScaledVector(right, TRANSITION_SHOULDER);
  backPos.y = position.y + TRANSITION_BACK_HEIGHT;
  backLook.copy(position);
  backLook.y = position.y + 1.16;
  backLook
    .addScaledVector(forward, TRANSITION_LOOK_DISTANCE)
    .addScaledVector(right, TRANSITION_SHOULDER * 0.9);
  bootRevealBackPos
    .copy(position)
    .addScaledVector(forward, -BOOT_REVEAL_BACK_DISTANCE)
    .addScaledVector(right, BOOT_REVEAL_SHOULDER);
  bootRevealBackPos.y = position.y + BOOT_REVEAL_BACK_HEIGHT;
  bootRevealBackLook
    .copy(position)
    .addScaledVector(forward, BOOT_REVEAL_LOOK_DISTANCE)
    .addScaledVector(right, BOOT_REVEAL_SHOULDER * 0.28);
  bootRevealBackLook.y = position.y + BOOT_REVEAL_LOOK_HEIGHT;
  const bootRevealCameraBlend = presentation.phase === "bootReveal"
    ? easeInOutCubic(clamp01((phaseProgress - 0.36) / 0.48))
    : 0;
  const menuLightBlend = presentation.phase === "bootReveal"
    ? clamp01((phaseProgress - 0.12) / 0.24)
    : presentation.phase === "menu"
    ? 1
    : presentation.phase === "entering"
    ? 1 - clamp01(phaseProgress / 0.72)
    : phaseProgress < 0.52
    ? 0
    : clamp01((phaseProgress - 0.52) / 0.22);

  if (keyLight) {
    keyLight.visible = menuLightBlend > 0.001;
    keyLight.intensity = 7.25 * menuLightBlend;
    if (presentation.phase === "bootReveal") {
      keyLight.position.lerpVectors(
        bootRevealBackPos,
        frontPos,
        bootRevealCameraBlend,
      );
    } else {
      keyLight.position.copy(frontPos);
    }
    keyLight.position.y += 0.2;
    keyLight.position.addScaledVector(right, 0.22);
    keyLight.position.addScaledVector(forward, 0.36);
  }

  if (rimLight) {
    rimLight.visible = menuLightBlend > 0.001;
    rimLight.intensity = 1.2 * menuLightBlend;
    rimLight.position.copy(position);
    rimLight.position.addScaledVector(forward, -1.22);
    rimLight.position.addScaledVector(right, -1.02);
    rimLight.position.y = position.y + 1.74;
  }

  if (presentation.phase === "menu") {
    camera.position.copy(frontPos);
    camera.lookAt(frontLook);
  } else if (presentation.phase === "bootReveal") {
    camera.position.lerpVectors(
      bootRevealBackPos,
      frontPos,
      bootRevealCameraBlend,
    );
    lookTarget.lerpVectors(bootRevealBackLook, frontLook, bootRevealCameraBlend);
    camera.lookAt(lookTarget);
  } else if (presentation.phase === "entering") {
    const blend = easeInOutCubic(phaseProgress);
    camera.position.lerpVectors(frontPos, backPos, blend);
    lookTarget.lerpVectors(frontLook, backLook, blend);
    camera.lookAt(lookTarget);
  } else if (presentation.phase === "returning") {
    if (phaseProgress < 0.52) {
      camera.position.copy(returningFreezePos);
      camera.lookAt(returningFreezeLook);
    } else {
      camera.position.copy(frontPos);
      camera.lookAt(frontLook);
    }
  }

  if ("isPerspectiveCamera" in camera && camera.isPerspectiveCamera) {
    const perspectiveCamera = camera as THREE.PerspectiveCamera;
    const phaseFov = presentation.phase === "entering"
      ? THREE.MathUtils.lerp(MENU_FOV, fov, easeInOutCubic(phaseProgress))
      : presentation.phase === "returning"
      ? THREE.MathUtils.lerp(fov, MENU_FOV, easeInOutCubic(phaseProgress))
      : MENU_FOV;
    const nextFov = THREE.MathUtils.damp(
      perspectiveCamera.fov,
      phaseFov,
      10,
      delta,
    );
    if (Math.abs(nextFov - perspectiveCamera.fov) > 0.01) {
      perspectiveCamera.fov = nextFov;
      perspectiveCamera.updateProjectionMatrix();
    }
  }
}
