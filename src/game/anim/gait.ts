import * as THREE from "three";
import { footDepth, type HumanBody, kneeBend, type Leg, legReach, rollAnkle, softLegReach, thighLead, toeRoom } from "./human-body";
import type { FootPose, HumanPose } from "./human-pose";

/**
 * Walking and running as a function of the phase, for any direction and speed.
 *
 * A foot on the ground stays exactly where it landed: the ankle follows from
 * the foot rolling over heel and ball, the knee from the ankle and the hips. In
 * the air the leg swings by its joints (thigh, knee, ankle), as a real leg does,
 * and leaves and meets the ground at the speed the planted leg has there, so
 * neither the foot nor the knee jumps.
 *
 * Phase 0 is the left foot landing, 0.5 the right.
 */
export type Gait = {
  /** Steps a minute at `speed`; other speeds share the change between longer and quicker steps. */
  cadence: number;
  speed: number;
  /** Below this speed the steps only get shorter, not slower (m/s). */
  slowest: number;
  /** Share of the cycle a foot is on the ground; under 0.5 there is a flight. */
  duty: number;
  /** Middle of the ground contact ahead of the hips, along the way the legs face. */
  ahead: number;
  /** Half the distance between the two lines the feet land on. */
  width: number;
  /** Hip joint height as a share of the leg's length and the ankle's height. */
  hipHeight: number;
  /** Hips up and down, half the range (metres), lowest this share of the cycle after a landing. */
  bounce: number;
  bounceLow: number;
  /** Head over to the standing foot, half the range (metres), and the chest leaning that way (radians). */
  sway: number;
  chestSway: number;
  /** Half ranges of the pelvis: turning with the stride, dropping on the free side. */
  pelvisYaw: number;
  pelvisDrop: number;
  /** Chest against the pelvis' turn. */
  chestYaw: number;
  /** Bent forward over the gun, whatever the way of travel. */
  hipFold: number;
  chestFold: number;
  /** Leaning into the way of travel: hips and chest, and how much the lean rocks each step. */
  hipLean: number;
  chestLean: number;
  leanRock: number;
  /** Foot pitch: landing, share of contact until flat, share where the heel comes up, leaving. */
  land: number;
  flatAt: number;
  heelUpAt: number;
  leave: number;
  /** Swing: highest thigh and most bent knee (radians), and when (share of the swing). */
  thigh: number;
  thighAt: number;
  knee: number;
  kneeAt: number;
  /** The foot's pitch against the shin in the middle of the swing (- toes up). */
  ankle: number;
  /** The sole clears the ground by at least this in the middle of the swing (metres). */
  clear: number;
  /** Feet turned out from the way the legs face, and knees. */
  toeOut: number;
};

export const GAIT_KEYS = [
  "cadence", "speed", "slowest", "duty", "ahead", "width", "hipHeight", "bounce", "bounceLow", "sway", "chestSway", "pelvisYaw",
  "pelvisDrop", "chestYaw", "hipFold", "chestFold", "hipLean", "chestLean", "leanRock", "land", "flatAt", "heelUpAt", "leave", "thigh",
  "thighAt", "knee", "kneeAt", "ankle", "clear", "toeOut",
] as const satisfies readonly (keyof Gait)[];

/** Where the travel goes and how the body stands to it. Radians, + left of the aim. */
export type Heading = {
  /** Unit travel direction in the body frame. */
  x: number;
  z: number;
  speed: number;
  /** 1: the legs run the way they face. -1: they run backwards. */
  way: 1 | -1;
  /** The way the feet and knees face, the pelvis and the chest. */
  legYaw: number;
  hipYaw: number;
  chestYaw: number;
};

const TAU = Math.PI * 2;
/** Longer steps take this share of a speed change, quicker ones the rest. */
const STRIDE_SHARE = 0.55;
const EPS = 0.004;
/** The hips sink until a landing or leaving leg is no longer than this share of its length. */
const LONGEST_STEP = 0.965;
const CONTACT_ENDS = [0, 0.85, 1] as const;
/** The chest turns this share of the cycle after the hips. */
const CHEST_LAG = 0.045;

/** Over this many metres the clearance takes over from the swing's own height. */
const LIFT_EASE = 0.02;
/** The clearance is reached at this share of the swing, and let go the later and steeper the larger this power. */
const CLEAR_RISE = 0.2;
const CLEAR_DROP = 8;
/** The knee starts to give this much as fast before the foot lands as after it: the landing itself is a knock. */
const LANDING_GIVE = 0.7;
/** ... and the foot is held ready for it. */
const FOOT_GIVE = 0.35;
/** A swinging leg never locks. */
const LEAST_KNEE = 19 * (Math.PI / 180);
const KNEE_EASE = 10 * (Math.PI / 180);

const _ankle = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _ground = new THREE.Vector2();

/** Leg described from the hip: angle in the way it faces, sideways offset, knee bend, foot pitch. */
type LegState = { thigh: number; knee: number; out: number; pitch: number };
const state = (): LegState => ({ thigh: 0, knee: 0, out: 0, pitch: 0 });
const _leave = state();
const _leaveBefore = state();
const _land = state();
const _landAfter = state();

/** The swing being worked out: how far through it is, and how many of its lengths a second EPS stands for. */
const swing = { t: 0, rate: 0 };
/** A joint's way through the swing, over `peak` at `when`; it meets the landing at `give` times its speed. */
function swingCurve(key: keyof LegState, peak: number, when: number, give: number): number {
  const { t, rate } = swing;
  return through(
    _leave[key], (_leave[key] - _leaveBefore[key]) * rate, peak, when,
    _land[key], (_landAfter[key] - _land[key]) * rate * give, t,
  );
}

export function cycleSeconds(gait: Gait, speed: number): number {
  const ratio = Math.max(speed, gait.slowest) / gait.speed;
  return 120 / (gait.cadence * ratio ** (1 - STRIDE_SHARE));
}

function smooth(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

function hermite(a: number, slopeA: number, b: number, slopeB: number, span: number, t: number): number {
  const s = t / span;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * span * slopeA +
    (3 * s2 - 2 * s3) * b + (s3 - s2) * span * slopeB;
}

/** `value` where it is positive and 0 where it is not, rounded over the corner. */
export function lack(value: number, ease: number): number {
  if (value <= -ease) return 0;
  return value > ease ? value : (value + ease) ** 2 / (4 * ease);
}

/** From a to b over the swing, through `peak` (flat there) at `at`. */
function through(a: number, slopeA: number, peak: number, at: number, b: number, slopeB: number, t: number): number {
  return t < at ? hermite(a, slopeA, peak, 0, at, t) : hermite(peak, 0, b, slopeB, 1 - at, t - at);
}

/** Pitch of a planted foot: lands, lies flat, and the heel comes up. */
function contactPitch(gait: Gait, share: number): number {
  if (share < gait.flatAt) return gait.land * (1 - smooth(share / gait.flatAt));
  if (share <= gait.heelUpAt) return 0;
  // Still rising as it leaves: the last part of a longer curve.
  const t = (share - gait.heelUpAt) / (1 - gait.heelUpAt);
  return gait.leave * t * t * (1.6 - 0.6 * t);
}

/** Everything but the feet at a phase. */
export function gaitTrunk(gait: Gait, heading: Heading, phase: number, pose: HumanPose): void {
  const { x: dx, z: dz, way, legYaw, hipYaw, chestYaw } = heading;
  // Sideways of the legs, to their left.
  const lx = Math.cos(legYaw);
  const lz = -Math.sin(legYaw);
  const stride = Math.cos(TAU * phase) * way;
  const standing = Math.cos(TAU * (phase - gait.duty / 2));
  const step = Math.cos(2 * TAU * (phase - gait.bounceLow));
  pose.hipHeight = -gait.bounce * step;
  pose.head.x = gait.sway * standing * lx;
  pose.head.z = gait.sway * standing * lz;
  const drop = -gait.pelvisDrop * standing;
  // The chest leans over the standing leg while the pelvis drops the other way, so the spine bends and the head stays.
  const chestSide = gait.chestSway * standing;
  const rock = gait.leanRock * step;
  pose.hips.yaw = hipYaw - gait.pelvisYaw * stride;
  pose.hips.side = drop * lx + gait.hipLean * dx;
  pose.hips.front = drop * lz + gait.hipFold + gait.hipLean * dz;
  // The shoulders answer the hips a little late.
  pose.chest.yaw = chestYaw + gait.chestYaw * Math.cos(TAU * (phase - CHEST_LAG)) * way;
  pose.chest.side = chestSide * lx + (gait.chestLean + rock) * dx;
  pose.chest.front = chestSide * lz + gait.chestFold + (gait.chestLean + rock) * dz;
}

/**
 * Feet, knees and hips for a phase. `trunk` fills the trunk of `pose` for any
 * phase: `gaitTrunk` plus whatever the caller lays over it (aim, lean).
 */
export class GaitLegs {
  /** After `place`, left and right: on the ground, and where a flat foot would stand there (body frame). */
  readonly planted: [boolean, boolean] = [false, false];
  readonly ground = [new THREE.Vector2(), new THREE.Vector2()] as const;
  private readonly line = { x: 0, z: 0 };

  constructor(private readonly body: HumanBody) {}

  /** Call once per pose, with the trunk as it is on average, before `place`. */
  centre(): void {
    this.line.x = this.body.hips.x;
    this.line.z = this.body.hips.z;
  }

  /**
   * How much lower the hips must run so the leg still bends when the foot lands
   * and leaves (metres): long legs, short legs and long steps all differ.
   */
  sink(gait: Gait, heading: Heading, scratch: HumanPose, trunk: (phase: number, pose: HumanPose) => void): number {
    const travel = heading.speed * cycleSeconds(gait, heading.speed);
    let sink = 0;
    for (const leg of this.body.legs) {
      const offset = leg.side > 0 ? 0 : 0.5;
      const longest = leg.length * LONGEST_STEP;
      for (const share of CONTACT_ENDS) {
        trunk(share * gait.duty - offset, scratch);
        this.body.placeTrunk(scratch);
        this.footAt(gait, heading, leg, share, travel, _ankle);
        const hip = this.body.hipJoint(leg, _hip);
        const flat = Math.hypot(hip.x - _ankle.x, hip.z - _ankle.z);
        const height = Math.sqrt(Math.max(0, longest * longest - flat * flat));
        sink = Math.max(sink, hip.y - _ankle.y - height);
      }
    }
    return sink;
  }

  place(
    gait: Gait,
    heading: Heading,
    phase: number,
    scratch: HumanPose,
    trunk: (phase: number, pose: HumanPose) => void,
    out: readonly [FootPose, FootPose],
  ): void {
    const { body } = this;
    const travel = heading.speed * cycleSeconds(gait, heading.speed);
    for (const leg of body.legs) {
      const u = THREE.MathUtils.euclideanModulo(phase + (leg.side > 0 ? 0 : 0.5), 1);
      const offset = leg.side > 0 ? 0 : 0.5;
      const index = leg.side > 0 ? 0 : 1;
      const foot = out[index];
      this.planted[index] = u < gait.duty;
      this.standAt(gait, heading, leg, u / gait.duty, travel, this.ground[index]);
      foot.yaw = heading.legYaw + leg.side * gait.toeOut;
      foot.kneeYaw = heading.legYaw + leg.side * gait.toeOut * 0.6;
      if (u < gait.duty) {
        trunk(phase, scratch);
        body.placeTrunk(scratch);
        this.contact(gait, heading, leg, u / gait.duty, travel, _ankle);
        foot.pitch = contactPitch(gait, u / gait.duty);
        foot.toePitch = Math.min(0, foot.pitch);
      } else {
        trunk(gait.duty - offset, scratch);
        this.legAt(gait, heading, leg, gait.duty, travel, scratch, _leave);
        trunk(gait.duty - EPS - offset, scratch);
        this.legAt(gait, heading, leg, gait.duty - EPS, travel, scratch, _leaveBefore);
        trunk(-offset, scratch);
        this.legAt(gait, heading, leg, 0, travel, scratch, _land);
        trunk(EPS - offset, scratch);
        this.legAt(gait, heading, leg, EPS, travel, scratch, _landAfter);
        const t = (u - gait.duty) / (1 - gait.duty);
        const rate = (1 - gait.duty) / EPS;
        swing.t = t;
        swing.rate = rate;
        const thigh = swingCurve("thigh", gait.thigh, gait.thighAt, 1);
        const free = swingCurve("knee", gait.knee, gait.kneeAt, LANDING_GIVE);
        const knee = free + lack(LEAST_KNEE - free, KNEE_EASE);
        const sideways = hermite(
          _leave.out, (_leave.out - _leaveBefore.out) * rate, _land.out, (_landAfter.out - _land.out) * rate, 1, t,
        );
        foot.pitch = swingCurve("pitch", gait.ankle, 0.42, FOOT_GIVE) - (thigh - knee);
        trunk(phase, scratch);
        body.placeTrunk(scratch);
        this.fromHip(heading, leg, thigh, knee, sideways, _ankle);
        // Nothing at both ends: the foot leaves and lands on the path of the planted one.
        const clear = smooth(t / CLEAR_RISE) * (1 - t ** CLEAR_DROP);
        _ankle.y += lack(gait.clear * clear - (_ankle.y - footDepth(leg, foot.pitch)), LIFT_EASE * clear);
        // The toes let go of their bend after the foot leaves, and take it up before it lands
        // on its ball; never faster than the foot gives them room.
        const toes = Math.max(1 - smooth(t / 0.4), smooth((t - 0.65) / 0.35));
        const joint = _ankle.y + Math.cos(foot.pitch) * leg.ball.y - Math.sin(foot.pitch) * leg.ball.z;
        foot.toePitch = foot.pitch > 0 ? Math.min(foot.pitch * (1 - toes), toeRoom(leg, joint)) : foot.pitch;
      }
      foot.x = _ankle.x;
      foot.y = _ankle.y;
      foot.z = _ankle.z;
    }
  }

  /** Where a planted foot stands, `share` through its contact. */
  private standAt(gait: Gait, heading: Heading, leg: Leg, share: number, travel: number, out: THREE.Vector2): void {
    const along = travel * gait.duty * (0.5 - share);
    const face = heading.legYaw;
    out.set(
      this.line.x + Math.sin(face) * gait.ahead + heading.x * along + Math.cos(face) * leg.side * gait.width,
      this.line.z + Math.cos(face) * gait.ahead + heading.z * along - Math.sin(face) * leg.side * gait.width,
    );
  }

  /** Ankle of a planted foot, `share` through its contact. */
  private footAt(gait: Gait, heading: Heading, leg: Leg, share: number, travel: number, out: THREE.Vector3): void {
    this.standAt(gait, heading, leg, share, travel, _ground);
    rollAnkle(leg, _ground.x, _ground.y, heading.legYaw + leg.side * gait.toeOut, contactPitch(gait, share), out);
  }

  private contact(gait: Gait, heading: Heading, leg: Leg, share: number, travel: number, out: THREE.Vector3): void {
    this.footAt(gait, heading, leg, share, travel, out);
    // A leg that would lock lets the foot come up instead.
    const hip = this.body.hipJoint(leg, _hip);
    const reach = hip.distanceTo(out);
    const eased = softLegReach(leg, reach);
    if (eased < reach) out.sub(hip).multiplyScalar(eased / reach).add(hip);
  }

  /** The leg `u` of a cycle after its landing, hung from `trunk` as it is then. */
  private legAt(
    gait: Gait, heading: Heading, leg: Leg, u: number, travel: number, trunk: HumanPose, into: LegState,
  ): void {
    this.body.placeTrunk(trunk);
    this.contact(gait, heading, leg, u / gait.duty, travel, _ankle);
    this.body.hipJoint(leg, _hip);
    _ankle.sub(_hip);
    const sin = Math.sin(heading.legYaw);
    const cos = Math.cos(heading.legYaw);
    const forward = _ankle.x * sin + _ankle.z * cos;
    into.out = _ankle.x * cos - _ankle.z * sin;
    into.knee = kneeBend(leg, _ankle.length());
    into.thigh = Math.atan2(forward, -_ankle.y) + thighLead(leg, into.knee);
    // Against the shin.
    into.pitch = contactPitch(gait, u / gait.duty) + into.thigh - into.knee;
  }

  private fromHip(heading: Heading, leg: Leg, thigh: number, knee: number, sideways: number, out: THREE.Vector3): void {
    const reach = legReach(leg, knee);
    const plane = Math.sqrt(Math.max(1e-4, reach * reach - sideways * sideways));
    const angle = thigh - thighLead(leg, knee);
    const sin = Math.sin(heading.legYaw);
    const cos = Math.cos(heading.legYaw);
    const forward = plane * Math.sin(angle);
    this.body.hipJoint(leg, out);
    out.x += forward * sin + sideways * cos;
    out.y -= plane * Math.cos(angle);
    out.z += forward * cos - sideways * sin;
  }
}
