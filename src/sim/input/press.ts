/** A button with a way: down at one value, up only below a lower one, so it does not flutter in between. */
export class PressEdge {
  down = false;

  /** True when it changed. */
  step(value: number, on: number, off: number): boolean {
    const down = this.down ? value > off : value >= on;
    if (down === this.down) return false;
    this.down = down;
    return true;
  }
}

/**
 * What was held when the picture changed (pause, rack, a card, Go) must not act
 * behind it. An armed place counts as up until it was really up once.
 */
export class LetGoGuard {
  private readonly armed: boolean[];

  constructor(count: number) {
    this.armed = Array.from({ length: count }, () => false);
  }

  arm(index: number) {
    this.armed[index] = true;
  }

  isArmed(index: number) {
    return this.armed[index];
  }

  /** What counts, given what is really held. */
  step(index: number, down: boolean): boolean {
    if (!down) this.armed[index] = false;
    return down && !this.armed[index];
  }
}
