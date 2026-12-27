/** What the browser gives for one notch of an ordinary wheel, whatever Windows scrolls by. */
const NOTCH = 120;
/** For browsers without it: pixels, lines and pages of one notch. */
const NOTCH_BY_MODE = [100, 3, 1] as const;
/** After so long the start of a notch is forgotten (ms). */
const FORGET_MS = 250;

export type WheelTurn = Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "shiftKey"> & { wheelDeltaX?: number; wheelDeltaY?: number };

/**
 * Counts the notches of the wheel: down is plus, up is minus. A fine wheel gives
 * many small steps, a busy browser several notches at once.
 */
export class WheelNotches {
  private turned = 0;
  private atMs = Number.NEGATIVE_INFINITY;

  step(event: WheelTurn, nowMs: number): number {
    const part = notchesOf(event);
    if (part === 0) return 0;
    if (nowMs - this.atMs > FORGET_MS || Math.sign(part) !== Math.sign(this.turned)) this.turned = 0;
    this.atMs = nowMs;
    this.turned += part;
    // Float error must not cost a notch.
    const whole = Math.trunc(this.turned + Math.sign(part) * 1e-3) || 0;
    this.turned -= whole;
    return whole;
  }
}

function notchesOf({ deltaX, deltaY, deltaMode, shiftKey, wheelDeltaX, wheelDeltaY }: WheelTurn): number {
  // With Shift, his sprint key, the browser turns the wheel sideways.
  const sideways = deltaY === 0 && shiftKey;
  const delta = sideways ? deltaX : deltaY;
  if (delta === 0) return 0;
  const exact = sideways ? wheelDeltaX : wheelDeltaY;
  return exact ? -exact / NOTCH : delta / (NOTCH_BY_MODE[deltaMode] ?? NOTCH_BY_MODE[0]);
}
