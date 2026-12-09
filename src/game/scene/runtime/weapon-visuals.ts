import * as THREE from "three";
import {
  type WeaponKind,
  type WeaponSwitchState,
  WeaponSystem,
} from "../../Weapon";
import type { WeaponAlignmentOffset } from "../../types";
import { Z_AXIS } from "../scene-constants";
import {
  RIFLE_ADS_CAMERA_OFFSET,
  SNIPER_ADS_CAMERA_OFFSET,
} from "./pose-constants";
import { easeInOutCubic } from "./locomotion";

// The weapon model's base rotation to align its barrel with camera forward.
// The weapon FBX barrel points along +X in model space, so rotating +PI/2 around Y
// maps it to -Z (camera forward direction).
export const WEAPON_ADS_BASE_EULER = new THREE.Euler(0, Math.PI / 2, 0);

// Pre-allocated temp objects for ADS weapon blend (avoid per-frame allocation)
export const _tempHipPos = new THREE.Vector3();
export const _tempHipQuat = new THREE.Quaternion();
export const _tempAdsPos = new THREE.Vector3();
export const _tempAdsQuat = new THREE.Quaternion();
export const _tempCameraRight = new THREE.Vector3();
export const _tempCameraUp = new THREE.Vector3();
export const _tempCameraForward = new THREE.Vector3();
export const _tempWeaponGroup = new THREE.Group();
export const _tempAlignQuat = new THREE.Quaternion();

export function updateBackWeaponMesh(
  mesh: THREE.Group | null,
  visible: boolean,
  switchState: WeaponSwitchState,
  holsterDirection: number,
  anchor: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null,
) {
  if (!mesh) {
    return;
  }

  const shouldShow = visible && Boolean(anchor);
  mesh.visible = shouldShow;
  if (!shouldShow || !anchor) {
    return;
  }

  mesh.position.copy(anchor.position);
  mesh.quaternion.copy(anchor.quaternion);

  const switchBlend = switchState.active
    ? Math.sin(Math.PI * switchState.progress)
    : 0;
  mesh.translateX(holsterDirection * switchBlend * 0.016);
  mesh.translateY(switchBlend * 0.025);
  mesh.translateZ(-switchBlend * 0.03);
  mesh.rotateY(holsterDirection * switchBlend * 0.08);
  mesh.rotateZ(holsterDirection * switchBlend * 0.08);
}

export function updateCharacterWeaponMesh(
  weaponGroup: THREE.Group | null,
  rifleModel: THREE.Group | null,
  sniperModel: THREE.Group | null,
  muzzleFlashMesh: THREE.Mesh | null,
  weapon: WeaponSystem,
  nowMs: number,
  switchState: WeaponSwitchState,
  anchor: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null,
  alignment: WeaponAlignmentOffset,
  rifleMuzzleOffset: THREE.Vector3,
  sniperMuzzleOffset: THREE.Vector3,
  firstPerson: boolean,
  adsT: number,
  camera: THREE.Camera,
  activeWeapon: WeaponKind,
  forcedWeapon: WeaponKind | null,
) {
  if (!weaponGroup) {
    return;
  }

  const displayedWeapon = resolveDisplayedWeapon(
    weapon,
    switchState,
    forcedWeapon,
  );
  const shouldShowWeapon = displayedWeapon !== null;
  weaponGroup.visible = shouldShowWeapon;
  if (!shouldShowWeapon) {
    if (rifleModel) {
      rifleModel.visible = false;
    }
    if (sniperModel) {
      sniperModel.visible = false;
    }
    if (muzzleFlashMesh) {
      muzzleFlashMesh.visible = false;
    }
    return;
  }

  const switchPoseBlend = !switchState.active
    ? 0
    : switchState.fromHolstered && !switchState.toHolstered
    ? 1 - easeInOutCubic(switchState.progress)
    : !switchState.fromHolstered && switchState.toHolstered
    ? easeInOutCubic(switchState.progress)
    : switchState.progress < 0.5
    ? easeInOutCubic(switchState.progress * 2)
    : 1 - easeInOutCubic((switchState.progress - 0.5) * 2);
  const holsterDirection = displayedWeapon === "rifle" ? -1 : 1;

  if (anchor && firstPerson && adsT > 0.001) {
    // ── Blended ADS positioning ──
    // Compute hip-fire position from hand bone + alignment offsets
    _tempWeaponGroup.position.copy(anchor.position);
    _tempWeaponGroup.quaternion.copy(anchor.quaternion);
    _tempWeaponGroup.rotation.setFromQuaternion(_tempWeaponGroup.quaternion);
    _tempWeaponGroup.translateX(alignment.posX);
    _tempWeaponGroup.translateY(alignment.posY);
    _tempWeaponGroup.translateZ(alignment.posZ);
    _tempWeaponGroup.rotateX(alignment.rotX);
    _tempWeaponGroup.rotateY(alignment.rotY);
    _tempWeaponGroup.rotateZ(alignment.rotZ);
    if (switchPoseBlend > 0) {
      _tempWeaponGroup.translateX(holsterDirection * switchPoseBlend * 0.035);
      _tempWeaponGroup.translateY(-switchPoseBlend * 0.1);
      _tempWeaponGroup.translateZ(-switchPoseBlend * 0.08);
      _tempWeaponGroup.rotateX(-switchPoseBlend * 0.65);
      _tempWeaponGroup.rotateY(holsterDirection * switchPoseBlend * 0.18);
      _tempWeaponGroup.rotateZ(holsterDirection * switchPoseBlend * 0.12);
    }
    _tempHipPos.copy(_tempWeaponGroup.position);
    _tempHipQuat.copy(_tempWeaponGroup.quaternion);

    // Compute camera-relative ADS position
    const adsOffset = activeWeapon === "sniper"
      ? SNIPER_ADS_CAMERA_OFFSET
      : RIFLE_ADS_CAMERA_OFFSET;
    _tempCameraRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _tempCameraUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _tempCameraForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _tempAdsPos.copy(camera.position);
    _tempAdsPos.addScaledVector(_tempCameraRight, adsOffset.x);
    _tempAdsPos.addScaledVector(_tempCameraUp, adsOffset.y);
    _tempAdsPos.addScaledVector(_tempCameraForward, adsOffset.z);

    // ADS quaternion: camera rotation + weapon model base rotation only
    // (NOT the alignment rotation — that's for hand bone space, not camera space)
    _tempAlignQuat.setFromEuler(WEAPON_ADS_BASE_EULER);
    _tempAdsQuat.copy(camera.quaternion).multiply(_tempAlignQuat);

    // Blend between hip-fire and ADS
    weaponGroup.position.lerpVectors(_tempHipPos, _tempAdsPos, adsT);
    weaponGroup.quaternion.slerpQuaternions(_tempHipQuat, _tempAdsQuat, adsT);
  } else if (anchor) {
    // ── Standard hip-fire positioning (unchanged) ──
    weaponGroup.position.copy(anchor.position);
    weaponGroup.quaternion.copy(anchor.quaternion);
    weaponGroup.translateX(alignment.posX);
    weaponGroup.translateY(alignment.posY);
    weaponGroup.translateZ(alignment.posZ);
    weaponGroup.rotateX(alignment.rotX);
    weaponGroup.rotateY(alignment.rotY);
    weaponGroup.rotateZ(alignment.rotZ);
    if (switchPoseBlend > 0) {
      weaponGroup.translateX(holsterDirection * switchPoseBlend * 0.035);
      weaponGroup.translateY(-switchPoseBlend * 0.1);
      weaponGroup.translateZ(-switchPoseBlend * 0.08);
      weaponGroup.rotateX(-switchPoseBlend * 0.65);
      weaponGroup.rotateY(holsterDirection * switchPoseBlend * 0.18);
      weaponGroup.rotateZ(holsterDirection * switchPoseBlend * 0.12);
    }
  } else {
    weaponGroup.position.set(
      0.34,
      0.82 - switchPoseBlend * 0.24,
      -0.2 + switchPoseBlend * 0.11,
    );
    weaponGroup.rotation.set(
      -switchPoseBlend * 0.75,
      holsterDirection * switchPoseBlend * 0.16,
      -holsterDirection * switchPoseBlend * 0.18,
    );
  }

  if (rifleModel) {
    rifleModel.visible = displayedWeapon === "rifle";
  }
  if (sniperModel) {
    sniperModel.visible = displayedWeapon === "sniper";
  }

  if (muzzleFlashMesh) {
    if (displayedWeapon === "sniper") {
      muzzleFlashMesh.position.copy(sniperMuzzleOffset);
      muzzleFlashMesh.scale.setScalar(1.15);
    } else {
      muzzleFlashMesh.position.copy(rifleMuzzleOffset);
      muzzleFlashMesh.scale.setScalar(1);
    }
    muzzleFlashMesh.visible = weapon.hasMuzzleFlash(nowMs);
  }
}

export function resolveDisplayedWeapon(
  weapon: WeaponSystem,
  switchState: WeaponSwitchState,
  forcedWeapon: WeaponKind | null = null,
): WeaponKind | null {
  if (forcedWeapon) {
    return forcedWeapon;
  }
  if (!switchState.active) {
    return weapon.getRaisedWeapon();
  }
  if (switchState.fromHolstered && !switchState.toHolstered) {
    return switchState.to;
  }
  if (!switchState.fromHolstered && switchState.toHolstered) {
    return switchState.from;
  }
  return switchState.progress < 0.5 ? switchState.from : switchState.to;
}

export function shouldShowBackWeapon(
  weaponKind: WeaponKind,
  displayedWeapon: WeaponKind | null,
  switchState: WeaponSwitchState,
) {
  if (!displayedWeapon) {
    return true;
  }

  if (switchState.active) {
    if (!switchState.fromHolstered && switchState.toHolstered) {
      return weaponKind === switchState.from || displayedWeapon !== weaponKind;
    }
    if (switchState.fromHolstered && !switchState.toHolstered) {
      if (weaponKind === switchState.to) {
        return switchState.progress < 0.75;
      }
    }
  }

  return displayedWeapon !== weaponKind;
}

export function updateTracerMesh(
  tracerMesh: THREE.Mesh | null,
  weapon: WeaponSystem,
  nowMs: number,
  tempMid: THREE.Vector3,
  tempDir: THREE.Vector3,
) {
  if (!tracerMesh) {
    return;
  }

  const tracer = weapon.getActiveTracer(nowMs);
  if (!tracer) {
    tracerMesh.visible = false;
    return;
  }

  tempDir.copy(tracer.to).sub(tracer.from);
  const length = tempDir.length();
  if (length <= 0.0001) {
    tracerMesh.visible = false;
    return;
  }

  tracerMesh.visible = true;
  tempMid.copy(tracer.from).lerp(tracer.to, 0.5);
  tracerMesh.position.copy(tempMid);
  tracerMesh.scale.set(1, 1, length);
  tracerMesh.quaternion.setFromUnitVectors(Z_AXIS, tempDir.normalize());
}
