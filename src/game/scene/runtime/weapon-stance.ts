import * as THREE from "three";
import { normalizeBoneName } from "../CharacterModel";
import type { LoadedGun } from "../WeaponModels";
import { STANCE_PROFILES, type WeaponStance } from "../../weapons/stances";
import {
  BODY_ANCHORS,
  type HandAnchor,
  isBodyAnchor,
  type PalmStyle,
  type ReloadFrame,
} from "../../weapons/reload-choreography";
import {
  type ArmChain,
  createArmChain,
  getBindMatrices,
  getBindRotationInverse,
  PALM_CONTACT_ALONG_FINGERS,
  PALM_CONTACT_OFF_PALM,
  palmQuaternion,
  solveArmIK,
} from "./arm-ik";
import type { WeaponHandAttach } from "./weapon-visuals";

/**
 * Per-weapon stances on the gt_rig bodies: the bones the stance code needs,
 * the pistol's chest-held pose, and the two-handed grip on the gun in the
 * hands (right palm on the grip, left palm on socket_hand_l), solved with
 * arm IK after the animation mixer.
 *
 * "Character frame": +X the body's left, +Y up, +Z forward (the bind pose).
 */
export type StanceSkeleton = {
  model: THREE.Object3D;
  right: ArmChain | null;
  left: ArmChain | null;
  /** Spine2 and its bind rotation inverse (bone -> character frame). */
  chest: THREE.Bone | null;
  chestRestInverse: THREE.Quaternion | null;
  head: THREE.Bone | null;
  /** RightUpLeg: carries the sidearm holster. */
  thigh: THREE.Bone | null;
};

function findBone(model: THREE.Object3D, name: string): THREE.Bone | null {
  const wanted = name.toLowerCase();
  let found: THREE.Bone | null = null;
  model.traverse((child) => {
    if (found || !(child as THREE.Bone).isBone) return;
    if (normalizeBoneName(child.name).toLowerCase() === wanted) found = child as THREE.Bone;
  });
  return found;
}

export function createStanceSkeleton(model: THREE.Object3D): StanceSkeleton {
  const bind = getBindMatrices(model);
  const chest = findBone(model, "Spine2");
  return {
    model,
    right: createArmChain(model, "Right", bind),
    left: createArmChain(model, "Left", bind),
    chest,
    chestRestInverse: chest ? getBindRotationInverse(bind, chest) : null,
    head: findBone(model, "Head"),
    thigh: findBone(model, "RightUpLeg"),
  };
}

// ── Pistol: reduce the clips' rifle twist ──

const _chainQuat = new THREE.Quaternion();
const _forward = new THREE.Vector3();

/**
 * Yaw of the chest in the character's own frame, from the clip (the rifle
 * clips turn the chest 10-26 degrees to the right, left shoulder forward).
 * Read from local rotations, so it needs no world matrix update.
 */
export function measureChestYaw(skeleton: StanceSkeleton): number {
  const { chest, chestRestInverse, model } = skeleton;
  if (!chest || !chestRestInverse) return 0;
  _chainQuat.copy(chest.quaternion);
  for (let node = chest.parent; node && node !== model; node = node.parent) {
    _chainQuat.premultiply(node.quaternion);
  }
  _chainQuat.multiply(chestRestInverse);
  _forward.set(0, 0, 1).applyQuaternion(_chainQuat);
  return Math.atan2(_forward.x, _forward.z);
}

// ── Chest frame ──

const _tmpScale = new THREE.Vector3();

/** World position of Spine2 and the world rotation of the character frame carried by the chest. */
export function getChestFrame(
  skeleton: StanceSkeleton,
  outPosition: THREE.Vector3,
  outQuaternion: THREE.Quaternion,
): boolean {
  const { chest, chestRestInverse } = skeleton;
  if (!chest || !chestRestInverse) return false;
  chest.matrixWorld.decompose(outPosition, outQuaternion, _tmpScale);
  outQuaternion.multiply(chestRestInverse);
  return true;
}

// ── Pistol pose (third person) ──

/** Weapon group frame (barrel +X) from a camera-style frame (forward -Z). */
const CAMERA_TO_GROUP = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));
/** Turns the character frame (+Z forward) into a camera-style frame (-Z forward). */
const CHARACTER_TO_CAMERA = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

/**
 * Pistol held two-handed in front of the body, body metres. `aim` puts the
 * sights on the eye line, arms nearly straight; `ready` is a low ready in
 * front of the chest, muzzle down; `sprint` pulls it in and lower.
 */
const PISTOL_AIM = {
  /** Grip from the eye, along the aim: forward, up, right. */
  forward: 0.38,
  up: -0.1,
  right: 0.0,
};
/** Eye from the Head joint, character frame. */
const EYE_FROM_HEAD = new THREE.Vector3(0, 0.07, 0.09);
const PISTOL_READY = {
  /** Grip from Spine2, character frame (+X left, +Y up, +Z forward). */
  offset: new THREE.Vector3(-0.02, 0.06, 0.36),
  pitch: THREE.MathUtils.degToRad(-32),
};
const PISTOL_SPRINT = {
  offset: new THREE.Vector3(-0.07, -0.04, 0.25),
  pitch: THREE.MathUtils.degToRad(-58),
};

const _chestPos = new THREE.Vector3();
const _chestQuat = new THREE.Quaternion();
const _aimQuat = new THREE.Quaternion();
const _pitchQuat = new THREE.Quaternion();
const _readyPos = new THREE.Vector3();
const _readyQuat = new THREE.Quaternion();
const _sprintPos = new THREE.Vector3();
const _sprintQuat = new THREE.Quaternion();
const _eye = new THREE.Vector3();
const _v = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);

/**
 * World pose of the weapon group for a pistol held from the chest.
 * `aimQuaternion` is a camera-style aim frame (forward -Z), or null to aim
 * along the chest. Returns false if the rig has no chest bone.
 */
export function computePistolPose(
  skeleton: StanceSkeleton,
  aimQuaternion: THREE.Quaternion | null,
  aim: number,
  sprint: number,
  scale: number,
  outPosition: THREE.Vector3,
  outQuaternion: THREE.Quaternion,
): boolean {
  if (!getChestFrame(skeleton, _chestPos, _chestQuat)) return false;
  if (aimQuaternion) {
    _aimQuat.copy(aimQuaternion);
  } else {
    _aimQuat.copy(_chestQuat).multiply(CHARACTER_TO_CAMERA);
  }

  _readyPos.copy(PISTOL_READY.offset).multiplyScalar(scale).applyQuaternion(_chestQuat).add(_chestPos);
  _readyQuat.copy(_aimQuat)
    .multiply(_pitchQuat.setFromAxisAngle(X_AXIS, PISTOL_READY.pitch))
    .multiply(CAMERA_TO_GROUP);
  _sprintPos.copy(PISTOL_SPRINT.offset).multiplyScalar(scale).applyQuaternion(_chestQuat).add(_chestPos);
  _sprintQuat.copy(_aimQuat)
    .multiply(_pitchQuat.setFromAxisAngle(X_AXIS, PISTOL_SPRINT.pitch))
    .multiply(CAMERA_TO_GROUP);

  outPosition.copy(_readyPos);
  outQuaternion.copy(_readyQuat);
  if (aim > 0.001 && skeleton.head) {
    skeleton.head.getWorldPosition(_eye);
    _eye.add(_v.copy(EYE_FROM_HEAD).multiplyScalar(scale).applyQuaternion(_chestQuat));
    _v.set(PISTOL_AIM.right, PISTOL_AIM.up, -PISTOL_AIM.forward)
      .multiplyScalar(scale)
      .applyQuaternion(_aimQuat);
    _eye.add(_v);
    outPosition.lerp(_eye, aim);
    outQuaternion.slerp(_pitchQuat.copy(_aimQuat).multiply(CAMERA_TO_GROUP), aim);
  }
  if (sprint > 0.001) {
    outPosition.lerp(_sprintPos, sprint);
    outQuaternion.slerp(_sprintQuat, sprint);
  }
  return true;
}

// ── Hand targets on the held gun ──

/** Left-palm styles: under a handguard or pump, or cupping a pistol grip. */
const HANDGUARD_SOCKET_MIN_FORWARD = 0.08;
/** Cupping a pistol grip: the left palm sits over the right fingers, on the gun's left. */
const GRIP_CUP_OFFSET = new THREE.Vector3(0.03, 0, 0.01);
/** Reload: a hand moving between the gun and the body swings this far out of the straight line (metres). */
const RELOAD_HAND_ARC = 0.06;

export type GunHandTargets = {
  rightWrist: THREE.Vector3;
  rightQuat: THREE.Quaternion;
  leftWrist: THREE.Vector3;
  leftQuat: THREE.Quaternion;
  hasLeft: boolean;
};

export function createGunHandTargets(): GunHandTargets {
  return {
    rightWrist: new THREE.Vector3(),
    rightQuat: new THREE.Quaternion(),
    leftWrist: new THREE.Vector3(),
    leftQuat: new THREE.Quaternion(),
    hasLeft: false,
  };
}

const _rootPos = new THREE.Vector3();
const _rootQuat = new THREE.Quaternion();
const _barrel = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _contact = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _across = new THREE.Vector3();
const _attachInverse = new THREE.Quaternion();
const SIN_42 = Math.sin(THREE.MathUtils.degToRad(42));
const COS_42 = Math.cos(THREE.MathUtils.degToRad(42));

/** make_anims.py lh_on_rifle: palm up under the handguard, fingers across and forward. */
function handguardPalm(out: { d: THREE.Vector3; n: THREE.Vector3 }) {
  out.n.copy(_right).multiplyScalar(0.3).addScaledVector(_up, 0.95).normalize();
  _across.copy(_right).multiplyScalar(0.95).addScaledVector(_up, -0.3).normalize();
  out.d.copy(_across).multiplyScalar(COS_42).addScaledVector(_barrel, SIN_42).normalize();
}

const _palm = { d: _d, n: _n };

function wristFromContact(
  contact: THREE.Vector3,
  d: THREE.Vector3,
  n: THREE.Vector3,
  scale: number,
  out: THREE.Vector3,
) {
  return out.copy(contact)
    .addScaledVector(d, -PALM_CONTACT_ALONG_FINGERS * scale)
    .addScaledVector(n, -PALM_CONTACT_OFF_PALM * scale);
}

// ── Reload: the left hand's anchors ──

type HandPose = { contact: THREE.Vector3; wrist: THREE.Vector3; quat: THREE.Quaternion };
const _gripPose: HandPose = { contact: new THREE.Vector3(), wrist: new THREE.Vector3(), quat: new THREE.Quaternion() };
const _fromPose: HandPose = { contact: new THREE.Vector3(), wrist: new THREE.Vector3(), quat: new THREE.Quaternion() };
const _toPose: HandPose = { contact: new THREE.Vector3(), wrist: new THREE.Vector3(), quat: new THREE.Quaternion() };
const _anchorLocal = new THREE.Vector3();
const _bodyPos = new THREE.Vector3();
const _bodyQuat = new THREE.Quaternion();
const _bodyX = new THREE.Vector3();
const _bodyY = new THREE.Vector3();
const _bodyZ = new THREE.Vector3();
const _rootInverse = new THREE.Matrix4();
const _arc = new THREE.Vector3();

/** Palm frame (d fingers, n towards what it holds) for a style, from the gun axes or the chest's. */
function palmFrame(style: PalmStyle) {
  switch (style) {
    case "under":
      handguardPalm(_palm);
      return;
    case "side":
      // On the gun's left, palm against it, fingers up and forward.
      _n.copy(_right).multiplyScalar(0.95).addScaledVector(_up, -0.15).normalize();
      _d.copy(_up).multiplyScalar(0.75).addScaledVector(_barrel, 0.45).normalize();
      return;
    case "rightSide":
      // Reaching over to the gun's right side, fingers forward and down.
      _n.copy(_right).multiplyScalar(-0.9).addScaledVector(_up, -0.3).normalize();
      _d.copy(_barrel).multiplyScalar(0.8).addScaledVector(_up, -0.4).normalize();
      return;
    case "top":
      // Over the top, fingers across to the gun's right.
      _n.copy(_up).multiplyScalar(-1).addScaledVector(_right, 0.2).normalize();
      _d.copy(_right).multiplyScalar(0.8).addScaledVector(_barrel, 0.45).normalize();
      return;
    case "rear":
      // Pushing forward along the barrel, fingers up.
      _n.copy(_barrel);
      _d.copy(_up).multiplyScalar(0.9).addScaledVector(_right, 0.25).normalize();
      return;
    case "chest":
      // Chest rig pouch: palm towards the chest, fingers down.
      _n.copy(_bodyZ).multiplyScalar(-1);
      _d.copy(_bodyY).multiplyScalar(-1);
      return;
    case "belt":
      _n.copy(_bodyZ).multiplyScalar(-1).addScaledVector(_bodyX, -0.35).normalize();
      _d.copy(_bodyY).multiplyScalar(-1).addScaledVector(_bodyZ, 0.25).normalize();
      return;
    case "hip":
      _n.copy(_bodyX).multiplyScalar(-1).addScaledVector(_bodyZ, -0.2).normalize();
      _d.copy(_bodyY).multiplyScalar(-1).addScaledVector(_bodyZ, 0.3).normalize();
      return;
  }
}

/**
 * Contact, wrist and hand rotation of the left hand at a reload anchor. The
 * gun axes (_barrel, _up, _right, _rootPos/_rootQuat) and _gripPose must be
 * current. False if the anchor is missing on this gun (the caller keeps the grip).
 */
function resolveAnchor(
  skeleton: StanceSkeleton,
  left: ArmChain,
  gun: LoadedGun,
  anchor: HandAnchor,
  reload: ReloadFrame,
  scale: number,
  out: HandPose,
): boolean {
  if (anchor === "grip") {
    out.contact.copy(_gripPose.contact);
    out.wrist.copy(_gripPose.wrist);
    out.quat.copy(_gripPose.quat);
    return true;
  }
  const rig = gun.parts.reload;
  if (isBodyAnchor(anchor)) {
    if (!getChestFrame(skeleton, _bodyPos, _bodyQuat)) return false;
    _bodyX.set(1, 0, 0).applyQuaternion(_bodyQuat);
    _bodyY.set(0, 1, 0).applyQuaternion(_bodyQuat);
    _bodyZ.set(0, 0, 1).applyQuaternion(_bodyQuat);
    const body = BODY_ANCHORS[anchor];
    out.contact.copy(body.offset).multiplyScalar(scale).applyQuaternion(_bodyQuat).add(_bodyPos);
    palmFrame(body.palm);
  } else if (anchor === "mag") {
    // The magazine where it is now (riding its drop), held from below.
    const magSocket = gun.rig.mag;
    if (!magSocket) return false;
    out.contact.copy(magSocket);
    const mag = gun.parts.mag;
    if (mag && reload.magMode === "track") out.contact.add(_v.copy(mag.node.position).sub(mag.position));
    else out.contact.y -= reload.magDrop * rig.magDropM;
    out.contact.y -= rig.magGrabDepth;
    out.contact.applyMatrix4(gun.rig.root.matrixWorld);
    palmFrame("under");
  } else {
    const point = rig.anchors[anchor];
    if (!point) return false;
    _anchorLocal.copy(point.local);
    if (point.followsBolt) _anchorLocal.z -= reload.bolt * gun.parts.profile.boltTravel;
    out.contact.copy(_anchorLocal).applyMatrix4((point.node ?? gun.rig.root).matrixWorld);
    palmFrame(point.palm);
  }
  if (!palmQuaternion(left, _d, _n, out.quat)) return false;
  wristFromContact(out.contact, _d, _n, scale, out.wrist);
  return true;
}

/**
 * The reload's left hand: between two anchors, swung out on the way between
 * the gun and the body. A magazine "in the hand" is moved to the palm.
 */
function applyReloadHand(
  skeleton: StanceSkeleton,
  left: ArmChain,
  gun: LoadedGun,
  reload: ReloadFrame,
  scale: number,
  out: GunHandTargets,
) {
  _gripPose.contact.copy(_contact);
  _gripPose.wrist.copy(out.leftWrist);
  _gripPose.quat.copy(out.leftQuat);
  // A missing anchor (or a rig without a chest bone) keeps the grip.
  if (!resolveAnchor(skeleton, left, gun, reload.handFrom, reload, scale, _fromPose)) {
    resolveAnchor(skeleton, left, gun, "grip", reload, scale, _fromPose);
  }
  if (reload.handBlend <= 0 || reload.handTo === reload.handFrom) {
    _toPose.contact.copy(_fromPose.contact);
    _toPose.wrist.copy(_fromPose.wrist);
    _toPose.quat.copy(_fromPose.quat);
  } else if (!resolveAnchor(skeleton, left, gun, reload.handTo, reload, scale, _toPose)) {
    resolveAnchor(skeleton, left, gun, "grip", reload, scale, _toPose);
  }

  const b = reload.handBlend;
  out.leftWrist.lerpVectors(_fromPose.wrist, _toPose.wrist, b);
  out.leftQuat.slerpQuaternions(_fromPose.quat, _toPose.quat, b);
  _contact.lerpVectors(_fromPose.contact, _toPose.contact, b);
  if (isBodyAnchor(reload.handFrom) !== isBodyAnchor(reload.handTo) && b > 0 && b < 1) {
    // Between the gun and a pouch: out to the gun's left and down a little, so the hand clears the gun.
    _arc.copy(_right).multiplyScalar(-0.8).addScaledVector(_up, -0.3).multiplyScalar(RELOAD_HAND_ARC * scale * Math.sin(Math.PI * b));
    out.leftWrist.add(_arc);
    _contact.add(_arc);
  }

  // Magazine in the hand: its grab point on the palm.
  const mag = gun.parts.mag;
  const magSocket = gun.rig.mag;
  if (reload.magMode === "hand" && mag && magSocket) {
    _rootInverse.copy(gun.rig.root.matrixWorld).invert();
    _v.copy(_contact).applyMatrix4(_rootInverse);
    mag.node.position.copy(mag.position).add(_v).sub(magSocket);
    mag.node.position.y += gun.parts.reload.magGrabDepth;
    mag.node.updateMatrixWorld();
  }
}

/**
 * Wrist targets for the gun as the weapon group now holds it: the right hand
 * by the character's grip attach, the left palm on socket_hand_l (riding the
 * Breach's pump), or on the magazine during a reload. The weapon group's
 * world matrices must be current.
 */
export function computeGunHandTargets(
  skeleton: StanceSkeleton,
  gun: LoadedGun,
  weaponGroup: THREE.Object3D,
  handAttach: WeaponHandAttach,
  scale: number,
  reload: ReloadFrame | null,
  out: GunHandTargets,
): GunHandTargets {
  // Right: the inverse of placeWeaponInHand.
  _attachInverse.copy(handAttach.quaternion).invert();
  out.rightQuat.copy(weaponGroup.quaternion).multiply(_attachInverse);
  out.rightWrist.copy(handAttach.position).multiplyScalar(scale)
    .applyQuaternion(out.rightQuat).negate().add(weaponGroup.position);

  out.hasLeft = false;
  const left = skeleton.left;
  const socket = gun.rig.handL;
  if (!left || !socket) return out;

  // The gun's own frame (GLB: barrel +Z, top +Y, its left +X) in the world.
  gun.rig.root.matrixWorld.decompose(_rootPos, _rootQuat, _tmpScale);
  _barrel.set(0, 0, 1).applyQuaternion(_rootQuat);
  _up.set(0, 1, 0).applyQuaternion(_rootQuat);
  _right.crossVectors(_barrel, _up);

  _contact.copy(socket);
  const pump = gun.parts.pump;
  if (pump) _contact.add(_v.copy(pump.node.position).sub(pump.position));
  if (socket.z > HANDGUARD_SOCKET_MIN_FORWARD) {
    _contact.applyMatrix4(gun.rig.root.matrixWorld);
    handguardPalm(_palm);
  } else {
    _contact.add(GRIP_CUP_OFFSET).applyMatrix4(gun.rig.root.matrixWorld);
    // Palm against the left of the grip, fingers wrapped round its front and down.
    _n.copy(_right).multiplyScalar(0.9).addScaledVector(_up, 0.3).normalize();
    _d.copy(_barrel).multiplyScalar(0.55).addScaledVector(_up, -0.8).normalize();
  }
  if (!palmQuaternion(left, _d, _n, out.leftQuat)) return out;
  wristFromContact(_contact, _d, _n, scale, out.leftWrist);
  out.hasLeft = true;

  if (reload?.active && reload.weaponId === gun.id) applyReloadHand(skeleton, left, gun, reload, scale, out);
  return out;
}

// ── Reload: the gun's pose offset ──

const _reloadQuat = new THREE.Quaternion();
const _reloadOffset = new THREE.Vector3();
const GROUP_X = new THREE.Vector3(1, 0, 0);
const GROUP_Y = new THREE.Vector3(0, 1, 0);
const GROUP_Z = new THREE.Vector3(0, 0, 1);
/**
 * First person: on top of the reload pose the gun comes up, in towards the
 * centre and back towards the camera, so both hands stay in view (metres:
 * centre, up, back).
 */
const FIRST_PERSON_RELOAD_LIFT = new THREE.Vector3(0.02, 0.06, -0.04);
/** First person: extra muzzle-up tilt, so the underside (magazine well, loading port) faces the camera. */
const FIRST_PERSON_RELOAD_PITCH = THREE.MathUtils.degToRad(6);

/**
 * Turns and moves the weapon group (grip at its origin; barrel +X, top +Y,
 * the gun's right +Z) from its stance pose into the reload pose. `basis` is
 * the camera's rotation in first person (forward -Z, right +X), else the
 * chest's character frame (+X the body's left, +Z forward). Run before the
 * arms are solved, so both hands follow.
 */
export function applyReloadGunPose(
  weaponGroup: THREE.Object3D,
  reload: ReloadFrame,
  basis: THREE.Quaternion,
  firstPerson: boolean,
  scale: number,
) {
  if (!reload.active) return;
  // Muzzle towards the body (yaw), up or down (pitch), top rolled to the right
  // (roll). First person tones the turn down (the gun is right at the eye) and
  // tips the muzzle up a little so the underside faces the camera.
  const yaw = firstPerson ? reload.yaw * 0.3 : reload.yaw;
  const pitch = firstPerson ? reload.pitch * 0.5 + FIRST_PERSON_RELOAD_PITCH * reload.weight : reload.pitch;
  const roll = firstPerson ? reload.roll * 0.7 : reload.roll;
  weaponGroup.quaternion
    .multiply(_reloadQuat.setFromAxisAngle(GROUP_Y, yaw))
    .multiply(_reloadQuat.setFromAxisAngle(GROUP_Z, pitch))
    .multiply(_reloadQuat.setFromAxisAngle(GROUP_X, roll));
  if (firstPerson) {
    _reloadOffset.set(
      -(reload.center * 0.5 + FIRST_PERSON_RELOAD_LIFT.x * reload.weight),
      reload.up * 0.3 + FIRST_PERSON_RELOAD_LIFT.y * reload.weight,
      FIRST_PERSON_RELOAD_LIFT.z * reload.weight,
    );
  } else {
    _reloadOffset.set(reload.center, reload.up, reload.forward).multiplyScalar(scale);
  }
  weaponGroup.position.add(_reloadOffset.applyQuaternion(basis));
}

// ── Keep the gun within reach (first person, and the heavy's hip carry) ──

const _shoulder = new THREE.Vector3();
const _toWrist = new THREE.Vector3();
const _elbowPos = new THREE.Vector3();
/** Wrist distance from the shoulder (share of the arm) the carry may ask for. */
const MAX_CARRY_REACH = 0.9;

function armLength(chain: ArmChain) {
  _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
  _elbowPos.setFromMatrixPosition(chain.fore.matrixWorld);
  _v.setFromMatrixPosition(chain.hand.matrixWorld);
  return _shoulder.distanceTo(_elbowPos) + _elbowPos.distanceTo(_v);
}

function overreach(chain: ArmChain, wrist: THREE.Vector3, forward: THREE.Vector3) {
  const reach = armLength(chain) * MAX_CARRY_REACH;
  _toWrist.subVectors(wrist, _shoulder);
  const distance = _toWrist.length();
  if (distance <= reach) return 0;
  // Moving the gun back along the view shortens this arm by about the forward share.
  const forwardShare = Math.max(0.35, _toWrist.dot(forward) / Math.max(distance, 1e-6));
  return (distance - reach) / forwardShare;
}

/**
 * If either wrist would have to stretch past a natural reach, slide the gun
 * back against `forward` (the view in first person, scaled by `amount` so the
 * ADS pose stays exact; the barrel for the heavy's hip carry). The targets
 * are recomputed for the moved gun. `maxPull` caps the slide (metres).
 */
export function fitGunToReach(
  skeleton: StanceSkeleton,
  gun: LoadedGun,
  weaponGroup: THREE.Object3D,
  handAttach: WeaponHandAttach,
  scale: number,
  reload: ReloadFrame | null,
  forward: THREE.Vector3,
  amount: number,
  targets: GunHandTargets,
  maxPull = Infinity,
  /** How much the left hand counts (a reload's left hand leaves the gun: it mustn't drag it in). */
  leftShare = 1,
) {
  let pulled = 0;
  for (let pass = 0; pass < 2; pass += 1) {
    let pull = 0;
    if (skeleton.right) pull = Math.max(pull, overreach(skeleton.right, targets.rightWrist, forward));
    if (skeleton.left && targets.hasLeft && leftShare > 0) {
      pull = Math.max(pull, overreach(skeleton.left, targets.leftWrist, forward) * leftShare);
    }
    pull = Math.min(pull * amount, maxPull - pulled);
    if (pull < 0.002) return;
    pulled += pull;
    weaponGroup.position.addScaledVector(forward, -pull);
    weaponGroup.updateMatrixWorld(true);
    computeGunHandTargets(skeleton, gun, weaponGroup, handAttach, scale, reload, targets);
  }
}

// ── IK on both arms ──

const _pole = new THREE.Vector3();

/**
 * Solves both arms onto the targets. `keepElbow` keeps the clip's elbows (the
 * third-person rifle clips already bend them right); otherwise the stance's
 * pole hints, in the chest's character frame, set them.
 */
export function applyStanceArmIK(
  skeleton: StanceSkeleton,
  stance: WeaponStance,
  targets: GunHandTargets,
  rightWeight: number,
  leftWeight: number,
  keepElbow: number,
) {
  if (!getChestFrame(skeleton, _chestPos, _chestQuat)) _chestQuat.identity();
  const profile = STANCE_PROFILES[stance];
  if (skeleton.right && rightWeight > 1e-4) {
    _pole.fromArray(profile.elbowRight).applyQuaternion(_chestQuat);
    solveArmIK(skeleton.right, targets.rightWrist, targets.rightQuat, _pole, rightWeight, keepElbow);
  }
  if (skeleton.left && targets.hasLeft && leftWeight > 1e-4) {
    _pole.fromArray(profile.elbowLeft).applyQuaternion(_chestQuat);
    solveArmIK(skeleton.left, targets.leftWrist, targets.leftQuat, _pole, leftWeight, keepElbow);
  }
}
