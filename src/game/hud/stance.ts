/** What the player's body does, as the stance sign shows it (StanceSign.tsx). */
export type Stance = "stand" | "walk" | "run" | "crouch" | "slide";

/** Faster than this over the ground is moving (m/s); the slow walk is well above it. */
const MOVING_SPEED = 0.6;
/** A stop shorter than this shows nothing: turning round passes through zero speed. */
const STOP_HOLD_MS = 220;

/** Picks the figure once per frame, from the speed the body really has, not from the keys. */
export class StanceTracker {
  private lastMovedMs = Number.NEGATIVE_INFINITY;

  next(sliding: boolean, crouched: boolean, walkOn: boolean, speed: number, nowMs: number): Stance {
    if (speed > MOVING_SPEED) this.lastMovedMs = nowMs;
    if (sliding) return "slide";
    if (crouched) return "crouch";
    if (nowMs - this.lastMovedMs >= STOP_HOLD_MS) return "stand";
    return walkOn ? "walk" : "run";
  }
}
