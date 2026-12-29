/**
 * Dynamic resolution controller (pure logic, no allocations per frame).
 *
 * Feed it every frame's delta. It averages frame times over short windows and
 * compares them with the frame budget (1000 / target fps):
 *
 * - two windows in a row over budget → lower the render scale one step;
 * - frames on budget for a while → raise it one step again;
 * - a raise that is followed by a drop soon after doubles the wait before the
 *   next raise (no oscillation); the wait relaxes when a raise holds;
 * - a drop that does not make frames faster means the GPU was not the limit
 *   (CPU bound): the drop is undone and drops pause for a while, so the
 *   picture does not get blurry for nothing.
 *
 * On a phone a browser in low battery mode draws 30 times a second whatever the
 * size of the picture: when a drop did not help and the frames are as long as
 * that, 30 is the target until `setTarget` is called again.
 */

export const DYNAMIC_RESOLUTION_MIN_SCALE = 0.5;
const STEP = 0.1;
const WINDOW_S = 0.5;
const OVER_BUDGET = 1.1;
const ON_BUDGET = 1.04;
const DROP_AFTER_WINDOWS = 2;
const RAISE_WAIT_MIN_S = 3;
const RAISE_WAIT_MAX_S = 30;
const RAISE_HELD_S = 8;
const STEP_COOLDOWN_S = 1;
const MIN_GAIN = 0.03;
const CPU_BOUND_PAUSE_MIN_S = 15;
const CPU_BOUND_PAUSE_MAX_S = 120;
const HITCH_S = 0.25;
/** Never chase more than this many fps by lowering the resolution. */
const MAX_TARGET_FPS = 144;
/** Frames this long (ms) are those of a browser that gives only 30 a second. */
const HALF_RATE_MS = { from: 32, to: 35 };
const HALF_RATE_FPS = 30;

export class DynamicResolutionController {
  scale = 1;
  /** It does not go below this one. */
  leastScale = DYNAMIC_RESOLUTION_MIN_SCALE;
  private windowTime = 0;
  private windowFrames = 0;
  private overWindows = 0;
  private onBudgetTime = 0;
  private cooldown = 0;
  private raiseWait = RAISE_WAIT_MIN_S;
  private sinceRaise = Infinity;
  /** A raise happened and no drop followed yet. */
  private raisePending = false;
  private pauseDrops = 0;
  private cpuBoundPause = CPU_BOUND_PAUSE_MIN_S;
  private scaleBeforeDrop = 1;
  /** Average frame time (ms) of the window before the last drop; 0: none pending. */
  private beforeDropMs = 0;
  private targetFps = 60;

  /** `phone`: the browser itself may halve the frame rate. */
  constructor(private readonly phone = false) {}

  /** Target frame rate: the fps cap (0 = none), limited by the display. */
  setTarget(fpsCap: number, displayHz: number) {
    const display = displayHz > 0 ? displayHz : 60;
    const target = fpsCap > 0 ? Math.min(fpsCap, display) : display;
    this.targetFps = Math.min(MAX_TARGET_FPS, Math.max(30, target));
  }

  /** Is there a smaller picture to try, and did the last one help? */
  canHelp(leastScale: number) {
    return this.pauseDrops <= 0 && this.scale > leastScale + 1e-3;
  }

  /** Back to a scale from before, for a new target. */
  putBack(scale: number) {
    this.reset();
    this.scale = scale;
  }

  reset() {
    this.scale = 1;
    this.windowTime = 0;
    this.windowFrames = 0;
    this.overWindows = 0;
    this.onBudgetTime = 0;
    this.cooldown = 0;
    this.raiseWait = RAISE_WAIT_MIN_S;
    this.sinceRaise = Infinity;
    this.raisePending = false;
    this.pauseDrops = 0;
    this.cpuBoundPause = CPU_BOUND_PAUSE_MIN_S;
    this.scaleBeforeDrop = 1;
    this.beforeDropMs = 0;
  }

  /** Returns true when `scale` changed this frame. */
  update(delta: number): boolean {
    if (delta > HITCH_S || delta <= 0) {
      // A hitch (tab switch, shader compile) says nothing about steady load.
      this.windowTime = 0;
      this.windowFrames = 0;
      return false;
    }
    this.cooldown = Math.max(0, this.cooldown - delta);
    this.pauseDrops = Math.max(0, this.pauseDrops - delta);
    this.sinceRaise += delta;
    if (this.raisePending && this.sinceRaise > RAISE_HELD_S) {
      // The last raise held: relax the wait before the next one.
      this.raisePending = false;
      this.raiseWait = Math.max(RAISE_WAIT_MIN_S, this.raiseWait / 2);
    }
    this.windowTime += delta;
    this.windowFrames += 1;
    if (this.windowTime < WINDOW_S) return false;

    const averageMs = (this.windowTime / this.windowFrames) * 1000;
    const windowS = this.windowTime;
    this.windowTime = 0;
    this.windowFrames = 0;
    const budgetMs = 1000 / this.targetFps;

    if (this.beforeDropMs > 0) {
      // First full window after a drop: did it help?
      const gained = (this.beforeDropMs - averageMs) / this.beforeDropMs;
      this.beforeDropMs = 0;
      if (gained < MIN_GAIN && averageMs > budgetMs * OVER_BUDGET) {
        if (this.phone && averageMs >= HALF_RATE_MS.from && averageMs <= HALF_RATE_MS.to) {
          this.targetFps = HALF_RATE_FPS;
        }
        // Not GPU bound: undo the drop and leave the resolution alone for a
        // while (longer each time it happens again).
        this.pauseDrops = this.cpuBoundPause;
        this.cpuBoundPause = Math.min(
          CPU_BOUND_PAUSE_MAX_S,
          this.cpuBoundPause * 2,
        );
        this.overWindows = 0;
        return this.setScale(this.scaleBeforeDrop);
      }
    }

    if (averageMs > budgetMs * OVER_BUDGET) {
      this.overWindows += 1;
      this.onBudgetTime = 0;
      if (
        this.overWindows >= DROP_AFTER_WINDOWS &&
        this.cooldown <= 0 &&
        this.pauseDrops <= 0 &&
        this.scale > this.leastScale + 1e-3
      ) {
        this.overWindows = 0;
        if (this.raisePending) {
          // The last raise did not hold: wait longer before the next one.
          this.raisePending = false;
          this.raiseWait = Math.min(RAISE_WAIT_MAX_S, this.raiseWait * 2);
        }
        this.beforeDropMs = averageMs;
        this.scaleBeforeDrop = this.scale;
        const bigMiss = averageMs > budgetMs * 1.4;
        return this.setScale(this.scale - (bigMiss ? STEP * 2 : STEP));
      }
      return false;
    }

    this.overWindows = 0;
    if (averageMs <= budgetMs * ON_BUDGET) {
      this.onBudgetTime += windowS;
      if (
        this.onBudgetTime >= this.raiseWait &&
        this.cooldown <= 0 &&
        this.scale < 1 - 1e-3
      ) {
        this.onBudgetTime = 0;
        this.sinceRaise = 0;
        this.raisePending = true;
        return this.setScale(this.scale + STEP);
      }
    } else {
      this.onBudgetTime = 0;
    }
    return false;
  }

  private setScale(next: number) {
    const clamped = Math.min(
      1,
      Math.max(this.leastScale, Math.round(next * 100) / 100),
    );
    if (clamped === this.scale) return false;
    this.scale = clamped;
    this.cooldown = STEP_COOLDOWN_S;
    return true;
  }
}
