import { createEased, easeTowards, setEased } from "./ease";

/** What the player holds down or is in the middle of, as targets: crouch, sprint and aim 0 or 1, lean -1 to 1. */
export type StanceKeys = { crouch: number; lean: number; sprint: number; aim: number };

/** Half the time to get there, seconds. */
const LEAN_SECONDS = 0.11;
/** The same for a peek that has to come in before a wall is there. */
const LEAN_IN_SECONDS = 0.07;
const CROUCH_DOWN_SECONDS = 0.13;
const CROUCH_UP_SECONDS = 0.16;
const SPRINT_SECONDS = 0.16;
const AIM_SECONDS = 0.09;

/**
 * Eases the player's keys for `HumanMotion`. Fed straight from the keys: an ease
 * that starts at full speed, as `damp` does, jerks the head.
 */
export class StanceEasing implements StanceKeys {
  crouchDownSeconds = CROUCH_DOWN_SECONDS;
  crouchUpSeconds = CROUCH_UP_SECONDS;
  private readonly parts = { crouch: createEased(), lean: createEased(), sprint: createEased(), aim: createEased() };

  get crouch(): number { return this.parts.crouch.value; }
  get lean(): number { return this.parts.lean.value; }
  get sprint(): number { return this.parts.sprint.value; }
  get aim(): number { return this.parts.aim.value; }

  /** There at once: a spawn, or a body that was out of sight. */
  snap(keys: StanceKeys): void {
    const { crouch, lean, sprint, aim } = this.parts;
    setEased(crouch, keys.crouch);
    setEased(lean, keys.lean);
    setEased(sprint, keys.sprint);
    setEased(aim, keys.aim);
  }

  /** Holds the peek within -left to right (0 to 1 each): a wall is in the way. It comes on in from there, towards `target`. */
  limitLean(left: number, right: number, target: number, dt: number): void {
    const { lean } = this.parts;
    const to = Math.min(right, Math.max(-left, lean.value));
    if (to === lean.value) return;
    const speed = dt > 0 ? lean.speed + (to - lean.value) / dt : 0;
    // No faster than the spring can stop at the target.
    const most = (target - to) * (2 / LEAN_SECONDS);
    lean.speed = Math.max(Math.min(most, 0), Math.min(Math.max(most, 0), speed));
    lean.value = to;
  }

  /** `hurry`: a wall is about to take the peek further out than `keys.lean`. */
  step(keys: StanceKeys, dt: number, hurry = false): void {
    const { crouch, lean, sprint, aim } = this.parts;
    easeTowards(crouch, keys.crouch, keys.crouch > crouch.value ? this.crouchDownSeconds : this.crouchUpSeconds, dt);
    easeTowards(lean, keys.lean, hurry ? LEAN_IN_SECONDS : LEAN_SECONDS, dt);
    easeTowards(sprint, keys.sprint, SPRINT_SECONDS, dt);
    easeTowards(aim, keys.aim, AIM_SECONDS, dt);
  }
}
