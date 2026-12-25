import * as THREE from "three";
import type { CharacterDefinition } from "../../src/game/characters";
import type { LoadedGun } from "../../src/game/scene/WeaponModels";
import { CHARACTER_YAW_OFFSET } from "../../src/game/scene/scene-constants";
import {
  createFirstPersonBody,
  type FirstPersonBody,
  placeFirstPersonBody,
  updateFirstPersonBodyMaterials,
  updateFirstPersonHeadPivot,
} from "../../src/game/scene/runtime/fp-body";
import {
  applyStanceArmIK,
  beginStanceFrame,
  computeGunHandTargets,
  computePistolPose,
  createGunHandTargets,
  createStanceSkeleton,
  fitGunToReach,
  getChestFrame,
  resetStanceArmStretch,
  type StanceSkeleton,
  swingGunToReach,
  turnChestForReach,
} from "../../src/game/scene/runtime/weapon-stance";
import { GripFingers } from "../../src/game/scene/runtime/grip-fingers";
import {
  createWeaponHandAttach,
  type LoadoutGunModels,
  updateCharacterWeaponMesh,
  type WeaponHandAttach,
  type WeaponStancePlacement,
} from "../../src/game/scene/runtime/weapon-visuals";
import { DEFAULT_GAME_SETTINGS } from "../../src/game/settings/settings-storage";
import { WeaponSystem } from "../../src/game/Weapon";
import { createGunParts } from "../../src/game/weapons/gun-parts";
import { isShoulderedStance } from "../../src/game/weapons/stances";
import type { EyePose, MotionDriver, MotionInput } from "./motion";
import { LabPlayer } from "./player";
import type { LabState } from "./states";

/** PlayerController's easing rates (1/s). */
const LEAN_RATE = 10;
const CROUCH_RATE = 14;
const AIM_RATE = 15;
const EYE_FORWARD = 0.06;
/** GameplayRuntime: gun carry easing and reach limits. */
const SPRINT_RATE = 10;
const FP_SPRINT_RATE = 6;
const HEAVY_HIP_MAX_PULL = 0.25;
const THIRD_PERSON_MAX_PULL = 0.3;
const THIRD_PERSON_REACH_SHARE = 0.98;
const THIRD_PERSON_MAX_SWING = THREE.MathUtils.degToRad(50);
const FIRST_PERSON_NEAR = 0.05;
/** The motion advances in steps no longer than one 60 Hz frame. */
const MAX_STEP = 1 / 60;
/** Long enough for the stance code's smoothing to arrive in one step. */
const SETTLE_DT = 10;
const UP = new THREE.Vector3(0, 1, 0);

/** A second copy of a loaded gun: the game keeps one per id, the lab holds several. */
function copyGun(gun: LoadedGun): LoadedGun {
  const hand = gun.hand.clone(true);
  const root = hand.children[0] as THREE.Group;
  return { ...gun, hand, rig: { ...gun.rig, root, opticBody: [] }, parts: createGunParts(root, gun.id) };
}

type BonePose = { bone: THREE.Bone; position: THREE.Vector3; quaternion: THREE.Quaternion };

/**
 * One character with one motion, worn either as others see it (third person)
 * or as the player wears it (first person: placed under the camera, the gun
 * held on the view). Everything after the motion runs through the game's own
 * gun placement and arm code, in GameplayRuntime's order.
 */
export class LabRig {
  readonly group = new THREE.Group();
  /** The game's player group: turned by the body yaw, moved under the camera in first person. */
  readonly body = new THREE.Group();
  readonly camera: THREE.PerspectiveCamera;
  readonly bones: THREE.Bone[] = [];
  readonly velocity = new THREE.Vector3();
  /** How far the player has gone, lab world: over the ground, and up. */
  readonly travelled = new THREE.Vector3();
  /** Height of the ground under him. */
  ground = 0;
  /** Seconds into the state. */
  time = 0;

  private readonly gunGroup = new THREE.Group();
  private readonly guns: LoadoutGunModels = { slotA: null, slotB: null };
  private readonly weapon = new WeaponSystem();
  private readonly skeleton: StanceSkeleton;
  private readonly fpBody: FirstPersonBody | null;
  /** The fingers of empty hands. */
  private readonly fingers: GripFingers;
  private readonly attach: WeaponHandAttach | null;
  private readonly hand: THREE.Object3D | null;
  private readonly motionPose: BonePose[] = [];
  private readonly targets = createGunHandTargets();
  private readonly eyePose: EyePose = { right: 0, height: 1.4, roll: 0 };
  private readonly forward = new THREE.Vector3();
  private readonly lookAt = new THREE.Vector3();
  private readonly player = new LabPlayer();
  private readonly anchor = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  private readonly chestPosition = new THREE.Vector3();
  private readonly chestQuaternion = new THREE.Quaternion();
  private readonly pistolPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  private readonly placement: WeaponStancePlacement = {
    pistolPose: null, chestQuaternion: null, holster: null, firstPersonSprint: 0, step: new THREE.Vector3(),
  };
  private sprint = 0;
  private fpSprint = 0;
  private wasCrouched = false;
  private state: LabState | null = null;
  private readonly input: MotionInput;

  constructor(
    readonly model: THREE.Object3D,
    readonly driver: MotionDriver,
    definition: CharacterDefinition,
    readonly firstPerson: boolean,
  ) {
    this.camera = new THREE.PerspectiveCamera(DEFAULT_GAME_SETTINGS.fov, 16 / 9, FIRST_PERSON_NEAR, 200);
    this.input = {
      command: {
        right: 0, forward: 0, tier: "still", crouched: false, lean: 0, aiming: false, jump: false, aimYaw: 0, empty: false, ground: 0,
      },
      speed: 0, velocityRight: 0, velocityForward: 0, crouchChangedS: 10, crouch: 0, lean: 0, aim: 0, aimPitch: 0,
      aimYaw: 0, grounded: true, verticalSpeed: 0, sliding: false, firstPerson, pistol: false,
    };
    this.body.add(model);
    this.group.add(this.body, this.gunGroup);
    model.traverse((child) => {
      const bone = child as THREE.Bone;
      if (!bone.isBone) return;
      this.bones.push(bone);
      this.motionPose.push({ bone, position: bone.position.clone(), quaternion: bone.quaternion.clone() });
    });
    this.skeleton = createStanceSkeleton(model);
    this.fpBody = firstPerson ? createFirstPersonBody(model) : null;
    this.fingers = new GripFingers(model, null);
    this.attach = definition.weaponAttach ? createWeaponHandAttach(definition.weaponAttach) : null;
    this.hand = model.getObjectByName("RightHand") ?? null;
  }

  setGun(gun: LoadedGun | null): void {
    this.gunGroup.clear();
    this.guns.slotA = gun ? copyGun(gun) : null;
    if (this.guns.slotA) this.gunGroup.add(this.guns.slotA.hand);
    this.input.pistol = gun !== null && !isShoulderedStance(gun.stance);
    this.state = null;
  }

  /** Look pitch, radians. Takes effect with the next pose. */
  setPitch(pitch: number): void {
    if (this.input.aimPitch === pitch) return;
    this.input.aimPitch = pitch;
    this.state = null;
  }

  /** Which way the held gun points, in the lab's world. */
  barrel(out: THREE.Vector3): THREE.Vector3 {
    return out.set(1, 0, 0).applyQuaternion(this.gunGroup.quaternion);
  }

  /** Where the held gun is in the aim frame: from the eye for the player's own body, else from the player's feet. */
  gunPlace(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.gunGroup.position).sub(this.firstPerson ? this.camera.position : this.body.position)
      .applyAxisAngle(UP, -this.input.aimYaw);
  }

  /** Where the player looks, radians, + left. */
  get aimYaw(): number {
    return this.input.aimYaw;
  }

  /** Seconds after which the state repeats. */
  period(): number {
    return this.state?.duration ?? this.driver.cycleSeconds();
  }

  start(state: LabState): void {
    this.state = state;
    const command = state.command(0);
    this.time = 0;
    this.wasCrouched = command.crouched;
    Object.assign(this.input, {
      command, crouchChangedS: 10,
      crouch: command.crouched ? 1 : 0, lean: command.lean, aim: command.aiming ? 1 : 0,
    });
    this.sprint = this.fpSprint = command.tier === "sprint" ? 1 : 0;
    if (state.duration === null) this.player.hold(command, state.speed);
    else this.player.start(command);
    this.travelled.set(0, command.ground, 0);
    this.passPlayer();
    this.restoreMotion();
    resetStanceArmStretch(this.skeleton);
    this.driver.settle(this.input);
    this.captureMotion();
    // The hand code eases a few small turns; let them arrive.
    this.pose(SETTLE_DT);
    this.pose(SETTLE_DT);
  }

  /**
   * Brings the character to `time` seconds into the state and poses it.
   * Forward it plays on; backward it starts over, so a frame looks the same
   * however it was reached. `settleHands` skips the easing of the hand code,
   * whose memory is shared by every rig on the page.
   */
  seek(state: LabState, time: number, settleHands = true): void {
    if (this.state !== state) this.start(state);
    const period = this.period();
    // A repeating state's time runs on; a scene's starts over with the scene.
    const end = state.duration === null ? time : THREE.MathUtils.euclideanModulo(time, period);
    let span = end - this.time;
    if (span < -1e-6 || span > period + 1) {
      this.start(state);
      span = THREE.MathUtils.euclideanModulo(time, period);
    }
    const steps = Math.ceil((span - 1e-9) / MAX_STEP);
    for (let i = 0; i < steps; i += 1) this.advance(span / steps);
    this.time = end;
    this.pose(settleHands ? SETTLE_DT : Math.max(span, 0));
  }

  private advance(dt: number): void {
    const { input } = this;
    this.time += dt;
    // The command at the start of the step, as a key read at the top of a frame.
    input.command = this.state!.command(this.time - dt);
    const { lean, tier } = input.command;
    if (this.state!.duration !== null) {
      this.player.step(input.command, dt);
      this.passPlayer();
    }
    const { crouched } = this.player;
    this.travelled.addScaledVector(this.velocity, dt).setY(this.player.height);
    input.crouchChangedS = crouched === this.wasCrouched ? input.crouchChangedS + dt : 0;
    this.wasCrouched = crouched;
    input.crouch = THREE.MathUtils.damp(input.crouch, crouched ? 1 : 0, CROUCH_RATE, dt);
    input.lean = THREE.MathUtils.damp(input.lean, lean, LEAN_RATE, dt);
    input.aim = THREE.MathUtils.damp(input.aim, input.command.aiming ? 1 : 0, AIM_RATE, dt);
    this.sprint = THREE.MathUtils.damp(this.sprint, tier === "sprint" ? 1 : 0, SPRINT_RATE, dt);
    this.fpSprint = THREE.MathUtils.damp(this.fpSprint, tier === "sprint" ? 1 : 0, FP_SPRINT_RATE, dt);
    this.restoreMotion();
    resetStanceArmStretch(this.skeleton);
    this.driver.step(input, dt);
    this.captureMotion();
  }

  private passPlayer(): void {
    const { input, player, velocity } = this;
    velocity.set(player.velocity.x, 0, player.velocity.y);
    const { aimYaw, ground } = input.command;
    const sin = Math.sin(aimYaw);
    const cos = Math.cos(aimYaw);
    input.speed = velocity.length();
    input.velocityRight = velocity.x * cos - velocity.z * sin;
    input.velocityForward = -velocity.x * sin - velocity.z * cos;
    input.aimYaw = aimYaw;
    input.grounded = player.grounded;
    input.verticalSpeed = player.verticalSpeed;
    input.sliding = player.sliding;
    this.ground = ground;
  }

  private restoreMotion(): void {
    for (const entry of this.motionPose) {
      entry.bone.position.copy(entry.position);
      entry.bone.quaternion.copy(entry.quaternion);
    }
  }

  private captureMotion(): void {
    for (const entry of this.motionPose) {
      entry.position.copy(entry.bone.position);
      entry.quaternion.copy(entry.bone.quaternion);
    }
  }

  private pose(handDt: number): void {
    const { input, driver, camera, body } = this;
    this.restoreMotion();
    resetStanceArmStretch(this.skeleton);
    const { aimYaw, aimPitch } = input;
    const height = this.travelled.y;
    body.position.set(0, height, 0);
    body.rotation.set(0, aimYaw + driver.bodyYaw(input) + CHARACTER_YAW_OFFSET, 0);
    driver.adjust?.(input);

    driver.eye(input, this.eyePose);
    const { right } = this.eyePose;
    this.forward.set(-Math.sin(aimYaw) * Math.cos(aimPitch), Math.sin(aimPitch), -Math.cos(aimYaw) * Math.cos(aimPitch));
    camera.position.set(right * Math.cos(aimYaw), height + this.eyePose.height, -right * Math.sin(aimYaw))
      .addScaledVector(this.forward, EYE_FORWARD);
    camera.lookAt(this.lookAt.copy(camera.position).add(this.forward));
    camera.rotateZ(this.eyePose.roll);
    camera.updateMatrixWorld(true);

    body.updateMatrixWorld(true);
    if (this.fpBody) placeFirstPersonBody(this.fpBody, body, camera, input.aimPitch, 1);
    this.placeGun(handDt);
    this.group.updateMatrixWorld(true);
  }

  private placeGun(handDt: number): void {
    const { guns, skeleton, attach, hand, gunGroup, camera, placement, targets, firstPerson } = this;
    const { empty, tier } = this.input.command;
    gunGroup.visible = !empty;
    if (empty) {
      this.fingers.loose(0, tier === "sprint" ? 1 : 0, 1, handDt);
      return;
    }
    this.fingers.release();
    const gun = guns.slotA;
    if (!gun || !attach || !hand) return;
    const scale = this.model.scale.x;
    const now = performance.now();
    hand.getWorldPosition(this.anchor.position);
    hand.getWorldQuaternion(this.anchor.quaternion);
    const shouldered = isShoulderedStance(gun.stance);
    placement.firstPersonSprint = this.fpSprint * this.fpSprint * (3 - 2 * this.fpSprint);
    placement.chestQuaternion = getChestFrame(skeleton, this.chestPosition, this.chestQuaternion)
      ? this.chestQuaternion
      : null;
    placement.pistolPose = !shouldered && !firstPerson && computePistolPose(
        skeleton, camera.quaternion, this.input.aim, this.sprint, scale, this.pistolPose.position, this.pistolPose.quaternion,
      )
      ? this.pistolPose
      : null;
    updateCharacterWeaponMesh(
      gunGroup, guns, null, this.weapon.getSwitchState(now), this.anchor,
      DEFAULT_GAME_SETTINGS.weaponAlignment, firstPerson, firstPerson ? this.input.aim : 0, camera, "slotA", firstPerson, attach, scale,
      placement,
    );
    beginStanceFrame(handDt);
    gunGroup.updateMatrixWorld(true);
    computeGunHandTargets(skeleton, gun, gunGroup, attach, scale, null, targets);
    if (firstPerson) {
      this.forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      fitGunToReach(skeleton, gun, gunGroup, attach, scale, null, this.forward, 1 - this.input.aim, targets);
      turnChestForReach(skeleton, targets);
    } else {
      const heavy = gun.stance === "heavy";
      this.forward.set(1, 0, 0).applyQuaternion(gunGroup.quaternion);
      fitGunToReach(
        skeleton, gun, gunGroup, attach, scale, null, this.forward, 1, targets,
        heavy ? HEAVY_HIP_MAX_PULL : THIRD_PERSON_MAX_PULL, heavy ? undefined : THIRD_PERSON_REACH_SHARE,
      );
      if (shouldered) swingGunToReach(skeleton, gun, gunGroup, attach, scale, null, targets, THIRD_PERSON_MAX_SWING);
    }
    const keepElbows = !firstPerson && shouldered ? (gun.stance === "heavy" ? 0.3 : 1) : 0;
    applyStanceArmIK(skeleton, gun.stance, targets, 1, 1, keepElbows);
  }

  /** The head is taken away only for the player's own view. */
  setHeadHidden(hidden: boolean): void {
    if (!this.fpBody) return;
    updateFirstPersonBodyMaterials(this.fpBody, hidden ? 1 : 0, true, 0);
    updateFirstPersonHeadPivot(this.fpBody);
  }
}
