import * as THREE from "three";
import { smoothstep } from "./ease";
import { footDepth, type HumanBody } from "./human-body";
import type { FootPose, HumanPose } from "./human-pose";
import { stanceFoot } from "./stances";

/**
 * Jumping, falling and landing. In the air the pose follows from the vertical
 * speed alone: the legs push off long behind the body, are drawn up around the top,
 * and reach for the ground on the way down. A jump from a stand comes down on the
 * standing feet, one from a run on the leg that leads the next step.
 */
const DEG = Math.PI / 180;
const { clamp, lerp } = THREE.MathUtils;

/** The game's own jump leaves the ground this fast; a faster launch (a pad) draws the legs up no further. */
const JUMP_SPEED = 7.35;
/** The push is over at this share of the launch speed; the legs reach down between these speeds (m/s). */
const PUSH_UNTIL = 0.3;
const REACH_FROM = 0.5;
const REACH_FULL = 7.5;
/** Falling over an edge draws the legs up by this share of a jump. */
const FALL_TUCK = 0.35;
/** From this speed over the ground the legs part as in a run (m/s). */
const RUN_SPEED = 4;
/** A fall this fast is braced for: knees bent, feet apart. */
const BRACE_FROM = 11;
const BRACE_FULL = 20;

/** Ankle from the hips along the way the legs face, and its sole over the player's feet (metres); foot pitch. */
type LegPlace = { along: number; up: number; pitch: number };
type Leg = { push: LegPlace; tuck: LegPlace; reach: LegPlace };
const LEAD: Leg = {
  push: { along: 0.16, up: 0.24, pitch: 20 * DEG },
  tuck: { along: 0.3, up: 0.3, pitch: 8 * DEG },
  reach: { along: 0.27, up: 0.005, pitch: -4 * DEG },
};
const TRAIL: Leg = {
  push: { along: -0.3, up: -0.03, pitch: 62 * DEG },
  tuck: { along: -0.33, up: 0.24, pitch: 62 * DEG },
  reach: { along: -0.3, up: 0.24, pitch: 58 * DEG },
};
/** From a stand, over the standing feet: how far up, and the pitch. The left foot is drawn up a little more. */
const STAND_PUSH = { up: -0.05, pitch: 52 * DEG };
const STAND_TUCK = [{ up: 0.27, back: 0.03, pitch: 22 * DEG }, { up: 0.23, back: 0.08, pitch: 34 * DEG }] as const;
const STAND_REACH = { up: 0.012, pitch: 9 * DEG };
const LINE = 0.055;

/**
 * A running jump as one stride through the air, by how far through it he is (0 off the ground, 1 down
 * again on the same height). The leg in front comes through under him, knee first, goes out and comes
 * down; the one that pushed stays low behind as long as it reaches, folds up, and is under him again as
 * the other lands. So in a chain of hops each leg goes on where it is, and they take turns.
 */
type Key = readonly [at: number, along: number, up: number, pitch: number];
type Stride = readonly [front: readonly Key[], back: readonly Key[]];
const AHEAD: Stride = [
  [[0, -0.04, 0.34, 52], [0.2, 0.25, 0.41, 24], [0.46, 0.41, 0.28, 4], [0.76, 0.4, 0.09, -10], [1, 0.2, 0.004, -4]],
  [[0, 0.17, 0.004, 4], [0.09, -0.24, -0.02, 50], [0.24, -0.48, 0.07, 72], [0.48, -0.5, 0.27, 84], [0.76, -0.26, 0.4, 78], [1, -0.04, 0.34, 52]],
];
/** Crouched both knees stay drawn up in front of him, and only the feet take turns. */
const LOW: Stride = [
  [[0, 0, 0.19, 40], [0.2, 0.16, 0.25, 26], [0.48, 0.25, 0.21, 8], [0.78, 0.24, 0.07, -5], [1, 0.12, 0.004, 0]],
  [[0, 0.1, 0.004, 4], [0.1, -0.17, -0.02, 46], [0.25, -0.24, 0.08, 58], [0.5, -0.11, 0.22, 50], [0.8, -0.02, 0.23, 46], [1, 0, 0.19, 40]],
];
/** Backwards: short, on the toes, the knees in front of him. */
const BACK: Stride = [
  [[0, 0.02, 0.24, 34], [0.22, -0.16, 0.27, 48], [0.5, -0.27, 0.2, 52], [0.8, -0.27, 0.06, 40], [1, -0.16, 0.004, 24]],
  [[0, -0.12, 0.004, 24], [0.1, 0.12, -0.02, 34], [0.26, 0.27, 0.08, 26], [0.54, 0.24, 0.26, 20], [0.82, 0.11, 0.3, 26], [1, 0.02, 0.24, 34]],
];
/** Sideways: the leg on that side reaches out, the other pushes off and closes in under him. Not crossed, and always the same way round. */
const ASIDE: Stride = [
  [[0, -0.03, 0.05, 20], [0.2, 0.1, 0.25, 30], [0.5, 0.2, 0.27, 20], [0.8, 0.24, 0.08, 6], [1, 0.13, 0.004, 4]],
  [[0, 0, 0.004, 14], [0.1, -0.24, -0.02, 48], [0.26, -0.33, 0.1, 54], [0.55, -0.17, 0.27, 38], [0.82, -0.02, 0.22, 28], [1, -0.02, 0.05, 20]],
];
/** Crouched those two are smaller, by these shares. */
const LOW_ALONG = 0.8;
const LOW_UP = 0.52;
/** Falling deeper than where he left, by these shares of the speed he left with, he waits with both legs for the ground. */
const DEEPER_FROM = 1.12;
const DEEPER_FULL = 1.7;
/** Thrown up harder than this (shares of his own jump) he takes no stride up there. */
const THROWN_FROM = 1.3;
const THROWN_FULL = 1.8;
/** Travel this far off straight ahead or back is a hop to the side (radians). */
const ASIDE_FROM = 48 * DEG;
const ASIDE_FULL = 74 * DEG;
/** To the side the feet point this much of the way there. */
const ASIDE_YAW = 0.3;
/** With each stride the hips go round after the leg in front (radians). */
const HIP_STRIDE = 7 * DEG;

/** One number between the keys b and c, through all of them without a kink. */
function between(a: Key, b: Key, c: Key, d: Key, t: number, n: 1 | 2 | 3): number {
  const long = c[0] - b[0];
  const from = (c[n] - a[n]) / (c[0] - a[0]) * long;
  const to = (d[n] - b[n]) / (d[0] - b[0]) * long;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * b[n] + (t3 - 2 * t2 + t) * from + (3 * t2 - 2 * t3) * c[n] + (t3 - t2) * to;
}

function strideAt(keys: readonly Key[], s: number, out: LegPlace): LegPlace {
  let i = 0;
  while (i < keys.length - 2 && s > keys[i + 1][0]) i += 1;
  const b = keys[i];
  const c = keys[i + 1];
  const a = keys[i - 1] ?? b;
  const d = keys[i + 2] ?? c;
  const t = (s - b[0]) / (c[0] - b[0]);
  out.along = between(a, b, c, d, t, 1);
  out.up = between(a, b, c, d, t, 2);
  out.pitch = between(a, b, c, d, t, 3) * DEG;
  return out;
}

const _stride: LegPlace = { along: 0, up: 0, pitch: 0 };
const bump = (s: number, at: number, wide: number) => smoothstep(1 - Math.abs(s - at) / wide);

/** Shares of the three parts of a jump; they add up to 1. */
export class Air {
  /** How far through the stride he is (0-1), and how much there is of one. */
  through = 0;
  stride = 0;
  push = 0;
  tuck = 0;
  reach = 0;
  brace = 0;
  /** Which leg is in front, 0 left: it lands first. */
  lead: 0 | 1 = 0;
  private launch = 0;
  private readonly run: FootPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, toePitch: 0, kneeYaw: 0 };

  begin(lead: 0 | 1, verticalSpeed: number): void {
    this.lead = lead;
    this.launch = Math.max(0, verticalSpeed);
  }

  /** Once a frame, before the pose. */
  update(verticalSpeed: number): void {
    // Bounced up again in the air, by a pad.
    this.launch = Math.max(this.launch, verticalSpeed);
    const { launch } = this;
    this.push = launch > 0 ? smoothstep((verticalSpeed / launch - PUSH_UNTIL) / (1 - PUSH_UNTIL)) : 0;
    this.reach = smoothstep((-verticalSpeed - REACH_FROM) / (REACH_FULL - REACH_FROM));
    this.tuck = 1 - this.push - this.reach;
    this.brace = smoothstep((-verticalSpeed - BRACE_FROM) / (BRACE_FULL - BRACE_FROM));
    const left = launch > 0 ? verticalSpeed / launch : -1;
    this.through = clamp((1 - left) / 2, 0, 1);
    const jump = launch / JUMP_SPEED;
    this.stride = smoothstep((jump - 0.25) / 0.4) * (1 - smoothstep((jump - THROWN_FROM) / (THROWN_FULL - THROWN_FROM))) *
      (1 - smoothstep((-left - DEEPER_FROM) / (DEEPER_FULL - DEEPER_FROM)));
  }

  /** 0-1: the legs are long, just off the ground and again just before it. Crouched he springs up by it. */
  get spring(): number {
    return this.stride * (bump(this.through, 0.13, 0.13) + bump(this.through, 0.86, 0.14));
  }

  /** How far the hips are round after the leg in front, to the left (radians). */
  get hipTurn(): number {
    return (this.lead === 0 ? -1 : 1) * HIP_STRIDE * this.stride * Math.sin(Math.PI * this.through);
  }

  /** 0-1: how much of a hop to the side it is, `facing` off the way the legs run. */
  static aside(facing: number): number {
    return smoothstep((Math.abs(facing) - ASIDE_FROM) / (ASIDE_FULL - ASIDE_FROM));
  }

  /** How high the legs are drawn up, against the game's own jump. */
  private get height(): number {
    return lerp(FALL_TUCK, 1, Math.min(1, this.launch / JUMP_SPEED));
  }

  /** How much the legs do what they do in a run. */
  static running(speed: number): number {
    return smoothstep(speed / RUN_SPEED);
  }

  /** What the jump adds to the standing or running trunk. `calm` 0..1 takes from the gun's own movement. */
  trunk(pose: HumanPose, verticalSpeed: number, calm: number): void {
    const { push, tuck, reach, brace } = this;
    const { hips, chest, gun } = pose;
    const high = tuck * this.height;
    pose.hipHeight += 0.022 * push - 0.03 * high - 0.028 * reach - 0.03 * brace;
    hips.front += (-5 * push + 7 * high + 3 * reach + 5 * brace) * DEG;
    chest.front += (-4 * push + 6 * high + 3 * reach + 5 * brace) * DEG;
    // The gun stays behind on the way up and floats on the way down.
    const behind = clamp(verticalSpeed / JUMP_SPEED, -1, 1) * (1 - 0.8 * calm);
    gun.pocket[1] -= 0.014 * behind;
    gun.turn.front += 2.6 * DEG * behind;
    gun.shoulderUp[0] -= 5 * DEG * behind;
    gun.shoulderUp[1] -= 4 * DEG * behind;
  }

  /**
   * Both legs, after `body.placeTrunk` with this frame's trunk. `legYaw`: the way
   * they face, from the aim; `way` -1 when they run backwards. `running` 0..1, from `Air.running`.
   */
  legs(
    body: HumanBody, crouch: number, empty: number, legYaw: number, way: 1 | -1, running: number, aside: number,
    feet: readonly [FootPose, FootPose],
  ): void {
    const { push, tuck, reach, brace, run } = this;
    const high = tuck * this.height;
    // A shorter jump keeps the rest of the way at the reach.
    const down = reach + tuck - high;
    for (let i = 0; i < 2; i += 1) {
      const leg = body.legs[i];
      const foot = feet[i];
      const own = STAND_TUCK[i];
      const pitch = push * STAND_PUSH.pitch + high * own.pitch + down * STAND_REACH.pitch;
      stanceFoot(body, i, crouch, 0, 0, foot, empty);
      const flat = Math.max(foot.pitch, pitch);
      foot.pitch = flat;
      foot.z -= high * own.back;
      foot.x += leg.side * 0.03 * brace;
      foot.y = footDepth(leg, flat) + push * STAND_PUSH.up + high * own.up + down * STAND_REACH.up;
      if (running > 0) {
        const { push: a, tuck: b, reach: c } = i === this.lead ? LEAD : TRAIL;
        const along = (push * a.along + high * b.along + down * c.along) * way;
        const sin = Math.sin(legYaw);
        const cos = Math.cos(legYaw);
        const line = leg.side * LINE;
        // Backwards a foot comes down on its toes, as from a stand.
        run.pitch = way > 0 ? push * a.pitch + high * b.pitch + down * c.pitch : pitch + 12 * DEG * down;
        run.yaw = legYaw + leg.side * 5 * DEG;
        run.x = body.hips.x + sin * along + cos * line;
        run.z = body.hips.z + cos * along - sin * line;
        run.y = footDepth(leg, run.pitch) + push * a.up + high * b.up + down * c.up;
        if (this.stride > 0) this.strideOf(body, i, crouch, legYaw, way, aside, run);
        foot.x = lerp(foot.x, run.x, running);
        foot.y = lerp(foot.y, run.y, running);
        foot.z = lerp(foot.z, run.z, running);
        foot.yaw = lerp(foot.yaw, run.yaw, running);
        foot.kneeYaw = lerp(foot.kneeYaw, run.yaw, running);
        foot.pitch = lerp(foot.pitch, run.pitch, running);
      }
      // The toes hang.
      foot.toePitch = foot.pitch * (foot.pitch > 0 ? 0.75 : 1);
    }
  }

  /** Lays the stride through the air over where a foot would only hang. */
  private strideOf(body: HumanBody, i: number, crouch: number, legYaw: number, way: 1 | -1, aside: number, foot: FootPose): void {
    const leg = body.legs[i];
    const { stride, through } = this;
    const long = lerp(1, LOW_ALONG, crouch);
    const high = lerp(1, LOW_UP, crouch);
    if (aside < 1) {
      const share = stride * (1 - aside);
      const role = i === this.lead ? 0 : 1;
      let { along, up, pitch } = strideAt((way > 0 ? AHEAD : BACK)[role], through, _stride);
      if (way < 0) {
        along *= long;
        up *= high;
      } else if (crouch > 0) {
        strideAt(LOW[role], through, _stride);
        along = lerp(along, _stride.along, crouch);
        up = lerp(up, _stride.up, crouch);
        pitch = lerp(pitch, _stride.pitch, crouch);
      }
      const sin = Math.sin(legYaw);
      const cos = Math.cos(legYaw);
      const line = leg.side * LINE;
      foot.x = lerp(foot.x, body.hips.x + sin * along + cos * line, share);
      foot.z = lerp(foot.z, body.hips.z + cos * along - sin * line, share);
      foot.y = lerp(foot.y, footDepth(leg, pitch) + up, share);
      foot.pitch = lerp(foot.pitch, pitch, share);
    }
    if (aside <= 0) return;
    // The way he goes, to his left or right: `legYaw` is a share of its angle from ahead or back.
    const to = Math.sign(legYaw) * way;
    const share = stride * aside;
    const { along, up, pitch } = strideAt(ASIDE[leg.side === to ? 0 : 1], through, _stride);
    foot.x = lerp(foot.x, body.hips.x + to * along * long + leg.side * 0.1, share);
    foot.z = lerp(foot.z, body.hips.z + (leg.side === to ? 0.03 : -0.05), share);
    foot.y = lerp(foot.y, footDepth(leg, pitch) + up * high, share);
    foot.pitch = lerp(foot.pitch, pitch, share);
    foot.yaw = lerp(foot.yaw, legYaw * ASIDE_YAW + leg.side * 7 * DEG, share);
    foot.kneeYaw = lerp(foot.kneeYaw, legYaw * ASIDE_YAW + leg.side * 12 * DEG, share);
  }
}

/** How deep the knees give for a fall that ends this fast (metres, m/s), and how long until the lowest point (seconds). */
const GIVE_PER_SPEED = 0.0165;
const DEEPEST = 0.31;
const NO_GIVE_UNDER = 1.5;
const LOWEST_AFTER = [0.085, 0.13] as const;
/** Running on takes the fall up in the next steps; crouched there is less room; and the player's own view dips less. */
const RUNNING_GIVE = 0.6;
const CROUCHED_GIVE = 0.4;
const FIRST_PERSON_GIVE = 0.5;
/** Hips and chest fold over the bent knees (radians per metre). */
const HIP_FOLD = 0.95;
const CHEST_FOLD = 1.35;

/**
 * The knees taking up a fall: the hips go on down at about half the speed of the
 * fall and come back up on a critically damped spring. Laid over the finished pose,
 * so the feet stay where they are and only the knees bend.
 */
export class Landing {
  /** Metres down now. */
  dip = 0;
  private speed = 0;
  private rate = 1;

  reset(): void {
    this.dip = 0;
    this.speed = 0;
  }

  /** `fall`: speed down at the ground, m/s, positive. */
  land(fall: number, running: number, crouch: number, firstPerson: number): void {
    if (fall < NO_GIVE_UNDER) return;
    let depth = Math.min(DEEPEST, fall * GIVE_PER_SPEED);
    this.rate = 1 / lerp(LOWEST_AFTER[0], LOWEST_AFTER[1], depth / DEEPEST);
    depth *= lerp(1, RUNNING_GIVE, running) * lerp(1, CROUCHED_GIVE, crouch) * lerp(1, FIRST_PERSON_GIVE, firstPerson);
    // From rest the deepest point of the spring is speed / (e * rate).
    this.speed += depth * Math.E * this.rate;
  }

  update(dt: number): void {
    const { rate } = this;
    if (this.dip === 0 && this.speed === 0) return;
    const push = (this.speed + rate * this.dip) * dt;
    const fade = Math.exp(-rate * dt);
    this.speed = (this.speed - rate * push) * fade;
    this.dip = (this.dip + push) * fade;
    if (this.dip < 1e-5 && Math.abs(this.speed) < 1e-4) this.reset();
  }

  /** `chest` 0..1: how much of the fold the chest takes. */
  apply(pose: HumanPose, chest: number): void {
    const { dip } = this;
    if (dip === 0) return;
    pose.hipHeight -= dip;
    pose.hips.front += dip * HIP_FOLD;
    pose.chest.front += dip * CHEST_FOLD * chest;
    pose.headTurn.front += dip * 0.35;
    for (let i = 0; i < 2; i += 1) pose.gun.shoulderUp[i] -= dip * 0.5;
  }
}
