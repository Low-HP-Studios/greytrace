import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import { HumanBody } from "../../anim/human-body";
import { HumanMotion, type HumanMotionInput } from "../../anim/human-motion";
import { RelaxedStand } from "../../anim/relaxed-stand";
import { StanceEasing, type StanceKeys } from "../../anim/stance-easing";
import { type GunGrip, gripTurns } from "../../weapons/grips";
import { gameNow } from "../../game-clock";
import { firstFrameTurns, KeptPose } from "./kept-pose";
import type { TargetAnimLod } from "./target-anim-lod";
import { FlinchPose, type TargetFlinch } from "./target-flinch";
import type { WeaponHandAttach } from "./weapon-visuals";

/**
 * The bots' and the range dummies' side of our own body motion (src/game/anim),
 * for the setting "Character motion: New". Every character has one motion of its
 * own, stepped at the rate target-anim-lod.ts gives it.
 *
 * `step` only takes the request: the pose goes on the bones when the scene is
 * about to be drawn (`lod.pose`). Until then the bones, and the hitboxes on them,
 * are where the player last saw them, which is where his shot of this frame goes.
 */

/** The hand on the grip and the fingers, and the whole arm where it holds nothing. */
const FINGERS = /Hand(Thumb|Index|Middle|Ring|Pinky)\d/;
const ARMS = /^(Left|Right)(Shoulder|Arm|ForeArm|Hand)/;

/** Faster than this the run carries the gun across the body (m/s). */
const SPRINT_SPEED = 6.3;
/** From the pose a hit found the body in into the fall (seconds). */
const FALL_SECONDS = 0.16;

/** What a bot does, as bot-brain.ts has it. */
export type BotState = {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  crouch: boolean;
  /** Runs where it looks; otherwise it faces the player. */
  faceMove: boolean;
};

/** What bots and dummies share: the way over from our own motion to the death clip. */
class TargetMotion {
  /** The pose the hit found, and the clip's own one, put back before that goes on. */
  private readonly hit: KeptPose;
  private readonly clip: KeptPose;
  /** Seconds since the hit; null when nothing of the pose is left to see. */
  private seconds: number | null = null;
  private laid = false;

  constructor(body: HumanBody, protected readonly lod: TargetAnimLod, protected readonly flinch: TargetFlinch) {
    body.bender = new FlinchPose(body, flinch);
    this.hit = new KeptPose(body.bones);
    this.clip = new KeptPose(body.bones);
  }

  reset(): void {
    this.seconds = null;
    this.laid = false;
    this.flinch.clear();
  }

  /** Hit: from here on the death clip moves the bones. */
  fall(): void {
    this.lod.pose = null;
    this.hit.keep();
    this.flinch.clear();
    this.seconds = 0;
    this.laid = false;
  }

  /** One frame of the death clip. */
  stepFall(mixer: THREE.AnimationMixer, dt: number): void {
    this.lod.frozen = false;
    // The clip writes only what changes, so the bones have to be as it left them.
    if (this.laid) this.clip.restore();
    this.laid = false;
    mixer.update(dt);
    if (this.seconds === null) return;
    this.seconds += dt;
    if (this.seconds >= FALL_SECONDS) {
      this.seconds = null;
      return;
    }
    this.clip.keep();
    this.hit.lay(1 - smoothstep(this.seconds / FALL_SECONDS));
    this.laid = true;
  }
}

export class BotMotion extends TargetMotion {
  private readonly motion: HumanMotion;
  private readonly easing = new StanceEasing();
  private readonly keys: StanceKeys = { crouch: 0, lean: 0, sprint: 0, aim: 0 };
  private readonly input: HumanMotionInput = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false, crouch: 0, lean: 0,
    sprint: 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: 0, pistol: 0, empty: 0,
  };
  private lastX = 0;
  private lastZ = 0;
  private dt = 0;

  /** `rifle`: a clip of this body with a rifle in the hands, for its fingers, unless its gun has a `made` hold. */
  constructor(model: THREE.Object3D, attach: WeaponHandAttach, rifle: THREE.AnimationClip, made: GunGrip | null, lod: TargetAnimLod, flinch: TargetFlinch) {
    const body = new HumanBody(model, attach, made ? gripTurns(made) : firstFrameTurns(rifle, FINGERS), true, made);
    super(body, lod, flinch);
    this.motion = new HumanMotion(body);
  }

  /** A new life, or the first frame with this motion: it stands in its pose at once. */
  start(bot: BotState): void {
    this.reset();
    this.lastX = bot.x;
    this.lastZ = bot.z;
    this.press(bot);
    this.easing.snap(this.keys);
    this.motion.reset();
  }

  /** `dt`: the time since the last step, with everything the bot did in it. */
  step(bot: BotState, dt: number): void {
    const { input, easing, lod } = this;
    this.press(bot);
    easing.step(this.keys, dt);
    // How it really went, so the feet stay where they are on the ground at any rate.
    const rate = dt > 0 ? 1 / dt : 0;
    const x = (bot.x - this.lastX) * rate;
    const z = (bot.z - this.lastZ) * rate;
    this.lastX = bot.x;
    this.lastZ = bot.z;
    const sin = Math.sin(bot.yaw);
    const cos = Math.cos(bot.yaw);
    input.velocityRight = x * cos - z * sin;
    input.velocityForward = -x * sin - z * cos;
    input.aimYaw = bot.yaw;
    input.crouch = easing.crouch;
    input.sprint = easing.sprint;
    input.aim = easing.aim;
    this.dt = dt;
    if (this.flinch.on) this.flinch.take(gameNow());
    lod.pose = this.pose;
  }

  private press(bot: BotState): void {
    const { keys } = this;
    keys.crouch = bot.crouch ? 1 : 0;
    keys.sprint = bot.faceMove && !bot.crouch && bot.speed > SPRINT_SPEED ? 1 : 0;
    keys.aim = bot.faceMove ? 0 : 1;
  }

  private readonly pose = (): void => {
    this.motion.update(this.input, this.dt);
  };
}

/** A range dummy: it stands at ease with empty hands. */
export class DummyMotion extends TargetMotion {
  private readonly stand: RelaxedStand;
  private dt = 0;

  /** `idle`: a clip of this body with empty hands, for how its arms hang. */
  constructor(model: THREE.Object3D, idle: THREE.AnimationClip, offset: number, lod: TargetAnimLod, flinch: TargetFlinch) {
    const body = new HumanBody(model, null, firstFrameTurns(idle, ARMS), true);
    super(body, lod, flinch);
    this.stand = new RelaxedStand(body, offset);
  }

  step(dt: number): void {
    this.dt = dt;
    if (this.flinch.on) this.flinch.take(gameNow());
    this.lod.pose = this.pose;
  }

  private readonly pose = (): void => {
    this.stand.update(this.dt);
  };
}
