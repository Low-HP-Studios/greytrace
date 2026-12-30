export type TiltNumbers = Readonly<{
  /** So much of a turn like a steering wheel counts as a turn to the side: nobody holds the glass upright. */
  tiltRoll: number;
  /** Below this speed (degrees a second) it counts less and less: what a sensor says at rest. */
  tiltBand: number;
  /** An older reading is none (ms). */
  tiltOldMs: number;
  /** Lying still for so long it learns what the sensor says at rest: at most so much (degrees a second), and so even. */
  tiltRestMs: number;
  tiltRestMost: number;
  tiltRestShake: number;
  /** Rolled this far at once (degrees) the phone is being turned to its other side: no aiming until it is calm for so long. */
  tiltTurnFrom: number;
  tiltTurnCalm: number;
  tiltTurnMs: number;
}>;

const RADIANS = Math.PI / 180;
/** The way it has rolled is forgotten about so quickly (ms). */
const ROLL_FORGOTTEN_MS = 1500;

/**
 * From the turning speeds of a phone to those of the view. Only speeds, never
 * the finished angles of the browser: those come with a compass, and jump.
 *
 * The axes stay with the phone when its picture turns: alpha is the turn round
 * its short side, beta round its long side, gamma round the line out of the
 * glass (W3C, Device Orientation and Motion, 21 December 2026). Degrees a
 * second, in and out; yaw to the left and pitch up are more.
 */
export class Tilt {
  /** Of the view, at a ratio of 1. */
  yaw = 0;
  pitch = 0;
  /** Nobody touches the glass: only then a phone at rest is one that lies there. */
  handsOff = false;
  private readonly now = [0, 0, 0];
  private atMs = Number.NEGATIVE_INFINITY;
  /** What the sensor says at rest, learned while it lay still. */
  private readonly rest = [0, 0, 0];
  private readonly sum = [0, 0, 0];
  private readonly least = [0, 0, 0];
  private readonly most = [0, 0, 0];
  private count = 0;
  private stillFromMs = 0;
  private rolled = 0;
  private angle: number | null = null;
  /** Until then it does not aim. */
  private turnsUntilMs = Number.NEGATIVE_INFINITY;

  constructor(private readonly numbers: TiltNumbers) {}

  /** One reading of the sensor. Without values it says nothing. */
  read(alpha: number | null, beta: number | null, gamma: number | null, nowMs: number) {
    if (alpha === null || beta === null || !Number.isFinite(alpha) || !Number.isFinite(beta)) return;
    const { now, rest, numbers } = this;
    const sinceMs = Math.min(numbers.tiltOldMs, Math.max(0, nowMs - this.atMs));
    now[0] = alpha;
    now[1] = beta;
    now[2] = gamma !== null && Number.isFinite(gamma) ? gamma : 0;
    this.atMs = nowMs;
    this.learn(nowMs);
    const roll = now[2] - rest[2];
    this.rolled = (this.rolled + (roll * sinceMs) / 1000) * Math.exp(-sinceMs / ROLL_FORGOTTEN_MS);
    const isTurning = nowMs < this.turnsUntilMs && Math.abs(roll) > numbers.tiltTurnCalm;
    if (isTurning || Math.abs(this.rolled) > numbers.tiltTurnFrom) this.wait(nowMs);
  }

  /** What the view turns by now. `angle`: how the picture is turned on the glass, in degrees. */
  step(nowMs: number, angle: number) {
    const { now, rest, numbers } = this;
    if (this.angle !== null && angle !== this.angle) this.wait(nowMs);
    this.angle = angle;
    this.yaw = this.pitch = 0;
    if (nowMs - this.atMs > numbers.tiltOldMs || nowMs < this.turnsUntilMs) return;
    const alpha = now[0] - rest[0];
    const beta = now[1] - rest[1];
    const sin = Math.sin(angle * RADIANS);
    const cos = Math.cos(angle * RADIANS);
    const yaw = alpha * sin + beta * cos + numbers.tiltRoll * (now[2] - rest[2]);
    const pitch = alpha * cos - beta * sin;
    const speed = Math.hypot(yaw, pitch);
    const share = speed < numbers.tiltBand ? speed / numbers.tiltBand : 1;
    this.yaw = yaw * share;
    this.pitch = pitch * share;
  }

  /** The turn is no aiming, and its way is over with. */
  private wait(nowMs: number) {
    this.turnsUntilMs = nowMs + this.numbers.tiltTurnMs;
    this.rolled = 0;
  }

  private learn(nowMs: number) {
    const { now, rest, sum, least, most, numbers } = this;
    let isStill = this.handsOff && this.count > 0;
    for (let i = 0; i < 3 && isStill; i += 1) {
      least[i] = Math.min(least[i], now[i]);
      most[i] = Math.max(most[i], now[i]);
      isStill = Math.abs(now[i]) <= numbers.tiltRestMost && most[i] - least[i] <= numbers.tiltRestShake;
    }
    if (!isStill) {
      this.count = 1;
      this.stillFromMs = nowMs;
      for (let i = 0; i < 3; i += 1) sum[i] = least[i] = most[i] = now[i];
      return;
    }
    this.count += 1;
    for (let i = 0; i < 3; i += 1) sum[i] += now[i];
    if (nowMs - this.stillFromMs < numbers.tiltRestMs) return;
    for (let i = 0; i < 3; i += 1) rest[i] = sum[i] / this.count;
    this.count = 0;
  }
}
