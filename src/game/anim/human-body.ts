import * as THREE from "three";
import {
  type ArmChain,
  createArmChain,
  getBindMatrices,
  PALM_CONTACT_ALONG_FINGERS,
  PALM_CONTACT_OFF_PALM,
  palmQuaternion,
  resetArmStretch,
  solveArmIK,
} from "../scene/runtime/arm-ik";
import { clipHandAttach, type HandAttachPose, type WeaponHandAttach } from "../scene/runtime/weapon-visuals";
import type { GunGrip, HandGrip } from "../weapons/grips";
import { freeArmWay, poseFreeArm } from "./free-arms";
import type { ArmPose, FootPose, GunPose, HumanPose, Turn } from "./human-pose";

/**
 * Turns a HumanPose (plain numbers: where the head, hips and feet are and how
 * they are turned) into bone rotations on a gt_rig body. Everything is measured
 * on the body's own rest pose, so one pose fits the male and the female body.
 *
 * "Body frame": the frame the model stands in, +X its left, +Y up, +Z forward,
 * metres in the game, feet at y 0. The model itself may be moved and turned in
 * its parent (the targets' is).
 */
const SPINE_BONES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"] as const;
type SpineBone = (typeof SPINE_BONES)[number];
/** How far each joint has turned from the hips' turn to the chest's: the bend is shared by the whole spine. */
const SPINE_SHARE: Record<"Spine" | "Spine1", number> = { Spine: 0.36, Spine1: 0.7 };
const NECK_SHARE = 0.5;

/** A made hold: how much the elbow follows the hand, and how far down and out it stays (outside the ribs). */
const STRAIGHT_WRIST_POLE = 1.6;
const ELBOW_DOWN = 0.3;
const ELBOW_OUT = 0.42;
const GUN_FROM_GROUP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
/** make_anims.py: butt plate to grip, and grip to the left palm (metres on the 1.80 m body). */
const STOCK_LENGTH = 0.27;
const HANDGUARD_FORWARD = 0.25;
const HANDGUARD_UP = 0.045;
const HANDGUARD_ROLL = THREE.MathUtils.degToRad(-15);
const HANDGUARD_FINGERS_FORWARD = THREE.MathUtils.degToRad(38);

/** From the wrist to the end of lightly closed fingers (metres on the 1.80 m body). */
const EASY_HAND_LENGTH = 0.15;
/** The leg bends no straighter than this share of its length: IK legs snap when they lock. */
/** How surely the knee of a leg that is thrown up stays on its upper side, beside what else turns it. */
const KNEE_LEAST = 0.8;
const MAX_LEG = 0.992;
const SOFT_LEG = 0.973;

type Joint = {
  bone: THREE.Bone;
  /** Rest rotation in the body frame. */
  rest: THREE.Quaternion;
  /** Rest position in the body frame, and from the parent joint. */
  at: THREE.Vector3;
  offset: THREE.Vector3;
  /** Pose now: rotation from rest, in the body frame. */
  turn: THREE.Quaternion;
};

export type Leg = {
  side: 1 | -1;
  thigh: number;
  shin: number;
  length: number;
  /** What a foot rolls over, from the ankle: the ground under the heel, and the toe joint (the toes stay flat). */
  heel: THREE.Vector3;
  ball: THREE.Vector3;
  /** From the toe joint to the sole under it, and to the tip of the toes. */
  toeHeight: number;
  toeLength: number;
  ankleHeight: number;
  upper: Joint;
  lower: Joint;
  foot: Joint;
  toe: Joint;
  upperFrame: THREE.Quaternion;
  lowerFrame: THREE.Quaternion;
};

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _hinge = new THREE.Vector3();
const _third = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _chestCentre = new THREE.Vector3();
const _grip = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const _contact = new THREE.Vector3();
const _gunQuat = new THREE.Quaternion();
const _handQuat = new THREE.Quaternion();
const _modelQuat = new THREE.Quaternion();
const _barrel = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _across = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _turn: Turn = { yaw: 0, side: 0, front: 0 };

/** Tilted towards the left (side) and the front, whatever the yaw. Radians. */
export function turnQuaternion(turn: Turn, out: THREE.Quaternion): THREE.Quaternion {
  const angle = Math.hypot(turn.side, turn.front);
  if (angle < 1e-7) return out.setFromAxisAngle(Y, turn.yaw);
  const s = Math.sin(angle / 2) / angle;
  _q2.setFromAxisAngle(Y, turn.yaw);
  return out.set(turn.front * s, 0, -turn.side * s, Math.cos(angle / 2)).multiply(_q2);
}

function mixTurn(a: Turn, b: Turn, t: number): Turn {
  _turn.yaw = a.yaw + (b.yaw - a.yaw) * t;
  _turn.side = a.side + (b.side - a.side) * t;
  _turn.front = a.front + (b.front - a.front) * t;
  return _turn;
}

function basisQuaternion(direction: THREE.Vector3, hinge: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _third.crossVectors(direction, hinge);
  return out.setFromRotationMatrix(_basis.makeBasis(direction, hinge, _third));
}

/** Knee bend (radians, 0 straight) of a leg whose hip and ankle are `reach` apart, and back. */
export function kneeBend(leg: Leg, reach: number): number {
  const c = (leg.thigh ** 2 + leg.shin ** 2 - reach * reach) / (2 * leg.thigh * leg.shin);
  return Math.PI - Math.acos(THREE.MathUtils.clamp(c, -1, 1));
}
export function legReach(leg: Leg, bend: number): number {
  return Math.sqrt(leg.thigh ** 2 + leg.shin ** 2 + 2 * leg.thigh * leg.shin * Math.cos(bend));
}
/** Angle at the hip between the thigh and the hip-ankle line. */
export function thighLead(leg: Leg, bend: number): number {
  return Math.atan2(leg.shin * Math.sin(bend), leg.thigh + leg.shin * Math.cos(bend));
}
/** `reach` eased off before the leg locks. */
export function softLegReach(leg: Leg, reach: number): number {
  const soft = leg.length * SOFT_LEG;
  if (reach <= soft) return reach;
  const span = leg.length * MAX_LEG - soft;
  return soft + span * (1 - Math.exp(-(reach - soft) / span));
}

/** Ankle over a flat ground point (under the ankle, foot flat), the foot rolled up or down about its ball or heel. */
export function rollAnkle(leg: Leg, x: number, z: number, yaw: number, pitch: number, out: THREE.Vector3): THREE.Vector3 {
  const pivot = pitch < 0 ? leg.heel : leg.ball;
  out.copy(pivot).applyAxisAngle(X, pitch).negate().add(pivot);
  out.y += leg.ankleHeight;
  out.applyAxisAngle(Y, yaw);
  out.x += x;
  out.z += z;
  return out;
}

/**
 * How far a foot reaches below its ankle, with the toes free to bend as they do
 * on the ground: under the heel or under the toe joint, whichever is lower.
 */
export function footDepth(leg: Leg, pitch: number): number {
  const sin = Math.sin(pitch);
  const cos = Math.cos(pitch);
  return Math.max(sin * leg.heel.z - cos * leg.heel.y, sin * leg.ball.z - cos * leg.ball.y + leg.toeHeight);
}

/** The steepest the toes can hang with the toe joint this high over the ground. */
export function toeRoom(leg: Leg, jointHeight: number): number {
  return Math.asin(THREE.MathUtils.clamp((jointHeight - leg.toeHeight) / leg.toeLength, 0, 1));
}

export class HumanBody {
  readonly scale: number;
  readonly legs: readonly [Leg, Leg];
  /** Hip joint centre to centre, half. */
  readonly hipHalf: number;
  /** Middle of the hip joints with straight legs. */
  readonly hipHeight: number;
  /** Position of the hips bone, the chest centre and the head, after `placeTrunk`. */
  readonly hips = new THREE.Vector3();
  readonly head = new THREE.Vector3();
  private readonly joints = new Map<string, Joint>();
  private readonly spine: Record<SpineBone, Joint>;
  private readonly clavicles: readonly [Joint, Joint];
  /** Every bone `apply` turns, the hips first. */
  readonly bones: readonly THREE.Bone[];
  private readonly arms: readonly [ArmChain | null, ArmChain | null];
  /** From the model down to both hands, parents first. */
  private readonly armPath: THREE.Object3D[] = [];
  private readonly hipMiddle = new THREE.Vector3();
  private readonly chestCentre = new THREE.Vector3();
  /** From the chest bone to the shoulder joint, and the length of the upper arm and the forearm. */
  private readonly armLengths: readonly { clavicle: THREE.Vector3; upper: number; fore: number }[];
  private readonly handAttach: WeaponHandAttach | null;
  private readonly armScale: number;
  private readonly held: { bone: THREE.Bone; hold: THREE.Quaternion }[] = [];
  private pistol: boolean | null = null;
  private grasp: HandAttachPose | null = null;

  /**
   * `holds`: bone name -> local rotation, how the fingers close on a gun; without one (no `handAttach`) the whole arms.
   * `made`: the made pose of the one gun this body holds; it sets the wrists, not only the fingers.
   * `drawnNext`: every matrix is worked out right after `apply` anyway, so it does only those the arms need.
   */
  constructor(
    readonly model: THREE.Object3D,
    handAttach: WeaponHandAttach | null,
    holds: ReadonlyMap<string, THREE.Quaternion> = new Map(),
    private readonly drawnNext = false,
    private readonly made: GunGrip | null = null,
  ) {
    this.scale = model.scale.x;
    this.handAttach = handAttach;
    const bind = getBindMatrices(model);
    model.traverse((child) => {
      const bone = child as THREE.Bone;
      const matrix = bone.isBone ? bind.get(bone) : undefined;
      if (!matrix) return;
      const rest = new THREE.Quaternion();
      const at = new THREE.Vector3();
      matrix.decompose(at, rest, _v);
      at.multiplyScalar(this.scale);
      const parent = bone.parent ? this.joints.get(bone.parent.name) : undefined;
      this.joints.set(bone.name, {
        bone, rest, at, offset: parent ? at.clone().sub(parent.at) : at.clone(), turn: new THREE.Quaternion(),
      });
    });
    holds.forEach((hold, name) => {
      const joint = this.joints.get(name);
      if (joint) this.held.push({ bone: joint.bone, hold });
    });
    this.spine = Object.fromEntries(SPINE_BONES.map((name) => [name, this.joint(name)])) as Record<SpineBone, Joint>;
    this.clavicles = [this.joint("LeftShoulder"), this.joint("RightShoulder")];
    this.arms = [createArmChain(model, "Left", bind), createArmChain(model, "Right", bind)];
    this.legs = [this.leg("Left", 1), this.leg("Right", -1)];
    this.bones = [
      ...SPINE_BONES.map((name) => this.spine[name].bone),
      ...this.clavicles.map(({ bone }) => bone),
      ...this.arms.flatMap((arm) => (arm ? [arm.upper, arm.fore, arm.hand] : [])),
      ...this.legs.flatMap(({ upper, lower, foot, toe }) => [upper.bone, lower.bone, foot.bone, toe.bone]),
      ...this.held.map(({ bone }) => bone),
    ];
    for (const arm of this.arms) {
      // No clip turns these forearms: the first hold goes the short way round, on both bodies.
      if (arm) arm.twist.last = 0;
      const path: THREE.Object3D[] = [];
      for (let node: THREE.Object3D | null = arm?.hand ?? null; node; node = node === model ? null : node.parent) path.unshift(node);
      for (const node of path) if (!this.armPath.includes(node)) this.armPath.push(node);
    }
    const [left, right] = this.legs;
    this.hipHalf = left.upper.at.x;
    this.hipHeight = (left.upper.at.y + right.upper.at.y) / 2;
    this.hipMiddle.addVectors(left.upper.at, right.upper.at).multiplyScalar(0.5).sub(this.spine.Hips.at);
    const shoulders = [this.joint("LeftArm").at, this.joint("RightArm").at];
    this.chestCentre.addVectors(shoulders[0], shoulders[1]).multiplyScalar(0.5).sub(this.spine.Spine2.at);
    const arm = this.joint("LeftForeArm").offset.length() + this.joint("LeftHand").offset.length();
    this.armScale = arm / 0.525;
    this.armLengths = ["Left", "Right"].map((name) => ({
      clavicle: this.joint(`${name}Arm`).at.clone().sub(this.spine.Spine2.at),
      upper: this.joint(`${name}ForeArm`).offset.length(),
      fore: this.joint(`${name}Hand`).offset.length(),
    }));
  }

  private joint(name: string): Joint {
    const joint = this.joints.get(name);
    if (!joint) throw new Error(`The body has no bone "${name}"`);
    return joint;
  }

  private leg(name: "Left" | "Right", side: 1 | -1): Leg {
    const upper = this.joint(`${name}UpLeg`);
    const lower = this.joint(`${name}Leg`);
    const foot = this.joint(`${name}Foot`);
    const toe = this.joint(`${name}ToeBase`);
    const thigh = lower.offset.length();
    const shin = foot.offset.length();
    // The knee hinge of a straight rest leg that bends forward.
    const along = foot.at.clone().sub(upper.at).normalize();
    const pole = new THREE.Vector3(0, 0, 1).addScaledVector(along, -along.z).normalize();
    const hinge = new THREE.Vector3().crossVectors(pole, along).normalize();
    const frame = (offset: THREE.Vector3) => {
      const direction = offset.clone().normalize();
      const square = hinge.clone().addScaledVector(direction, -hinge.dot(direction)).normalize();
      return basisQuaternion(direction, square, new THREE.Quaternion()).invert();
    };
    const heel = new THREE.Vector3(0, -foot.at.y, -0.05 * this.scale);
    const ball = toe.at.clone().sub(foot.at);
    return {
      side, thigh, shin, length: thigh + shin, heel, ball,
      toeHeight: toe.at.y, toeLength: 0.07 * this.scale,
      ankleHeight: foot.at.y,
      upper, lower, foot, toe,
      upperFrame: frame(lower.offset), lowerFrame: frame(foot.offset),
    };
  }

  /**
   * Turns the spine and hangs it from the head: the head goes where the pose
   * says, the hips to where the bent spine leaves them. The first-person body
   * is held by its head, so this keeps its feet as still as anyone else's.
   */
  placeTrunk(pose: HumanPose): void {
    const { Hips, Spine, Spine1, Spine2, Neck, Head } = this.spine;
    turnQuaternion(pose.hips, Hips.turn);
    turnQuaternion(mixTurn(pose.hips, pose.chest, SPINE_SHARE.Spine), Spine.turn);
    turnQuaternion(mixTurn(pose.hips, pose.chest, SPINE_SHARE.Spine1), Spine1.turn);
    turnQuaternion(pose.chest, Spine2.turn);
    turnQuaternion(mixTurn(pose.chest, pose.headTurn, NECK_SHARE), Neck.turn);
    turnQuaternion(pose.headTurn, Head.turn);
    const { hips, head } = this;
    head.set(0, 0, 0);
    let parent: Joint = Hips;
    for (const name of SPINE_BONES) {
      if (name === "Hips") continue;
      const joint = this.spine[name];
      head.add(_v.copy(joint.offset).applyQuaternion(parent.turn));
      parent = joint;
    }
    _v.copy(this.hipMiddle).applyQuaternion(Hips.turn);
    hips.set(pose.head.x - head.x, pose.hipHeight - _v.y, pose.head.z - head.z);
    head.add(hips);
  }

  /** Hip joint of a leg, after `placeTrunk`. */
  hipJoint(leg: Leg, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(leg.upper.offset).applyQuaternion(this.spine.Hips.turn).add(this.hips);
  }

  /** The fingers' ends of an empty arm in `arm`, 0 left (body frame, hanging shoulders), after `placeTrunk`. */
  freeFingers(i: 0 | 1, arm: ArmPose, out: THREE.Vector3): THREE.Vector3 {
    const { Spine2 } = this.spine;
    const { clavicle, upper, fore } = this.armLengths[i];
    freeArmWay(arm, i === 0 ? 1 : -1, _d, _n);
    out.copy(clavicle).addScaledVector(_d, upper).addScaledVector(_n, fore + EASY_HAND_LENGTH * this.scale).applyQuaternion(Spine2.turn);
    return out.add(this.placeSpine2(_chestCentre));
  }

  /** Bends a pose for the bones alone: whoever made it finds it unchanged (scene/runtime/target-flinch.ts). */
  bender: { bend: (pose: HumanPose) => void; unbend: (pose: HumanPose) => void } | null = null;

  /** Writes the whole pose to the bones. */
  apply(pose: HumanPose): void {
    this.bender?.bend(pose);
    this.writeAll(pose);
    this.bender?.unbend(pose);
  }

  private writeAll(pose: HumanPose): void {
    this.placeTrunk(pose);
    const { Hips } = this.spine;
    const above = Hips.bone.parent!;
    // The bones above the hips stay as built.
    const base = this.joints.get(above.name);
    Hips.bone.position.copy(this.hips).multiplyScalar(1 / this.scale);
    if (base) Hips.bone.position.addScaledVector(base.at, -1 / this.scale).applyQuaternion(_q.copy(base.rest).invert());
    Hips.bone.quaternion.copy(Hips.turn).multiply(Hips.rest);
    if (base) Hips.bone.quaternion.premultiply(_q.copy(base.rest).invert());
    let parent: Joint = Hips;
    for (const name of SPINE_BONES) {
      if (name === "Hips") continue;
      this.write(this.spine[name], parent);
      parent = this.spine[name];
    }
    for (const leg of this.legs) this.applyLeg(leg, pose.feet[leg.side > 0 ? 0 : 1]);
    this.applyArms(pose);
  }

  private write(joint: Joint, parent: Joint): void {
    _q.copy(parent.turn).multiply(parent.rest).invert();
    joint.bone.quaternion.copy(joint.turn).multiply(joint.rest).premultiply(_q);
  }

  /** 0-1: the legs are drawn up ahead of the hips (parkour), so the knees need more than a yaw. */
  kneesUp = 0;
  /** The same for the left leg alone: drawn out ahead of him in a slide. */
  leftKneeUp = 0;
  /** ... and for the right one alone, in a kick. */
  rightKneeUp = 0;

  private applyLeg(leg: Leg, foot: FootPose): void {
    const hip = this.hipJoint(leg, _v2);
    _axis.set(foot.x, foot.y, foot.z).sub(hip);
    const reach = Math.max(_axis.length(), 1e-4);
    _axis.multiplyScalar(1 / reach);
    const bend = kneeBend(leg, Math.min(reach, leg.length * MAX_LEG));
    _pole.set(Math.sin(foot.kneeYaw), 0, Math.cos(foot.kneeYaw));
    // A leg held out level or higher has its knee on top; ahead alone says nothing there.
    const up = Math.max(this.kneesUp, leg.side > 0 ? this.leftKneeUp : this.rightKneeUp);
    if (up > 0) _pole.y += up * 2 * Math.max(0, _pole.dot(_axis)) ** 2;
    if (leg.side < 0 && this.rightKneeUp > 0) {
      // Thrown up higher than that the knee would turn over: at least so much of it goes the way a knee bends.
      const lacks = KNEE_LEAST - (_pole.y * _axis.z - _pole.z * _axis.y);
      if (lacks > 0) {
        _pole.y += this.rightKneeUp * lacks * _axis.z;
        _pole.z -= this.rightKneeUp * lacks * _axis.y;
      }
    }
    _pole.addScaledVector(_axis, -_pole.dot(_axis)).normalize();
    const lead = thighLead(leg, bend);
    _knee.copy(_axis).multiplyScalar(Math.cos(lead)).addScaledVector(_pole, Math.sin(lead));
    _hinge.crossVectors(_pole, _axis).normalize();
    basisQuaternion(_knee, _hinge, leg.upper.turn).multiply(leg.upperFrame);
    // Shin direction: from the knee to the ankle.
    _knee.multiplyScalar(leg.thigh);
    _axis.multiplyScalar(Math.min(reach, leg.length * MAX_LEG)).sub(_knee).normalize();
    basisQuaternion(_axis, _hinge, leg.lower.turn).multiply(leg.lowerFrame);
    leg.foot.turn.setFromAxisAngle(Y, foot.yaw).multiply(_q.setFromAxisAngle(X, foot.pitch));
    leg.toe.turn.setFromAxisAngle(Y, foot.yaw).multiply(_q.setFromAxisAngle(X, foot.toePitch));
    this.write(leg.upper, this.spine.Hips);
    this.write(leg.lower, leg.upper);
    this.write(leg.foot, leg.lower);
    this.write(leg.toe, leg.foot);
  }

  /** 0-1: how empty the hands are. The arms go from the gun to `pose.arms`. */
  free = 0;

  /** The hold the gun needs: the pistols keep the base grip. */
  setPistol(pistol: boolean): void {
    if (this.pistol === pistol) return;
    this.pistol = pistol;
    this.grasp = this.handAttach && clipHandAttach(this.handAttach, pistol ? "pistol" : "rifle");
  }

  /** Both hands on the gun, the gun held from the right shoulder; or free. */
  private applyArms(pose: HumanPose): void {
    const { gun } = pose;
    const { Spine2 } = this.spine;
    const [left, right] = this.arms;
    for (let i = 0; i < 2; i += 1) {
      const clavicle = this.clavicles[i];
      const side = i === 0 ? 1 : -1;
      // Forward round the ribs, and up.
      clavicle.turn.copy(Spine2.turn)
        .multiply(_q.setFromAxisAngle(Y, -side * gun.shoulderForward[i]))
        .multiply(_q.set(0, 0, side * Math.sin(gun.shoulderUp[i] / 2), Math.cos(gun.shoulderUp[i] / 2)));
      this.write(clavicle, Spine2);
    }
    for (let i = 0; i < this.held.length; i += 1) this.held[i].bone.quaternion.copy(this.held[i].hold);
    if (left) resetArmStretch(left);
    if (right) resetArmStretch(right);
    const { free } = this;
    if (!right || !left || (!this.grasp && free <= 0)) return;

    if (this.drawnNext) this.updateArmMatrices();
    else this.model.updateMatrixWorld(true);
    this.model.matrixWorld.decompose(_v, _modelQuat, _v2);
    if (free < 1) this.holdGun(gun, left, right);
    if (free <= 0) return;
    _modelQuat.multiply(Spine2.turn);
    poseFreeArm(left, pose.arms[0], _modelQuat, free);
    poseFreeArm(right, pose.arms[1], _modelQuat, free);
  }

  private holdGun(gun: GunPose, left: ArmChain, right: ArmChain): void {
    const { Spine2 } = this.spine;
    if (!this.grasp) return;
    // Shoulder pocket -> grip, in the body frame.
    this.placeChestCentre();
    const { armScale, scale } = this;
    turnQuaternion(gun.turn, _q);
    _barrel.set(0, 0, 1).applyQuaternion(_q);
    _right.set(-1, 0, 0).applyQuaternion(_q);
    if (gun.roll !== 0) _right.applyAxisAngle(_barrel, gun.roll);
    _up.crossVectors(_right, _barrel);
    _grip.set(gun.pocket[0], gun.pocket[1], gun.pocket[2]).multiplyScalar(armScale).applyQuaternion(Spine2.turn)
      .add(_chestCentre).addScaledVector(_barrel, STOCK_LENGTH * scale);
    // Weapon group axes: barrel +X, top +Y, right +Z.
    _gunQuat.setFromRotationMatrix(_basis.makeBasis(_barrel, _up, _right));
    if (this.made) {
      // From the weapon group's axes to the gun's own, which the made poses are in.
      _gunQuat.multiply(GUN_FROM_GROUP);
      this.holdMade(right, this.made.right, gun.elbowRight, Spine2.turn);
      this.holdMade(left, this.made.left, gun.elbowLeft, Spine2.turn);
      return;
    }
    _handQuat.copy(_gunQuat).multiply(_q.copy(this.grasp.quaternion).invert());
    _wrist.copy(this.grasp.position).multiplyScalar(-scale).applyQuaternion(_handQuat).add(_grip);
    this.solveArm(right, gun.elbowRight, Spine2.turn);

    _contact.copy(_grip).addScaledVector(_barrel, HANDGUARD_FORWARD * scale).addScaledVector(_up, HANDGUARD_UP * scale);
    _n.copy(_right).multiplyScalar(Math.sin(HANDGUARD_ROLL)).addScaledVector(_up, Math.cos(HANDGUARD_ROLL));
    _across.copy(_right).multiplyScalar(Math.cos(HANDGUARD_ROLL)).addScaledVector(_up, -Math.sin(HANDGUARD_ROLL));
    _d.copy(_across).multiplyScalar(Math.cos(HANDGUARD_FINGERS_FORWARD))
      .addScaledVector(_barrel, Math.sin(HANDGUARD_FINGERS_FORWARD));
    if (!palmQuaternion(left, _d, _n, _handQuat)) return;
    _wrist.copy(_contact).addScaledVector(_d, -PALM_CONTACT_ALONG_FINGERS * scale)
      .addScaledVector(_n, -PALM_CONTACT_OFF_PALM * scale);
    this.solveArm(left, gun.elbowLeft, Spine2.turn);
  }

  /** One hand where its made pose has it on the gun at _grip and _gunQuat, the elbow behind the hand for a straight wrist. */
  private holdMade(chain: ArmChain, hold: HandGrip, elbow: readonly number[], chest: THREE.Quaternion): void {
    const side = chain.side === "Right" ? -1 : 1;
    _handQuat.copy(_gunQuat).multiply(hold.turn);
    _wrist.copy(hold.wrist).applyQuaternion(_gunQuat).add(_grip);
    _d.copy(chain.palmD).applyQuaternion(_handQuat);
    _pole.set(elbow[0], elbow[1], elbow[2]).applyQuaternion(chest).normalize().addScaledVector(_d, -STRAIGHT_WRIST_POLE);
    _pole.normalize();
    if (_pole.y > -ELBOW_DOWN) _pole.y = -ELBOW_DOWN;
    if (_pole.x * side < ELBOW_OUT) _pole.x = ELBOW_OUT * side;
    this.reach(chain);
  }

  /** World matrices from the model to both hands, and of nothing else. */
  private updateArmMatrices(): void {
    for (let i = 0; i < this.armPath.length; i += 1) {
      const node = this.armPath[i];
      node.updateMatrix();
      if (node.parent) node.matrixWorld.multiplyMatrices(node.parent.matrixWorld, node.matrix);
      else node.matrixWorld.copy(node.matrix);
    }
  }

  /** _wrist and _handQuat are the target in the body frame. */
  private solveArm(chain: ArmChain, elbow: readonly number[], chest: THREE.Quaternion): void {
    _pole.set(elbow[0], elbow[1], elbow[2]).applyQuaternion(chest);
    this.reach(chain);
  }

  /** The arm to _wrist and _handQuat, its elbow towards _pole, all in the body frame. */
  private reach(chain: ArmChain): void {
    _pole.applyQuaternion(_modelQuat);
    _wrist.multiplyScalar(1 / this.scale).applyMatrix4(this.model.matrixWorld);
    solveArmIK(chain, _wrist, _handQuat.premultiply(_modelQuat), _pole, 1);
  }

  private placeChestCentre(): void {
    this.placeSpine2(_chestCentre).add(_v.copy(this.chestCentre).applyQuaternion(this.spine.Spine2.turn));
  }

  private placeSpine2(out: THREE.Vector3): THREE.Vector3 {
    const { Hips, Spine, Spine1, Spine2 } = this.spine;
    return out.copy(this.hips)
      .add(_v.copy(Spine.offset).applyQuaternion(Hips.turn))
      .add(_v.copy(Spine1.offset).applyQuaternion(Spine.turn))
      .add(_v.copy(Spine2.offset).applyQuaternion(Spine1.turn));
  }
}
