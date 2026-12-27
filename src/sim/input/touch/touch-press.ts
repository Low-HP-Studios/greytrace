/** `tap`: every touch switches. `hold`: as long as a finger is there. `mixed`: a short one switches it on, the next one off; a long one holds. */
export type PressKind = "tap" | "hold" | "mixed";

/** One action of the glass, whatever number of buttons and fingers it has. */
export class TouchPress {
  /** It stays down by itself, no finger holds it. */
  latched = false;
  private fingers = 0;
  private downAt = 0;
  /** This touch has ended it; the finger still there holds nothing. */
  private ended = false;

  get down(): boolean {
    return this.latched || (this.fingers > 0 && !this.ended);
  }

  press(nowMs: number) {
    this.fingers += 1;
    if (this.fingers > 1) return;
    this.downAt = nowMs;
    this.ended = this.latched;
    this.latched = false;
  }

  /** `tapMs`: shorter than this is a tap. */
  lift(kind: PressKind, nowMs: number, tapMs: number) {
    if (this.fingers === 0) return;
    this.fingers -= 1;
    if (this.fingers > 0 || this.ended) return;
    this.latched = kind === "tap" || (kind === "mixed" && nowMs - this.downAt < tapMs);
  }

  /** Up, and a finger that is still there counts no more. */
  stop() {
    this.latched = false;
    this.ended = true;
  }

  /** As if nobody had ever touched it. */
  clear() {
    this.latched = this.ended = false;
    this.fingers = 0;
  }
}
