import * as THREE from "three";
import {
  type CharacterModelResult,
  type CharacterAnimPlaybackOptions,
} from "../../src/game/scene/CharacterModel";
import {
  type CharacterClipSet,
  type ClipSetPlan,
  type ForwardGait,
  resolveClipSetPlan,
} from "../../src/game/scene/character-clip-set";
import type { CharacterAnimState } from "../../src/game/scene/scene-constants";
import {
  CROUCH_ENTER_BLEND_SECONDS,
  CROUCH_ENTER_TRANSITION_MS,
  resolveCrouchState,
  resolveRifleJogState,
} from "../../src/game/scene/runtime/locomotion";
import * as poseConstants from "../../src/game/scene/runtime/pose-constants";
import { createStanceSkeleton, measureChestYaw } from "../../src/game/scene/runtime/weapon-stance";
import type { EyePose, MotionDriver, MotionInput } from "./motion";

/**
 * Today's animation, as the game plays it: the same clips, clip picker,
 * crossfades and playback rates (useCharacterModel), and the torso and head
 * turns GameplayRuntime adds after the mixer. GameplayRuntime and
 * PlayerController keep the values below to themselves, so they are repeated
 * here; the lab only shows steady states and single key presses, so the
 * runtime's start, stop and direction-change timers are not.
 */
const DEG = Math.PI / 180;
/** PlayerController: forward diagonals turn the third-person body this far. */
const DIAGONAL_BODY_YAW_OFFSET = 30 * DEG;
const FORWARD_DIAGONAL_BODY_YAW_THRESHOLD = 0.35;
/** PlayerController: the first-person camera. */
const EYE_HEIGHT = 1.4;
const EYE_HEIGHT_CROUCH = 1.08;
const LEAN_CAMERA_OFFSET_X = 0.54;
const LEAN_CAMERA_TILT = 14.4 * DEG;
/** GameplayRuntime: share of the rifle clips' chest twist taken out for pistols. */
const PISTOL_TWIST_REDUCTION = 0.8;

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

type SpinePose = {
  createSpineChain: (model: THREE.Object3D) => { bones: THREE.Bone[] } | null;
  bendSpine: (chain: { bones: THREE.Bone[] }, bend: THREE.Quaternion) => void;
};
/**
 * The Phase 1 branch (rebuild/p1-a) shares lean and aim over three spine bones
 * and leans further; its file is not here before that branch is merged. The lab
 * follows whichever game it is built with: without the file the one waist bone
 * bends, as on staging 810b14f.
 */
const spinePose = Object.values(
  import.meta.glob<SpinePose>("../../src/game/scene/runtime/spine-pose.ts", { eager: true }),
)[0] ?? null;
const optionalAngle = (name: string): number | null => {
  const value = (poseConstants as unknown as Record<string, unknown>)[name];
  return typeof value === "number" ? value : null;
};
const LEAN = optionalAngle("TORSO_LEAN_ANGLE") ?? optionalAngle("UPPER_TORSO_LEAN_ANGLE") ?? 18 * DEG;
const LEAN_FIRST_PERSON = optionalAngle("FP_TORSO_LEAN_ANGLE") ?? LEAN;
/** Phase 1 only: the head leans less than the chest. */
const HEAD_LEAN = optionalAngle("HEAD_LEAN_ANGLE");

export class LegacyMotion implements MotionDriver {
  private readonly mixer: THREE.AnimationMixer;
  private readonly advance: (dt: number) => void;
  private readonly waist: THREE.Object3D | null;
  private readonly head: THREE.Object3D | null;
  private readonly spine: { bones: THREE.Bone[] } | null;
  private readonly skeleton: ReturnType<typeof createStanceSkeleton>;
  private readonly bend = new THREE.Quaternion();
  private readonly part = new THREE.Quaternion();
  private readonly plan: ClipSetPlan = { legs: "rifleIdle", legsRate: 1, upper: null, upperRate: 1 };
  private readonly gait: { gait: ForwardGait } = { gait: "walk" };

  constructor(
    private readonly character: CharacterModelResult,
    private readonly clips: CharacterClipSet,
  ) {
    const model = character.model!;
    this.mixer = model.userData.__mixer as THREE.AnimationMixer;
    // The Phase 1 branch steps its own crossfades together with the mixer.
    const updateAnimation = (character as { updateAnimation?: (dt: number) => void }).updateAnimation;
    this.advance = updateAnimation ?? ((dt) => { this.mixer.update(dt); });
    this.waist = model.getObjectByName("Spine") ?? null;
    this.head = model.getObjectByName("Head") ?? null;
    this.spine = spinePose?.createSpineChain(model) ?? null;
    this.skeleton = createStanceSkeleton(model);
  }

  describe(): string {
    const { legs, legsRate, upper } = this.plan;
    return `${legs}${legsRate === 1 ? "" : ` at ${legsRate.toFixed(2)}x`}${upper ? ` + ${upper}` : ""}`;
  }

  settle(input: MotionInput): void {
    this.request({ ...input, crouchChangedS: 10 });
    // Long steps end every crossfade; then all clips start their cycle together.
    for (let i = 0; i < 4; i += 1) this.advance(1);
    this.mixer.setTime(0);
    this.advance(0);
  }

  step(input: MotionInput, dt: number): void {
    this.request(input);
    this.advance(dt);
  }

  private request(input: MotionInput): void {
    const { command } = input;
    const entering = command.crouched && input.crouchChangedS * 1000 < CROUCH_ENTER_TRANSITION_MS;
    let state: CharacterAnimState;
    if (entering) state = "rifleCrouchEnter";
    else if (command.tier === "still") state = command.crouched ? "crouchIdle" : "rifleAimHold";
    else if (command.crouched) state = resolveCrouchState(command.right, command.forward);
    else if (command.tier === "sprint") state = "rifleRun";
    else state = resolveRifleJogState(command.right, command.forward);
    const options: CharacterAnimPlaybackOptions = {
      groundSpeed: input.speed,
      weaponEquipped: true,
      aiming: false,
      pistol: input.pistol,
      pistolRaised: false,
      fadeDurationSeconds: entering ? CROUCH_ENTER_BLEND_SECONDS : undefined,
    };
    this.character.setAnimState(state, options);
    resolveClipSetPlan({
      state, lowerState: null, upperState: null, groundSpeed: input.speed, armed: true,
      aiming: false, pistol: input.pistol, pistolRaised: false,
    }, this.gait, this.plan);
  }

  bodyYaw({ command, firstPerson }: MotionInput): number {
    // First person locks the body to the aim.
    const diagonal = !firstPerson &&
      command.tier !== "still" &&
      command.forward > FORWARD_DIAGONAL_BODY_YAW_THRESHOLD &&
      Math.abs(command.right) > FORWARD_DIAGONAL_BODY_YAW_THRESHOLD;
    return diagonal ? -Math.sign(command.right) * DIAGONAL_BODY_YAW_OFFSET : 0;
  }

  eye(input: MotionInput, out: EyePose): void {
    out.right = input.lean * LEAN_CAMERA_OFFSET_X;
    out.height = THREE.MathUtils.lerp(EYE_HEIGHT, EYE_HEIGHT_CROUCH, input.crouch);
    out.roll = -input.lean * LEAN_CAMERA_TILT;
  }

  cycleSeconds(): number {
    return (this.clips.get(this.plan.legs)?.duration ?? 1) / this.plan.legsRate;
  }

  private turn(axis: THREE.Vector3, angle: number): void {
    this.bend.premultiply(this.part.setFromAxisAngle(axis, angle));
  }

  adjust(input: MotionInput): void {
    const { command, firstPerson, aimPitch, lean } = input;
    const sprinting = command.tier === "sprint";
    // The aim's offset from the body: the head and torso turn back towards it.
    const aimYaw = -this.bodyYaw(input);
    this.bend.identity();
    const torsoLean = lean * (firstPerson ? LEAN_FIRST_PERSON : LEAN);
    if (this.head) {
      if (HEAD_LEAN !== null) {
        this.head.quaternion.premultiply(this.part.setFromAxisAngle(Z, lean * HEAD_LEAN - torsoLean));
      }
      if (!firstPerson) {
        this.head.quaternion.premultiply(this.part.setFromAxisAngle(Y, aimYaw));
        if (!sprinting) {
          this.head.quaternion.premultiply(
            this.part.setFromAxisAngle(X, -aimPitch * poseConstants.AIM_PITCH_HEAD_FRACTION),
          );
        }
      }
    }
    if (input.pistol) {
      const untwist = -measureChestYaw(this.skeleton) * PISTOL_TWIST_REDUCTION;
      this.turn(Y, untwist);
      this.head?.quaternion.premultiply(this.part.setFromAxisAngle(Y, -untwist));
    }
    if (!firstPerson && !sprinting) {
      const ready = command.tier === "jog" && !command.crouched;
      if (ready) this.turn(Y, poseConstants.RIFLE_READY_YAW_OFFSET);
      this.turn(X, -aimPitch *
        (ready ? poseConstants.RIFLE_READY_PITCH_TORSO_FRACTION : poseConstants.AIM_PITCH_TORSO_FRACTION));
      this.turn(Y, aimYaw * (ready ? 1 : poseConstants.AIM_YAW_TORSO_FRACTION));
    }
    this.turn(Z, torsoLean);
    if (this.spine && spinePose) spinePose.bendSpine(this.spine, this.bend);
    else this.waist?.quaternion.premultiply(this.bend);
  }
}
