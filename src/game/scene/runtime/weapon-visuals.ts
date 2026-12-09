import * as THREE from "three";
import {
  type WeaponKind,
  type WeaponSwitchState,
  WeaponSystem,
} from "../../Weapon";
import type { CharacterWeaponAttach } from "../../characters";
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
// Camera-space hip position for the camera-held weapon (right, up, forward), metres.
const CAMERA_HIP_OFFSET = { x: 0.16, y: -0.17, z: 0.42 };

export const _tempHipPos = new THREE.Vector3();
export const _tempHipQuat = new THREE.Quaternion();
export const _tempAdsPos = new THREE.Vector3();
export const _tempAdsQuat = new THREE.Quaternion();
export const _tempCameraRight = new THREE.Vector3();
export const _tempCameraUp = new THREE.Vector3();
export const _tempCameraForward = new THREE.Vector3();
export const _tempWeaponGroup = new THREE.Group();
export const _tempAlignQuat = new THREE.Quaternion();
const _tempAttachOffset = new THREE.Vector3();

// The weapon group's own frame, shared by both weapon models once
// WEAPON_MODEL_TRANSFORMS.character is applied: muzzle towards +X, top towards
// +Y. WEAPON_GROUP_GRIP is the centre of each model's pistol grip in that frame
// (measured from the meshes), where the right palm closes.
const WEAPON_GROUP_BARREL_AXIS = new THREE.Vector3(1, 0, 0);
const WEAPON_GROUP_UP_AXIS = new THREE.Vector3(0, 1, 0);
const WEAPON_GROUP_GRIP: Record<WeaponKind, THREE.Vector3> = {
  rifle: new THREE.Vector3(-0.04, -0.082, 0),
  sniper: new THREE.Vector3(-0.25, -0.105, 0),
};

/** Weapon group pose in the hand bone's local frame (positions in bone units). */
export type WeaponHandAttach = {
  position: Record<WeaponKind, THREE.Vector3>;
  quaternion: THREE.Quaternion;
};

/**
 * Builds the hand-bone-local weapon pose from a character's attach frame: the
 * group's barrel/up axes are rotated onto the frame's barrel/up directions and
 * each weapon's grip point is moved onto the frame's grip centre.
 */
export function createWeaponHandAttach(
  attach: CharacterWeaponAttach,
): WeaponHandAttach {
  const barrel = new THREE.Vector3(...attach.barrel).normalize();
  const up = new THREE.Vector3(...attach.up);
  up.addScaledVector(barrel, -up.dot(barrel)).normalize();
  const right = new THREE.Vector3().crossVectors(barrel, up);
  const handBasis = new THREE.Matrix4().makeBasis(right, up, barrel);

  const groupRight = new THREE.Vector3().crossVectors(
    WEAPON_GROUP_BARREL_AXIS,
    WEAPON_GROUP_UP_AXIS,
  );
  const groupBasis = new THREE.Matrix4().makeBasis(
    groupRight,
    WEAPON_GROUP_UP_AXIS,
    WEAPON_GROUP_BARREL_AXIS,
  );

  const rotation = handBasis.multiply(groupBasis.transpose());
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(rotation);
  const positionFor = (kind: WeaponKind) =>
    new THREE.Vector3(...attach.grip).sub(
      WEAPON_GROUP_GRIP[kind].clone().applyQuaternion(quaternion),
    );
  return {
    position: { rifle: positionFor("rifle"), sniper: positionFor("sniper") },
    quaternion,
  };
}

/** Puts `target` in the hand: by the character's attach pose, else the settings alignment. */
function placeWeaponInHand(
  target: THREE.Object3D,
  anchor: { position: THREE.Vector3; quaternion: THREE.Quaternion },
  alignment: WeaponAlignmentOffset,
  handAttach: WeaponHandAttach | null,
  handScale: number,
  weaponKind: WeaponKind,
  switchPoseBlend: number,
  holsterDirection: number,
) {
  target.position.copy(anchor.position);
  target.quaternion.copy(anchor.quaternion);
  if (handAttach) {
    _tempAttachOffset.copy(handAttach.position[weaponKind])
      .multiplyScalar(handScale)
      .applyQuaternion(anchor.quaternion);
    target.position.add(_tempAttachOffset);
    target.quaternion.multiply(handAttach.quaternion);
  } else {
    target.translateX(alignment.posX);
    target.translateY(alignment.posY);
    target.translateZ(alignment.posZ);
    target.rotateX(alignment.rotX);
    target.rotateY(alignment.rotY);
    target.rotateZ(alignment.rotZ);
  }
  if (switchPoseBlend > 0) {
    target.translateX(holsterDirection * switchPoseBlend * 0.035);
    target.translateY(-switchPoseBlend * 0.1);
    target.translateZ(-switchPoseBlend * 0.08);
    target.rotateX(-switchPoseBlend * 0.65);
    target.rotateY(holsterDirection * switchPoseBlend * 0.18);
    target.rotateZ(holsterDirection * switchPoseBlend * 0.12);
  }
}

/** Holstered weapon group pose in the back bone's local frame (positions in bone units). */
export type BackWeaponPose = {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  /** Extra offset while another weapon is slung underneath. */
  stackOffset: THREE.Vector3;
};
export type BackWeaponAttach = Record<WeaponKind, BackWeaponPose>;

// How each holstered weapon is slung, in the character's own frame (metres;
// +X its left, +Y up, +Z forward), relative to the Spine2 joint. `centre` is
// the point of the weapon group (see WEAPON_GROUP_* above) that sits on the
// sling point; `tilt` leans the muzzle-up barrel off vertical, positive towards
// the right shoulder. The weapon lies on its side, flat against the back.
const BACK_SLING: Record<
  WeaponKind,
  { centre: THREE.Vector3; offset: THREE.Vector3; tilt: number }
> = {
  rifle: {
    centre: new THREE.Vector3(0.01, -0.075, 0),
    offset: new THREE.Vector3(-0.02, 0.1, -0.17),
    tilt: THREE.MathUtils.degToRad(32),
  },
  sniper: {
    centre: new THREE.Vector3(-0.02, -0.1, 0),
    offset: new THREE.Vector3(0.02, 0.05, -0.17),
    tilt: THREE.MathUtils.degToRad(-28),
  },
};
// The sniper goes over the rifle when both are slung (weapons are ~5 cm thick).
const BACK_SLING_STACK_DEPTH = 0.05;
// The back slopes in below the shoulder blades: lean the lower end towards it.
const BACK_SLING_LEAN = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  THREE.MathUtils.degToRad(-7),
);

/**
 * Builds the back-bone-local poses of the holstered weapons from the bone's
 * rest orientation (its inverse bind matrix), so the slung weapons follow the
 * torso through every clip.
 */
export function createBackWeaponAttach(
  model: THREE.Object3D,
  backBone: THREE.Bone,
): BackWeaponAttach | null {
  let restMatrix: THREE.Matrix4 | null = null;
  model.traverse((child) => {
    if (restMatrix || !(child as THREE.SkinnedMesh).isSkinnedMesh) return;
    const skeleton = (child as THREE.SkinnedMesh).skeleton;
    const index = skeleton.bones.indexOf(backBone);
    if (index >= 0) {
      restMatrix = skeleton.boneInverses[index].clone().invert();
    }
  });
  if (!restMatrix) return null;

  const restInverse = new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().extractRotation(restMatrix))
    .invert();
  const poseFor = (kind: WeaponKind) => {
    const sling = BACK_SLING[kind];
    // The character's right is -X: a positive tilt leans the muzzle that way.
    const barrel = new THREE.Vector3(
      -Math.sin(sling.tilt),
      Math.cos(sling.tilt),
      0,
    );
    // Weapon's top edge in the back plane, on the outer side of the sling.
    const top = new THREE.Vector3(
      -Math.cos(sling.tilt),
      -Math.sin(sling.tilt),
      0,
    ).multiplyScalar(Math.sign(sling.tilt) || 1);
    const side = new THREE.Vector3().crossVectors(barrel, top);
    const orientation = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(barrel, top, side),
    ).premultiply(BACK_SLING_LEAN);
    const position = sling.offset.clone()
      .sub(sling.centre.clone().applyQuaternion(orientation))
      .applyQuaternion(restInverse);
    const stackOffset = new THREE.Vector3(
      0,
      0,
      kind === "sniper" ? -BACK_SLING_STACK_DEPTH : 0,
    ).applyQuaternion(restInverse);
    return {
      position,
      quaternion: restInverse.clone().multiply(orientation),
      stackOffset,
    };
  };
  return { rifle: poseFor("rifle"), sniper: poseFor("sniper") };
}

export function updateBackWeaponMesh(
  mesh: THREE.Group | null,
  visible: boolean,
  switchState: WeaponSwitchState,
  holsterDirection: number,
  anchor: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null,
  attach: BackWeaponPose | null = null,
  attachScale = 1,
  stacked = false,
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
  if (attach) {
    _tempAttachOffset.copy(attach.position);
    if (stacked) _tempAttachOffset.add(attach.stackOffset);
    _tempAttachOffset.multiplyScalar(attachScale)
      .applyQuaternion(anchor.quaternion);
    mesh.position.add(_tempAttachOffset);
    mesh.quaternion.multiply(attach.quaternion);
  }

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
  cameraHip = false,
  handAttach: WeaponHandAttach | null = null,
  handScale = 1,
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

  if (cameraHip) {
    // ── Camera-held weapon ──
    // For bodies with no animations (rest A-pose): the hand bone does not hold
    // the weapon, so place it relative to the camera, like a view model.
    _tempCameraRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _tempCameraUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _tempCameraForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _tempAlignQuat.setFromEuler(WEAPON_ADS_BASE_EULER);
    _tempAdsQuat.copy(camera.quaternion).multiply(_tempAlignQuat);

    _tempHipPos.copy(camera.position)
      .addScaledVector(_tempCameraRight, CAMERA_HIP_OFFSET.x)
      .addScaledVector(_tempCameraUp, CAMERA_HIP_OFFSET.y - switchPoseBlend * 0.25)
      .addScaledVector(_tempCameraForward, CAMERA_HIP_OFFSET.z);

    const adsOffset = activeWeapon === "sniper"
      ? SNIPER_ADS_CAMERA_OFFSET
      : RIFLE_ADS_CAMERA_OFFSET;
    _tempAdsPos.copy(camera.position)
      .addScaledVector(_tempCameraRight, adsOffset.x)
      .addScaledVector(_tempCameraUp, adsOffset.y)
      .addScaledVector(_tempCameraForward, adsOffset.z);

    weaponGroup.position.lerpVectors(_tempHipPos, _tempAdsPos, adsT);
    weaponGroup.quaternion.copy(_tempAdsQuat);
  } else if (anchor && firstPerson && adsT > 0.001) {
    // ── Blended ADS positioning ──
    // Compute hip-fire position from the hand bone
    placeWeaponInHand(
      _tempWeaponGroup,
      anchor,
      alignment,
      handAttach,
      handScale,
      displayedWeapon,
      switchPoseBlend,
      holsterDirection,
    );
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
    placeWeaponInHand(
      weaponGroup,
      anchor,
      alignment,
      handAttach,
      handScale,
      displayedWeapon,
      switchPoseBlend,
      holsterDirection,
    );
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
