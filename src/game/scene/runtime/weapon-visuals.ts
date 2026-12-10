import * as THREE from "three";
import {
  type WeaponSlotId,
  type WeaponSwitchState,
  WeaponSystem,
} from "../../Weapon";
import type { CharacterWeaponAttach } from "../../characters";
import type { WeaponAlignmentOffset } from "../../types";
import { setGunRigScoped } from "../../weapons/gun-rig";
import type { LoadedGun } from "../WeaponModels";
import { Z_AXIS } from "../scene-constants";
import { easeInOutCubic } from "./locomotion";

// Rotates the weapon group frame (barrel +X, top +Y) onto the camera's view:
// a quarter turn about Y maps +X to -Z (camera forward).
export const WEAPON_ADS_BASE_EULER = new THREE.Euler(0, Math.PI / 2, 0);

// Camera-space hip position of the grip for the camera-held weapon (right,
// up, forward), metres. With the grip origin this keeps the stock below the
// frame (same values as the review page's first-person view).
const CAMERA_HIP_OFFSET = { x: 0.15, y: -0.25, z: 0.5 };
// Sniper-class guns hide once the DOM scope overlay takes over.
const SNIPER_HIDE_ADS_T = 0.6;
// Muzzle flash fallback while a model is still loading (weapon group frame).
const DEFAULT_MUZZLE = new THREE.Vector3(0.5, 0.08, 0);

// Pre-allocated temp objects for ADS weapon blend (avoid per-frame allocation)
const _tempHipPos = new THREE.Vector3();
const _tempHipQuat = new THREE.Quaternion();
const _tempAdsPos = new THREE.Vector3();
const _tempAdsQuat = new THREE.Quaternion();
const _tempCameraRight = new THREE.Vector3();
const _tempCameraUp = new THREE.Vector3();
const _tempCameraForward = new THREE.Vector3();
const _tempWeaponGroup = new THREE.Group();
const _tempAlignQuat = new THREE.Quaternion().setFromEuler(WEAPON_ADS_BASE_EULER);
const _tempAttachOffset = new THREE.Vector3();

// The weapon group's own frame, shared by every gun (see GUN_TO_WEAPON_GROUP
// in WeaponModels.ts): muzzle towards +X, top towards +Y, origin on the grip,
// where the right palm closes.
const WEAPON_GROUP_BARREL_AXIS = new THREE.Vector3(1, 0, 0);
const WEAPON_GROUP_UP_AXIS = new THREE.Vector3(0, 1, 0);

/** Weapon group pose in the hand bone's local frame (positions in bone units). */
export type WeaponHandAttach = {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
};

/**
 * Builds the hand-bone-local weapon pose from a character's attach frame: the
 * group's barrel/up axes are rotated onto the frame's barrel/up directions and
 * the gun's grip (the group origin) goes onto the frame's grip centre.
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
  return {
    position: new THREE.Vector3(...attach.grip),
    quaternion: new THREE.Quaternion().setFromRotationMatrix(rotation),
  };
}

/** Puts `target` in the hand: by the character's attach pose, else the settings alignment. */
function placeWeaponInHand(
  target: THREE.Object3D,
  anchor: { position: THREE.Vector3; quaternion: THREE.Quaternion },
  alignment: WeaponAlignmentOffset,
  handAttach: WeaponHandAttach | null,
  handScale: number,
  switchPoseBlend: number,
  holsterDirection: number,
) {
  target.position.copy(anchor.position);
  target.quaternion.copy(anchor.quaternion);
  if (handAttach) {
    _tempAttachOffset.copy(handAttach.position)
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
export type BackWeaponAttach = Record<WeaponSlotId, BackWeaponPose>;

// How each holstered gun is slung, in the character's own frame (metres; +X
// its left, +Y up, +Z forward), relative to the Spine2 joint. The back
// instance of every gun is centred (see LoadedGun.back), so `offset` is where
// the middle of the gun sits; `tilt` leans the muzzle-up barrel off vertical,
// positive towards the right shoulder. The gun lies on its side, flat against
// the back. Per-weapon holsters (e.g. a sidearm on the thigh) come later.
const BACK_SLING: Record<WeaponSlotId, { offset: THREE.Vector3; tilt: number }> = {
  slotA: {
    offset: new THREE.Vector3(-0.02, 0.1, -0.17),
    tilt: THREE.MathUtils.degToRad(32),
  },
  slotB: {
    offset: new THREE.Vector3(0.02, 0.05, -0.17),
    tilt: THREE.MathUtils.degToRad(-28),
  },
};
// The sidearm goes over the primary when both are slung (guns are ~5 cm thick).
const BACK_SLING_STACK_DEPTH = 0.05;
// The back slopes in below the shoulder blades: lean the lower end towards it.
const BACK_SLING_LEAN = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  THREE.MathUtils.degToRad(-7),
);

/**
 * Builds the back-bone-local poses of the holstered guns from the bone's
 * rest orientation (its inverse bind matrix), so the slung guns follow the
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
  const poseFor = (slot: WeaponSlotId) => {
    const sling = BACK_SLING[slot];
    // The character's right is -X: a positive tilt leans the muzzle that way.
    const barrel = new THREE.Vector3(
      -Math.sin(sling.tilt),
      Math.cos(sling.tilt),
      0,
    );
    // Gun's top edge in the back plane, on the outer side of the sling.
    const top = new THREE.Vector3(
      -Math.cos(sling.tilt),
      -Math.sin(sling.tilt),
      0,
    ).multiplyScalar(Math.sign(sling.tilt) || 1);
    const side = new THREE.Vector3().crossVectors(barrel, top);
    const orientation = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(barrel, top, side),
    ).premultiply(BACK_SLING_LEAN);
    const position = sling.offset.clone().applyQuaternion(restInverse);
    const stackOffset = new THREE.Vector3(
      0,
      0,
      slot === "slotB" ? -BACK_SLING_STACK_DEPTH : 0,
    ).applyQuaternion(restInverse);
    return {
      position,
      quaternion: restInverse.clone().multiply(orientation),
      stackOffset,
    };
  };
  return { slotA: poseFor("slotA"), slotB: poseFor("slotB") };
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

export type LoadoutGunModels = {
  slotA: LoadedGun | null;
  slotB: LoadedGun | null;
};

/** Holster side of each slot, for the switch animation. */
export function slotHolsterDirection(slot: WeaponSlotId): number {
  return slot === "slotA" ? -1 : 1;
}

/**
 * Places the held gun's weapon group: in the hand (hip), or on the camera's
 * line of sight while aiming. Shows the displayed slot's model, positions the
 * muzzle flash on its socket_muzzle and, for magnified non-sniper optics,
 * hides everything but the reticle while `scoped`. Returns the displayed gun.
 */
export function updateCharacterWeaponMesh(
  weaponGroup: THREE.Group | null,
  guns: LoadoutGunModels,
  muzzleFlashMesh: THREE.Mesh | null,
  weapon: WeaponSystem,
  nowMs: number,
  switchState: WeaponSwitchState,
  anchor: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null,
  alignment: WeaponAlignmentOffset,
  firstPerson: boolean,
  adsT: number,
  camera: THREE.Camera,
  forcedSlot: WeaponSlotId | null,
  cameraHip = false,
  handAttach: WeaponHandAttach | null = null,
  handScale = 1,
  scoped = false,
): LoadedGun | null {
  if (!weaponGroup) {
    return null;
  }

  const displayedSlot = resolveDisplayedSlot(weapon, switchState, forcedSlot);
  const gun = displayedSlot ? guns[displayedSlot] : null;
  if (guns.slotA) {
    guns.slotA.hand.visible = displayedSlot === "slotA";
    setGunRigScoped(guns.slotA.rig, scoped && displayedSlot === "slotA");
  }
  if (guns.slotB) {
    guns.slotB.hand.visible = displayedSlot === "slotB";
    setGunRigScoped(guns.slotB.rig, scoped && displayedSlot === "slotB");
  }

  weaponGroup.visible = displayedSlot !== null;
  if (!displayedSlot) {
    if (muzzleFlashMesh) {
      muzzleFlashMesh.visible = false;
    }
    return null;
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
  const holsterDirection = slotHolsterDirection(displayedSlot);
  const aiming = adsT > 0.001 && (cameraHip || (anchor !== null && firstPerson));

  if (aiming) {
    // ADS pose: the camera looks down the gun's sight line, with the eye
    // point (optic sight_eye, else sight_iron) on the camera itself.
    _tempAdsQuat.copy(camera.quaternion).multiply(_tempAlignQuat);
    if (gun) {
      _tempAdsPos.copy(gun.eye).applyQuaternion(_tempAdsQuat).negate()
        .add(camera.position);
    } else {
      _tempAdsPos.copy(camera.position);
    }
  }

  if (cameraHip) {
    // ── Camera-held weapon ──
    // First person: hold the weapon relative to the camera, like a view model.
    // The animated hand bone is posed for one placeholder gun, so following it
    // pointed every gun across the view; per-weapon stances can replace this.
    // (The character's arms are hidden in first person meanwhile.)
    _tempCameraRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _tempCameraUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _tempCameraForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _tempHipPos.copy(camera.position)
      .addScaledVector(_tempCameraRight, CAMERA_HIP_OFFSET.x)
      .addScaledVector(_tempCameraUp, CAMERA_HIP_OFFSET.y - switchPoseBlend * 0.25)
      .addScaledVector(_tempCameraForward, CAMERA_HIP_OFFSET.z);
    _tempHipQuat.copy(camera.quaternion).multiply(_tempAlignQuat);
    if (aiming) {
      weaponGroup.position.lerpVectors(_tempHipPos, _tempAdsPos, adsT);
    } else {
      weaponGroup.position.copy(_tempHipPos);
    }
    weaponGroup.quaternion.copy(_tempHipQuat);
  } else if (anchor && aiming) {
    // ── Blended ADS positioning ──
    placeWeaponInHand(
      _tempWeaponGroup,
      anchor,
      alignment,
      handAttach,
      handScale,
      switchPoseBlend,
      holsterDirection,
    );
    _tempHipPos.copy(_tempWeaponGroup.position);
    _tempHipQuat.copy(_tempWeaponGroup.quaternion);
    weaponGroup.position.lerpVectors(_tempHipPos, _tempAdsPos, adsT);
    weaponGroup.quaternion.slerpQuaternions(_tempHipQuat, _tempAdsQuat, adsT);
  } else if (anchor) {
    // ── Hip-fire positioning ──
    placeWeaponInHand(
      weaponGroup,
      anchor,
      alignment,
      handAttach,
      handScale,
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

  // Sniper-class guns hand over to the DOM scope overlay.
  if (aiming && gun?.handling === "sniper" && adsT > SNIPER_HIDE_ADS_T) {
    weaponGroup.visible = false;
  }

  if (muzzleFlashMesh) {
    muzzleFlashMesh.position.copy(gun?.muzzle ?? DEFAULT_MUZZLE);
    muzzleFlashMesh.scale.setScalar(gun?.handling === "sniper" ? 1.15 : 1);
    // Through a magnified optic the flash would fill the lens.
    muzzleFlashMesh.visible = !scoped && weapon.hasMuzzleFlash(nowMs);
  }
  return gun;
}

/** Slot whose gun is drawn in the hands: the raised one, or the one moving mid-switch. */
export function resolveDisplayedSlot(
  weapon: WeaponSystem,
  switchState: WeaponSwitchState,
  forcedSlot: WeaponSlotId | null = null,
): WeaponSlotId | null {
  if (forcedSlot) {
    return forcedSlot;
  }
  if (!switchState.active) {
    return weapon.getRaisedSlot();
  }
  if (switchState.fromHolstered && !switchState.toHolstered) {
    return switchState.toSlot;
  }
  if (!switchState.fromHolstered && switchState.toHolstered) {
    return switchState.fromSlot;
  }
  return switchState.progress < 0.5 ? switchState.fromSlot : switchState.toSlot;
}

export function shouldShowBackWeapon(
  slot: WeaponSlotId,
  displayedSlot: WeaponSlotId | null,
  switchState: WeaponSwitchState,
) {
  if (!displayedSlot) {
    return true;
  }

  if (switchState.active) {
    if (!switchState.fromHolstered && switchState.toHolstered) {
      return slot === switchState.fromSlot || displayedSlot !== slot;
    }
    if (switchState.fromHolstered && !switchState.toHolstered) {
      if (slot === switchState.toSlot) {
        return switchState.progress < 0.75;
      }
    }
  }

  return displayedSlot !== slot;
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
