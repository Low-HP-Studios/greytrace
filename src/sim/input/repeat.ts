/** A held direction in a menu: one step at once, a wait, then one step after another. */
export class Repeat<T> {
  private held: T | null = null;
  private since = 0;
  private next = 0;

  /** Steps due now: 0 or 1. A late picture does not catch up, or the marker would jump. */
  step(held: T | null, nowMs: number, firstMs: number, everyMs: number): number {
    if (held === null || held !== this.held) {
      this.held = held;
      this.since = nowMs;
      this.next = nowMs + firstMs;
      return held === null ? 0 : 1;
    }
    if (nowMs < this.next) return 0;
    this.next = nowMs + everyMs;
    return 1;
  }

  /** For how long it has been held (ms). */
  heldFor(nowMs: number) {
    return this.held === null ? 0 : nowMs - this.since;
  }

  reset() {
    this.held = null;
  }
}
