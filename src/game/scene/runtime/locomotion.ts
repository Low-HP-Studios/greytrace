import { isSprintInputEligible } from "../../movement";
import type { MovementTier } from "../../types";

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** How long a reload takes in all, from how far it is and what is left of it. */
export function resolveStateDurationSeconds(progress: number, remainingMs: number) {
  const remainingFraction = Math.max(0.001, 1 - clamp(progress, 0, 1));
  return Math.max(0.1, remainingMs / 1000 / remainingFraction);
}

/** From standing all the way down, and back up. */
const DOWN_MS = 200;
const UP_MS = 217;

/** Whether he is on his way into or out of a crouch: for its sound, and a gun is not in the sprint meanwhile. */
export class CrouchChange {
  private was = false;
  private to: 0 | 1 | null = null;
  private from = 0;
  private startedMs = 0;
  private lastsMs = 0;

  get changing(): boolean {
    return this.to !== null;
  }

  reset(): void {
    this.was = false;
    this.to = null;
  }

  /** Once per frame; true as he goes down, for the sound. */
  step(crouched: boolean, sliding: boolean, keyHeld: boolean, nowMs: number): boolean {
    let pose = this.was ? 1 : 0;
    if (this.to !== null) {
      const done = clamp((nowMs - this.startedMs) / this.lastsMs, 0, 1);
      pose = this.from + (this.to - this.from) * done;
      if (done >= 1) this.to = null;
    }
    const changed = crouched !== this.was;
    this.was = crouched;
    if (sliding) this.to = null;
    // (A jump out of a crouch with the key still down: he will be down again.)
    if (sliding || !changed || (!crouched && keyHeld)) return false;
    const to = crouched ? 1 : 0;
    const way = Math.abs(to - pose);
    if (way <= 0.001) this.to = null;
    if (way <= 0.001 || this.to === to) return false;
    this.from = pose;
    this.to = to;
    this.startedMs = nowMs;
    this.lastsMs = (crouched ? DOWN_MS : UP_MS) * way;
    return crouched;
  }
}

/** The keys may say something else for so long without an end of the sprint. */
const GRACE_MS = 120;
/** He lets go of them and stands: the gun stays in the sprint for this long, or until he has stopped. */
const STOPS_MS = 367;
const STOPS_FROM_SPEED = 1.25;

export type GunSprintFrame = {
  /** A gun is up, and he neither aims nor crouches. */
  carries: boolean;
  /** On the ground, and going somewhere. */
  moves: boolean;
  sprintPressed: boolean;
  /** Something that holds the sprint: the trigger. */
  held: boolean;
  moveX: number;
  moveY: number;
  speed: number;
  sliding: boolean;
  nowMs: number;
};

/** Whether the gun in his hands is carried as in a sprint. */
export class GunSprint {
  private state: "off" | "on" | "stops" = "off";
  private untilMs = 0;
  private graceMs = 0;

  reset(): void {
    this.state = "off";
    this.untilMs = this.graceMs = 0;
  }

  step({ carries, moves, sprintPressed, held, moveX, moveY, speed, sliding, nowMs }: Readonly<GunSprintFrame>): boolean {
    if (!carries) {
      this.reset();
      return false;
    }
    const asked = moves && sprintPressed && isSprintInputEligible(moveX, moveY) && !held;
    if (asked) this.graceMs = nowMs + GRACE_MS;
    if (asked || (!held && this.state !== "off" && nowMs < this.graceMs)) {
      if (this.state === "off" || (this.state === "stops" && asked && nowMs >= this.untilMs)) this.state = "on";
    } else if (this.state === "on") {
      const steers = Math.abs(moveX) > 0.05 || Math.abs(moveY) > 0.05;
      if (!sliding && !steers && speed <= STOPS_FROM_SPEED) {
        this.state = "stops";
        this.untilMs = nowMs + STOPS_MS;
      } else if (steers) this.state = "off";
    }
    if (this.state === "stops" && nowMs >= this.untilMs) this.state = "off";
    return this.state !== "off" && moves;
  }
}

/** The pace each recording of a step goes with (m/s). */
const PACE = { bare: 5.2, jog: 5.616, walk: 1.04, sprint: 8.588 };
/** More of it than this to a side or back, and he goes that way (0-1). */
const SIDEWAYS = 0.35;

export type StepFrame = {
  armed: boolean;
  aims: boolean;
  crouched: boolean;
  /** On his way into or out of a crouch (`CrouchChange`), or only gliding on: as recorded. */
  between: boolean;
  /** The gun is in the sprint (`GunSprint`). */
  sprints: boolean;
  tier: MovementTier;
  /** Over the ground, to his right and ahead (m/s). */
  right: number;
  ahead: number;
};

/** How fast the sound of a step is played: a little by his pace and the way he goes. */
export function stepRate({ armed, aims, crouched, between, sprints, tier, right, ahead }: Readonly<StepFrame>): number {
  if (between) return 1;
  if (crouched) return 0.84;
  if (!armed && tier === "run") return 1.22;
  const speed = Math.hypot(right, ahead);
  const by = (pace: number) => clamp(speed / pace, 0.55, 1.25);
  if (sprints) return 1.12 * by(PACE.sprint);
  const x = Math.abs(right) / Math.max(speed, 1e-4);
  const y = ahead / Math.max(speed, 1e-4);
  const jogs = armed && !aims && tier !== "walk";
  const slanted = !aims && x > SIDEWAYS && Math.abs(y) > SIDEWAYS;
  let way: number;
  if (slanted && y < 0) way = 0.98;
  else if (slanted && !armed) way = 1.06;
  else if (slanted || Math.abs(y) >= x) way = jogs ? 1.12 : y >= 0 ? 1 : 0.92;
  else way = 1.06;
  return way * by(!armed ? PACE.bare : tier === "walk" ? PACE.walk : PACE.jog);
}

/** So many steps until one of the rarer recordings. */
export function createSometimesStepWindow() {
  return 4 + Math.floor(Math.random() * 5);
}

export function easeInOutCubic(value: number) {
  return value < 0.5
    ? 4 * value * value * value
    : 1 - Math.pow(-2 * value + 2, 3) / 2;
}
