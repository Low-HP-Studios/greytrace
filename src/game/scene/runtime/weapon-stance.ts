import * as THREE from "three";
import { normalizeBoneName } from "../CharacterModel";
import type { LoadedGun } from "../WeaponModels";
import { STANCE_PROFILES, type StanceProfile, type WeaponStance } from "../../weapons/stances";
import { isHandAway, type ReloadFrame, thingOf } from "../../weapons/reload-choreography";
import { POUCHES, type Station } from "../../weapons/reload-rig";
import type { PalmStyle } from "../../weapons/reloads/gun-reload";
import { GRIP, type HandState, type HandStation, isPouch, type ThingState } from "../../weapons/reloads/plan";
import {
  type ArmChain,
  createArmChain,
  getBindMatrices,
  getBindRotationInverse,
  PALM_CONTACT_ALONG_FINGERS,
  PALM_CONTACT_OFF_PALM,
  palmQuaternion,
  releaseArm,
  resetArmStretch,
  solveArmIK,
  stepArmTwist,
} from "./arm-ik";
import { type BodyGrips, getBodyGrips, type GunGrip, type HandGrip } from "../../weapons/grips";
import { recordArmIk } from "./ik-debug";
import { ikCorrections } from "./ik-corrections";
import type { RibRoom } from "./rib-room";
import type { RunCarry } from "../../anim/run-carry";
import { smoothDamp } from "./smooth";
import { stanceHandAttach, type WeaponHandAttach } from "./weapon-visuals";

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
  /** The made poses of both hands on each gun; a gun without one is held by the rules below. */
  grips: BodyGrips | null;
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

export function createStanceSkeleton(model: THREE.Object3D, characterId?: string): StanceSkeleton {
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
    grips: getBodyGrips(characterId),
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
 * sights on the eye line, arms nearly straight; `ready` holds it out before the
 * chest; `sprint` draws it in close. The muzzle is on the aim in all of them.
 */
const PISTOL_AIM = {
  /** Grip from the eye, along the aim: up, right ... */
  up: -0.13,
  right: 0.0,
  /** ... and forward: out until the strong arm is this share of its length from shoulder to wrist (isosceles) ... */
  extension: 1.06,
  /** ... between these (metres). */
  minForward: 0.3,
  maxForward: 0.65,
};
/** Eye from the Head joint, character frame. */
const EYE_FROM_HEAD = new THREE.Vector3(0, 0.07, 0.09);
const PISTOL_READY = {
  /** Grip from Spine2, in the frame of the aim (+X left, +Y up, +Z forward): high enough for straight wrists. */
  offset: new THREE.Vector3(-0.02, 0, 0.36),
};
const PISTOL_SPRINT = {
  offset: new THREE.Vector3(-0.03, -0.05, 0.25),
};
/** How far both follow the look up and down: all the way down they would be in the belly. */
const PISTOL_CARRY_LOOK = 0.55;
/** Grip centre -> wrist along the forearm, roughly (metres). */
const CARRY_WRIST_BEHIND_GRIP = 0.08;

const _chestPos = new THREE.Vector3();
const _chestQuat = new THREE.Quaternion();
const _aimQuat = new THREE.Quaternion();
const _pitchQuat = new THREE.Quaternion();
const _carryQuat = new THREE.Quaternion();
const _eye = new THREE.Vector3();
const _v = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);

const _lf = new THREE.Vector3();
const _aimFrom = new THREE.Vector3();

/** How far along `forward` from `start` the grip goes so the strong arm is PISTOL_AIM.extension straight. */
function aimReach(skeleton: StanceSkeleton, start: THREE.Vector3, forward: THREE.Vector3, scale: number) {
  const chain = skeleton.right;
  const fallback = 0.4 * scale;
  if (!chain) return fallback;
  _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
  _elbowPos.setFromMatrixPosition(chain.fore.matrixWorld);
  _v.setFromMatrixPosition(chain.hand.matrixWorld);
  const reach = (_shoulder.distanceTo(_elbowPos) + _elbowPos.distanceTo(_v)) * PISTOL_AIM.extension;
  // The wrist sits behind the grip: solve |start + forward t - wrist offset - shoulder| = reach.
  _aimFrom.copy(start).addScaledVector(forward, -CARRY_WRIST_BEHIND_GRIP * scale).sub(_shoulder);
  const b = _aimFrom.dot(forward);
  const c = _aimFrom.lengthSq() - reach * reach;
  const disc = b * b - c;
  const t = disc > 0 ? -b + Math.sqrt(disc) : fallback;
  return THREE.MathUtils.clamp(t, PISTOL_AIM.minForward * scale, PISTOL_AIM.maxForward * scale);
}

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

  // Carried, it hangs from the chest and turns with the aim, less far up and down.
  _lf.set(0, 0, -1).applyQuaternion(_aimQuat);
  const pitch = Math.asin(THREE.MathUtils.clamp(_lf.y, -1, 1));
  _carryQuat.copy(_aimQuat)
    .multiply(_pitchQuat.setFromAxisAngle(X_AXIS, -pitch * (1 - PISTOL_CARRY_LOOK)))
    .multiply(CHARACTER_TO_CAMERA);
  outPosition.lerpVectors(PISTOL_READY.offset, PISTOL_SPRINT.offset, sprint * (1 - aim))
    .multiplyScalar(scale).applyQuaternion(_carryQuat).add(_chestPos);
  outQuaternion.copy(_aimQuat).multiply(CAMERA_TO_GROUP);
  if (aim > 0.001 && skeleton.head) {
    skeleton.head.getWorldPosition(_eye);
    _eye.add(_v.copy(EYE_FROM_HEAD).multiplyScalar(scale).applyQuaternion(_chestQuat));
    _v.set(PISTOL_AIM.right, PISTOL_AIM.up, 0).multiplyScalar(scale).applyQuaternion(_aimQuat);
    _eye.add(_v);
    _eye.addScaledVector(_lf.set(0, 0, -1).applyQuaternion(_aimQuat), aimReach(skeleton, _eye, _lf, scale));
    outPosition.lerp(_eye, aim);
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

/**
 * Backlash ("play") filter: the held value follows `target` only once it is
 * more than `band` away, then stays `band` behind it. Continuous, and a
 * value wobbling within the band (a breathing idle, a walk's bob) leaves the
 * held one still. Used for the hand-on-gun adjustments that are measured
 * from the body (grip rise, support cant, wrist comfort ease), so the hands
 * keep still on the gun while the body moves a little under them.
 */
function backlash(held: number, target: number, band: number) {
  if (target > held + band) return target - band;
  if (target < held - band) return target + band;
  return held;
}
/** Backlash bands (radians). */
const GRIP_ADJUST_BAND = THREE.MathUtils.degToRad(1.5);
const COMFORT_BAND = THREE.MathUtils.degToRad(1.5);
/** ... then smoothed (critically damped, seconds), so a fast pose change (ready to aim) turns the hand on the gun smoothly. */
const GRIP_ADJUST_TIME = 0.1;

/**
 * One hand-on-gun adjustment angle: held with play, then smoothed. The
 * targets may be recomputed several times in a frame (the gun pulled into
 * reach): each pass filters from the state committed at the frame's start
 * (beginStanceFrame), the last pass's result is committed next frame.
 */
type AdjustChannel = { held: number; value: number; rate: number; nextHeld: number; nextValue: number; nextRate: number };
function adjustChannel(): AdjustChannel {
  return { held: 0, value: 0, rate: 0, nextHeld: 0, nextValue: 0, nextRate: 0 };
}
const _adjust = {
  /** The strong hand's extra grip rise, the support hand's cant towards the forearm. */
  rise: adjustChannel(),
  cant: adjustChannel(),
  /** Wrist comfort ease per hand (solveComfortable). */
  devRight: adjustChannel(),
  flexRight: adjustChannel(),
  devLeft: adjustChannel(),
  flexLeft: adjustChannel(),
};
const _adjustChannels = Object.values(_adjust);
const _rate = new Float32Array(1);
let _stanceDt = 0;

function filterAdjust(channel: AdjustChannel, target: number, band: number) {
  const held = backlash(channel.held, target, band);
  _rate[0] = channel.rate;
  const value = smoothDamp(channel.value, held, _rate, 0, GRIP_ADJUST_TIME, _stanceDt);
  channel.nextHeld = held;
  channel.nextValue = value;
  channel.nextRate = _rate[0];
  return value;
}

function releaseAdjust(channel: AdjustChannel) {
  channel.nextHeld = 0;
  channel.nextValue = 0;
  channel.nextRate = 0;
}

/**
 * `now` 0-1: the gun and the chest have to be where the left hand reaches its hold. While the hand is off, the
 * gun stays as far back as it was with the hand still on (`pull`, metres), or it would jump ahead without the hand
 * and after a shoulder that is drawn far back for the blow. `swing`: the same for its turn, which goes (radians).
 */
const _leftHolds = { now: 1, goes: false, pull: 0, swing: 0 };

/**
 * Call once per frame before the hand targets: commits last frame's adjustments and sets this frame's step.
 * `leftHolds` is 0 while the left hand is off the gun for a punch: then nothing goes by its reach.
 */
export function beginStanceFrame(dt: number, leftHolds = 1) {
  _stanceDt = dt;
  _leftHolds.goes = leftHolds < _leftHolds.now || (_leftHolds.goes && leftHolds === _leftHolds.now);
  _leftHolds.now = leftHolds;
  for (const channel of _adjustChannels) {
    channel.held = channel.nextHeld;
    channel.value = channel.nextValue;
    channel.rate = channel.nextRate;
  }
}

/** Forgets the adjustments: the next hands to be placed are somebody else's (the menu's body). */
export function restStance(): void {
  for (const channel of _adjustChannels) {
    Object.assign(channel, adjustChannel());
  }
}

// ── Pistol: the support hand (make_anims.py lh_on_pistol) ──

/** Grip centre -> support palm contact: towards the gun's left, along the bore, down (metres). */
/** Pistols: the support palm cups the grip as on main (true) instead of supportGripPalm. */
const PISTOL_SUPPORT_CUP = true;
const PISTOL_SUPPORT_SIDE = 0.034;
const PISTOL_SUPPORT_FWD = 0.012;
const PISTOL_SUPPORT_DOWN = 0.03;
/** Support fingers point this far below the bore, thumbs forward along the frame ... */
const PISTOL_SUPPORT_CANT = THREE.MathUtils.degToRad(32);
/**
 * ... unless the wrist would bend more than this towards the little finger
 * (ulnar deviation) to get there from the forearm: then the fingers follow the
 * forearm up, staying inside a comfortable range.
 */
const SUPPORT_MAX_DEVIATION = THREE.MathUtils.degToRad(8);
/** Palm contact -> wrist, roughly (metres). */
const SUPPORT_WRIST_BEHIND_CONTACT = 0.075;
const _gripTurn = new THREE.Quaternion();
const _gunX = new THREE.Vector3();
const _gunY = new THREE.Vector3();
const _gunZ = new THREE.Vector3();
const _reach = new THREE.Vector3();

const _l = new THREE.Vector3();
/** Strong hand: the grip turns higher (up to GRIP_RISE_EXTRA more) to keep the wrist within this deviation. */
const GRIP_MAX_DEVIATION = THREE.MathUtils.degToRad(9);
const GRIP_RISE_EXTRA = THREE.MathUtils.degToRad(14);

/**
 * Rough direction of an arm's forearm reaching `point` (`behind` metres
 * short of it), before it is solved: the shoulder -> point line, raised by
 * the angle a bent arm's forearm makes with it (the elbows hang below).
 */
function estimateForearm(chain: ArmChain, point: THREE.Vector3, behind: number, out: THREE.Vector3) {
  _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
  _elbowPos.setFromMatrixPosition(chain.fore.matrixWorld);
  _v.setFromMatrixPosition(chain.hand.matrixWorld);
  const upper = _shoulder.distanceTo(_elbowPos);
  const fore = _elbowPos.distanceTo(_v);
  out.subVectors(point, _shoulder);
  const span = THREE.MathUtils.clamp(out.length() - behind, Math.abs(upper - fore) + 1e-3, upper + fore);
  const raise = Math.acos(THREE.MathUtils.clamp((fore * fore + span * span - upper * upper) / (2 * fore * span), -1, 1));
  _forearmAxis.crossVectors(out, _v.set(0, 1, 0));
  if (_forearmAxis.lengthSq() > 1e-10) out.applyAxisAngle(_forearmAxis.normalize(), raise * CARRY_FOREARM_SHARE);
  return out.normalize();
}
const _forearmAxis = new THREE.Vector3();
/** Share of the bent arm's forearm rise that lies in the vertical plane (the elbow also goes out). */
const CARRY_FOREARM_SHARE = 0.85;

/**
 * Support palm on the exposed left grip panel, heel against the strong hand's
 * heel, fingers canted down over the strong fingers under the trigger guard,
 * thumb forward under the slide. Sets _contact, _d and _n. The cant is eased
 * towards the forearm's line (estimated from the shoulder) so the wrist stays
 * within a comfortable deviation.
 */
function supportGripPalm(left: ArmChain, weaponGroup: THREE.Object3D, scale: number) {
  // Weapon group frame: barrel +X, top +Y, the gun's right +Z, origin on the grip centre.
  _gunX.set(1, 0, 0).applyQuaternion(weaponGroup.quaternion);
  _gunY.set(0, 1, 0).applyQuaternion(weaponGroup.quaternion);
  _gunZ.set(0, 0, 1).applyQuaternion(weaponGroup.quaternion);
  _contact.copy(weaponGroup.position)
    .addScaledVector(_gunZ, -PISTOL_SUPPORT_SIDE * scale)
    .addScaledVector(_gunX, PISTOL_SUPPORT_FWD * scale)
    .addScaledVector(_gunY, -PISTOL_SUPPORT_DOWN * scale);
  _n.copy(_gunZ).multiplyScalar(0.96).addScaledVector(_gunY, 0.12).addScaledVector(_gunX, -0.1).normalize();
  _d.copy(_gunX).multiplyScalar(Math.cos(PISTOL_SUPPORT_CANT))
    .addScaledVector(_gunY, -Math.sin(PISTOL_SUPPORT_CANT));
  _d.addScaledVector(_n, -_d.dot(_n)).normalize();
  // Forearm line, roughly, in the palm's plane.
  estimateForearm(left, _contact, SUPPORT_WRIST_BEHIND_CONTACT * scale, _reach);
  _reach.addScaledVector(_n, -_reach.dot(_n));
  if (_reach.lengthSq() < 1e-8) return;
  _reach.normalize();
  const bend = _d.angleTo(_reach);
  const cant = filterAdjust(_adjust.cant, Math.max(0, bend - SUPPORT_MAX_DEVIATION), GRIP_ADJUST_BAND);
  if (cant > 1e-5 && bend > 1e-6) {
    _across.crossVectors(_d, _reach).normalize();
    _d.applyAxisAngle(_across, Math.min(cant, bend));
  }
}

export type GunHandTargets = {
  rightWrist: THREE.Vector3;
  rightQuat: THREE.Quaternion;
  leftWrist: THREE.Vector3;
  leftQuat: THREE.Quaternion;
  hasLeft: boolean;
  /**
   * Pistol grip: after solving, a wrist bent past a comfortable range is
   * eased by turning the hand a little on the gun, about these points (the
   * grip centre, the support palm's contact).
   */
  rightPivot: THREE.Vector3;
  leftPivot: THREE.Vector3;
  rightComfort: boolean;
  leftComfort: boolean;
};

export function createGunHandTargets(): GunHandTargets {
  return {
    rightWrist: new THREE.Vector3(),
    rightQuat: new THREE.Quaternion(),
    leftWrist: new THREE.Vector3(),
    leftQuat: new THREE.Quaternion(),
    hasLeft: false,
    rightPivot: new THREE.Vector3(),
    leftPivot: new THREE.Vector3(),
    rightComfort: false,
    leftComfort: false,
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
/**
 * Left palm under a handguard (make_anims.py lh_on_rifle): facing up, turned
 * `roll` towards the gun's right (negative: its left, the fingers wrapping up
 * its right side), fingers across and `forward` towards the muzzle.
 */
type UnderPalm = { roll: number; forward: number };
/**
 * A shouldered gun's handguard: make_anims.py HANDGUARD_PALM_ROLL and
 * HANDGUARD_FINGERS_FWD, so the forearm rising from a low elbow meets a nearly
 * straight wrist.
 */
const SHOULDERED_PALM: UnderPalm = { roll: THREE.MathUtils.degToRad(-15), forward: THREE.MathUtils.degToRad(38) };
/** A magazine held from below, a pistol's fore grip. */
const UNDER_PALM: UnderPalm = { roll: Math.atan2(0.3, 0.95), forward: THREE.MathUtils.degToRad(42) };

/** Palm up under the handguard, fingers across and forward. */
function handguardPalm(out: { d: THREE.Vector3; n: THREE.Vector3 }, palm: UnderPalm = UNDER_PALM) {
  const sin = Math.sin(palm.roll);
  const cos = Math.cos(palm.roll);
  out.n.copy(_right).multiplyScalar(sin).addScaledVector(_up, cos).normalize();
  _across.copy(_right).multiplyScalar(cos).addScaledVector(_up, -sin).normalize();
  out.d.copy(_across).multiplyScalar(Math.cos(palm.forward)).addScaledVector(_barrel, Math.sin(palm.forward)).normalize();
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

// ── Reload, inspect and bolt stroke: the hands away from their holds ──

type HandPose = { wrist: THREE.Vector3; quat: THREE.Quaternion };
function handPose(): HandPose {
  return { wrist: new THREE.Vector3(), quat: new THREE.Quaternion() };
}
/** Each hand's own hold on the gun as it is now. */
const _hold = { Left: handPose(), Right: handPose() };
const _fromPose = handPose();
const _toPose = handPose();
const _byPose = handPose();
const _contactAt = new THREE.Vector3();
const _bodyPos = new THREE.Vector3();
const _bodyQuat = new THREE.Quaternion();
const _bodyX = new THREE.Vector3();
const _bodyY = new THREE.Vector3();
const _bodyZ = new THREE.Vector3();
const _rootInverse = new THREE.Matrix4();
const _arc = new THREE.Vector3();

/** Palm frame (d fingers, n towards what it holds) for a style, from the gun axes or the chest's. */
function palmFrame(style: PalmStyle) {
  if (typeof style === "object") {
    _d.fromArray(style.fingers).applyQuaternion(_rootQuat).normalize();
    _n.fromArray(style.palm).applyQuaternion(_rootQuat).normalize();
    return;
  }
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
    // At a pouch the palm faces down over it, holding the magazine (shell,
    // box) by its floor plate as at the well, the magazine hanging into the
    // pouch; the fingers point in across the body and forward.
    case "chest":
      _n.copy(_bodyY).multiplyScalar(-0.9).addScaledVector(_bodyZ, -0.3).normalize();
      _d.copy(_bodyX).multiplyScalar(-0.7).addScaledVector(_bodyZ, 0.7).normalize();
      return;
    case "belt":
      _n.copy(_bodyY).multiplyScalar(-0.9).addScaledVector(_bodyX, -0.3).normalize();
      _d.copy(_bodyZ).multiplyScalar(0.8).addScaledVector(_bodyX, -0.5).normalize();
      return;
    case "hip":
      _n.copy(_bodyY).multiplyScalar(-0.9).addScaledVector(_bodyX, -0.35).normalize();
      _d.copy(_bodyZ).multiplyScalar(0.9).addScaledVector(_bodyX, -0.3).normalize();
      return;
  }
}

const _stationMatrix = new THREE.Matrix4();
const _stationTurn = new THREE.Quaternion();
const _thingTurn = new THREE.Euler();

/** Where a loose thing is on its track, in the world, whatever hand or pouch it is in now. */
function trackMatrix(node: THREE.Object3D, gun: LoadedGun, state: ThingState, out: THREE.Matrix4): THREE.Matrix4 {
  const { things } = gun.parts;
  let rest = things[0];
  for (let i = 0; i < things.length; i += 1) if (things[i].node === node) rest = things[i];
  _v.copy(rest.position);
  _v.x += state.x;
  _v.y += state.y;
  _v.z += state.z;
  _turnQ.setFromEuler(_thingTurn.set(state.turnX, state.turnY, state.turnZ)).multiply(rest.quaternion);
  return out.compose(_v, _turnQ, ONE).premultiply(node.parent!.matrixWorld);
}
const ONE = new THREE.Vector3(1, 1, 1);

/** The hand's directions at a station; its contact point is `contact`, in the world. */
function handAtStation(chain: ArmChain, point: Station, contact: THREE.Vector3, turn: THREE.Quaternion | null, scale: number, out: HandPose): boolean {
  palmFrame(point.palm);
  if (turn && point.restTurnInverse) {
    // It turns with its node: from the gun's axes at rest to where the node is now.
    _stationTurn.copy(turn).multiply(point.restTurnInverse).multiply(_turnQ.copy(_rootQuat).invert());
    _d.applyQuaternion(_stationTurn);
    _n.applyQuaternion(_stationTurn);
  }
  if (!palmQuaternion(chain, _d, _n, out.quat)) return false;
  wristFromContact(contact, _d, _n, scale, out.wrist);
  return true;
}

/**
 * Wrist and rotation of a hand at a station. The gun axes (_barrel, _up,
 * _right, _rootPos/_rootQuat) and _hold must be current. False if the station
 * is missing on this gun (the caller keeps the hold).
 */
function resolveStation(
  skeleton: StanceSkeleton,
  chain: ArmChain,
  gun: LoadedGun,
  name: HandStation,
  reload: ReloadFrame,
  scale: number,
  out: HandPose,
): boolean {
  if (name === GRIP) {
    out.wrist.copy(_hold[chain.side].wrist);
    out.quat.copy(_hold[chain.side].quat);
    return true;
  }
  if (isPouch(name)) {
    if (!getChestFrame(skeleton, _bodyPos, _bodyQuat)) return false;
    _bodyX.set(1, 0, 0).applyQuaternion(_bodyQuat);
    _bodyY.set(0, 1, 0).applyQuaternion(_bodyQuat);
    _bodyZ.set(0, 0, 1).applyQuaternion(_bodyQuat);
    const pouch = POUCHES[name];
    _contactAt.copy(pouch.offset).multiplyScalar(scale).applyQuaternion(_bodyQuat).add(_bodyPos);
    palmFrame(pouch.palm);
    if (!palmQuaternion(chain, _d, _n, out.quat)) return false;
    wristFromContact(_contactAt, _d, _n, scale, out.wrist);
    return true;
  }
  const point = gun.parts.reload.stations[name];
  if (!point) return false;
  _contactAt.copy(point.local);
  // On a loose thing: at its place on the gun, also while a hand has it.
  const state = point.node && thingOf(reload, point.node.name);
  const matrix = state ? trackMatrix(point.node!, gun, state, _stationMatrix) : (point.node ?? gun.rig.root).matrixWorld;
  _contactAt.applyMatrix4(matrix);
  if (point.withOptic && gun.sight !== "irons") _contactAt.addScaledVector(_arc.copy(point.withOptic).applyQuaternion(_rootQuat), scale);
  if (point.aimed && reload.aimed > 0) {
    _contactAt.addScaledVector(_arc.copy(point.aimed).applyQuaternion(_rootQuat), reload.aimed * scale);
  }
  if (point.restTurnInverse) _nodeTurn.setFromRotationMatrix(_turnMatrix.extractRotation(matrix));
  return handAtStation(chain, point, _contactAt, point.restTurnInverse ? _nodeTurn : null, scale, out);
}
const _nodeTurn = new THREE.Quaternion();
const _turnMatrix = new THREE.Matrix4();

const _turnTo = new THREE.Quaternion();
const _turnFrom = new THREE.Quaternion();

/** One hand between two stations, swung out on the way between the gun and the body. */
function moveHand(
  skeleton: StanceSkeleton,
  chain: ArmChain,
  gun: LoadedGun,
  hand: HandState,
  reload: ReloadFrame,
  scale: number,
  wrist: THREE.Vector3,
  quat: THREE.Quaternion,
) {
  // A missing station (or a rig without a chest bone) keeps the hold.
  if (!resolveStation(skeleton, chain, gun, hand.from, reload, scale, _fromPose)) {
    resolveStation(skeleton, chain, gun, GRIP, reload, scale, _fromPose);
  }
  const b = hand.blend;
  if (b <= 0 || hand.to === hand.from) {
    _toPose.wrist.copy(_fromPose.wrist);
    _toPose.quat.copy(_fromPose.quat);
  } else if (!resolveStation(skeleton, chain, gun, hand.to, reload, scale, _toPose)) {
    resolveStation(skeleton, chain, gun, GRIP, reload, scale, _toPose);
  }
  wrist.lerpVectors(_fromPose.wrist, _toPose.wrist, b);
  if (hand.turnBy && b > 0 && b < 1 && resolveStation(skeleton, chain, gun, hand.turnBy, reload, scale, _byPose)) {
    // One even turn with that palm in its middle: a curve through three turns, with no stop at the second.
    _turnTo.slerpQuaternions(_fromPose.quat, _byPose.quat, b);
    _turnFrom.slerpQuaternions(_byPose.quat, _toPose.quat, b);
    quat.slerpQuaternions(_turnTo, _turnFrom, b);
  } else quat.slerpQuaternions(_fromPose.quat, _toPose.quat, b);
  if (b > 0 && b < 1) {
    const middle = Math.sin(Math.PI * b);
    if (hand.bend) {
      wrist.add(_arc.fromArray(hand.bend).applyQuaternion(_rootQuat).multiplyScalar(middle));
    } else if (isPouch(hand.from) !== isPouch(hand.to)) {
      // Between the gun and a pouch: out to the hand's own side and down a little, so it clears the gun.
      _arc.copy(_right).multiplyScalar(-0.8 * chain.sign).addScaledVector(_up, -0.3).multiplyScalar(RELOAD_HAND_ARC * scale * middle);
      wrist.add(_arc);
    }
  }
  if (reload.release > 0) {
    // Cut short: back onto the hold from wherever it was.
    wrist.lerp(_hold[chain.side].wrist, reload.release);
    quat.slerp(_hold[chain.side].quat, reload.release);
  }
}

/** Both hands where the plan has them, and what they carry or have thrown. */
function applyReloadHands(skeleton: StanceSkeleton, gun: LoadedGun, reload: ReloadFrame, scale: number, out: GunHandTargets) {
  const { left, right } = skeleton;
  _hold.Right.wrist.copy(out.rightWrist);
  _hold.Right.quat.copy(out.rightQuat);
  _hold.Left.wrist.copy(out.leftWrist);
  _hold.Left.quat.copy(out.leftQuat);
  if (right && isHandAway(reload.right)) {
    moveHand(skeleton, right, gun, reload.right, reload, scale, out.rightWrist, out.rightQuat);
  }
  if (left && out.hasLeft) moveHand(skeleton, left, gun, reload.left, reload, scale, out.leftWrist, out.leftQuat);

  for (const thing of gun.parts.things) {
    const { node } = thing;
    const state = thingOf(reload, node.name);
    if (!state || !node.parent) continue;
    let flight = _flights.get(node);
    if (!flight) _flights.set(node, flight = { from: new THREE.Vector3(), turn: new THREE.Quaternion(), by: new THREE.Vector3(), spin: new THREE.Vector3(), key: null });
    if (state.mode === "thrown") {
      fly(node, state, flight);
      continue;
    }
    trackMatrix(node, gun, state, _heldMatrix);
    if (state.mode === "hand") {
      const chain = state.key.hand === "right" ? right : left;
      const onLeft = chain === left;
      if (!chain || !resolveStation(skeleton, chain, gun, state.key.station, reload, scale, _magPose)) continue;
      // Carried as the hand holds it at its station: the thing there, relative to the hand there ...
      _heldMatrix.decompose(_heldPos, _heldQuat, _tmpScale);
      _heldPos.add(_arc.fromArray(state.key.aside).applyQuaternion(_rootQuat));
      _turnQ.copy(_magPose.quat).invert();
      _heldOffset.subVectors(_heldPos, _magPose.wrist).applyQuaternion(_turnQ);
      _heldTurn.copy(_turnQ).multiply(_heldQuat);
      // ... then on the hand as it is now.
      placeHeldPart(node, onLeft ? out.leftWrist : out.rightWrist, onLeft ? out.leftQuat : out.rightQuat, _heldOffset, _heldTurn);
      _heldMatrix.copy(node.matrixWorld);
    }
    // From here it flies, if the next key throws it.
    flight.key = null;
    _heldMatrix.decompose(flight.from, flight.turn, _tmpScale);
  }
}

/** A thing let go: where it was, how fast it went, and the key that threw it. */
type Flight = { from: THREE.Vector3; turn: THREE.Quaternion; by: THREE.Vector3; spin: THREE.Vector3; key: ThingState["key"] | null };
const _flights = new WeakMap<THREE.Object3D, Flight>();
/** How fast the player moves, metres a second: what he throws has that too. */
export const throwerVelocity = new THREE.Vector3();
const GRAVITY = 9.81;

function fly(node: THREE.Object3D, state: ThingState, flight: Flight) {
  const { key } = state;
  if (flight.key !== key) {
    flight.key = key;
    flight.by.fromArray(key.throwBy).applyQuaternion(_rootQuat).add(throwerVelocity);
    flight.spin.fromArray(key.spin).multiplyScalar(THREE.MathUtils.DEG2RAD).applyQuaternion(_rootQuat);
  }
  const seconds = state.sinceMs / 1000;
  _heldPos.copy(flight.from).addScaledVector(flight.by, seconds);
  _heldPos.y -= (GRAVITY / 2) * seconds * seconds;
  const angle = flight.spin.length() * seconds;
  _heldQuat.copy(flight.turn);
  if (angle > 0) _heldQuat.premultiply(_turnQ.setFromAxisAngle(_arc.copy(flight.spin).normalize(), angle));
  placeInWorld(node, _heldPos, _heldQuat);
}

const _magPose = handPose();
const _heldMatrix = new THREE.Matrix4();
const _heldPos = new THREE.Vector3();
const _heldOffset = new THREE.Vector3();
const _heldTurn = new THREE.Quaternion();
const _heldQuat = new THREE.Quaternion();
const _turnQ = new THREE.Quaternion();
const _heldScale = new THREE.Vector3();

/**
 * Puts a carried part on a hand: `offset` (the wrist's frame, world units)
 * and `turn` from the wrist at `wrist` turned by `quat` (world). Keeps the
 * part's scale.
 */
function placeHeldPart(
  node: THREE.Object3D,
  wrist: THREE.Vector3,
  quat: THREE.Quaternion,
  offset: THREE.Vector3,
  turn: THREE.Quaternion,
) {
  _heldPos.copy(offset).applyQuaternion(quat).add(wrist);
  _heldQuat.copy(quat).multiply(turn);
  placeInWorld(node, _heldPos, _heldQuat);
}

function placeInWorld(node: THREE.Object3D, position: THREE.Vector3, turn: THREE.Quaternion) {
  const { parent } = node;
  if (!parent) return;
  _heldScale.set(1, 1, 1).multiply(node.scale).multiply(_tmpScale.setFromMatrixScale(parent.matrixWorld));
  _heldMatrix.compose(position, turn, _heldScale).premultiply(_rootInverse.copy(parent.matrixWorld).invert());
  _heldMatrix.decompose(node.position, node.quaternion, _heldScale);
  node.updateMatrixWorld(true);
}

/** The wrist of a made pose (weapons/grips), riding `along` with a part of the gun that has moved. */
function placeGrip(grip: HandGrip, along: THREE.Vector3 | null, wrist: THREE.Vector3, quat: THREE.Quaternion) {
  // In the metres of the gun, which has one size: the pose is made with the hand at its size in the game.
  wrist.copy(grip.wrist);
  if (along) wrist.add(along);
  wrist.applyQuaternion(_rootQuat).add(_rootPos);
  quat.copy(_rootQuat).multiply(grip.turn);
}

/** Palm contact -> wrist, undone: what a reload moves the left hand from. */
function contactFromWrist(left: ArmChain, wrist: THREE.Vector3, quat: THREE.Quaternion, scale: number, out: THREE.Vector3) {
  _d.copy(left.palmD).applyQuaternion(quat);
  _n.copy(left.palmN).applyQuaternion(quat);
  return out.copy(wrist)
    .addScaledVector(_d, PALM_CONTACT_ALONG_FINGERS * scale)
    .addScaledVector(_n, PALM_CONTACT_OFF_PALM * scale);
}
const _along = new THREE.Vector3();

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
  const made = skeleton.grips?.guns[gun.id];
  if (made) return computeMadeTargets(made, skeleton, gun, weaponGroup, scale, reload, out);
  // Right: the inverse of placeWeaponInHand.
  const grasp = stanceHandAttach(handAttach, gun.stance);
  _attachInverse.copy(grasp.quaternion).invert();
  out.rightQuat.copy(weaponGroup.quaternion).multiply(_attachInverse);
  out.rightWrist.copy(grasp.position).multiplyScalar(scale)
    .applyQuaternion(out.rightQuat).negate().add(weaponGroup.position);
  const profile = STANCE_PROFILES[gun.stance];
  if (profile.gripRise !== 0 && skeleton.right) {
    // A higher grip: the hand turns in its palm plane about the grip centre,
    // metacarpals up towards the bore.
    _d.copy(skeleton.right.palmD).applyQuaternion(out.rightQuat);
    _up.set(0, 1, 0).applyQuaternion(weaponGroup.quaternion);
    _across.crossVectors(_d, _up).normalize();
    _gripTurn.setFromAxisAngle(_across, profile.gripRise);
    out.rightQuat.premultiply(_gripTurn);
    out.rightWrist.sub(weaponGroup.position).applyQuaternion(_gripTurn).add(weaponGroup.position);
    // Arms rising steeply to the gun: a little higher still, so the wrist
    // does not have to bend down past a comfortable deviation.
    estimateForearm(skeleton.right, out.rightWrist, 0, _reach);
    _d.copy(skeleton.right.palmD).applyQuaternion(out.rightQuat);
    _n.copy(skeleton.right.palmN).applyQuaternion(out.rightQuat);
    _l.copy(skeleton.right.palmL).applyQuaternion(out.rightQuat);
    const rise = Math.atan2(_reach.dot(_l), _reach.dot(_d)) - GRIP_MAX_DEVIATION;
    const extra = filterAdjust(_adjust.rise, THREE.MathUtils.clamp(rise, 0, GRIP_RISE_EXTRA), GRIP_ADJUST_BAND);
    if (extra > 1e-5) {
      _across.crossVectors(_d, _l).normalize();
      _gripTurn.setFromAxisAngle(_across, extra);
      out.rightQuat.premultiply(_gripTurn);
      out.rightWrist.sub(weaponGroup.position).applyQuaternion(_gripTurn).add(weaponGroup.position);
    }
  }

  out.rightPivot.copy(weaponGroup.position);
  // The strong hand stays exactly in the clip's grip: turning it on the grip
  // to ease the wrist left the gun outside the palm (the clips' fingers are
  // posed round the grip as the clips hold it). The elbow pole still lines
  // the forearm up with the hand (comfortPole).
  out.rightComfort = false;
  out.leftComfort = false;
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
    handguardPalm(_palm, gun.stance === "pistol" ? UNDER_PALM : SHOULDERED_PALM);
    // A pistol's fore grip (the Hornet's) comes close to the face in ADS, and
    // a long gun's handguard sits at a different reach on each gun: let the
    // hand turn on it to keep the wrist comfortable.
    out.leftPivot.copy(_contact);
    out.leftComfort = true;
  } else if (gun.stance === "pistol" && !PISTOL_SUPPORT_CUP) {
    supportGripPalm(left, weaponGroup, scale);
    out.leftPivot.copy(_contact);
    out.leftComfort = true;
  } else {
    _contact.add(GRIP_CUP_OFFSET).applyMatrix4(gun.rig.root.matrixWorld);
    // Palm against the left of the grip, fingers wrapped round its front and down.
    _n.copy(_right).multiplyScalar(0.9).addScaledVector(_up, 0.3).normalize();
    _d.copy(_barrel).multiplyScalar(0.55).addScaledVector(_up, -0.8).normalize();
  }
  if (!palmQuaternion(left, _d, _n, out.leftQuat)) return out;
  wristFromContact(_contact, _d, _n, scale, out.leftWrist);
  out.hasLeft = true;

  if (reload?.active && reload.weaponId === gun.id) {
    applyReloadHands(skeleton, gun, reload, scale, out);
    out.leftComfort = false;
  }
  return out;
}

/** Both wrists where the made pose of this gun has them, or the left one on its way through a reload. */
function computeMadeTargets(
  made: GunGrip,
  skeleton: StanceSkeleton,
  gun: LoadedGun,
  weaponGroup: THREE.Object3D,
  scale: number,
  reload: ReloadFrame | null,
  out: GunHandTargets,
): GunHandTargets {
  gun.rig.root.matrixWorld.decompose(_rootPos, _rootQuat, _tmpScale);
  _barrel.set(0, 0, 1).applyQuaternion(_rootQuat);
  _up.set(0, 1, 0).applyQuaternion(_rootQuat);
  _right.crossVectors(_barrel, _up);
  out.rightComfort = false;
  out.leftComfort = false;
  out.rightPivot.copy(weaponGroup.position);
  placeGrip(made.right, null, out.rightWrist, out.rightQuat);
  const { left } = skeleton;
  out.hasLeft = left !== null;
  if (!left) return out;
  const { pump } = gun.parts;
  placeGrip(
    made.left,
    pump ? _along.subVectors(pump.node.position, pump.position) : null,
    out.leftWrist, out.leftQuat,
  );
  contactFromWrist(left, out.leftWrist, out.leftQuat, scale, _contact);
  out.leftPivot.copy(_contact);
  if (reload?.active && reload.weaponId === gun.id) applyReloadHands(skeleton, gun, reload, scale, out);
  return out;
}

// ── Reload: the gun's pose offset ──

const _reloadQuat = new THREE.Quaternion();
const _reloadOffset = new THREE.Vector3();
const GROUP_X = new THREE.Vector3(1, 0, 0);
const GROUP_Y = new THREE.Vector3(0, 1, 0);
const GROUP_Z = new THREE.Vector3(0, 0, 1);
/** A reload seen from outside: a long gun this much further to the right and forward (metres). */
const HELD_OUT_RIGHT = 0.01;
const HELD_OUT_FORWARD = 0.09;
/**
 * Turns and moves the weapon group (grip at its origin; barrel +X, top +Y,
 * the gun's right +Z) from its stance pose into the reload pose. `basis` is
 * the camera's rotation in first person (forward -Z, right +X), else the
 * chest's character frame (+X the body's left, +Z forward). Run before the
 * arms are solved, so both hands follow. `share`: how much of it, for a gun in
 * a kept pose (PlayerMotion.keptShare), whose hand is already in the reload pose.
 * `heldOut`: a long gun seen from outside is held a little away from the body, or
 * the ribs leave no room for the elbows (rib-room.ts).
 */
export function applyReloadGunPose(
  weaponGroup: THREE.Object3D,
  reload: ReloadFrame,
  basis: THREE.Quaternion,
  firstPerson: boolean,
  scale: number,
  share = 1,
  heldOut = false,
) {
  if (!reload.active) return;
  const { yaw, pitch, roll, right, up, back } = firstPerson ? reload.view : reload.body;
  weaponGroup.quaternion
    .multiply(_reloadQuat.setFromAxisAngle(GROUP_Y, yaw * share))
    .multiply(_reloadQuat.setFromAxisAngle(GROUP_Z, pitch * share))
    .multiply(_reloadQuat.setFromAxisAngle(GROUP_X, roll * share));
  // The camera looks along its -Z with +X to the right, the chest along +Z with +X to the left.
  if (firstPerson) _reloadOffset.set(right, up, back);
  else {
    const out = heldOut ? reload.weight : 0;
    _reloadOffset.set(-right - HELD_OUT_RIGHT * out, up, HELD_OUT_FORWARD * out - back).multiplyScalar(scale);
  }
  weaponGroup.position.add(_reloadOffset.multiplyScalar(share).applyQuaternion(basis));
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

function overreach(chain: ArmChain, wrist: THREE.Vector3, forward: THREE.Vector3, share: number) {
  const reach = armLength(chain) * share;
  _toWrist.subVectors(wrist, _shoulder);
  const distance = _toWrist.length();
  if (distance <= reach) return 0;
  // Moving the gun back along the view shortens this arm by about the forward share.
  const ahead = _toWrist.dot(forward);
  const forwardShare = Math.max(0.35, ahead / Math.max(distance, 1e-6));
  // Never past the point nearest to the shoulder: with the barrel steeply up the gun would run off downwards.
  return Math.min((distance - reach) / forwardShare, Math.max(0, ahead));
}

const _restWrist = new THREE.Vector3();
const _slidWrist = new THREE.Vector3();
/**
 * How much further back (metres) the running reload holds the gun than the
 * front grip needs it. Cut short, it lets go of this and asks for no more: on
 * its way down the magazine would soon be out of reach and jerk the gun back.
 */
let _reloadSlide = 0;
/**
 * On its way into a reload pose the gun comes out of the carry's pull, and
 * where that ends the pull would stop from one frame to the next: it follows
 * over this (seconds), less the nearer the gun is to its carry. Only on the way
 * in: on the way back it would come late and catch up all at once.
 */
const RELOAD_PULL_SECONDS = 0.05;
/** Once the gun is in its pose the pull stops following late, over this (seconds). */
const RELOAD_PULL_FADE = 0.08;
const _reloadPull = { on: false, arrived: false, seconds: 0, value: 0, rate: new Float32Array(1) };

/** The left wrist at one of the reload's stations on the gun, the parts at rest (the magazine: all the way out). */
function stationWristAtRest(gun: LoadedGun, name: HandStation, scale: number, out: THREE.Vector3): boolean {
  const { stations, magDropM } = gun.parts.reload;
  const point = stations[name];
  if (!point) return false;
  _contactAt.copy(point.rest);
  if (point.withOptic && gun.sight !== "irons") _contactAt.add(point.withOptic);
  if (name === "mag" || name === "spare") _contactAt.y -= magDropM;
  palmFrame(point.palm);
  wristFromContact(_contactAt.applyMatrix4(gun.rig.root.matrixWorld), _d, _n, scale, out);
  return true;
}

/** How far the gun has to slide back for the strong hand and, if given, a left wrist (metres, at most `maxPull`). */
function reachPull(
  skeleton: StanceSkeleton,
  rightWrist: THREE.Vector3,
  leftWrist: THREE.Vector3 | null,
  forward: THREE.Vector3,
  amount: number,
  maxPull: number,
  reachShare: number,
) {
  let pulled = 0;
  for (let pass = 0; pass < 2; pass += 1) {
    let pull = 0;
    if (skeleton.right) {
      _slidWrist.copy(rightWrist).addScaledVector(forward, -pulled);
      pull = Math.max(pull, overreach(skeleton.right, _slidWrist, forward, reachShare));
    }
    if (skeleton.left && leftWrist) {
      _slidWrist.copy(leftWrist).addScaledVector(forward, -pulled);
      let forLeft = overreach(skeleton.left, _slidWrist, forward, reachShare);
      if (_leftHolds.now < 1) {
        const kept = _leftHolds.pull - pulled;
        forLeft = THREE.MathUtils.lerp(kept, _leftHolds.goes ? Math.min(kept, forLeft) : forLeft, _leftHolds.now);
      }
      pull = Math.max(pull, forLeft);
    }
    pulled += Math.min(pull * amount, maxPull - pulled);
  }
  if (_leftHolds.now === 1) _leftHolds.pull = pulled;
  return pulled;
}

/**
 * If either wrist would have to stretch past a natural reach, slide the gun
 * back against `forward` (the view in first person, scaled by `amount` so the
 * ADS pose stays exact; the barrel in third person). The targets are
 * recomputed for the moved gun. `maxPull` caps the slide (metres).
 *
 * In a reload the gun must not follow the left hand to the magazine and back.
 * It goes with the reload pose from where the front grip needs it to the one
 * place from which the hand reaches everything it does on the gun, stays
 * there, and goes back with the pose.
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
  /** Wrist distance from the shoulder (share of the arm) past which the gun is pulled in. */
  reachShare = MAX_CARRY_REACH,
  /** How much of a reload's own slide there is room for. */
  reloadRoom = 1,
) {
  const reloading = reload !== null && reload.weaponId === gun.id && targets.hasLeft;
  // In a reload the hands may be anywhere; the last computeGunHandTargets left their own holds in _hold.
  const right = reloading ? _hold.Right.wrist : targets.rightWrist;
  const carryWrist = reloading ? _hold.Left.wrist : targets.hasLeft ? targets.leftWrist : null;
  let pull = reachPull(skeleton, right, carryWrist, forward, amount, maxPull, reachShare);
  if (reloading) {
    if (reload.release === 0) {
      let hold = 0;
      for (const station of reload.reach) {
        if (station === GRIP) hold = Math.max(hold, pull);
        if (!stationWristAtRest(gun, station, scale, _restWrist)) continue;
        hold = Math.max(hold, reachPull(skeleton, right, _restWrist, forward, amount, maxPull, reachShare));
      }
      _reloadSlide = hold - pull;
    }
    pull += _reloadSlide * reload.weight * reloadRoom;
    if (!_reloadPull.on || reload.weight < 0.01) _reloadPull.arrived = false;
    else if (reload.weight === 1) _reloadPull.arrived = true;
    _reloadPull.seconds = _reloadPull.arrived
      ? _reloadPull.seconds * Math.exp(-_stanceDt / RELOAD_PULL_FADE)
      : RELOAD_PULL_SECONDS * reload.weight;
    if (_reloadPull.on) {
      pull = smoothDamp(_reloadPull.value, pull, _reloadPull.rate, 0, _reloadPull.seconds, _stanceDt);
    } else {
      _reloadPull.rate[0] = 0;
    }
    _reloadPull.value = pull;
  }
  _reloadPull.on = reloading;
  // Any pull is applied (a minimum step would make the gun jump when it starts).
  if (pull < 1e-5) return;
  ikCorrections.reachPull += pull * 1000;
  weaponGroup.position.addScaledVector(forward, -pull);
  weaponGroup.updateMatrixWorld(true);
  computeGunHandTargets(skeleton, gun, weaponGroup, handAttach, scale, reload, targets);
}

// ── Third person: swing the gun about the grip into the support hand's reach ──

/** Over the share the pull stops at, or a gun it has just brought within reach would still be turned off the aim. */
const SWING_REACH = 0.985;
const _swingAxis = new THREE.Vector3();
const _toLeft = new THREE.Vector3();
const _toShoulder = new THREE.Vector3();
const _swing = new THREE.Quaternion();

/**
 * Third person, last resort for the support hand: while the clips cross-fade
 * (just after a weapon switch) the clip's right hand can hold a long gun
 * where its fore grip is out of the left arm's reach even after sliding it
 * back. Swing the gun about the grip, muzzle towards the left shoulder, until
 * the left hand reaches (at most `maxAngle`). A no-op in the settled clips.
 */
export function swingGunToReach(
  skeleton: StanceSkeleton,
  gun: LoadedGun,
  weaponGroup: THREE.Object3D,
  handAttach: WeaponHandAttach,
  scale: number,
  reload: ReloadFrame | null,
  targets: GunHandTargets,
  maxAngle: number,
) {
  const left = skeleton.left;
  if (!left || !targets.hasLeft || (reload?.active ?? false)) return;
  if (_leftHolds.now === 1) _leftHolds.swing = 0;
  else maxAngle = Math.min(maxAngle, _leftHolds.goes ? _leftHolds.swing : maxAngle) * _leftHolds.now;
  let swung = 0;
  for (let pass = 0; pass < 8 && swung < maxAngle; pass += 1) {
    const reach = armLength(left);
    const distance = _shoulder.distanceTo(targets.leftWrist);
    const excess = distance - reach * SWING_REACH - 0.002;
    if (excess <= 0) return;
    _toLeft.subVectors(targets.leftWrist, weaponGroup.position);
    _toShoulder.subVectors(_shoulder, weaponGroup.position);
    const lever = _toLeft.length();
    _swingAxis.crossVectors(_toLeft, _toShoulder);
    if (lever < 1e-3 || _swingAxis.lengthSq() < 1e-10) return;
    const angle = Math.min(maxAngle - swung, Math.min(_toLeft.angleTo(_toShoulder), excess / lever * 1.6));
    if (angle < 1e-4) return;
    _swing.setFromAxisAngle(_swingAxis.normalize(), angle);
    weaponGroup.quaternion.premultiply(_swing);
    weaponGroup.updateMatrixWorld(true);
    computeGunHandTargets(skeleton, gun, weaponGroup, handAttach, scale, reload, targets);
    swung += angle;
    if (_leftHolds.now === 1) _leftHolds.swing = swung;
    ikCorrections.swing += THREE.MathUtils.radToDeg(angle);
  }
}

// ── First person: turn the chest so the support hand can reach ──

/** Wrist distance (share of the arm) past which the chest turns. */
const CHEST_TURN_REACH = 0.93;
/** The chest turns at most this far (radians) about the vertical. */
const CHEST_TURN_MAX = THREE.MathUtils.degToRad(45);
const _turnQuat = new THREE.Quaternion();
const _turnAxis = new THREE.Vector3(0, 1, 0);
const _chestWorldQuat = new THREE.Quaternion();
const _chestParentQuat = new THREE.Quaternion();

function reachExcess(chain: ArmChain, wrist: THREE.Vector3) {
  const length = armLength(chain);
  return _shoulder.distanceTo(wrist) - length * CHEST_TURN_REACH;
}

/**
 * First person, ADS: the gun is fixed on the eye, so if a strafe clip or a
 * peek leaves the support hand's grip out of reach, the hidden chest (Spine2)
 * turns about the vertical, bringing that shoulder forward. Run before the
 * arms are solved.
 */
export function turnChestForReach(skeleton: StanceSkeleton, targets: GunHandTargets) {
  const { chest, left, right } = skeleton;
  if (!chest || !left || !right) return;
  let turned = 0;
  if (targets.hasLeft && reachExcess(left, targets.leftWrist) > 0) {
    for (let pass = 0; pass < 6; pass += 1) {
      const excess = reachExcess(left, targets.leftWrist);
      if (excess <= 0) break;
      // A step in proportion to the gap (no minimum step: the turn grows from nothing).
      const step = Math.min(CHEST_TURN_MAX - Math.abs(turned), excess * 2);
      if (step <= 1e-4) break;
      // Try a step both ways; keep the one that leaves the worse of the two arms
      // best off, last frame's way unless the other is clearly better.
      let best = 0;
      let bestExcess = Math.max(excess, reachExcess(right, targets.rightWrist));
      for (const sign of _chestSigns) {
        rotateChest(chest, sign * step);
        const worst = Math.max(reachExcess(left, targets.leftWrist), reachExcess(right, targets.rightWrist)) -
          (sign === _chestTurn.sign ? CHEST_SIGN_HYSTERESIS : 0);
        if (worst < bestExcess - 1e-4) {
          best = sign;
          bestExcess = worst;
        }
        rotateChest(chest, -sign * step);
      }
      if (best === 0) break;
      rotateChest(chest, best * step);
      turned += best * step;
    }
    rotateChest(chest, -turned);
    turned *= _leftHolds.now;
  }
  if (turned !== 0) _chestTurn.sign = Math.sign(turned);
  // Smoothed over time (the search above runs from the clip's chest every frame).
  _chestTurn.value = smoothDamp(_chestTurn.value, turned, _chestTurn.rate, 0, CHEST_TURN_TIME, _stanceDt);
  if (Math.abs(_chestTurn.value) > 1e-5) rotateChest(chest, _chestTurn.value);
  ikCorrections.chestTurn = THREE.MathUtils.radToDeg(_chestTurn.value);
}

const _chestSigns = [1, -1];
/** Chest turn: last direction, smoothed angle and its rate. */
const _chestTurn = { sign: 0, value: 0, rate: new Float32Array(1) };
const CHEST_TURN_TIME = 0.08;
/** Metres of reach the last frame's turn direction is favoured by. */
const CHEST_SIGN_HYSTERESIS = 0.003;

/** Nobody turns the chest after the arms from outside: back in first person it starts from nothing. */
export function restChestTurn(): void {
  _chestTurn.value = 0;
  _chestTurn.rate[0] = 0;
}

function rotateChest(chest: THREE.Bone, angle: number) {
  chest.matrixWorld.decompose(_v, _chestWorldQuat, _tmpScale);
  if (chest.parent) chest.parent.matrixWorld.decompose(_v, _chestParentQuat, _tmpScale);
  else _chestParentQuat.identity();
  _turnQuat.setFromAxisAngle(_turnAxis, angle);
  chest.quaternion.copy(_chestParentQuat).invert().multiply(_turnQuat).multiply(_chestWorldQuat);
  chest.updateMatrixWorld(true);
}

// ── IK on both arms ──

const _pole = new THREE.Vector3();
const _comfort = new THREE.Vector3();
const _chestUp = new THREE.Vector3();
const _chestSide = new THREE.Vector3();
/** How strongly the elbow turns to line the forearm up with the hand (see comfortPole). */
const WRIST_COMFORT_POLE = 1.6;
/** The elbow always points at least this much down (cosine share of the chest's down). */
const ELBOW_MIN_DOWN = 0.3;
/** Third person, a gun in the shoulder: the elbows stay outside the ribs (cosine share of the chest's side). */
export const SHOULDERED_ELBOW_OUT = 0.33;
/** ... and further with a gun on its way round the shoulder, or the elbow comes through the back. */
const DRAWING_ELBOW_OUT = 0.55;

/**
 * Elbow pole for a straight wrist: the elbow sits on a circle round the
 * shoulder-wrist line, and the wrist bends least where the forearm lies along
 * the hand's metacarpal line, i.e. with the elbow behind the wrist along the
 * fingers' direction (-d). The stance's own hint is added (elbows out and
 * down), and the elbow never points up. `minOut`: how far out to its own side it
 * stays at least (a cosine), or a straight wrist puts it inside the ribs.
 */
function comfortPole(chain: ArmChain, handQuat: THREE.Quaternion, hint: THREE.Vector3, minOut: number, out: THREE.Vector3, up = 0) {
  out.copy(hint).normalize();
  _comfort.copy(chain.palmD).applyQuaternion(handQuat).negate();
  out.addScaledVector(_comfort, WRIST_COMFORT_POLE).normalize();
  _chestUp.set(0, 1, 0).applyQuaternion(_chestQuat);
  const rise = out.dot(_chestUp);
  const highest = THREE.MathUtils.lerp(-ELBOW_MIN_DOWN, 1, up);
  if (rise > highest) out.addScaledVector(_chestUp, highest - rise).normalize();
  _chestSide.set(chain.side === "Right" ? -1 : 1, 0, 0).applyQuaternion(_chestQuat);
  const side = out.dot(_chestSide);
  if (side < minOut) out.addScaledVector(_chestSide, minOut - side).normalize();
  return out;
}

/** Turns an elbow round the line from its shoulder to the wrist (radians, + to the body's left for one that hangs down). */
function turnElbowOut(chain: ArmChain, wrist: THREE.Vector3, angle: number, pole: THREE.Vector3): void {
  if (angle === 0) return;
  _toWrist.subVectors(wrist, _shoulder.setFromMatrixPosition(chain.upper.matrixWorld)).normalize();
  pole.applyAxisAngle(_toWrist, angle);
}

/**
 * Comfortable wrist range: per stance (stances.ts wristFlexLimit,
 * wristDeviationLimit). The ease is held with COMFORT_BAND of play, so a wrist
 * may end up that much past them; the hand turns at most wristEaseMax on the
 * gun to get there.
 */
const _saved = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
const _fa = new THREE.Vector3();
const _ha = new THREE.Vector3();
const _ease = new THREE.Quaternion();
const _easeAxis = new THREE.Vector3();

/**
 * Solves one arm; with a `pivot`, then measures the wrist and, if it bends
 * past the comfortable range, turns the hand target about the pivot by the
 * excess (capped) and solves again from the same clip pose. Updates the
 * target in place.
 */
function solveComfortable(
  chain: ArmChain,
  wrist: THREE.Vector3,
  handQuat: THREE.Quaternion,
  pivot: THREE.Vector3 | null,
  pole: THREE.Vector3,
  weight: number,
  keepElbow: number,
  profile: StanceProfile,
) {
  const flexLimit = profile.wristFlexLimit;
  const deviationLimit = profile.wristDeviationLimit;
  const easeMax = profile.wristEaseMax;
  const clavicle = chain.upper.parent;
  if (pivot && clavicle) {
    _saved[0].copy(clavicle.quaternion);
    _saved[1].copy(chain.upper.quaternion);
    _saved[2].copy(chain.fore.quaternion);
    _saved[3].copy(chain.hand.quaternion);
  }
  solveArmIK(chain, wrist, handQuat, pole, weight, keepElbow);
  const right = chain.side === "Right";
  if (!pivot || !clavicle || weight < 1e-3) {
    // Off: the held ease lets go, so it starts from the bare solve next time.
    releaseAdjust(right ? _adjust.devRight : _adjust.devLeft);
    releaseAdjust(right ? _adjust.flexRight : _adjust.flexLeft);
    return;
  }

  _fa.setFromMatrixPosition(chain.fore.matrixWorld);
  _ha.setFromMatrixPosition(chain.hand.matrixWorld);
  _fa.subVectors(_ha, _fa).normalize();
  _d.copy(chain.palmD).applyQuaternion(handQuat);
  _n.copy(chain.palmN).applyQuaternion(handQuat);
  _l.copy(chain.palmL).applyQuaternion(handQuat);
  const along = _fa.dot(_d);
  const deviation = Math.atan2(-_fa.dot(_l), along);
  const flexion = Math.atan2(-_fa.dot(_n), along);
  // Turning d towards l by a makes the wrist a more radial; towards n, a more flexed.
  // The ease is held with some play (backlash), and scaled by the arm's
  // weight (no switch on at full weight).
  let fixDev = filterAdjust(
    right ? _adjust.devRight : _adjust.devLeft,
    THREE.MathUtils.clamp(
      THREE.MathUtils.clamp(deviation, -deviationLimit, deviationLimit) - deviation,
      -easeMax,
      easeMax,
    ),
    COMFORT_BAND,
  );
  let fixFlex = filterAdjust(
    right ? _adjust.flexRight : _adjust.flexLeft,
    THREE.MathUtils.clamp(
      THREE.MathUtils.clamp(flexion, -flexLimit, flexLimit) - flexion,
      -easeMax,
      easeMax,
    ),
    COMFORT_BAND,
  );
  fixDev *= Math.min(1, weight);
  fixFlex *= Math.min(1, weight);
  if (Math.abs(fixDev) < 1e-4 && Math.abs(fixFlex) < 1e-4) return;
  const eased = THREE.MathUtils.radToDeg(Math.hypot(fixDev, fixFlex));
  if (chain.side === "Right") ikCorrections.comfortRight = eased;
  else ikCorrections.comfortLeft = eased;
  _ease.identity();
  if (Math.abs(fixDev) >= 1e-4) {
    _easeAxis.crossVectors(_d, _l).normalize();
    _ease.multiply(_gripTurn.setFromAxisAngle(_easeAxis, fixDev));
  }
  if (Math.abs(fixFlex) >= 1e-4) {
    _easeAxis.crossVectors(_d, _n).normalize();
    _ease.multiply(_gripTurn.setFromAxisAngle(_easeAxis, fixFlex));
  }
  handQuat.premultiply(_ease);
  wrist.sub(pivot).applyQuaternion(_ease).add(pivot);

  clavicle.quaternion.copy(_saved[0]);
  chain.upper.quaternion.copy(_saved[1]);
  chain.fore.quaternion.copy(_saved[2]);
  chain.hand.quaternion.copy(_saved[3]);
  clavicle.updateMatrixWorld(true);
  solveArmIK(chain, wrist, handQuat, pole, weight, keepElbow);
}

/**
 * Solves both arms onto the targets. `keepElbow` keeps the clip's elbows (the
 * third-person rifle clips already bend them right); otherwise the stance's
 * pole hints, in the chest's character frame, set them. With `ribs` (third
 * person) the elbows keep clear of the trunk; with `run` they work with the steps.
 */
export function applyStanceArmIK(
  skeleton: StanceSkeleton,
  stance: WeaponStance,
  targets: GunHandTargets,
  rightWeight: number,
  leftWeight: number,
  keepElbow: number,
  minOut = -1,
  ribs: RibRoom | null = null,
  run: RunCarry | null = null,
  /** How far up the right elbow may go, as with the hand behind the shoulder (0-1). */
  elbowUp = 0,
  drawing = false,
) {
  if (!getChestFrame(skeleton, _chestPos, _chestQuat)) _chestQuat.identity();
  const profile = STANCE_PROFILES[stance];
  if (skeleton.right) {
    stepArmTwist(skeleton.right, _stanceDt);
    if (rightWeight > 1e-4) {
      _pole.fromArray(profile.elbowRight).applyQuaternion(_chestQuat);
      comfortPole(skeleton.right, targets.rightQuat, _pole, drawing ? DRAWING_ELBOW_OUT : minOut, _pole, elbowUp);
      if (run) turnElbowOut(skeleton.right, targets.rightWrist, -run.elbowOut("right"), _pole);
      if (ribs && skeleton.chest) ribs.apply(skeleton.right, targets.rightWrist, targets.rightQuat, skeleton.chest.matrixWorld, _chestQuat, _stanceDt, _pole);
      solveComfortable(
        skeleton.right,
        targets.rightWrist,
        targets.rightQuat,
        targets.rightComfort ? targets.rightPivot : null,
        _pole,
        rightWeight,
        keepElbow,
        profile,
      );
      recordArmIk("right", skeleton.right, targets.rightWrist);
    } else {
      releaseArm(skeleton.right);
    }
  }
  if (skeleton.left) {
    stepArmTwist(skeleton.left, _stanceDt);
    if (targets.hasLeft && leftWeight > 1e-4) {
      _pole.fromArray(profile.elbowLeft).applyQuaternion(_chestQuat);
      comfortPole(skeleton.left, targets.leftQuat, _pole, minOut, _pole);
      if (run) turnElbowOut(skeleton.left, targets.leftWrist, run.elbowOut("left"), _pole);
      if (ribs && skeleton.chest) ribs.apply(skeleton.left, targets.leftWrist, targets.leftQuat, skeleton.chest.matrixWorld, _chestQuat, _stanceDt, _pole);
      solveComfortable(
        skeleton.left,
        targets.leftWrist,
        targets.leftQuat,
        targets.leftComfort ? targets.leftPivot : null,
        _pole,
        leftWeight,
        keepElbow,
        profile,
      );
      recordArmIk("left", skeleton.left, targets.leftWrist);
    } else {
      releaseArm(skeleton.left);
    }
  }
}

/** Undoes the IK safety net's arm stretch when the arms are not solved this frame. */
export function resetStanceArmStretch(skeleton: StanceSkeleton) {
  if (skeleton.right) resetArmStretch(skeleton.right);
  if (skeleton.left) resetArmStretch(skeleton.left);
}
