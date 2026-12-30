import { FreshDirection, type FreshNumbers } from "../fresh-direction";
import { holdInSprint, SprintLatch, type SprintNumbers } from "../sprint-latch";
import { type MoveNumbers, type MoveOut, shapeMove } from "../stick";

export type ThumbStickNumbers = FreshNumbers & SprintNumbers & Readonly<{
  /** Millimetres from the middle: nothing below the first, the full jog from the second. */
  dead: number;
  full: number;
  /** The push just outside of `dead`. */
  pushFrom: number;
  /** Past the rim: the sprint starts here (mm). `sprintPush` is a share of it, `sprintFullPush` is 1. */
  sprintFrom: number;
  /** Lifted this far up (mm), and no further to the side than this share of it, the sprint stays on. */
  lockFrom: number;
  lockWidth: number;
  /** Further out than this the middle comes along (mm). */
  follow: number;
  /** No word from the finger for so long (ms): from then on it rests, before that its event may be late. */
  lateMs: number;
}>;

/**
 * The left thumb. The middle stands where it lands, so nobody has to look for
 * it. Up past the rim sprints; further up and lifted, the sprint stays on
 * without the thumb, until it comes back or the sight goes up.
 */
export class ThumbStick {
  /** Right and forward with length 1, as `hands.stick` wants it. */
  readonly way: MoveOut = { x: 0, y: 0, push: 0 };
  fresh = false;
  sprints = false;
  /** It runs without the thumb. */
  locked = false;
  held = false;
  /** Points of the page. */
  middleX = 0;
  middleY = 0;
  /** Points for a millimetre. */
  perMm = 1;
  private thumbX = 0;
  private thumbY = 0;
  private atMs = 0;
  /** The thumb that came back to a locked sprint has moved. */
  private moved = false;
  private waitsFresh = false;
  private aims = false;
  private readonly raw: MoveOut = { x: 0, y: 0, push: 0 };
  private readonly moveNumbers: { -readonly [K in keyof MoveNumbers]: number } = { inner: 0, full: 0, from: 0 };
  private readonly latch: SprintLatch;
  private readonly direction: FreshDirection;

  constructor(private readonly numbers: ThumbStickNumbers) {
    this.latch = new SprintLatch(numbers);
    this.direction = new FreshDirection(numbers);
  }

  /** Points from the middle, right and up. */
  get outX() {
    return this.thumbX - this.middleX;
  }
  get outUp() {
    return this.middleY - this.thumbY;
  }

  /** Lifting the thumb now would leave the sprint on. */
  get wouldLock(): boolean {
    const up = this.outUp / this.perMm;
    return this.held && !this.aims && up >= this.numbers.lockFrom &&
      Math.abs(this.outX / this.perMm) <= up * this.numbers.lockWidth;
  }

  down(x: number, y: number, nowMs: number) {
    this.held = true;
    this.moved = false;
    this.middleX = this.thumbX = x;
    this.middleY = this.thumbY = y;
    this.atMs = nowMs;
    this.shape();
  }

  move(x: number, y: number, nowMs: number) {
    if (!this.held) return;
    this.thumbX = x;
    this.thumbY = y;
    const { outX, outUp, perMm, numbers } = this;
    const out = Math.hypot(outX, outUp);
    const most = numbers.follow * perMm;
    if (out > most) {
      this.middleX = x - (outX * most) / out;
      this.middleY = y + (outUp * most) / out;
    }
    this.atMs = nowMs;
    this.shape();
    if (this.raw.push > 0) this.moved = true;
    if (!this.locked || this.moved) this.askFresh(nowMs);
  }

  up() {
    // A tap on the stick ends a locked sprint, too.
    this.locked = this.wouldLock;
    this.held = false;
  }

  /** Once per frame. `aims`: his sight is up. */
  step(nowMs: number, aims: boolean) {
    const { way, raw, numbers, latch } = this;
    this.aims = aims;
    if (this.locked && (aims || (this.held && this.moved))) this.locked = false;
    if (this.locked) {
      way.x = 0;
      way.y = way.push = 1;
      this.sprints = true;
    } else {
      way.x = this.held ? raw.x : 0;
      way.y = this.held ? raw.y : 0;
      way.push = this.held ? raw.push : 0;
      const far = Math.hypot(this.outX, this.outUp) / this.perMm / numbers.sprintFrom;
      this.sprints = latch.step(way.x, way.y, this.held ? Math.min(1, far) : 0, aims, true, nowMs);
    }
    if (this.locked || !this.held || nowMs - this.atMs > numbers.lateMs) this.askFresh(this.held && !this.locked ? nowMs - numbers.lateMs : nowMs);
    this.fresh = this.waitsFresh && way.push > 0;
    this.waitsFresh = false;
    if (this.sprints && !this.locked) holdInSprint(way, numbers);
  }

  /** Everything is let go. */
  stop() {
    this.held = this.locked = this.sprints = this.fresh = this.waitsFresh = false;
    this.way.x = this.way.y = this.way.push = 0;
    this.latch.stop();
    this.direction.take(0, 0, false);
  }

  private shape() {
    const { numbers, moveNumbers, raw } = this;
    moveNumbers.inner = numbers.dead / numbers.sprintFrom;
    moveNumbers.full = numbers.full / numbers.sprintFrom;
    moveNumbers.from = numbers.pushFrom;
    const whole = numbers.sprintFrom * this.perMm;
    shapeMove(this.outX / whole, this.outUp / whole, moveNumbers, raw);
  }

  private askFresh(nowMs: number) {
    const { raw } = this;
    const isNew = this.locked && !this.moved
      ? this.direction.step(0, 1, true, nowMs)
      : this.direction.step(raw.x, raw.y, this.held && raw.push > 0, nowMs);
    this.waitsFresh ||= isNew;
  }
}
