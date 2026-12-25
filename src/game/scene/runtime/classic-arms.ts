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
    const { left, right } = this.skeleton;
    if (!left || !right) return 0;
    const { on, crouch, target, shown } = this;
    const sliding = controller.getSlideState().active;
    const grounded = controller.isGrounded();
    this.airFor = grounded ? 0 : this.airFor + dt;
    this.landedFor = grounded ? this.landedFor + dt : 0;
    this.slideFor = sliding ? this.slideFor + dt : 0;
    const flying = this.airFor > 0.08;
    const { x, y } = controller.getMoveInput();
    const moving = controller.isMoving();
    const wants = playing && (
      sliding || flying || this.landedFor < LANDED_SECONDS || controller.isCrouched() ||
      Math.abs(controller.getLeanValue()) > 0.05 || (moving && (y <= 0 || x !== 0) && !controller.isSprinting())
    );
    const wasOff = on.value < 1e-3;
    easeTowards(on, wants ? 1 : 0, wants ? ON_SECONDS : OFF_SECONDS, dt);
    if (wasOff && !wants) {
      setEased(on, 0);
      for (const one of this.bones) restore(one);
      return 0;
    }

    if (sliding) slideArms(target, this.slideFor);
    else if (flying) flyArms(target, controller.getVerticalVelocity() > 0 ? 1 : 0, 0, 0, 0);
    else {
      const down = easeTowards(crouch, controller.isCrouched() ? 1 : 0, POSE_SECONDS, dt);
      if (moving) this.swing(controller, down, Math.abs(x), y < 0 ? -1 : 1);
      else hangArms(target, down, 0);
    }
    const part = wasOff ? 1 : 1 - Math.exp(-dt * Math.LN2 / POSE_SECONDS);
    for (let i = 0; i < 2; i += 1) for (const key of ARM_KEYS) shown[i][key] += (target.arms[i][key] - shown[i][key]) * part;

    for (const one of this.bones) restore(one);
    left.upper.updateMatrixWorld(true);
    right.upper.updateMatrixWorld(true);
    const share = Math.min(1, Math.max(0, on.value));
    if (getChestFrame(this.skeleton, _chest, _chestTurn)) {
      poseFreeArm(left, shown[0], _chestTurn, share);
      poseFreeArm(right, shown[1], _chestTurn, share);
    }
    for (const { bone, written } of this.bones) written.copy(bone.quaternion);
    return share;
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
