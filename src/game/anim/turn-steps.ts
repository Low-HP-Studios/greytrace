import * as THREE from "three";
import { stepAlong, stepLift } from "./ease";

/**
 * Turning on the spot. The feet stay on the ground while the aim turns away from
 * them; when the hips have no more room, or the turn is over, they step round one
 * after the other, the foot on the side of the turn first.
 *
 * Every foot is one number: how far its place is turned from the aim (radians, +
 * left) about the middle of the player. On the ground it falls behind the aim by
 * what the aim turns, in the air it goes on to a little ahead of it.
 */
const DEG = Math.PI / 180;
/** Turned this far from the feet they have to step. */
const STEP_AT = 52 * DEG;
/** A foot is dragged round rather than twisted further than this. */
const MOST = 80 * DEG;
/** After a turn the feet come round when it has been quiet for so long, if they are off by more than this. */
const QUIET_RATE = 0.4;
const QUIET_SECONDS = 0.22;
const SETTLE_FROM = 11 * DEG;
const SAME_PLACE = 5 * DEG;
/** One step, seconds: slowly, and while the aim whips round. The other foot starts at this share of it. */
const SLOW_STEP = 0.3;
const FAST_STEP = 0.15;
const FAST_RATE = 8;
const OTHER_FOOT_AT = 0.62;
/** A step lands where the aim is going to be in so many seconds, and no further ahead than so much. */
const LEAD_SECONDS = 0.16;
const MOST_LEAD = 34 * DEG;
/** The turn's speed is smoothed over this time: a mouse stutters. */
const RATE_SECONDS = 0.05;
const STEP_LIFT = 0.055;
const FULL_LIFT_AT = 35 * DEG;

const { clamp } = THREE.MathUtils;

export class TurnSteps {
  readonly yaw: [number, number] = [0, 0];
  /** How high each foot is on its way (metres). */
  readonly lift: [number, number] = [0, 0];
  /** Share of the step, or -1 on the ground; and where it began. */
  private readonly at: [number, number] = [-1, -1];
  private readonly from: [number, number] = [0, 0];
  private seconds = SLOW_STEP;
  private rate = 0;
  private quietFor = 0;
  /** The foot that still has to follow in this pair of steps, or -1. */
  private next = -1;

  reset(): void {
    this.yaw.fill(0);
    this.lift.fill(0);
    this.at.fill(-1);
    this.rate = 0;
    this.quietFor = 0;
    this.next = -1;
  }

  /** The hips stand between the feet. */
  get middle(): number {
    return (this.yaw[0] + this.yaw[1]) / 2;
  }

  /** `turned`: how far the aim turned in this frame, + left. */
  update(turned: number, dt: number): void {
    if (dt <= 0) return;
    const { yaw, at, from, lift } = this;
    this.rate += (turned / dt - this.rate) * (1 - Math.exp(-dt / RATE_SECONDS));
    this.quietFor = Math.abs(this.rate) < QUIET_RATE ? this.quietFor + dt : 0;
    const lead = clamp(this.rate * LEAD_SECONDS, -MOST_LEAD, MOST_LEAD);
    for (let i = 0; i < 2; i += 1) {
      if (at[i] < 0) {
        yaw[i] = clamp(yaw[i] - turned, -MOST, MOST);
        continue;
      }
      from[i] = clamp(from[i] - turned, -MOST, MOST);
      at[i] = Math.min(1, at[i] + dt / this.seconds);
      const t = at[i];
      yaw[i] = from[i] + (lead - from[i]) * stepAlong(t);
      lift[i] = STEP_LIFT * stepLift(t) * Math.min(1, Math.abs(from[i] - lead) / FULL_LIFT_AT);
      if (t < 1) continue;
      at[i] = -1;
      lift[i] = 0;
    }
    if (this.next >= 0) {
      const other = at[1 - this.next];
      if (other >= 0 && other < OTHER_FOOT_AT) return;
      this.lead(this.next, lead);
      this.next = -1;
      return;
    }
    if (at[0] >= 0 || at[1] >= 0) return;
    const { middle } = this;
    const furthest = Math.max(Math.abs(yaw[0]), Math.abs(yaw[1]));
    const settle = this.quietFor > QUIET_SECONDS && furthest > SETTLE_FROM;
    if (Math.abs(middle) < STEP_AT && !settle) return;
    const pace = Math.min(1, Math.abs(this.rate) / FAST_RATE);
    this.seconds = SLOW_STEP + (FAST_STEP - SLOW_STEP) * pace;
    const first = middle < 0 ? 0 : 1;
    this.lead(first, lead);
    this.next = 1 - first;
  }

  private lead(foot: number, to: number): void {
    if (Math.abs(this.yaw[foot] - to) < SAME_PLACE) return;
    this.at[foot] = 0;
    this.from[foot] = this.yaw[foot];
  }
}
