import * as THREE from "three";
import {
  type WeaponSlotId,
  type WeaponSwitchState,
  WeaponSystem,
} from "../../Weapon";
import type { CharacterWeaponAttach } from "../../characters";
import type { WeaponAlignmentOffset } from "../../types";
import { setGunRigScoped } from "../../weapons/gun-rig";
import {
  CLIP_STOCK_LENGTH,
  getAdsEyeShift,
  CLIP_GRIP_TURN_DEG,
  gripTurnQuaternion,
  isShoulderedStance,
  STANCE_PROFILES,
  type WeaponStance,
} from "../../weapons/stances";
import type { LoadedGun } from "../WeaponModels";
import { Z_AXIS } from "../scene-constants";
import { easeInOutCubic } from "./locomotion";

// Rotates the weapon group frame (barrel +X, top +Y) onto the camera's view:
// a quarter turn about Y maps +X to -Z (camera forward).
export const WEAPON_ADS_BASE_EULER = new THREE.Euler(0, Math.PI / 2, 0);

// Camera-space hip position of the grip for the camera-held weapon (right,
// up, forward), metres, when the gun has no stance (still loading). Each
// stance has its own (STANCE_PROFILES.firstPersonHip).
const CAMERA_HIP_OFFSET = { x: 0.15, y: -0.25, z: 0.5 };
// Sniper-class guns hide once the DOM scope overlay takes over.
export const SNIPER_HIDE_ADS_T = 0.6;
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
const _tempSprintPos = new THREE.Vector3();
const _tempSprintQuat = new THREE.Quaternion();
const _tempSprintEuler = new THREE.Euler();

// The weapon group's own frame, shared by every gun (see GUN_TO_WEAPON_GROUP
// in WeaponModels.ts): muzzle towards +X, top towards +Y, origin on the grip,
// where the right palm closes.
const WEAPON_GROUP_BARREL_AXIS = new THREE.Vector3(1, 0, 0);
const WEAPON_GROUP_UP_AXIS = new THREE.Vector3(0, 1, 0);

/** Weapon group pose in the hand bone's local frame (positions in bone units). */
export type HandAttachPose = {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
};

/**
 * The character's base grip (the attach frame), plus the same hand turned on
 * the grip (about the grip centre, the group origin) as the rifle clips hold
 * the shouldered guns (`clip`), and as each stance's hand holds its guns
 * (`grips`, stances.ts gripTurn).
 */
export type WeaponHandAttach = HandAttachPose & {
  clip: HandAttachPose;
  grips: Record<WeaponStance, HandAttachPose>;
};

/** Where the clip's right hand holds a gun of this stance (placing the gun from the hand). */
export function clipHandAttach(attach: WeaponHandAttach, stance: WeaponStance): HandAttachPose {
  return isShoulderedStance(stance) ? attach.clip : attach;
}

/** How the right hand holds a gun of this stance (the hand target on the gun). */
export function stanceHandAttach(attach: WeaponHandAttach, stance: WeaponStance): HandAttachPose {
  return attach.grips[stance];
}

/** The base grip turned by `turn` ([rise, roll] degrees): the gun in the hand frame is base * T^-1. */
function turnedAttach(position: THREE.Vector3, quaternion: THREE.Quaternion, turn: readonly [number, number]): HandAttachPose {
  return {
    position: position.clone(),
    quaternion: quaternion.clone().multiply(gripTurnQuaternion(turn).invert()),
  };
}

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
  const position = new THREE.Vector3(...attach.grip);
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(rotation);
  const grips = {} as Record<WeaponStance, HandAttachPose>;
  for (const stance of Object.keys(STANCE_PROFILES) as WeaponStance[]) {
    const turn = STANCE_PROFILES[stance].gripTurn;
    grips[stance] = turn[0] === 0 && turn[1] === 0
      ? { position, quaternion }
      : turnedAttach(position, quaternion, turn);
  }
  return {
    position,
    quaternion,
    clip: turnedAttach(position, quaternion, CLIP_GRIP_TURN_DEG),
    grips,
  };
}

/** Puts `target` in the hand: by the character's attach pose, else the settings alignment. */
function placeWeaponInHand(
  target: THREE.Object3D,
  anchor: { position: THREE.Vector3; quaternion: THREE.Quaternion },
  alignment: WeaponAlignmentOffset,
  handAttach: HandAttachPose | null,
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
// the back, high between the shoulder blades. Pistol-stance guns go in the
// thigh holster instead (THIGH_HOLSTER).
const BACK_SLING: Record<WeaponSlotId, { offset: THREE.Vector3; tilt: number }> = {
  slotA: {
    offset: new THREE.Vector3(-0.02, 0.15, -0.15),
    tilt: THREE.MathUtils.degToRad(32),
  },
  slotB: {
    offset: new THREE.Vector3(0.02, 0.1, -0.15),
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

// Sidearm holster on the outside of the right thigh, relative to the
// RightUpLeg joint in the character's frame (metres; +X its left, +Y up, +Z
// forward): muzzle down, slide towards the front, grip up and back for the
// draw. `offset` is where the middle of the (centred) gun sits.
const THIGH_HOLSTER = {
  offset: new THREE.Vector3(-0.12, -0.17, 0.0),
  /** Muzzle canted back from vertical. */
  cant: THREE.MathUtils.degToRad(8),
};

/**
 * Builds the thigh-bone-local pose of a holstered pistol from the bone's
 * rest orientation, like the back sling, so it rides the thigh in every clip.
 */
export function createThighHolsterAttach(
  model: THREE.Object3D,
  thighBone: THREE.Bone,
): BackWeaponPose | null {
  const restInverse = boneRestInverse(model, thighBone);
  if (!restInverse) return null;
  const barrel = new THREE.Vector3(0, -Math.cos(THIGH_HOLSTER.cant), -Math.sin(THIGH_HOLSTER.cant));
  const top = new THREE.Vector3(0, -Math.sin(THIGH_HOLSTER.cant), Math.cos(THIGH_HOLSTER.cant));
  // Group +Z is the gun's right: here the character's right (-X), outwards.
  const side = new THREE.Vector3().crossVectors(barrel, top);
  const orientation = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(barrel, top, side),
  );
  return {
    position: THIGH_HOLSTER.offset.clone().applyQuaternion(restInverse),
    quaternion: restInverse.clone().multiply(orientation),
    stackOffset: new THREE.Vector3(),
  };
}

function boneRestInverse(model: THREE.Object3D, bone: THREE.Bone): THREE.Quaternion | null {
  let restMatrix: THREE.Matrix4 | null = null;
  model.traverse((child) => {
    if (restMatrix || !(child as THREE.SkinnedMesh).isSkinnedMesh) return;
    const skeleton = (child as THREE.SkinnedMesh).skeleton;
    const index = skeleton.bones.indexOf(bone);
    if (index >= 0) {
      restMatrix = skeleton.boneInverses[index].clone().invert();
    }
  });
  if (!restMatrix) return null;
  return new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().extractRotation(restMatrix))
    .invert();
}

/**
 * World pose of a holstered gun's centred instance (what updateBackWeaponMesh
 * sets before its switch wiggle).
 */
export function computeHolsterPose(
  anchor: { position: THREE.Vector3; quaternion: THREE.Quaternion },
  attach: BackWeaponPose,
  attachScale: number,
  stacked: boolean,
  outPosition: THREE.Vector3,
  outQuaternion: THREE.Quaternion,
) {
  _tempAttachOffset.copy(attach.position);
  if (stacked) _tempAttachOffset.add(attach.stackOffset);
  _tempAttachOffset.multiplyScalar(attachScale).applyQuaternion(anchor.quaternion);
  outPosition.copy(anchor.position).add(_tempAttachOffset);
  outQuaternion.copy(anchor.quaternion).multiply(attach.quaternion);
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
  /** Jostle during a switch (0 for a holster the hand draws from directly). */
  wiggle = 1,
) {
  if (!mesh) {
    return;
  }

  const shouldShow = visible && Boolean(anchor);
  mesh.visible = shouldShow;
  if (!shouldShow || !anchor) {
    return;
  }

  if (attach) {
    computeHolsterPose(anchor, attach, attachScale, stacked, mesh.position, mesh.quaternion);
  } else {
    mesh.position.copy(anchor.position);
    mesh.quaternion.copy(anchor.quaternion);
  }

  const switchBlend = switchState.active
    ? Math.sin(Math.PI * switchState.progress) * wiggle
    : 0;
  mesh.translateX(holsterDirection * switchBlend * 0.016);
  mesh.translateY(switchBlend * 0.025);
  mesh.translateZ(-switchBlend * 0.03);
  mesh.rotateY(holsterDirection * switchBlend * 0.08);
  mesh.rotateZ(holsterDirection * switchBlend * 0.08);
}

/**
 * What the stance placement needs beyond the hand anchor (all world space).
 * Built by GameplayRuntime for the gt_rig bodies; null keeps the old hand
 * placement.
 */
export type WeaponStancePlacement = {
  /** Third person, pistol stance: the chest-held gun pose. */
  pistolPose: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null;
  /** The chest's character frame (+X left, +Y up, +Z forward), for the heavy hip carry. */
  chestQuaternion: THREE.Quaternion | null;
  /**
   * The displayed gun's holster, as a pose of its hand instance: a weapon
   * switch carries the gun `reach` of the way there before it is swapped.
   */
  holster: { position: THREE.Vector3; quaternion: THREE.Quaternion; reach: number } | null;
  /** First person: how far the camera-held gun is in the stance's sprint carry (0 hip, 1 sprint). */
  firstPersonSprint: number;
};

const _stanceOffset = new THREE.Vector3();

/**
 * Third-person gun pose per stance. Shouldered guns follow the clip's rifle
 * hand, slid along the barrel so the butt meets the shoulder for this gun's
 * length (the clips assume CLIP_STOCK_LENGTH), heavy guns dropped to the hip;
 * pistols take the chest-held pose. A weapon switch carries the gun towards
 * its holster.
 */
function placeStanceWeapon(
  target: THREE.Object3D,
  gun: LoadedGun,
  anchor: { position: THREE.Vector3; quaternion: THREE.Quaternion },
  alignment: WeaponAlignmentOffset,
  handAttach: WeaponHandAttach | null,
  handScale: number,
  switchPoseBlend: number,
  holsterDirection: number,
  stance: WeaponStancePlacement,
) {
  const holster = stance.holster;
  const switchDrop = holster ? 0 : switchPoseBlend;
  if (!isShoulderedStance(gun.stance) && stance.pistolPose) {
    target.position.copy(stance.pistolPose.position);
    target.quaternion.copy(stance.pistolPose.quaternion);
  } else {
    placeWeaponInHand(
      target,
      anchor,
      alignment,
      handAttach && clipHandAttach(handAttach, gun.stance),
      handScale,
      switchDrop,
      holsterDirection,
    );
    if (isShoulderedStance(gun.stance)) {
      const tweak = gun.stanceTweak;
      // Barrel is the weapon group's +X.
      target.translateX(gun.rig.stockBack - CLIP_STOCK_LENGTH + (tweak?.along ?? 0));
      const profile = STANCE_PROFILES[gun.stance];
      const up = (tweak?.up ?? 0) - profile.hipDrop;
      if ((up !== 0 || profile.hipForward !== 0) && stance.chestQuaternion) {
        _stanceOffset.set(0, up, profile.hipForward)
          .multiplyScalar(handScale)
          .applyQuaternion(stance.chestQuaternion);
        target.position.add(_stanceOffset);
      }
    }
  }
  if (holster && switchPoseBlend > 0) {
    const t = switchPoseBlend * holster.reach;
    target.position.lerp(holster.position, t);
    target.quaternion.slerp(holster.quaternion, t);
  }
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
  stance: WeaponStancePlacement | null = null,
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

  const switchPoseBlend = resolveSwitchPoseBlend(switchState);
  const holsterDirection = slotHolsterDirection(displayedSlot);
  const aiming = adsT > 0.001 && (cameraHip || (anchor !== null && firstPerson));

  if (aiming) {
    // ADS pose: the camera looks down the gun's sight line, with the eye
    // point (optic sight_eye, else sight_iron) on the camera itself.
    _tempAdsQuat.copy(camera.quaternion).multiply(_tempAlignQuat);
    if (gun) {
      _tempAdsPos.copy(gun.eye).applyQuaternion(_tempAdsQuat).negate()
        .add(camera.position);
      // Pistols: slide along the view axis so the rear sight sits as close
      // to the camera as a rifle's sight picture; the sight line still runs
      // exactly through the camera.
      const shift = getAdsEyeShift(gun.id);
      if (shift !== 0) {
        _tempCameraForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
        _tempAdsPos.addScaledVector(_tempCameraForward, shift);
      }
    } else {
      _tempAdsPos.copy(camera.position);
    }
  }

  if (cameraHip) {
    // ── Camera-held weapon ──
    // First person: hold the weapon relative to the camera, like a view model,
    // at the stance's hip carry. The arms are solved onto it afterwards
    // (weapon-stance.ts), which may pull it back within reach.
    _tempCameraRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _tempCameraUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _tempCameraForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const hip = gun
      ? STANCE_PROFILES[gun.stance].firstPersonHip
      : [CAMERA_HIP_OFFSET.x, CAMERA_HIP_OFFSET.y, CAMERA_HIP_OFFSET.z] as const;
    _tempHipPos.copy(camera.position)
      .addScaledVector(_tempCameraRight, hip[0])
      .addScaledVector(_tempCameraUp, hip[1] - switchPoseBlend * 0.25)
      .addScaledVector(_tempCameraForward, hip[2]);
    _tempHipQuat.copy(camera.quaternion).multiply(_tempAlignQuat);
    const sprint = gun && stance ? stance.firstPersonSprint : 0;
    if (gun && sprint > 0.001) {
      // Sprint carry: low across the body, muzzle down and to the left, canted.
      const carry = STANCE_PROFILES[gun.stance].firstPersonSprint;
      _tempSprintPos.copy(camera.position)
        .addScaledVector(_tempCameraRight, carry.grip[0])
        .addScaledVector(_tempCameraUp, carry.grip[1] - switchPoseBlend * 0.25)
        .addScaledVector(_tempCameraForward, carry.grip[2]);
      _tempSprintEuler.set(
        THREE.MathUtils.degToRad(carry.turn[1]),
        THREE.MathUtils.degToRad(carry.turn[0]),
        THREE.MathUtils.degToRad(carry.turn[2]),
        "YXZ",
      );
      _tempSprintQuat.setFromEuler(_tempSprintEuler);
      _tempSprintQuat.premultiply(camera.quaternion).multiply(_tempAlignQuat);
      _tempHipPos.lerp(_tempSprintPos, sprint);
      _tempHipQuat.slerp(_tempSprintQuat, sprint);
    }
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
      handAttach && gun ? clipHandAttach(handAttach, gun.stance) : handAttach,
      handScale,
      switchPoseBlend,
      holsterDirection,
    );
    _tempHipPos.copy(_tempWeaponGroup.position);
    _tempHipQuat.copy(_tempWeaponGroup.quaternion);
    weaponGroup.position.lerpVectors(_tempHipPos, _tempAdsPos, adsT);
    weaponGroup.quaternion.slerpQuaternions(_tempHipQuat, _tempAdsQuat, adsT);
  } else if (anchor && stance && gun) {
    // ── Third person, per stance ──
    placeStanceWeapon(
      weaponGroup,
      gun,
      anchor,
      alignment,
      handAttach,
      handScale,
      switchPoseBlend,
      holsterDirection,
      stance,
    );
  } else if (anchor) {
    // ── Hip-fire positioning ──
    placeWeaponInHand(
      weaponGroup,
      anchor,
      alignment,
      handAttach && gun ? clipHandAttach(handAttach, gun.stance) : handAttach,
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

/** How far the held gun is towards its holster during a switch: 0 raised, 1 holstered. */
export function resolveSwitchPoseBlend(switchState: WeaponSwitchState): number {
  return !switchState.active
    ? 0
    : switchState.fromHolstered && !switchState.toHolstered
    ? 1 - easeInOutCubic(switchState.progress)
    : !switchState.fromHolstered && switchState.toHolstered
    ? easeInOutCubic(switchState.progress)
    : switchState.progress < 0.5
    ? easeInOutCubic(switchState.progress * 2)
    : 1 - easeInOutCubic((switchState.progress - 0.5) * 2);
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
