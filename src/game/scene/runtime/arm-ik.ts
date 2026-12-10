import * as THREE from "three";
import { normalizeBoneName } from "../CharacterModel";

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
};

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
    palmBasisT = palmBasis(d, n, sign, new THREE.Matrix4()).transpose();
  }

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
  const clavicleBone = chain.upper.parent;
  if (!clavicleBone || !(clavicleBone as THREE.Bone).isBone) return;
  _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
  const excess = _shoulder.distanceTo(target) / reach - CLAVICLE_ASSIST_START;
  if (!(excess > 0)) return;
  _clavicle.setFromMatrixPosition(clavicleBone.matrixWorld);
  _fromDir.subVectors(_shoulder, _clavicle);
  _toDir.subVectors(target, _clavicle);
  if (_fromDir.lengthSq() < 1e-8 || _toDir.lengthSq() < 1e-8) return;
  _fromDir.normalize();
  _toDir.normalize();
  const swing = Math.min(_fromDir.angleTo(_toDir), CLAVICLE_MAX_SWING * Math.min(1, excess / 0.14));
  if (swing < 1e-4) return;
  _axis.crossVectors(_fromDir, _toDir);
  if (_axis.lengthSq() < 1e-10) return;
  _swingQuat.setFromAxisAngle(_axis.normalize(), swing);
  clavicleBone.matrixWorld.decompose(_tmpPos, _clavicleQuat, _tmpScale);
  const grand = clavicleBone.parent;
  if (grand) grand.matrixWorld.decompose(_tmpPos, _grandQuat, _tmpScale);
  else _grandQuat.identity();
  clavicleBone.quaternion.copy(_grandQuat).invert()
    .multiply(_swingQuat)
    .multiply(_clavicleQuat);
  clavicleBone.updateMatrixWorld(true);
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
  if (!(weight > 1e-4)) return 0;
  const w = Math.min(1, weight);
  const { upper, fore, hand } = chain;
  if (!Number.isFinite(wrist.x + wrist.y + wrist.z)) return 0;

  _shoulder.setFromMatrixPosition(upper.matrixWorld);
  _elbow.setFromMatrixPosition(fore.matrixWorld);
  _wrist.setFromMatrixPosition(hand.matrixWorld);
  const upperLength = _shoulder.distanceTo(_elbow);
  const foreLength = _elbow.distanceTo(_wrist);
  if (upperLength < 1e-5 || foreLength < 1e-5) return 0;
  hand.matrixWorld.decompose(_tmpPos, _handNow, _tmpScale);

  _target.lerpVectors(_wrist, wrist, w);
  // A far target: let the clavicle bring the shoulder forward first.
  assistReach(chain, _target, upperLength + foreLength);
  _shoulder.setFromMatrixPosition(upper.matrixWorld);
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
  _relQuat.copy(_foreQuat).invert().multiply(_handGoal);
  let twist = 2 * Math.atan2(
    _relQuat.x * chain.foreAxis.x + _relQuat.y * chain.foreAxis.y +
      _relQuat.z * chain.foreAxis.z,
    _relQuat.w,
  );
  twist = THREE.MathUtils.euclideanModulo(twist + Math.PI, Math.PI * 2) - Math.PI;
  _twistQuat.setFromAxisAngle(chain.foreAxis, twist * 0.5);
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
