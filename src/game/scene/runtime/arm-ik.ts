import * as THREE from "three";
import { normalizeBoneName } from "../CharacterModel";
import type { HandTurn } from "./hand-turn";
import { ikCorrections } from "./ik-corrections";
import { smoothDamp } from "./smooth";

/**
 * Two-bone arm IK for the gt_rig bodies (Mixamo-style bone names: Arm ->
 * ForeArm -> Hand). Runs after the animation mixer and before rendering: it
 * rewrites the three bones' local rotations so the wrist lands on a target and
 * the hand takes a target orientation. Finger bones keep the clip's curl.
 *
 * The elbow hinge follows make_anims.py: each arm bone keeps the hinge axis it
 * has in the rest pose (the plane of the rest bend, or a back-and-down pole
 * for a straight rest arm), so the upper arm's roll matches the clips. Half of
 * the wrist twist goes into the forearm, as in the clips.
 */

/** make_anims.py lh_on_rifle: wrist -> palm contact along the fingers and out of the palm. */
export const PALM_CONTACT_ALONG_FINGERS = 0.075;
export const PALM_CONTACT_OFF_PALM = 0.02;

/** Pole for a straight rest arm, bind (character) frame: back and a little down. */
const NOMINAL_ELBOW_POLE = new THREE.Vector3(0, -0.3, -1).normalize();
const STRAIGHT_REST_BEND = THREE.MathUtils.degToRad(5);
/** Reach is clamped softly from this share of the arm length... */
const SOFT_REACH_START = 0.94;
/** ... and never past this share (a fully straight arm pops at the elbow). */
const HARD_REACH = 0.998;
/**
 * Reach assist: past this share of the arm length the clavicle swings the
 * shoulder towards the target (protraction), up to CLAVICLE_MAX_SWING.
 */
const CLAVICLE_ASSIST_START = 0.86;
const CLAVICLE_MAX_SWING = THREE.MathUtils.degToRad(14);
/**
 * Safety net, for a target still out of reach after the assist above (the
 * stance code keeps the guns within reach; this catches what is left, so a
 * hand never floats off the gun). A wrist may fall short of its target by
 * this much (metres) ...
 */
const REACH_TOLERANCE = 0.004;
/** ... else the clavicle swings further towards it (shoulder shrug and protraction), up to this ... */
const SAFETY_CLAVICLE_SWING = THREE.MathUtils.degToRad(12);
/** ... and the last of the gap is closed by stretching the upper arm and forearm, at most this share. */
const SAFETY_MAX_STRETCH = 1.04;
/** Dev diagnostics only (ik-debug.ts): switch the safety net off to see the bare solve. */
export const armIkOptions = { safetyNet: true };

export type ArmSide = "Left" | "Right";

export type ArmChain = {
  side: ArmSide;
  /** make_anims.py `sg`: +1 for the left arm, -1 for the right. */
  sign: number;
  upper: THREE.Bone;
  fore: THREE.Bone;
  hand: THREE.Bone;
  /** Transposed [bone axis, hinge, axis x hinge] in the upper arm's local frame. */
  upperBasisT: THREE.Matrix4;
  foreBasisT: THREE.Matrix4;
  /** Forearm bone axis (towards the hand), forearm-local. */
  foreAxis: THREE.Vector3;
  /** Transposed palm frame [fingers d, lateral, palm normal n] in the hand's local frame. */
  palmBasisT: THREE.Matrix4 | null;
  /** Rest (bind) local rotations of the forearm and hand: a straight, untwisted wrist. */
  foreRest: THREE.Quaternion;
  handRest: THREE.Quaternion;
  /** Palm frame in the hand's local frame (fingers, towards the thumb side, out of the palm). */
  palmD: THREE.Vector3;
  palmL: THREE.Vector3;
  palmN: THREE.Vector3;
  /** Local offsets of the forearm and hand joints as built (the safety-net stretch restores them). */
  foreOffset: number;
  handOffset: number;
  /** Current safety-net stretch of the arm chain (1 = none). */
  stretch: number;
  twist: WristTwist;
};

/**
 * The wrist's twist against the forearm is an angle on a circle, and half of
 * it rolls the forearm: where the angle wraps (+180 to -180 degrees) that half
 * jumps by 180, although the pose is the same. The support hand lives close to
 * the wrap, so the twist is followed past it instead (`last`). Past
 * TWIST_WRAP_LIMIT the arm would wring, and so does one that stays past
 * TWIST_REST_LIMIT; it then takes the short way round, and the forearm turns
 * there over a few frames (`roll`, eased to 0).
 */
type WristTwist = {
  /** Last twist, unwrapped (radians); NaN while the arm is not solved. */
  last: number;
  /** Seconds spent past TWIST_REST_LIMIT. */
  strained: number;
  /** Forearm roll still to be eased out, and its rate. */
  roll: number;
  rate: Float32Array;
};
const TWIST_WRAP_LIMIT = THREE.MathUtils.degToRad(225);
const TWIST_REST_LIMIT = THREE.MathUtils.degToRad(195);
const TWIST_REST_SECONDS = 0.25;
const TWIST_UNWIND_TIME = 0.16;

function findBone(model: THREE.Object3D, name: string): THREE.Bone | null {
  const wanted = name.toLowerCase();
  let found: THREE.Bone | null = null;
  model.traverse((child) => {
    if (found || !(child as THREE.Bone).isBone) return;
    if (normalizeBoneName(child.name).toLowerCase() === wanted) {
      found = child as THREE.Bone;
    }
  });
  return found;
}

/** Bind-pose (rest) world matrix of each bone, in the skinned mesh's bind space. */
export function getBindMatrices(model: THREE.Object3D): Map<THREE.Bone, THREE.Matrix4> {
  const result = new Map<THREE.Bone, THREE.Matrix4>();
  model.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    mesh.skeleton.bones.forEach((bone, index) => {
      if (result.has(bone)) return;
      result.set(bone, mesh.skeleton.boneInverses[index].clone().invert());
    });
  });
  return result;
}

/** Inverse of a bone's bind rotation: character frame -> bone-local directions. */
export function getBindRotationInverse(
  bind: Map<THREE.Bone, THREE.Matrix4>,
  bone: THREE.Bone,
): THREE.Quaternion | null {
  const matrix = bind.get(bone);
  if (!matrix) return null;
  const quaternion = new THREE.Quaternion();
  matrix.decompose(new THREE.Vector3(), quaternion, new THREE.Vector3());
  return quaternion.invert();
}

function bindPosition(bind: Map<THREE.Bone, THREE.Matrix4>, bone: THREE.Bone) {
  return new THREE.Vector3().setFromMatrixPosition(bind.get(bone)!);
}

function basisTranspose(axis: THREE.Vector3, hinge: THREE.Vector3): THREE.Matrix4 {
  const third = new THREE.Vector3().crossVectors(axis, hinge);
  return new THREE.Matrix4().makeBasis(axis, hinge, third).transpose();
}

/** Finds one arm's bones and measures its rest geometry. Null if the rig lacks them. */
export function createArmChain(
  model: THREE.Object3D,
  side: ArmSide,
  bind: Map<THREE.Bone, THREE.Matrix4> = getBindMatrices(model),
): ArmChain | null {
  const upper = findBone(model, `${side}Arm`);
  const fore = findBone(model, `${side}ForeArm`);
  const hand = findBone(model, `${side}Hand`);
  if (!upper || !fore || !hand) return null;
  if (fore.parent !== upper || hand.parent !== fore) return null;
  if (!bind.has(upper) || !bind.has(fore) || !bind.has(hand)) return null;

  const shoulder = bindPosition(bind, upper);
  const elbow = bindPosition(bind, fore);
  const wrist = bindPosition(bind, hand);
  const axis = wrist.clone().sub(shoulder).normalize();
  const upperVec = elbow.clone().sub(shoulder);
  const foreVec = wrist.clone().sub(elbow);
  const pole = upperVec.angleTo(foreVec) > STRAIGHT_REST_BEND
    ? upperVec.clone().addScaledVector(axis, -upperVec.dot(axis))
    : NOMINAL_ELBOW_POLE.clone().addScaledVector(axis, -NOMINAL_ELBOW_POLE.dot(axis));
  pole.normalize();
  const hinge = new THREE.Vector3().crossVectors(pole, axis).normalize();

  const upperInverse = getBindRotationInverse(bind, upper)!;
  const foreInverse = getBindRotationInverse(bind, fore)!;
  const handInverse = getBindRotationInverse(bind, hand)!;

  // Bone axes from the local offsets of the child joints (what FK actually uses).
  const upperAxis = fore.position.clone().normalize();
  const foreAxis = hand.position.clone().normalize();
  const upperHinge = hinge.clone().applyQuaternion(upperInverse);
  upperHinge.addScaledVector(upperAxis, -upperHinge.dot(upperAxis)).normalize();
  const foreHinge = hinge.clone().applyQuaternion(foreInverse);
  foreHinge.addScaledVector(foreAxis, -foreHinge.dot(foreAxis)).normalize();

  // Palm frame, as Body.hand in make_anims.py: d from the wrist to the middle
  // knuckle, lateral from the pinky to the index knuckle, n out of the palm.
  const sign = side === "Left" ? 1 : -1;
  let palmBasisT: THREE.Matrix4 | null = null;
  const palmD = new THREE.Vector3(1, 0, 0);
  const palmL = new THREE.Vector3(0, 1, 0);
  const palmN = new THREE.Vector3(0, 0, 1);
  const middle = findBone(model, `${side}HandMiddle1`);
  const index = findBone(model, `${side}HandIndex1`);
  const pinky = findBone(model, `${side}HandPinky1`);
  if (middle && index && pinky && bind.has(middle) && bind.has(index) && bind.has(pinky)) {
    const d = bindPosition(bind, middle).sub(wrist).normalize();
    const lateral = bindPosition(bind, index).sub(bindPosition(bind, pinky));
    lateral.addScaledVector(d, -lateral.dot(d)).normalize();
    const n = new THREE.Vector3().crossVectors(d, lateral).multiplyScalar(sign);
    d.applyQuaternion(handInverse);
    n.applyQuaternion(handInverse);
    const basis = palmBasis(d, n, sign, new THREE.Matrix4());
    basis.extractBasis(palmD, palmL, palmN);
    palmBasisT = basis.transpose();
  }
  // Rest local rotations: parent bind rotation inverse times the child's bind rotation.
  const foreRest = upperInverse.clone().multiply(foreInverse.clone().invert());
  const handRest = foreInverse.clone().multiply(handInverse.clone().invert());

  return {
    side,
    sign,
    upper,
    fore,
    hand,
    upperBasisT: basisTranspose(upperAxis, upperHinge),
    foreBasisT: basisTranspose(foreAxis, foreHinge),
    foreAxis,
    palmBasisT,
    foreRest,
    handRest,
    palmD,
    palmL,
    palmN,
    foreOffset: fore.position.length(),
    handOffset: hand.position.length(),
    stretch: 1,
    twist: { last: Number.NaN, strained: 0, roll: 0, rate: new Float32Array(1) },
  };
}

const _pd = new THREE.Vector3();
const _pn = new THREE.Vector3();
const _pl = new THREE.Vector3();

/** make_anims.py Body.hand_frame: orthonormal [d, lateral, n] with n kept off d. */
function palmBasis(d: THREE.Vector3, n: THREE.Vector3, sign: number, out: THREE.Matrix4) {
  _pd.copy(d).normalize();
  _pn.copy(n).addScaledVector(_pd, -n.dot(_pd)).normalize();
  _pl.crossVectors(_pn, _pd).multiplyScalar(sign);
  return out.makeBasis(_pd, _pl, _pn);
}

const _palmMatrix = new THREE.Matrix4();

/**
 * World rotation of the hand bone whose palm frame is (d: fingers, n: out of
 * the palm towards what it holds). False if the rig has no finger bones.
 */
export function palmQuaternion(
  chain: ArmChain,
  d: THREE.Vector3,
  n: THREE.Vector3,
  out: THREE.Quaternion,
): boolean {
  if (!chain.palmBasisT) return false;
  palmBasis(d, n, chain.sign, _palmMatrix).multiply(chain.palmBasisT);
  out.setFromRotationMatrix(_palmMatrix);
  return true;
}

const _shoulder = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const _target = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _bendDir = new THREE.Vector3();
const _poleDir = new THREE.Vector3();
const _newElbow = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _hinge = new THREE.Vector3();
const _third = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _handNow = new THREE.Quaternion();
const _handGoal = new THREE.Quaternion();
const _parentQuat = new THREE.Quaternion();
const _upperQuat = new THREE.Quaternion();
const _foreQuat = new THREE.Quaternion();
const _foreNow = new THREE.Quaternion();
const _relQuat = new THREE.Quaternion();
const _twistQuat = new THREE.Quaternion();
const _basis = new THREE.Matrix4();
const _clavicle = new THREE.Vector3();
const _fromDir = new THREE.Vector3();
const _toDir = new THREE.Vector3();
const _swingQuat = new THREE.Quaternion();
const _clavicleQuat = new THREE.Quaternion();
const _grandQuat = new THREE.Quaternion();

/**
 * Swings the clavicle (the upper arm's parent) so the shoulder moves towards
 * a target the arm cannot comfortably reach. Updates the arm's matrices.
 */
function assistReach(chain: ArmChain, target: THREE.Vector3, reach: number) {
  _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
  const excess = _shoulder.distanceTo(target) / reach - CLAVICLE_ASSIST_START;
  if (!(excess > 0)) return 0;
  return swingClavicle(chain, target, CLAVICLE_MAX_SWING * Math.min(1, excess / 0.14));
}

/** Swings the clavicle up to `maxSwing` so the shoulder turns towards `target`. Updates the arm's matrices. Returns the swing (radians). */
function swingClavicle(chain: ArmChain, target: THREE.Vector3, maxSwing: number) {
  const clavicleBone = chain.upper.parent;
  if (!clavicleBone || !(clavicleBone as THREE.Bone).isBone) return 0;
  _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
  _clavicle.setFromMatrixPosition(clavicleBone.matrixWorld);
  _fromDir.subVectors(_shoulder, _clavicle);
  _toDir.subVectors(target, _clavicle);
  if (_fromDir.lengthSq() < 1e-8 || _toDir.lengthSq() < 1e-8) return 0;
  _fromDir.normalize();
  _toDir.normalize();
  const swing = Math.min(_fromDir.angleTo(_toDir), maxSwing);
  if (swing < 1e-4) return 0;
  _axis.crossVectors(_fromDir, _toDir);
  if (_axis.lengthSq() < 1e-10) return 0;
  _swingQuat.setFromAxisAngle(_axis.normalize(), swing);
  clavicleBone.matrixWorld.decompose(_tmpPos, _clavicleQuat, _tmpScale);
  const grand = clavicleBone.parent;
  if (grand) grand.matrixWorld.decompose(_tmpPos, _grandQuat, _tmpScale);
  else _grandQuat.identity();
  clavicleBone.quaternion.copy(_grandQuat).invert()
    .multiply(_swingQuat)
    .multiply(_clavicleQuat);
  clavicleBone.updateMatrixWorld(true);
  return swing;
}

/** Undoes a safety-net stretch from an earlier frame. Updates the arm's matrices. */
export function resetArmStretch(chain: ArmChain) {
  if (chain.stretch === 1) return;
  chain.fore.position.setLength(chain.foreOffset);
  chain.hand.position.setLength(chain.handOffset);
  chain.stretch = 1;
  chain.upper.updateMatrixWorld(true);
}

/** The arm is not solved this frame: no stretch, and the next solve starts from the clip's forearm. */
export function releaseArm(chain: ArmChain) {
  resetArmStretch(chain);
  chain.twist.last = Number.NaN;
  chain.twist.strained = 0;
  chain.twist.roll = 0;
  chain.twist.rate[0] = 0;
}

/** Once per frame, before the solves: eases out what is left of an unwinding forearm. */
export function stepArmTwist(chain: ArmChain, dt: number) {
  const { twist } = chain;
  twist.strained = Math.abs(twist.last) > TWIST_REST_LIMIT ? twist.strained + dt : 0;
  if (twist.roll === 0) return;
  twist.roll = smoothDamp(twist.roll, 0, twist.rate, 0, TWIST_UNWIND_TIME, dt);
  if (Math.abs(twist.roll) < 1e-3) twist.roll = 0;
}

export function wrapAngle(angle: number) {
  return THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI;
}

/** Twist of `q` about `axis`, -180 to 180 degrees (radians). */
function axisTwist(q: THREE.Quaternion, axis: THREE.Vector3) {
  return wrapAngle(2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w));
}

/** The forearm's share of a wrist twist (`wrapped`), continuous over the wrap. `clipRoll`: the clip's own forearm roll. */
function forearmRoll(chain: ArmChain, wrapped: number, clipRoll: number) {
  const { twist } = chain;
  const full = Math.PI * 2;
  // Nearest to last frame's twist; on the first solve, to the clip's forearm.
  const near = Number.isNaN(twist.last)
    ? wrapped * 0.5 + wrapAngle(clipRoll - wrapped * 0.5)
    : twist.last * 0.5;
  let unwrapped = wrapped + full * Math.round((near * 2 - wrapped) / full);
  const limit = twist.strained > TWIST_REST_SECONDS ? TWIST_REST_LIMIT : TWIST_WRAP_LIMIT;
  if (Math.abs(unwrapped) > limit) {
    if (!Number.isNaN(twist.last)) {
      twist.roll = wrapAngle(twist.roll + (unwrapped - wrapped) * 0.5);
    }
    unwrapped = wrapped;
  }
  twist.last = unwrapped;
  return unwrapped * 0.5 + twist.roll;
}

/** Stretch (1 to SAFETY_MAX_STRETCH) at which the soft reach clamp lets the wrist within tolerance of `distance`. */
function stretchFor(distance: number, reach: number) {
  const wanted = distance - REACH_TOLERANCE;
  if (softReach(distance, reach) >= wanted) return 1;
  if (softReach(distance, reach * SAFETY_MAX_STRETCH) < wanted) return SAFETY_MAX_STRETCH;
  let lo = 1;
  let hi = SAFETY_MAX_STRETCH;
  for (let i = 0; i < 12; i += 1) {
    const mid = (lo + hi) * 0.5;
    if (softReach(distance, reach * mid) >= wanted) hi = mid;
    else lo = mid;
  }
  return hi;
}

function softReach(distance: number, reach: number) {
  const soft = reach * SOFT_REACH_START;
  const hard = reach * HARD_REACH;
  if (distance <= soft) return distance;
  const span = hard - soft;
  return soft + span * (1 - Math.exp(-(distance - soft) / span));
}

/**
 * Poses one arm so the wrist reaches `wrist` and the hand bone takes the world
 * rotation `handQuat`, blended over the current (clip) pose by `weight`. The
 * elbow bends towards `pole` (a world direction); `keepElbow` (0-1) keeps the
 * clip's own elbow plane instead. The character's world matrices must be
 * current; the arm's are updated here. Returns how far the wrist falls short.
 * No allocations.
 */
export function solveArmIK(
  chain: ArmChain,
  wrist: THREE.Vector3,
  handQuat: THREE.Quaternion,
  pole: THREE.Vector3,
  weight: number,
  keepElbow = 0,
): number {
  if (!(weight > 1e-4)) {
    releaseArm(chain);
    return 0;
  }
  resetArmStretch(chain);
  const w = Math.min(1, weight);
  const { upper, fore, hand } = chain;
  if (!Number.isFinite(wrist.x + wrist.y + wrist.z)) return 0;

  _shoulder.setFromMatrixPosition(upper.matrixWorld);
  _elbow.setFromMatrixPosition(fore.matrixWorld);
  _wrist.setFromMatrixPosition(hand.matrixWorld);
  let upperLength = _shoulder.distanceTo(_elbow);
  let foreLength = _elbow.distanceTo(_wrist);
  if (upperLength < 1e-5 || foreLength < 1e-5) return 0;
  hand.matrixWorld.decompose(_tmpPos, _handNow, _tmpScale);
  fore.matrixWorld.decompose(_tmpPos, _foreNow, _tmpScale);

  _target.lerpVectors(_wrist, wrist, w);
  // A far target: let the clavicle bring the shoulder forward first.
  const assist = assistReach(chain, _target, upperLength + foreLength);
  let safety = 0;
  // Safety net: still too far for the soft reach clamp, swing it further.
  for (let pass = 0; pass < (armIkOptions.safetyNet ? 2 : 0); pass += 1) {
    _shoulder.setFromMatrixPosition(upper.matrixWorld);
    const far = _shoulder.distanceTo(_target);
    const short = far - softReach(far, upperLength + foreLength);
    if (short <= REACH_TOLERANCE) break;
    const clavicleBone = upper.parent;
    if (!clavicleBone) break;
    _clavicle.setFromMatrixPosition(clavicleBone.matrixWorld);
    const lever = Math.max(_clavicle.distanceTo(_shoulder), 1e-3);
    // From the tolerance up (no jump in the swing when the gap passes it).
    safety += swingClavicle(chain, _target, Math.min(SAFETY_CLAVICLE_SWING * 0.5, ((short - REACH_TOLERANCE) / lever) * 1.3));
  }
  _shoulder.setFromMatrixPosition(upper.matrixWorld);
  // ... and the last of the gap by a slight stretch of the arm.
  const stretch = !armIkOptions.safetyNet ? 1 : stretchFor(_shoulder.distanceTo(_target), upperLength + foreLength);
  if (chain.side === "Right") {
    ikCorrections.assistRight = assist * RAD;
    ikCorrections.safetyRight = safety * RAD;
    ikCorrections.stretchRight = (stretch - 1) * 100;
  } else {
    ikCorrections.assistLeft = assist * RAD;
    ikCorrections.safetyLeft = safety * RAD;
    ikCorrections.stretchLeft = (stretch - 1) * 100;
  }
  if (stretch > 1) {
    fore.position.setLength(chain.foreOffset * stretch);
    hand.position.setLength(chain.handOffset * stretch);
    chain.stretch = stretch;
    upper.updateMatrixWorld(true);
    upperLength *= stretch;
    foreLength *= stretch;
  }
  _elbow.setFromMatrixPosition(fore.matrixWorld);
  _wrist.setFromMatrixPosition(hand.matrixWorld);
  _handGoal.slerpQuaternions(_handNow, handQuat, w);

  // Current elbow plane (the clip's bend direction).
  _axis.subVectors(_wrist, _shoulder);
  if (_axis.lengthSq() > 1e-10) _axis.normalize();
  _bendDir.subVectors(_elbow, _shoulder);
  _bendDir.addScaledVector(_axis, -_bendDir.dot(_axis));
  const bendLength = _bendDir.length();

  _poleDir.copy(pole);
  if (_poleDir.lengthSq() > 1e-10) _poleDir.normalize();
  if (bendLength > 1e-4) {
    _bendDir.multiplyScalar(1 / bendLength);
    // Weight 0 (or keepElbow 1) keeps the clip's elbow exactly.
    _poleDir.lerp(_bendDir, 1 - w * (1 - THREE.MathUtils.clamp(keepElbow, 0, 1)));
  }

  _axis.subVectors(_target, _shoulder);
  const distance = _axis.length();
  if (distance > 1e-6) {
    _axis.multiplyScalar(1 / distance);
  } else {
    _axis.set(0, -1, 0);
  }
  const reach = upperLength + foreLength;
  const clamped = Math.max(
    Math.abs(upperLength - foreLength) + 1e-3,
    softReach(distance, reach),
  );

  _poleDir.addScaledVector(_axis, -_poleDir.dot(_axis));
  if (_poleDir.lengthSq() < 1e-8) {
    _poleDir.set(0, -1, 0).addScaledVector(_axis, _axis.y);
    if (_poleDir.lengthSq() < 1e-8) _poleDir.set(1, 0, 0);
  }
  _poleDir.normalize();

  const cosA = THREE.MathUtils.clamp(
    (upperLength * upperLength + clamped * clamped - foreLength * foreLength) /
      (2 * upperLength * clamped),
    -1,
    1,
  );
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _newElbow.copy(_shoulder)
    .addScaledVector(_axis, upperLength * cosA)
    .addScaledVector(_poleDir, upperLength * sinA);
  _hinge.crossVectors(_poleDir, _axis).normalize();

  // Upper arm: its axis onto shoulder -> elbow, its hinge onto the new hinge.
  _dir.subVectors(_newElbow, _shoulder).normalize();
  _third.crossVectors(_dir, _hinge);
  _basis.makeBasis(_dir, _hinge, _third).multiply(chain.upperBasisT);
  _upperQuat.setFromRotationMatrix(_basis);

  // Forearm: elbow -> clamped wrist, same hinge.
  _target.copy(_shoulder).addScaledVector(_axis, clamped);
  _dir.subVectors(_target, _newElbow).normalize();
  _third.crossVectors(_dir, _hinge);
  _basis.makeBasis(_dir, _hinge, _third).multiply(chain.foreBasisT);
  _foreQuat.setFromRotationMatrix(_basis);

  // Share the wrist twist: half of it rolls the forearm.
  _relQuat.copy(_foreQuat).invert();
  _foreNow.premultiply(_relQuat);
  _relQuat.multiply(_handGoal);
  const roll = forearmRoll(
    chain,
    axisTwist(_relQuat, chain.foreAxis),
    axisTwist(_foreNow, chain.foreAxis),
  );
  _twistQuat.setFromAxisAngle(chain.foreAxis, roll);
  _foreQuat.multiply(_twistQuat);

  const parent = upper.parent;
  if (parent) {
    parent.matrixWorld.decompose(_tmpPos, _parentQuat, _tmpScale);
  } else {
    _parentQuat.identity();
  }
  upper.quaternion.copy(_parentQuat).invert().multiply(_upperQuat);
  fore.quaternion.copy(_upperQuat).invert().multiply(_foreQuat);
  hand.quaternion.copy(_foreQuat).invert().multiply(_handGoal);
  upper.updateMatrixWorld(true);

  return Math.max(0, distance - clamped);
}

/**
 * Turns an arm by its joints, with no target to reach: both bones along `upperDir` and
 * `foreDir`, the elbow about `hinge` (square to both, world directions), the hand to
 * `handQuat`, laid over the pose on the bones by `share`. As with `solveArmIK`, half of
 * the hand's twist rolls the forearm, but always the short way round: a free hand stays far
 * from the wrap, and the turn a hold on a gun has got to (`chain.twist`) would wring the arm.
 * `joints`: the turns of its three joints, when a share between 0 and 1 stays for some frames.
 */
export function turnArm(
  chain: ArmChain,
  upperDir: THREE.Vector3,
  foreDir: THREE.Vector3,
  hinge: THREE.Vector3,
  handQuat: THREE.Quaternion,
  share: number,
  joints: readonly HandTurn[] | null = null,
): void {
  const { upper, fore, hand } = chain;
  if (!(share > 1e-4)) return;
  _third.crossVectors(upperDir, hinge);
  _upperQuat.setFromRotationMatrix(_basis.makeBasis(upperDir, hinge, _third).multiply(chain.upperBasisT));
  _third.crossVectors(foreDir, hinge);
  _foreQuat.setFromRotationMatrix(_basis.makeBasis(foreDir, hinge, _third).multiply(chain.foreBasisT));
  _relQuat.copy(_foreQuat).invert().multiply(handQuat);
  _foreQuat.multiply(_twistQuat.setFromAxisAngle(chain.foreAxis, axisTwist(_relQuat, chain.foreAxis) * 0.5));
  if (upper.parent) upper.parent.matrixWorld.decompose(_tmpPos, _parentQuat, _tmpScale);
  else _parentQuat.identity();
  const w = Math.min(1, share);
  _parentQuat.invert().multiply(_upperQuat);
  _upperQuat.invert().multiply(_foreQuat);
  _foreQuat.invert().multiply(handQuat);
  if (joints) {
    joints[0].turn(upper.quaternion, _parentQuat, w);
    joints[1].turn(fore.quaternion, _upperQuat, w);
    joints[2].turn(hand.quaternion, _foreQuat, w);
  } else {
    upper.quaternion.slerp(_parentQuat, w);
    fore.quaternion.slerp(_upperQuat, w);
    hand.quaternion.slerp(_foreQuat, w);
  }
  upper.updateMatrixWorld(true);
}

/**
 * How far the forearm is rolled about its own axis against the plane the arm bends in (radians,
 * -PI to PI): the part of the pose that neither elbow nor hand says. `turnForearm` changes it.
 */
export function forearmTurn(chain: ArmChain): number {
  _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
  chain.fore.matrixWorld.decompose(_elbow, _foreQuat, _tmpScale);
  _dir.setFromMatrixPosition(chain.hand.matrixWorld).sub(_elbow).normalize();
  _hinge.subVectors(_elbow, _shoulder).cross(_dir);
  if (_hinge.lengthSq() < 1e-10) return 0;
  _third.crossVectors(_dir, _hinge.normalize());
  _relQuat.setFromRotationMatrix(_basis.makeBasis(_dir, _hinge, _third).multiply(chain.foreBasisT)).invert();
  return axisTwist(_relQuat.multiply(_foreQuat), chain.foreAxis);
}

/** Rolls the forearm by `by` more; elbow and hand stay where they are. */
export function turnForearm(chain: ArmChain, by: number): void {
  _twistQuat.setFromAxisAngle(chain.foreAxis, by);
  chain.fore.quaternion.multiply(_twistQuat);
  chain.hand.quaternion.premultiply(_twistQuat.invert());
  chain.fore.updateMatrixWorld(true);
}

// ── Diagnostics (dev only, see ik-debug.ts) ──

export type ArmMeasure = {
  /** Wrist to its target, metres. */
  distance: number;
  /** Wrist flexion (+, fingers towards the palm) / extension (-), degrees. */
  flexion: number;
  /** Radial (+, towards the thumb) / ulnar (-) deviation, degrees. */
  deviation: number;
  /** Twist of the hand about the fingers, and of the forearm about its axis, from rest, degrees. */
  wristTwist: number;
  foreTwist: number;
};

const _mq = new THREE.Quaternion();
const _md = new THREE.Vector3();
const _mw = new THREE.Vector3();
const _mf = new THREE.Vector3();
const _mn = new THREE.Vector3();
const _ml = new THREE.Vector3();
const RAD = 180 / Math.PI;

/**
 * Measures one arm as posed now: how far the wrist is from `target`, the
 * wrist's bend (the forearm's direction in the palm frame: a straight wrist
 * has the fingers' metacarpal line on the forearm's line), and the hand and
 * forearm twist against the rest pose. World matrices must be current.
 */
export function measureArm(chain: ArmChain, target: THREE.Vector3, out: ArmMeasure): ArmMeasure {
  _mw.setFromMatrixPosition(chain.hand.matrixWorld);
  out.distance = _mw.distanceTo(target);
  _md.setFromMatrixPosition(chain.fore.matrixWorld);
  _mf.subVectors(_mw, _md).normalize();
  chain.hand.matrixWorld.decompose(_md, _mq, _mw);
  _md.copy(chain.palmD).applyQuaternion(_mq);
  _mn.copy(chain.palmN).applyQuaternion(_mq);
  _ml.copy(chain.palmL).applyQuaternion(_mq);
  const along = _mf.dot(_md);
  // Flexed: the fingers turn towards the palm, so the forearm lies off the back of the hand.
  out.flexion = Math.atan2(-_mf.dot(_mn), along) * RAD;
  out.deviation = Math.atan2(-_mf.dot(_ml), along) * RAD;
  _mq.copy(chain.handRest).invert().multiply(chain.hand.quaternion);
  out.wristTwist = axisTwist(_mq, chain.palmD) * RAD;
  _mq.copy(chain.foreRest).invert().multiply(chain.fore.quaternion);
  out.foreTwist = axisTwist(_mq, chain.foreAxis) * RAD;
  return out;
}
