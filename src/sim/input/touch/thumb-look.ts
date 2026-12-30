import type { Finger } from "./fingers";

export type ThumbLookNumbers = Readonly<{
  /** A finger turns the view after so many points: one that only looks, and one that also holds a button. */
  freeFrom: number;
  buttonFrom: number;
  /** One that ranks lower takes over only after the other has not turned for so long (ms). */
  takeOverMs: number;
  /** Swiping quicker turns further, if he wants it: from this speed on, in full at that one (mm/s), so many times. */
  boostFrom: number;
  boostFull: number;
  boostMost: number;
  /** The speed is taken over about so long (ms). */
  boostSmoothMs: number;
}>;

/** Who turns the view when several could: the free finger before a held button, right before left. */
export const LOOK_RANK = { left: 1, button: 2, free: 3 } as const;
export type LookRank = (typeof LOOK_RANK)[keyof typeof LOOK_RANK];

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

/**
 * The way of a finger becomes a turn of the view. It adds up what the finger
 * went since its last event, so neither the frame rate nor a change of the
 * finger makes a jump. One finger turns at a time: the trembling of two would
 * add up. Points, and radians from the hip: yaw to the left, pitch up.
 */
export class ThumbLook {
  yaw = 0;
  pitch = 0;
  /** Radians for a point, and the same up and down (negative: inverted). */
  turn = 0;
  turnUp = 0;
  /** Quick swipes turn further right now. */
  boosts = false;
  perMm = 1;
  private by: number | null = null;
  private rank = 0;
  private atMs = Number.NEGATIVE_INFINITY;
  private speed = 0;

  constructor(private readonly numbers: ThumbLookNumbers) {}

  /** Before the finger's own place is changed; `finger.atMs` is still that of its last event. */
  move(finger: Finger<unknown>, x: number, y: number, rank: LookRank, nowMs: number) {
    const { numbers } = this;
    if (!finger.steers) {
      const far = Math.hypot(x - finger.fromX, y - finger.fromY);
      finger.steers = far >= (rank === LOOK_RANK.free ? numbers.freeFrom : numbers.buttonFrom);
      return;
    }
    const right = x - finger.x;
    const down = y - finger.y;
    if (right === 0 && down === 0) return;
    if (!this.mayTurn(finger.id, rank, nowMs)) return;
    if (this.by !== finger.id) {
      this.by = finger.id;
      this.speed = 0;
    }
    this.rank = rank;
    this.atMs = nowMs;
    this.yaw -= right * this.turn * this.boost(Math.hypot(right, down) / this.perMm, nowMs - finger.atMs);
    this.pitch -= down * this.turnUp;
  }

  /** A thumb that swipes again takes over at once, a lower one still waits. */
  up(id: number) {
    if (this.by === id) this.by = null;
  }

  clear() {
    this.yaw = this.pitch = 0;
  }

  stop() {
    this.clear();
    this.by = null;
    this.atMs = Number.NEGATIVE_INFINITY;
  }

  private mayTurn(id: number, rank: LookRank, nowMs: number) {
    if (this.by === id || rank > this.rank || nowMs - this.atMs >= this.numbers.takeOverMs) return true;
    return this.by === null && rank === this.rank;
  }

  private boost(mm: number, ms: number) {
    const { boostFrom, boostFull, boostMost, boostSmoothMs } = this.numbers;
    if (ms > 0) this.speed += (mm / (ms / 1000) - this.speed) * (1 - Math.exp(-ms / boostSmoothMs));
    if (!this.boosts) return 1;
    return 1 + (boostMost - 1) * clamp01((this.speed - boostFrom) / (boostFull - boostFrom));
  }
}
