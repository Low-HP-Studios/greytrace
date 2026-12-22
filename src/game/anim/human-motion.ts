import * as THREE from "three";
import { cycleSeconds, type Gait, GaitLegs, gaitTrunk, type Heading } from "./gait";
import { createGait, mixGait } from "./gait-presets";
import { type HumanBody, rollAnkle } from "./human-body";
import { createHumanPose, type HumanPose } from "./human-pose";

/**
 * Our own body motion, made by code: idle, jog, sprint and crouch walk in every
 * direction, crouching, and the peek. One request of plain numbers in, one pose
 * out; the same for the first-person body, other players and bots.
 */
export type HumanMotionInput = {
  /** Ground velocity in the aim frame, m/s. */
  velocityRight: number;
  velocityForward: number;
  /** 0 standing, 1 crouched; -1 peeking left, 1 right. Already eased. */
  crouch: number;
  lean: number;
  /** 0 jog, 1 sprint. Already eased. */
  sprint: number;
  /** Radians, + up. */
  aimPitch: number;
  /** The player's own body: less bounce, because the camera rides on its head. */
  firstPerson: boolean;
  pistol: boolean;
};

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const { lerp } = THREE.MathUtils;

/** Slower than this is standing (m/s). */
const STILL_SPEED = 0.05;
/** The head joint sits this far behind the middle of the player. */
const HEAD_Z = -0.012;

/** A breath, and a slow shift of the weight from foot to foot. Whole breaths fit into one shift. */
const IDLE_SECONDS = 8;
const BREATHS = 2;

/** Standing, left foot forward; crouched, the right foot has stepped back and stands on its ball. */
const STAND = {
  hipHeight: 0.962, hipYaw: -20 * DEG, chestYaw: -20 * DEG, hipLean: 4 * DEG, chestLean: 8 * DEG,
  left: { x: 0.165, z: 0.075, yaw: 5 * DEG, pitch: 0 },
  right: { x: -0.165, z: -0.215, yaw: -34 * DEG, pitch: 0 },
};
const CROUCH = {
  hipHeight: 0.635, hipYaw: -20 * DEG, chestYaw: -20 * DEG, hipLean: 12 * DEG, chestLean: 24 * DEG,
  left: { x: 0.155, z: 0.09, yaw: 6 * DEG, pitch: 0 },
  right: { x: -0.15, z: -0.36, yaw: -16 * DEG, pitch: 50 * DEG },
};
/** ... lifted this much on its way (metres). */
const STEP_LIFT = 0.035;

/** The peek, fully out. The hips' own way over follows from the head and the bend. */
export const PEEK_TRAVEL = 0.4;
const PEEK = {
  hipTilt: 10 * DEG, chestTilt: 32 * DEG, headTilt: 13 * DEG,
  hipYaw: 3 * DEG, chestYaw: 4 * DEG, drop: 0.028, crouchDrop: -0.01, front: 2 * DEG,
  /** Heel of the foot the weight leaves. */
  heel: 20 * DEG,
};

/** Hips and feet turn towards the travel by these shares of its angle. */
const HIP_SHARE = 0.68;
const LEG_SHARE = 0.9;
/** Beyond this angle from straight ahead the body runs backwards. */
const BACKWARD_FROM = 112 * DEG;
/** The rifle keeps the right shoulder back; a run to the right leaves it there, to the left squares it. */
const CHEST_YAW = -16 * DEG;
const CHEST_FOLLOW = 0.2;

export class HumanMotion {
  readonly pose = createHumanPose();
  readonly gait: Gait = createGait();
  /** Cycle of the steps, 0 the left foot landing; and of the idle. */
  phase = 0;
  idle = 0;
  private readonly scratch = createHumanPose();
  private readonly gaitScratch: Gait = createGait();
  private readonly heading: Heading = { x: 0, z: 1, speed: 0, way: 1, legYaw: 0, hipYaw: 0, chestYaw: 0 };
  private readonly legs: GaitLegs;
  private readonly ankle = new THREE.Vector3();
  private readonly mean: Gait = createGait();
  private input: HumanMotionInput | null = null;
  private moving = false;
  private sink = 0;

  constructor(private readonly body: HumanBody) {
    this.legs = new GaitLegs(body);
  }

  /** Seconds until the pose repeats while nothing changes. */
  cycleSeconds(): number {
    return this.moving ? cycleSeconds(this.gait, this.heading.speed) : IDLE_SECONDS;
  }

  reset(): void {
    this.phase = 0;
    this.idle = 0;
  }

  update(input: HumanMotionInput, dt: number): void {
    this.input = input;
    const speed = Math.hypot(input.velocityRight, input.velocityForward);
    this.moving = speed > STILL_SPEED;
    if (this.moving) {
      this.steer(input, speed);
      this.phase = (this.phase + dt / this.cycleSeconds()) % 1;
      this.move(input);
    } else {
      this.idle = (this.idle + dt / IDLE_SECONDS) % 1;
      this.stand(input);
    }
    this.body.setPistol(input.pistol);
    this.body.apply(this.pose);
  }

  // ── Standing ──

  private stand(input: HumanMotionInput): void {
    const { pose, body } = this;
    const { crouch, lean } = input;
    const down = crouch * crouch * (3 - 2 * crouch);
    const breath = Math.sin(TAU * this.idle * BREATHS);
    const shift = Math.sin(TAU * this.idle);
    const drift = Math.sin(TAU * this.idle * 3 + 1.1);
    const mix = (key: "hipHeight" | "hipYaw" | "chestYaw" | "hipLean" | "chestLean") => lerp(STAND[key], CROUCH[key], down);
    // On the way down the chest dips ahead of the hips, and comes up first.
    const dip = 4 * crouch * (1 - crouch);
    pose.hipHeight = this.hipHeight(mix("hipHeight")) + 0.0016 * breath - 0.002 * shift * shift;
    pose.hips.yaw = mix("hipYaw") + 0.8 * DEG * shift;
    pose.hips.side = -0.7 * DEG * shift;
    pose.hips.front = mix("hipLean") + dip * 4 * DEG;
    pose.chest.yaw = mix("chestYaw") + 0.5 * DEG * drift;
    // The hips go over to the standing foot; the chest leans back over them.
    pose.chest.side = -1.3 * DEG * shift;
    pose.chest.front = mix("chestLean") - 0.8 * DEG * breath + dip * 5 * DEG;
    pose.head.x = 0.003 * shift;
    pose.head.z = HEAD_Z + 0.0015 * drift;
    this.upper(input, pose);
    pose.gun.turn.front += 0.25 * DEG * breath;
    pose.gun.turn.yaw += 0.2 * DEG * drift;
    pose.gun.shoulderUp[0] += 1.4 * DEG * breath;
    pose.gun.shoulderUp[1] += 1.0 * DEG * breath;

    for (const [i, name] of (["left", "right"] as const).entries()) {
      const from = STAND[name];
      const to = CROUCH[name];
      const foot = pose.feet[i];
      const free = Math.max(0, i === 0 ? lean : -lean);
      foot.yaw = lerp(from.yaw, to.yaw, down);
      foot.kneeYaw = foot.yaw * 0.8;
      foot.pitch = Math.max(lerp(from.pitch, to.pitch, down), free * PEEK.heel);
      foot.toePitch = Math.min(0, foot.pitch);
      rollAnkle(body.legs[i], lerp(from.x, to.x, down), lerp(from.z, to.z, down), foot.yaw, foot.pitch, this.ankle);
      foot.x = this.ankle.x;
      foot.y = this.ankle.y + (i === 1 ? STEP_LIFT * dip : 0);
      foot.z = this.ankle.z;
    }
  }

  private hipHeight(share: number): number {
    const leg = this.body.legs[0];
    return leg.ankleHeight + leg.length * share;
  }

  // ── Moving ──

  private steer(input: HumanMotionInput, speed: number): void {
    const { heading } = this;
    heading.x = -input.velocityRight / speed;
    heading.z = input.velocityForward / speed;
    heading.speed = speed;
    const travel = Math.atan2(heading.x, heading.z);
    heading.way = Math.abs(travel) > BACKWARD_FROM ? -1 : 1;
    const facing = heading.way > 0 ? travel : travel - Math.sign(travel || 1) * Math.PI;
    heading.legYaw = facing * LEG_SHARE;
    heading.hipYaw = facing * HIP_SHARE;
    heading.chestYaw = CHEST_YAW + facing * CHEST_FOLLOW;
    mixGait(this.gait, heading.way, Math.min(1, Math.abs(facing) / (Math.PI / 2)), input.crouch, input.sprint, this.gaitScratch);
    if (input.firstPerson) this.gait.bounce *= FIRST_PERSON_BOUNCE;
  }

  private readonly trunk = (phase: number, pose: HumanPose): void => this.trunkOf(this.gait, phase, pose);

  private trunkOf(gait: Gait, phase: number, pose: HumanPose): void {
    gaitTrunk(gait, this.heading, phase, pose);
    pose.hipHeight += this.hipHeight(gait.hipHeight) - this.sink;
    pose.head.z += HEAD_Z;
    this.upper(this.input!, pose);
  }

  private move(input: HumanMotionInput): void {
    const { pose, gait, mean, heading, body } = this;
    // The middle of the steps: under the hips as they are on average.
    Object.assign(mean, gait);
    mean.bounce = mean.sway = mean.chestSway = mean.pelvisYaw = mean.pelvisDrop = mean.chestYaw = mean.leanRock = 0;
    this.sink = 0;
    this.trunkOf(mean, 0, this.scratch);
    body.placeTrunk(this.scratch);
    this.legs.centre();
    this.sink = this.legs.sink(gait, heading, this.scratch, this.trunk);
    this.legs.place(gait, heading, this.phase, this.scratch, this.trunk, pose.feet);
    this.trunk(this.phase, pose);
    // The gun lags the chest a little.
    const step = Math.cos(2 * TAU * (this.phase - gait.bounceLow - 0.06));
    const side = Math.cos(TAU * (this.phase - 0.08));
    const calm = 1 - 0.5 * input.crouch;
    pose.gun.turn.front += 1.1 * DEG * step * calm;
    pose.gun.turn.yaw += 1.2 * DEG * side * calm;
    pose.gun.roll += 1.6 * DEG * side * calm;
    pose.gun.pocket[1] -= 0.006 * step * calm;
    pose.gun.shoulderUp[0] -= 1.5 * DEG * step * calm;
    pose.gun.shoulderUp[1] -= 1.5 * DEG * step * calm;
  }

  // ── Aim, peek and gun ──

  /** Lays the look pitch and the peek over the trunk, and puts the gun in the shoulder. */
  private upper(input: HumanMotionInput, pose: HumanPose): void {
    const { aimPitch, lean, crouch, sprint } = input;
    const { hips, chest, headTurn, gun } = pose;
    const out = Math.abs(lean);
    // To the left is +X.
    pose.head.x -= lean * PEEK_TRAVEL;
    // The hips lead, the chest and head follow.
    const late = lean * (0.55 + 0.45 * out);
    hips.side -= lean * PEEK.hipTilt;
    chest.side -= late * PEEK.chestTilt;
    hips.yaw -= lean * PEEK.hipYaw;
    chest.yaw -= late * PEEK.chestYaw;
    chest.front += out * PEEK.front;
    pose.hipHeight -= out * lerp(PEEK.drop, PEEK.crouchDrop, crouch);

    const follow = 1 - sprint;
    hips.front -= aimPitch * 0.08 * follow;
    chest.front -= aimPitch * 0.42 * follow;
    headTurn.yaw = 0;
    headTurn.side = -late * PEEK.headTilt;
    headTurn.front = -aimPitch * 0.85 * follow + 3 * DEG;

    // Out to the right that shoulder drops: the gun stays at the cheek.
    const under = Math.max(0, late);
    gun.pocket[0] = -0.142 + 0.03 * under;
    gun.pocket[1] = -0.03 + 0.05 * under;
    gun.pocket[2] = 0.055;
    gun.turn.yaw = 0;
    gun.turn.side = 0;
    gun.turn.front = -aimPitch * follow + lerp(5, 4, crouch) * DEG;
    gun.roll = late * PEEK.headTilt;
    gun.shoulderForward[0] = 16 * DEG;
    gun.shoulderForward[1] = 6 * DEG;
    gun.shoulderUp[0] = 4 * DEG;
    gun.shoulderUp[1] = 5 * DEG;
    gun.elbowLeft[0] = 0.35;
    gun.elbowLeft[1] = -0.93;
    gun.elbowLeft[2] = 0;
    gun.elbowRight[0] = -0.62;
    gun.elbowRight[1] = -0.75;
    gun.elbowRight[2] = -0.25;
    if (sprint > 0) {
      // Across the body, below the chest, muzzle down to the left.
      gun.pocket[0] = lerp(gun.pocket[0], -0.19, sprint);
      gun.pocket[1] = lerp(gun.pocket[1], -0.13, sprint);
      gun.pocket[2] = lerp(gun.pocket[2], 0.1, sprint);
      gun.turn.yaw += 38 * DEG * sprint;
      gun.turn.front += 28 * DEG * sprint;
    }
  }
}

/** The camera rides on the head: more bounce than this is tiring to look through. */
const FIRST_PERSON_BOUNCE = 0.35;
