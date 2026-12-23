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

export class DynamicResolutionController {
  scale = 1;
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

  /** Target frame rate: the fps cap (0 = none), limited by the display. */
  setTarget(fpsCap: number, displayHz: number) {
    const display = displayHz > 0 ? displayHz : 60;
    const target = fpsCap > 0 ? Math.min(fpsCap, display) : display;
    this.targetFps = Math.min(MAX_TARGET_FPS, Math.max(30, target));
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
        this.scale > DYNAMIC_RESOLUTION_MIN_SCALE + 1e-3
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
      Math.max(DYNAMIC_RESOLUTION_MIN_SCALE, Math.round(next * 100) / 100),
    );
    if (clamped === this.scale) return false;
    this.scale = clamped;
    this.cooldown = STEP_COOLDOWN_S;
    return true;
  }
}

/**
 * Estimates the display refresh rate from requestAnimationFrame intervals: the
 * fast end (10th percentile) of ~40 frames, taken as the common refresh rate
 * it matches, or else the next one up, so a busy page does not read as a slow
 * screen. Resolves 0 if it cannot tell.
 */
const COMMON_REFRESH_HZ = [60, 75, 90, 100, 120, 144, 165, 180, 200, 240, 280, 360];
/** A measured rate this close (as a share) is that refresh rate. */
const REFRESH_MATCH = 0.03;

export function measureDisplayRefreshHz(): Promise<number> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(0);
      return;
    }
    const intervals: number[] = [];
    let last = 0;
    const tick = (now: number) => {
      if (last > 0) intervals.push(now - last);
      last = now;
      if (intervals.length < 40) {
        window.requestAnimationFrame(tick);
        return;
      }
      intervals.sort((a, b) => a - b);
      const fast = intervals[Math.floor(intervals.length / 10)];
      if (!(fast > 0)) {
        resolve(0);
        return;
      }
      const hz = 1000 / fast;
      const snapped = COMMON_REFRESH_HZ.find((rate) => Math.abs(hz / rate - 1) <= REFRESH_MATCH) ??
        COMMON_REFRESH_HZ.find((rate) => rate >= hz);
      resolve(snapped ?? Math.round(hz));
    };
    window.requestAnimationFrame(tick);
  });
}
