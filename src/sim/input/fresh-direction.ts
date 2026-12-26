export type FreshNumbers = Readonly<{
  /** A new direction lies at least this far from the last one that counted (degrees). */
  freshTurn: number;
  /** It rests: within this many degrees for this long. */
  freshRestTurn: number;
  freshRestMs: number;
}>;

/** From one angle to another the short way, in degrees without a sign. */
function between(a: number, b: number) {
  const turn = Math.abs(a - b) % 360;
  return turn > 180 ? 360 - turn : turn;
}

/**
 * When does a stick count as a newly pressed direction, as a key does? The turn
 * in the air asks for one. It has to come to rest in the new place first:
 * otherwise every angle on the way over would count. It goes by the stick's
 * own angle, so turning the view presses nothing, and by time, not by frames.
 */
export class FreshDirection {
  /** The last direction that counted; null in the middle. */
  private counted: number | null = null;
  private restAngle = 0;
  private restSince: number | null = null;

  constructor(private readonly numbers: FreshNumbers) {}

  /** `held` is false in the middle. True in the one step where a direction is new. */
  step(x: number, y: number, held: boolean, nowMs: number): boolean {
    if (!held) {
      this.counted = this.restSince = null;
      return false;
    }
    const angle = (Math.atan2(y, x) * 180) / Math.PI;
    if (this.restSince === null || between(angle, this.restAngle) > this.numbers.freshRestTurn) {
      this.restAngle = angle;
      this.restSince = nowMs;
    }
    if (nowMs - this.restSince < this.numbers.freshRestMs) return false;
    if (this.counted !== null && between(angle, this.counted) < this.numbers.freshTurn) return false;
    this.counted = angle;
    return true;
  }

  /** What is held now is not new: after a pause, a new controller, a teleport. */
  take(x: number, y: number, held: boolean) {
    this.restSince = null;
    this.counted = held ? (Math.atan2(y, x) * 180) / Math.PI : null;
  }
}
