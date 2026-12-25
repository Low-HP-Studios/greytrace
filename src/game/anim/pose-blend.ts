import { stepAlong, stepLift } from "./ease";
import type { HumanPose } from "./human-pose";

/**
 * Carries a body over from one motion to another (standing to running, forwards
 * to backwards). The new motion takes over at once; how far the body is off from
 * it at that moment, and how fast that changes, is kept and fades out on a
 * spring, so neither place nor speed jumps. A foot on the ground stays where it
 * stands: it makes up its distance while it is in the air.
 */

/** Half the time until the old motion is gone, seconds: trunk, height and pitch of the feet, a foot in the air. */
const TRUNK_SECONDS = 0.12;
const LOOSE_SECONDS = 0.07;
const SWING_SECONDS = 0.075;
/** No faster than this does a turn of the trunk go on into the new motion (rad/s): more is the mouse, not the body. */
const MOST_TURN_RATE = 3;
/** The hardest a leg swings its foot round (m/s²); a sprint needs a little less. */
const HARDEST_PULL = 430;
/** Coming to a stop: one step after the other. */
const STEP_SECONDS = 0.22;
const SECOND_STEP_AFTER = 0.14;
const STEP_LIFT = 0.06;
/** Closer to its place than this a foot does not step (metres). */
const NO_STEP = 0.025;

/** Head x and z, hip height, four turns, the gun's roll and pocket, the shoulders, two empty arms. */
const TRUNK_VALUES = 33;
const FIRST_ARM = 23;
/** An arm in full swing goes on into the new motion no faster than this (rad/s). */
const MOST_ARM_RATE = 5;
const FIRST_TURN = 3;
/** x, z, yaw; then y, pitch, toePitch, kneeYaw. */
const FOOT_VALUES = 7;
const PLANTED_VALUES = 3;
const VALUES = TRUNK_VALUES + 2 * FOOT_VALUES;
const footStart = (foot: number) => TRUNK_VALUES + foot * FOOT_VALUES;

const TURNS = 4;
const LAST_TURN = FIRST_TURN + 3 * TURNS;
function turnOf(pose: HumanPose, index: number) {
  if (index === 0) return pose.hips;
  if (index === 1) return pose.chest;
  return index === 2 ? pose.headTurn : pose.gun.turn;
}

function read(pose: HumanPose, out: Float64Array): void {
  const { head, gun } = pose;
  let n = 0;
  out[n++] = head.x; out[n++] = head.z; out[n++] = pose.hipHeight;
  for (let i = 0; i < TURNS; i += 1) {
    const turn = turnOf(pose, i);
    out[n++] = turn.yaw; out[n++] = turn.side; out[n++] = turn.front;
  }
  out[n++] = gun.roll;
  for (let i = 0; i < 3; i += 1) out[n++] = gun.pocket[i];
  for (let i = 0; i < 2; i += 1) { out[n++] = gun.shoulderForward[i]; out[n++] = gun.shoulderUp[i]; }
  for (const arm of pose.arms) {
    out[n++] = arm.swing; out[n++] = arm.out; out[n++] = arm.turn; out[n++] = arm.bend; out[n++] = arm.palm;
  }
  for (const foot of pose.feet) {
    out[n++] = foot.x; out[n++] = foot.z; out[n++] = foot.yaw;
    out[n++] = foot.y; out[n++] = foot.pitch; out[n++] = foot.toePitch; out[n++] = foot.kneeYaw;
  }
}

function write(pose: HumanPose, from: Float64Array): void {
  const { head, gun } = pose;
  let n = 0;
  head.x = from[n++]; head.z = from[n++]; pose.hipHeight = from[n++];
  for (let i = 0; i < TURNS; i += 1) {
    const turn = turnOf(pose, i);
    turn.yaw = from[n++]; turn.side = from[n++]; turn.front = from[n++];
  }
  gun.roll = from[n++];
  for (let i = 0; i < 3; i += 1) gun.pocket[i] = from[n++];
  for (let i = 0; i < 2; i += 1) { gun.shoulderForward[i] = from[n++]; gun.shoulderUp[i] = from[n++]; }
  for (const arm of pose.arms) {
    arm.swing = from[n++]; arm.out = from[n++]; arm.turn = from[n++]; arm.bend = from[n++]; arm.palm = from[n++];
  }
  for (const foot of pose.feet) {
    foot.x = from[n++]; foot.z = from[n++]; foot.yaw = from[n++];
    foot.y = from[n++]; foot.pitch = from[n++]; foot.toePitch = from[n++]; foot.kneeYaw = from[n++];
  }
}

/** How far a foot that keeps its place on the ground moves against the pose's own (metres and radians, body frame). */
export type Slip = { x: number; z: number; yaw: number };
/** A foot turned further than this from its place turns on its ball: the knee cannot follow (radians). */
const MOST_FOOT_TURN = 75 * (Math.PI / 180);

/** The step into a stop: seconds into it (negative: still waiting), null for none; and where it began. */
type Step = { time: number | null; x: number; z: number; yaw: number };
const step = (): Step => ({ time: null, x: 0, z: 0, yaw: 0 });

export class PoseBlend {
  /** The new motion's own values, now and one frame ago. */
  private readonly target = new Float64Array(VALUES);
  private readonly before = new Float64Array(VALUES);
  /** What was shown last, and how fast it moved. */
  private readonly shown = new Float64Array(VALUES);
  private readonly speed = new Float64Array(VALUES);
  /** How far off the new motion, and how fast that changes. */
  private readonly off = new Float64Array(VALUES);
  private readonly rate = new Float64Array(VALUES);
  private readonly steps = [step(), step()] as const;
  private started = false;
  /** The new motion's own speed is known one frame after it began. */
  private began = false;
  private live = false;
  /** How much longer than usual each part takes: the way is long out of some motions. Set with `changed`. */
  readonly slower = { trunk: 1, arms: 1, feet: 1 };

  /** How far a foot stands from where the motion has it (metres, body frame). */
  offX(foot: number): number {
    return this.off[footStart(foot)];
  }

  offZ(foot: number): number {
    return this.off[footStart(foot) + 1];
  }

  offYaw(foot: number): number {
    return this.off[footStart(foot) + 2];
  }

  /** In the air on its step into a stop. */
  stepping(foot: number): boolean {
    const { time } = this.steps[foot];
    return time !== null && time > 0;
  }

  /** Where a foot's ankle was put last. */
  shownX(foot: number): number {
    return this.shown[footStart(foot)];
  }

  shownZ(foot: number): number {
    return this.shown[footStart(foot) + 1];
  }

  shownYaw(foot: number): number {
    return this.shown[footStart(foot) + 2];
  }

  /** Forget everything: the next pose stands as it is. */
  reset(): void {
    this.started = false;
    this.live = false;
    this.began = false;
    this.off.fill(0);
    this.rate.fill(0);
    for (const one of this.steps) one.time = null;
  }

  /** `pose` is the first of another motion: carry the last one over. */
  private begin(stopping: boolean): void {
    const { off, rate, shown, speed, target, steps } = this;
    for (let i = 0; i < VALUES; i += 1) {
      off[i] = shown[i] - target[i];
      rate[i] = speed[i];
    }
    this.live = this.began = true;
    for (const one of steps) one.time = null;
    if (!stopping) return;
    // The foot in the air goes first, or else the one further from its place.
    const left = Math.hypot(this.offX(0), this.offZ(0));
    const right = Math.hypot(this.offX(1), this.offZ(1));
    const height = shown[footStart(0) + PLANTED_VALUES] - shown[footStart(1) + PLANTED_VALUES];
    const leftFirst = Math.abs(height) > 0.03 ? height > 0 : left > right;
    if (left > NO_STEP) steps[0].time = leftFirst ? 0 : -SECOND_STEP_AFTER;
    if (right > NO_STEP) steps[1].time = leftFirst ? -SECOND_STEP_AFTER : 0;
  }

  /**
   * Lays what is left of the old motion over `pose`. `changed`: this is the first
   * pose of another motion. `planted` says which feet that motion has on the
   * ground, or null for a standing body. `slip` of each foot since the last call.
   */
  apply(
    pose: HumanPose,
    dt: number,
    changed: boolean,
    planted: readonly [boolean, boolean] | null,
    slip: readonly [Slip, Slip],
  ): void {
    const { target, before, shown, speed, off, rate } = this;
    read(pose, target);
    if (this.started && dt > 0) {
      if (changed) {
        this.begin(planted === null);
      } else if (this.began) {
        this.began = false;
        for (let i = 0; i < VALUES; i += 1) rate[i] -= (target[i] - before[i]) / dt;
        for (let i = FIRST_TURN; i < LAST_TURN; i += 1) {
          rate[i] = Math.max(-MOST_TURN_RATE, Math.min(MOST_TURN_RATE, rate[i]));
        }
        for (let i = FIRST_ARM; i < TRUNK_VALUES; i += 1) {
          rate[i] = Math.max(-MOST_ARM_RATE, Math.min(MOST_ARM_RATE, rate[i]));
        }
      }
      const { slower } = this;
      if (this.live) {
        this.fade(0, FIRST_ARM, TRUNK_SECONDS * slower.trunk, dt);
        this.fade(FIRST_ARM, TRUNK_VALUES, TRUNK_SECONDS * slower.arms, dt);
      }
      for (let i = 0; i < 2; i += 1) {
        const at = footStart(i);
        if (this.live) this.fade(at + PLANTED_VALUES, at + FOOT_VALUES, LOOSE_SECONDS * slower.feet, dt);
        const lift = planted ? 0 : this.stepOn(i, dt, slip[i]);
        if (planted?.[i]) this.stay(i, slip[i], dt);
        else if (planted) this.fade(at, at + PLANTED_VALUES, SWING_SECONDS * slower.feet, dt);
        target[at + PLANTED_VALUES] += lift;
      }
    }
    if (this.started && dt > 0 && planted) {
      for (let i = 0; i < 2; i += 1) if (!planted[i]) this.holdBack(footStart(i), dt);
    }
    for (let i = 0; i < VALUES; i += 1) {
      before[i] = target[i];
      const now = target[i] + off[i];
      speed[i] = this.started && dt > 0 ? (now - shown[i]) / dt : 0;
      shown[i] = now;
    }
    if (this.live || planted) write(pose, shown);
    this.started = true;
  }

  private fade(from: number, to: number, seconds: number, dt: number): void {
    const { off, rate } = this;
    const pull = 2 / seconds;
    const fade = Math.exp(-pull * dt);
    for (let i = from; i < to; i += 1) {
      const push = (rate[i] + pull * off[i]) * dt;
      rate[i] = (rate[i] - pull * push) * fade;
      off[i] = (off[i] + push) * fade;
    }
  }

  /** A foot in the air changes its way no harder than a leg can: what is over waits for the next frames. */
  private holdBack(at: number, dt: number): void {
    const { off } = this;
    const y = at + PLANTED_VALUES;
    const pullX = this.pull(at, dt);
    const pullZ = this.pull(at + 1, dt);
    const pullY = this.pull(y, dt);
    const pulled = Math.hypot(pullX, pullZ, pullY);
    const most = HARDEST_PULL * dt * dt;
    if (pulled <= most) return;
    const over = 1 - most / pulled;
    off[at] -= pullX * over;
    off[at + 1] -= pullZ * over;
    off[y] -= pullY * over;
  }

  /** How far a value goes this frame from where it was heading. */
  private pull(i: number, dt: number): number {
    return this.target[i] + this.off[i] - this.shown[i] - this.speed[i] * dt;
  }

  private stay(foot: number, slip: Slip, dt: number): void {
    const { off, rate } = this;
    const at = footStart(foot);
    off[at] += slip.x;
    off[at + 1] += slip.z;
    const yaw = off[at + 2] + slip.yaw;
    const free = Math.abs(yaw) < MOST_FOOT_TURN || Math.abs(yaw) < Math.abs(off[at + 2]);
    if (free) off[at + 2] = yaw;
    // It leaves the ground at rest, whatever the motion's own foot is doing by then.
    rate[at] = slip.x / dt;
    rate[at + 1] = slip.z / dt;
    rate[at + 2] = free ? slip.yaw / dt : 0;
  }

  /** The step to where the foot belongs; returns how high it lifts. */
  private stepOn(foot: number, dt: number, slip: Slip): number {
    const { off } = this;
    const one = this.steps[foot];
    const at = footStart(foot);
    if (one.time === null) {
      this.fade(at, at + PLANTED_VALUES, SWING_SECONDS, dt);
      return 0;
    }
    const waited = one.time <= 0;
    one.time += dt;
    // Waiting its turn, it stands on the ground while the body still glides on.
    if (one.time <= 0) {
      this.stay(foot, slip, dt);
      return 0;
    }
    if (waited) {
      one.x = off[at];
      one.z = off[at + 1];
      one.yaw = off[at + 2];
    }
    const t = Math.min(1, one.time / STEP_SECONDS);
    const left = 1 - stepAlong(t);
    off[at] = one.x * left;
    off[at + 1] = one.z * left;
    off[at + 2] = one.yaw * left;
    this.rate.fill(0, at, at + PLANTED_VALUES);
    if (t === 1) one.time = null;
    return STEP_LIFT * stepLift(t) * Math.min(1, Math.hypot(one.x, one.z) / 0.15);
  }
}
