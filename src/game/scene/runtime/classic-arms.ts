import * as THREE from "three";
import { easeTowards, createEased, setEased } from "../../anim/ease";
import { flyArms, hangArms, poseFreeArm, slideArms, type SwingInput, swingArms } from "../../anim/free-arms";
import type { ArmPose } from "../../anim/human-pose";
import type { PlayerControllerApi } from "../../PlayerController";
import { getChestFrame, type StanceSkeleton } from "./weapon-stance";

/**
 * "Character motion: Classic" with empty hands. Several of the clips hold a rifle that
 * is not there: the slide, the air, a landing, a crouch, a run to the side or back, a
 * peek. In these the arms of the new motion lie over the clip's; the rest of the body and
 * all other moves are the clip's own.
 */

const ON_SECONDS = 0.08;
const OFF_SECONDS = 0.1;
/** Half the time from one of these poses into the next. */
const POSE_SECONDS = 0.055;
/** A step down is no flight yet (seconds). */
const AIR_SECONDS = 0.08;
/** The clip of a landing runs on this long on the ground (seconds). */
const LANDED_SECONDS = 0.45;
/** Both feet this far apart along the way are at the end of a step (metres). */
const HALF_STEP = 0.32;
const LOWEST_CROUCH = 0.8;

type Bone = { bone: THREE.Object3D; base: THREE.Quaternion; written: THREE.Quaternion };

export class ClassicArms {
  private readonly bones: Bone[] = [];
  private readonly feet: THREE.Object3D[] = [];
  private readonly on = createEased();
  private readonly crouch = createEased();
  private readonly target = { arms: [emptyArm(), emptyArm()] as [ArmPose, ArmPose] };
  private readonly shown: [ArmPose, ArmPose] = [emptyArm(), emptyArm()];
  private readonly steps: SwingInput = { phase: 0, way: 1, sideways: 0, walk: 0, dash: 0, crouch: 0, firstPerson: false };
  private airFor = 0;
  private landedFor = 1e9;
  private slideFor = 0;
  /** This much of the arms was ours when a gun came into the hands. */
  private handed = 0;

  constructor(model: THREE.Object3D, private readonly skeleton: StanceSkeleton) {
    for (const chain of [skeleton.left, skeleton.right]) {
      if (!chain) continue;
      for (const bone of [chain.upper, chain.fore, chain.hand]) {
        this.bones.push({ bone, base: bone.quaternion.clone(), written: new THREE.Quaternion(0, 0, 0, 0) });
      }
    }
    model.traverse((child) => {
      if ((child as THREE.Bone).isBone && /(Left|Right)Foot$/.test(child.name)) this.feet.push(child);
    });
    this.feet.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** After the clips, with current matrices. Returns how much of the arms is ours (0-1), for the fingers. */
  update(controller: PlayerControllerApi, playing: boolean, dt: number): number {
    const { on } = this;
    this.handed = 0;
    this.stepTimes(controller, dt);
    const { x, y } = controller.getMoveInput();
    const moving = controller.isMoving();
    const wants = playing && (
      this.slideFor > 0 || this.airFor > AIR_SECONDS || this.landedFor < LANDED_SECONDS || controller.isCrouched() ||
      Math.abs(controller.getLeanValue()) > 0.05 || (moving && (y <= 0 || x !== 0) && !controller.isSprinting())
    );
    const wasOff = on.value < 1e-3;
    easeTowards(on, wants ? 1 : 0, wants ? ON_SECONDS : OFF_SECONDS, dt);
    if (wasOff && !wants) {
      setEased(on, 0);
      for (const one of this.bones) restore(one);
      return 0;
    }
    this.stepPose(controller, wasOff, dt);
    const share = Math.min(1, Math.max(0, on.value));
    this.lay(share, share);
    return share;
  }

  /**
   * In place of `update` while a gun is in the hands, before the arms are solved: the empty arms
   * stay under the gun's hold until it has them, or the hands would drop to the clip's first.
   * Returns how much of the hold there is by now (0-1), or null: nothing to hand over.
   * From outside the left hand comes to the gun later, and goes by way of the clip.
   */
  handOver(controller: PlayerControllerApi, firstPerson: boolean, dt: number): number | null {
    const { on } = this;
    this.stepTimes(controller, dt);
    if (on.value < 1e-3) return null;
    if (this.handed === 0) {
      this.handed = Math.min(1, on.value);
      // Still on their way into a pose they would go on into it, and the hands turn back.
      setEased(on, this.handed);
    }
    easeTowards(on, 0, OFF_SECONDS, dt);
    if (on.value < 1e-3) {
      setEased(on, 0);
      for (const one of this.bones) restore(one);
      return null;
    }
    this.stepPose(controller, false, dt);
    this.lay(firstPerson ? this.handed : Math.min(this.handed, on.value), this.handed);
    return 1 - on.value / this.handed;
  }

  private stepTimes(controller: PlayerControllerApi, dt: number): void {
    const grounded = controller.isGrounded();
    this.airFor = grounded ? 0 : this.airFor + dt;
    this.landedFor = grounded ? this.landedFor + dt : 0;
    this.slideFor = controller.getSlideState().active ? this.slideFor + dt : 0;
  }

  /** `fresh`: nothing was shown, so it starts in the pose. */
  private stepPose(controller: PlayerControllerApi, fresh: boolean, dt: number): void {
    const { crouch, target, shown } = this;
    const { x, y } = controller.getMoveInput();
    if (this.slideFor > 0) slideArms(target, this.slideFor);
    else if (this.airFor > AIR_SECONDS) flyArms(target, controller.getVerticalVelocity() > 0 ? 1 : 0, 0, 0, 0);
    else {
      const down = easeTowards(crouch, controller.isCrouched() ? 1 : 0, POSE_SECONDS, dt);
      if (controller.isMoving()) this.swing(controller, down, Math.abs(x), y < 0 ? -1 : 1);
      else hangArms(target, down, 0);
    }
    const part = fresh ? 1 : 1 - Math.exp(-dt * Math.LN2 / POSE_SECONDS);
    for (let i = 0; i < 2; i += 1) for (const key of ARM_KEYS) shown[i][key] += (target.arms[i][key] - shown[i][key]) * part;
  }

  /** Puts the shown pose on the bones, over the clip's, by a share for each arm. */
  private lay(leftShare: number, rightShare: number): void {
    const { shown } = this;
    const { left, right } = this.skeleton;
    if (!left || !right) return;
    for (const one of this.bones) restore(one);
    left.upper.updateMatrixWorld(true);
    right.upper.updateMatrixWorld(true);
    if (getChestFrame(this.skeleton, _chest, _chestTurn)) {
      poseFreeArm(left, shown[0], _chestTurn, leftShare);
      poseFreeArm(right, shown[1], _chestTurn, rightShare);
    }
    for (const { bone, written } of this.bones) written.copy(bone.quaternion);
  }

  /** The clip has the legs: the arms go by how far its feet are apart. */
  private swing(controller: PlayerControllerApi, crouch: number, sideways: number, way: 1 | -1): void {
    const { steps, feet } = this;
    let apart = 0;
    if (feet.length === 2) {
      const yaw = controller.getBodyYaw();
      _left.setFromMatrixPosition(feet[0].matrixWorld).sub(_right.setFromMatrixPosition(feet[1].matrixWorld));
      // Along the way of a side step too: the feet pass each other there.
      apart = Math.abs(_left.x * Math.sin(yaw) + _left.z * Math.cos(yaw)) > Math.abs(_left.x * Math.cos(yaw) - _left.z * Math.sin(yaw))
        ? _left.x * Math.sin(yaw) + _left.z * Math.cos(yaw)
        : 0;
    }
    // swingArms has the left arm in front at -cos(phase) = 1, across from the left foot.
    steps.phase = Math.acos(THREE.MathUtils.clamp(apart / HALF_STEP, -1, 1)) / (Math.PI * 2);
    steps.way = 1;
    steps.sideways = sideways;
    steps.walk = way === 1 && controller.getMovementTier() === "walk" ? 1 : 0;
    steps.crouch = crouch * LOWEST_CROUCH;
    swingArms(this.target, steps);
  }
}

const ARM_KEYS = ["swing", "out", "turn", "bend", "palm"] as const;
const emptyArm = (): ArmPose => ({ swing: 0, out: 0, turn: 0, bend: 0, palm: 0 });

/** A clip writes only what changes, so what is on the bone may still be our own. */
function restore({ bone, base, written }: Bone): void {
  if (bone.quaternion.equals(written)) bone.quaternion.copy(base);
  else base.copy(bone.quaternion);
}

const _chest = new THREE.Vector3();
const _chestTurn = new THREE.Quaternion();
const _left = new THREE.Vector3();
const _right = new THREE.Vector3();
