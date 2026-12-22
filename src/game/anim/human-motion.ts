import * as THREE from "three";
import { cycleSeconds, type Gait, GaitLegs, gaitTrunk, type Heading, lack } from "./gait";
import { createGait, mixGait } from "./gait-presets";
import { createEased, easeTowards, setEased } from "./ease";
import { type HumanBody, rollAnkle } from "./human-body";
import { createHumanPose, type HumanPose } from "./human-pose";
import { PoseBlend } from "./pose-blend";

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

/** Slower than this for this long is standing (m/s, seconds): a switch from left to right passes through it. */
const STILL_SPEED = 0.8;
const STILL_SECONDS = 0.05;
/** Slower than this is standing at once. */
const STOPPED_SPEED = 0.05;
/** The hips and feet turn towards a new way of travel (half the time, seconds). */
const TURN_SECONDS = 0.1;
/** The game is at full speed after 0.13 s: the steps grow a little softer, and never shorter than for this speed. */
const STRIDE_SECONDS = 0.06;
const LEAST_STRIDE_SPEED = 1.8;
/**
 * Slow steps are walked: the share of the cycle a foot is on the ground, and up
 * to which speed. It goes back no further than this under the body (metres).
 */
const WALK_DUTY = 0.6;
const WALK_FROM = 4.3;
const WALK_FULL = 1.5;
const LONGEST_CONTACT = 0.72;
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
  /**
   * Two hands out on a pistol: with the chest tipped this much less and the far
   * shoulder up, the left arm reaches the gun from below the player's own view.
   */
  pistolChest: 0.6, pistolShoulder: 6 * DEG,
};

/** Hips and feet turn towards the travel by these shares of its angle. */
const HIP_SHARE = 0.68;
const LEG_SHARE = 0.9;
/** Beyond this angle from straight ahead the body runs backwards. */
const BACKWARD_FROM = 112 * DEG;
/**
 * A planted foot that is left further behind than this hurries the steps on, by this much
 * of the rest a second and by no more than so much. Shares of the contact.
 */
const BEHIND_FROM = 0.1;
const HURRY = 20;
const HURRY_MOST = 5;
/** Travel that swings round faster than this is a new way to go, not a curve (radians a second). */
const NEW_WAY_RATE = 8;
/** ... and this much back again before it runs forwards. */
const BACKWARD_HOLD = 6 * DEG;
/** The first step starts this far into its swing: the other foot stands under the body, not in front of it. */
const FIRST_STEP_AT = 0.45;
/** Travel this far off straight ahead or back is led by the foot on that side. */
const SIDE_LEADS_FROM = 20 * DEG;
/** The rifle keeps the right shoulder back; a run to the right leaves it there, to the left squares it. */
const CHEST_YAW = -16 * DEG;
const CHEST_FOLLOW = 0.2;
/** A pistol points where the chest does, so the chest stays square to the aim. */
const PISTOL_CHEST_YAW = -1 * DEG;
const PISTOL_HIP_YAW = -14 * DEG;
/**
 * ... and more upright, following the look: under a chest bent forward the left
 * elbow has no room but in front of the player's eyes.
 */
const PISTOL_CHEST_FOLD = 0.55;
const PISTOL_CHEST_LOOK = 0.42;
const PISTOL_SHOULDER_FORWARD = 4 * DEG;
/** ... and it rocks less with the step. */
const PISTOL_CHEST_ROCK = 0.3;
/**
 * The most the hips turn away from the chest, before the step's own turning adds
 * its part: a spine manages about 45 to 50 degrees. What is over is shared, the
 * hips giving up this much of it and the chest following with the rest.
 */
const MAX_TWIST = 36 * DEG;
const TWIST_EASE = 8 * DEG;
const TWIST_FROM_HIPS = 0.6;
/** Crouched, the head walks at most this much higher than it waits: cover hides both or neither. */
const CROUCH_WALK_RISE = 0.012;

const settleCrouch = (crouch: number) => crouch * crouch * (3 - 2 * crouch);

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
  private stillFor = 0;
  private fresh = true;
  private readonly facing = createEased();
  private readonly stride = createEased();
  private readonly blend = new PoseBlend();
  private readonly wasPlanted: [boolean, boolean] = [false, false];
  private readonly wasGround = [new THREE.Vector2(), new THREE.Vector2()] as const;
  private readonly slip = [new THREE.Vector2(), new THREE.Vector2()] as const;
  /** Hips lower for a long step, and higher or lower for the crouched head's height (metres). */
  private sink = 0;
  private rise = 0;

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
    this.fresh = true;
    this.stillFor = 0;
    Object.assign(this.heading, { x: 0, z: 1, speed: 0, way: 1, legYaw: 0, hipYaw: 0, chestYaw: 0 });
    setEased(this.facing, 0);
    setEased(this.stride, 0);
    this.wasPlanted.fill(false);
    this.blend.reset();
  }

  update(input: HumanMotionInput, dt: number): void {
    this.input = input;
    const speed = Math.hypot(input.velocityRight, input.velocityForward);
    const wasMoving = this.moving;
    this.stillFor = speed < STILL_SPEED ? this.stillFor + dt : 0;
    if (this.fresh) this.moving = speed > STOPPED_SPEED;
    else if (wasMoving) this.moving = this.stillFor < STILL_SECONDS;
    else this.moving = speed > STOPPED_SPEED && (speed > STILL_SPEED || this.stillFor > STILL_SECONDS);
    let changed = this.moving !== wasMoving;
    if (this.moving) {
      const { way, x, z } = this.heading;
      const { duty } = this.gait;
      // Passing through a stop there is no direction: the last one holds.
      this.steer(input, speed, changed || this.fresh, dt);
      const { heading } = this;
      if (!this.fresh && changed) this.phase = this.firstStep();
      else if (!this.fresh) {
        const along = x * heading.x + z * heading.z;
        const swung = Math.atan2(Math.abs(x * heading.z - z * heading.x), along);
        // In a few frames the travel can swing right round. The body does not: what it was doing fades out.
        changed = way !== heading.way || swung > NEW_WAY_RATE * dt;
        if (changed) this.phase = this.phaseOfPlantedFoot(along < 0);
        else this.keepContact(duty, dt);
      }
      this.phase = (this.phase + dt / this.cycleSeconds()) % 1;
      this.move(input);
    } else {
      this.idle = (this.idle + dt / IDLE_SECONDS) % 1;
      this.stand(input);
    }
    this.measureSlip(input, changed, dt);
    this.blend.apply(this.pose, dt, changed && !this.fresh, this.moving ? this.legs.planted : null, this.slip);
    this.fresh = false;
    this.body.setPistol(input.pistol);
    this.body.apply(this.pose);
  }

  /** The phase at which the foot that leads the first step has just left the ground. */
  private firstStep(): number {
    const { x, z } = this.heading;
    const travel = Math.atan2(x, z);
    const side = Math.min(Math.abs(travel), Math.PI - Math.abs(travel)) > SIDE_LEADS_FROM;
    // Straight ahead the foot that stands behind goes first, straight back the one in front.
    const left = side ? travel > 0 : z < 0;
    return (this.gait.duty + FIRST_STEP_AT * (1 - this.gait.duty) + (left ? 0 : 0.5)) % 1;
  }

  /**
   * Speeding up, a foot stays down for a smaller share of the cycle. The one that leaves
   * next stays as far through its contact as it was, or it would skip the start of its swing.
   * One that is further behind the body than that (it came down before a turn) hurries the
   * steps on, before the leg is drawn out straight.
   */
  private keepContact(duty: number, dt: number): void {
    let share = 0;
    let foot = 0;
    for (let i = 0; i < 2; i += 1) {
      const at = ((this.phase + i * 0.5) % 1) / duty;
      if (at >= 1 || at < share) continue;
      share = at;
      foot = i;
    }
    if (share === 0) return;
    const { heading, blend } = this;
    const behind = -(blend.offX(foot) * heading.x + blend.offZ(foot) * heading.z) / this.contactLength() - BEHIND_FROM;
    const hurry = this.wasPlanted[foot] && behind > 0;
    if (!hurry && duty === this.gait.duty) return;
    if (hurry) share = Math.min(1, share + Math.min(behind * HURRY, HURRY_MOST) * dt);
    this.phase = (1 + share * this.gait.duty - foot * 0.5) % 1;
  }

  /** How far through its contact a foot on the ground is, from where it stands. */
  private shareOfFoot(foot: number): number {
    const { heading, gait, blend, wasGround } = this;
    const x = wasGround[foot].x + blend.offX(foot) - Math.sin(heading.legYaw) * gait.ahead;
    const z = wasGround[foot].y + blend.offZ(foot) - Math.cos(heading.legYaw) * gait.ahead;
    return THREE.MathUtils.clamp(0.5 - (x * heading.x + z * heading.z) / this.contactLength(), 0, 1);
  }

  /** How far the body goes while a foot is down (metres). */
  private contactLength(): number {
    return this.heading.speed * this.cycleSeconds() * this.gait.duty;
  }

  /**
   * The phase at which the steps of a new way to go have the foot that is on the ground
   * where it is, so it leaves in time. In flight `back`, the way it came, the steps run back.
   */
  private phaseOfPlantedFoot(back: boolean): number {
    const { duty } = this.gait;
    for (let i = 0; i < 2; i += 1) {
      if (this.wasPlanted[i]) return (1 + this.shareOfFoot(i) * duty - i * 0.5) % 1;
    }
    return back ? (1 + duty - this.phase) % 1 : this.phase;
  }

  /** How a foot kept in place on the ground moves against the pose, which knows only steady running. */
  private measureSlip(input: HumanMotionInput, changed: boolean, dt: number): void {
    const { legs, slip, wasGround, wasPlanted } = this;
    for (let i = 0; i < 2; i += 1) {
      const planted = this.moving && legs.planted[i];
      slip[i].set(input.velocityRight * dt, -input.velocityForward * dt);
      if (this.moving && !changed) {
        if (planted && wasPlanted[i]) slip[i].add(wasGround[i]).sub(legs.ground[i]);
        else slip[i].set(0, 0);
      }
      wasPlanted[i] = planted;
      wasGround[i].copy(legs.ground[i]);
    }
  }

  // ── Standing ──

  /** Hips, chest and head of the standing body. */
  private standTrunk(input: HumanMotionInput, crouch: number, pose: HumanPose): void {
    const down = settleCrouch(crouch);
    const breath = Math.sin(TAU * this.idle * BREATHS);
    const shift = Math.sin(TAU * this.idle);
    const drift = Math.sin(TAU * this.idle * 3 + 1.1);
    const mix = (key: "hipHeight" | "hipYaw" | "chestYaw" | "hipLean" | "chestLean") => lerp(STAND[key], CROUCH[key], down);
    // On the way down the chest dips ahead of the hips, and comes up first.
    const dip = 4 * crouch * (1 - crouch);
    pose.hipHeight = this.hipHeight(mix("hipHeight")) + 0.0016 * breath - 0.002 * shift * shift;
    pose.hips.yaw = (input.pistol ? PISTOL_HIP_YAW : mix("hipYaw")) + 0.8 * DEG * shift;
    pose.hips.side = -0.7 * DEG * shift;
    pose.hips.front = mix("hipLean") + dip * 4 * DEG;
    pose.chest.yaw = (input.pistol ? PISTOL_CHEST_YAW : mix("chestYaw")) + 0.5 * DEG * drift;
    // The hips go over to the standing foot; the chest leans back over them.
    pose.chest.side = -1.8 * DEG * shift;
    pose.chest.front = mix("chestLean") - 1.4 * DEG * breath + dip * 5 * DEG;
    pose.head.x = 0.007 * shift;
    pose.head.z = HEAD_Z + 0.0015 * drift;
    this.upper(input, pose);
    pose.gun.turn.front += 0.25 * DEG * breath;
    pose.gun.turn.yaw += 0.2 * DEG * drift;
    pose.gun.shoulderUp[0] += 2.4 * DEG * breath;
    pose.gun.shoulderUp[1] += 2 * DEG * breath;
  }

  private stand(input: HumanMotionInput): void {
    const { pose, body } = this;
    const { crouch, lean } = input;
    const down = settleCrouch(crouch);
    const dip = 4 * crouch * (1 - crouch);
    this.standTrunk(input, crouch, pose);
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

  private steer(input: HumanMotionInput, speed: number, fresh: boolean, dt: number): void {
    const { heading } = this;
    if (speed > STOPPED_SPEED) {
      heading.x = -input.velocityRight / speed;
      heading.z = input.velocityForward / speed;
    }
    const pace = Math.max(speed, LEAST_STRIDE_SPEED);
    if (this.fresh) setEased(this.stride, speed);
    else if (fresh) setEased(this.stride, pace);
    else easeTowards(this.stride, pace, STRIDE_SECONDS, dt);
    heading.speed = this.stride.value;
    const travel = Math.atan2(heading.x, heading.z);
    const { way } = heading;
    heading.way = Math.abs(travel) > BACKWARD_FROM + (fresh ? 0 : way * BACKWARD_HOLD) ? -1 : 1;
    const target = heading.way > 0 ? travel : travel - Math.sign(travel || 1) * Math.PI;
    if (fresh || way !== heading.way) setEased(this.facing, target);
    else easeTowards(this.facing, target, TURN_SECONDS, dt);
    const facing = this.facing.value;
    heading.legYaw = facing * LEG_SHARE;
    heading.hipYaw = facing * HIP_SHARE;
    heading.chestYaw = input.pistol ? PISTOL_CHEST_YAW : CHEST_YAW + facing * CHEST_FOLLOW;
    const twist = heading.hipYaw - heading.chestYaw;
    const over = Math.sign(twist) * lack(Math.abs(twist) - MAX_TWIST, TWIST_EASE);
    const fromHips = input.pistol ? 1 : TWIST_FROM_HIPS;
    heading.hipYaw -= over * fromHips;
    heading.chestYaw += over * (1 - fromHips);
    mixGait(this.gait, heading.way, Math.min(1, Math.abs(facing) / (Math.PI / 2)), input.crouch, input.sprint, this.gaitScratch);
    const walk = THREE.MathUtils.clamp((WALK_FROM - heading.speed) / (WALK_FROM - WALK_FULL), 0, 1) * (1 - input.crouch);
    const duty = Math.min(WALK_DUTY, LONGEST_CONTACT / (heading.speed * cycleSeconds(this.gait, heading.speed)));
    this.gait.duty += Math.max(0, duty - this.gait.duty) * walk;
    if (input.firstPerson) this.gait.bounce *= FIRST_PERSON_BOUNCE;
    if (input.pistol) this.gait.chestYaw *= PISTOL_CHEST_ROCK;
  }

  private readonly trunk = (phase: number, pose: HumanPose): void => this.trunkOf(this.gait, phase, pose);

  private trunkOf(gait: Gait, phase: number, pose: HumanPose): void {
    gaitTrunk(gait, this.heading, phase, pose);
    pose.hipHeight += this.hipHeight(gait.hipHeight) + this.rise - this.sink;
    pose.head.z += HEAD_Z;
    this.upper(this.input!, pose);
  }

  private move(input: HumanMotionInput): void {
    const { pose, gait, mean, heading, body } = this;
    // The middle of the steps: under the hips as they are on average.
    Object.assign(mean, gait);
    mean.bounce = mean.sway = mean.chestSway = mean.pelvisYaw = mean.pelvisDrop = mean.chestYaw = mean.leanRock = 0;
    this.sink = 0;
    this.rise = 0;
    if (input.crouch > 0) {
      this.trunkOf(mean, 0, this.scratch);
      body.placeTrunk(this.scratch);
      const walking = body.head.y;
      this.standTrunk(input, 1, this.scratch);
      body.placeTrunk(this.scratch);
      this.rise = input.crouch * (body.head.y + CROUCH_WALK_RISE - walking);
    }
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
    pose.gun.turn.front += 1.8 * DEG * step * calm;
    pose.gun.turn.yaw += 2 * DEG * side * calm;
    pose.gun.roll += 2.6 * DEG * side * calm;
    pose.gun.pocket[1] -= 0.01 * step * calm;
    pose.gun.shoulderUp[0] -= (3 * step + 1.5 * side) * DEG * calm;
    pose.gun.shoulderUp[1] -= (3 * step - 1.5 * side) * DEG * calm;
    pose.headTurn.front += 1.2 * DEG * step * calm;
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
    chest.side -= late * PEEK.chestTilt * (input.pistol ? PEEK.pistolChest : 1);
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
    if (input.pistol) {
      gun.shoulderUp[0] += under * PEEK.pistolShoulder;
      gun.shoulderForward[0] = PISTOL_SHOULDER_FORWARD;
      chest.front = chest.front * PISTOL_CHEST_FOLD - aimPitch * PISTOL_CHEST_LOOK * follow;
      // Tipped to the side and forward at once, the chest's front swings round: turned back.
      chest.yaw += 0.5 * chest.front * chest.side;
    }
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
