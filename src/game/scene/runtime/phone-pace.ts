/**
 * How many pictures a phone draws a second (pure rules, no objects per frame).
 *
 * A picture is drawn at every refresh of the screen, or at every second or third
 * one, never in between: that is the only way all of them stand equally long. A
 * phone's browser changes the refresh rate by itself, up while a finger moves and
 * down again, so the rate is read from the times of the callbacks all the time.
 *
 * It starts near 60, which was the most for every phone, and goes one step up
 * when the phone has shown that there is time for it. A step it cannot hold is
 * taken back, and the next try waits longer each time: warm phones get slow, and
 * going to and fro between two rates is worse than the lower one.
 */

/** The rate every phone starts with, at most: 60 of 60 or 120, 72 of 144. */
export const START_FPS = 77;
/** Never fewer because the phone is slow: then uneven pictures are better than so few. */
const LEAST_FPS = 40;
/** A pick is met by the next even rate up to this much over it: 72 for 60 on a screen of 144. */
const OVER_PICK = 1.25;
const SAME = 1.03;

const WINDOW_MS = 500;
/** Longer than this is a hitch or a hidden page, and says nothing about the pace. */
const GAP_MS = 250;
/** Even for this long before a step up ... */
const HELD_MS = 3000;
/** ... and the script leaves this much of the shorter time free. The browser needs its part too. */
const SCRIPT_SHARE = 0.75;
/**
 * On the way back to a rate that was held before, or from under 55 to about 60, the script only has to fit: such a
 * rate can be even with a script of 85%, and a few slow seconds must not cost it for good. The trial and the waits
 * keep a phone that really cannot do it from going to and fro.
 */
const BACK_SHARE = 0.95;
const BACK_FROM_FPS = 55;
/** A step up has to be even within this time. */
const TRIAL_MS = 2500;
const PROVEN_MS = 60_000;
const WAITS_MS = [20_000, 60_000, 180_000];
/**
 * What counts as held. Above `START_FPS` one picture in ten may come late. Below it the step down is far (60 to 40),
 * and is only taken when not even three quarters of the pictures come.
 */
const SHARE_MISSED = 0.1;
const SHARE_REACHED = 0.75;
/** How far dynamic resolution goes before the pace gives way. */
export const LEAST_FAST_SCALE = 0.8;
const LEAST_SCALE = 0.5;
/** The picture is not made sharper just because the screen is slow for a moment. */
const RECENT_MS = 10_000;
const MOST_DOUBTS = 3;
const WORK_SAMPLES = 64;

/** What the pace asks of dynamic resolution. */
export type PaceSharpness = {
  readonly scale: number;
  /** Can fewer pixels still help? */
  canHelp(leastScale: number): boolean;
  putBack(scale: number): void;
};

export class PhonePace {
  /** The player's pick; 0: as many as the screen shows. */
  goal = 0;
  sharpness: PaceSharpness | null = null;
  /** The fastest the screen has been. */
  topHz = 0;

  private refreshMs = 1000 / 60;
  private every = 1;
  private limit = START_FPS;

  private lastMs = -1;
  private lastDrawMs = -1;
  /** Callbacks in a row that do not fit the rate, and the mean time between them. */
  private oddCount = 0;
  private oddMs = 0;
  private shortCount = 0;
  private shortMs = 0;
  private slowCount = 0;

  private windowMs = 0;
  private windowFrames = 0;
  private windowMissed = 0;
  private bad = 0;
  private heldMs = 0;
  private waitMs = 0;
  private fails = 0;
  /** While a step up is on trial: the limit and the sharpness from before it. */
  private trialFrom = 0;
  private trialFps = 0;
  /** Even time on trial, and since it was passed: only while the screen is that fast. */
  private triedMs = 0;
  private provenMs = 0;
  private trialScale = 1;
  /** The most pictures a second that were even for some seconds. */
  private heldFps = 0;
  /** The sharpness of the last rate over `BACK_FROM_FPS` that was; 0: none yet. */
  private heldScale = 0;
  /** Falls that may have been the screen's doing: what to go back to if it was. */
  private doubtedLimit = 0;
  private doubts = 0;
  private recentFps = 0;
  private recentMs = 0;

  private readonly work = new Float32Array(WORK_SAMPLES);
  private readonly sorted = new Float32Array(WORK_SAMPLES);
  private workCount = 0;

  /** The screen's rate at the moment. */
  get hz() {
    return 1000 / this.refreshMs;
  }

  /** Pictures a second at the moment. */
  get fps() {
    return this.hz / this.every;
  }

  /**
   * What dynamic resolution has to reach. A screen of 30 may be a phone that is too slow for 60, or low battery
   * mode: it finds out which.
   */
  get targetFps() {
    return this.every === 1 && this.hz < 55 ? 60 : this.fps;
  }

  /** The screen is slower than it was a moment ago: no time to judge the sharpness. */
  get isResting() {
    return this.fps * SAME < this.recentFps;
  }

  /** What `goal` means on a screen of this rate, if the phone is fast enough. */
  static drawnOn(hz: number, goal: number) {
    return hz / PhonePace.everyFor(hz, goal > 0 ? goal * OVER_PICK : Infinity);
  }

  private static everyFor(hz: number, most: number) {
    let every = 1;
    while (hz / every > most * SAME && hz / (every + 1) >= LEAST_FPS) every += 1;
    return every;
  }

  private get most() {
    return this.goal > 0 ? this.goal * OVER_PICK : Infinity;
  }

  /** Play begins or goes on: what was learned stands, what was being measured does not. */
  restart(displayHz = 0) {
    if (this.lastMs < 0 && displayHz >= 25) this.setRefresh(1000 / displayHz);
    this.lastMs = -1;
    this.lastDrawMs = -1;
    this.clearReading();
    this.clearWindow();
    this.workCount = 0;
    this.pick();
  }

  setGoal(goal: number) {
    if (goal === this.goal) return;
    this.goal = goal;
    // Someone who asks for more gets a try soon, whatever failed before.
    this.waitMs = 0;
    this.fails = 0;
    this.pick();
  }

  /** At every callback of the browser. True: draw a picture now, then call `drawn`. */
  frame(now: number): boolean {
    const passed = this.lastMs < 0 ? 0 : now - this.lastMs;
    this.lastMs = now;
    if (passed > GAP_MS) {
      this.lastDrawMs = -1;
      this.clearReading();
      this.clearWindow();
    } else if (passed > 0) {
      this.readScreen(passed);
      this.waitMs = Math.max(0, this.waitMs - passed);
      this.recentMs -= passed;
      if (this.recentMs <= 0 || this.fps >= this.recentFps) {
        this.recentFps = this.fps;
        this.recentMs = RECENT_MS;
      }
    }
    if (this.lastDrawMs >= 0) {
      const since = now - this.lastDrawMs;
      if (since < (this.every - 0.3) * this.refreshMs) return false;
      this.windowMs += since;
      this.windowFrames += 1;
      if (since > (this.every + 0.5) * this.refreshMs) this.windowMissed += 1;
      if (this.windowMs >= WINDOW_MS) this.judge();
    }
    this.lastDrawMs = now;
    return true;
  }

  /** The script's time for the picture. */
  drawn(workMs: number) {
    this.work[this.workCount % WORK_SAMPLES] = workMs;
    this.workCount += 1;
  }

  /** Most pictures (four of five) take no longer than this. */
  private usualWork() {
    const count = Math.min(this.workCount, WORK_SAMPLES);
    if (count < 20) return Infinity;
    this.sorted.fill(Infinity);
    for (let i = 0; i < count; i += 1) this.sorted[i] = this.work[i];
    this.sorted.sort();
    return this.sorted[Math.floor(count * 0.8)];
  }

  private readScreen(passed: number) {
    const { refreshMs } = this;
    const share = passed / refreshMs;
    if (share < 0.86) {
      // Nothing makes a callback come early but a faster screen. Two that share the time of one are no reading.
      this.oddCount = 0;
      this.shortCount += 1;
      this.shortMs += (passed - this.shortMs) / this.shortCount;
      if (this.shortCount >= 4 && this.shortMs > 2.5) this.setRefresh(this.shortMs);
      return;
    }
    if (share < 1.5) this.shortCount = Math.max(0, this.shortCount - 1);
    if (this.shortCount === 0) this.shortMs = 0;
    const times = Math.round(share);
    if (Math.abs(share - times) < 0.14) {
      this.oddCount = 0;
      this.oddMs = 0;
      if (times === 1) this.refreshMs += (passed - refreshMs) * 0.05;
      // While every second refresh is left out, the callbacks in between do nothing and come on time: when all come
      // at the double time, the screen has slowed down. With a picture at every refresh it could be the graphics:
      // if it was wrong a few times without any even time between, it is.
      this.slowCount = times === 2 ? this.slowCount + 1 : 0;
      if (this.slowCount >= (this.every > 1 ? 8 : 12)) {
        this.slowCount = 0;
        // Or the script takes longer than one: the pictures come just as evenly then, and nothing has to change.
        if (this.usualWork() > refreshMs * SCRIPT_SHARE) return;
        if (this.every === 1) {
          if (this.hz <= START_FPS || this.doubts >= MOST_DOUBTS) return;
          this.doubts += 1;
        }
        this.setRefresh(refreshMs * 2);
        if (this.doubtedLimit > 0) {
          this.limit = this.doubtedLimit;
          this.waitMs = 0;
          this.fails = Math.max(0, this.fails - 1);
          this.pick();
        }
        this.doubtedLimit = 0;
      }
      return;
    }
    this.slowCount = 0;
    // Late pictures come after whole refreshes: other times, all alike, are another rate.
    if (this.oddCount > 0 && Math.abs(passed - this.oddMs) > this.oddMs * 0.12) {
      this.oddCount = 0;
      this.oddMs = 0;
    }
    this.oddCount += 1;
    this.oddMs += (passed - this.oddMs) / this.oddCount;
    if (this.oddCount >= 4 && this.oddMs < 45) this.setRefresh(this.oddMs);
  }

  private setRefresh(ms: number) {
    this.refreshMs = ms;
    this.clearReading();
    this.clearWindow();
    this.pick();
  }

  private clearReading() {
    this.oddCount = this.oddMs = this.shortCount = this.shortMs = this.slowCount = 0;
  }

  private clearWindow() {
    this.windowMs = this.windowFrames = this.windowMissed = 0;
    this.bad = 0;
  }

  private pick() {
    const most = Math.min(this.limit, this.most);
    let every = PhonePace.everyFor(this.hz, most);
    // 45 of a screen of 90 is a poor start: there all of them are tried first.
    if (every > 1 && this.limit >= 70 && this.hz / every < 55 && this.hz / (every - 1) <= Math.min(this.most, 105)) every -= 1;
    if (every !== this.every) this.clearWindow();
    this.every = every;
  }

  private judge() {
    const averageMs = this.windowMs / this.windowFrames;
    const missed = this.windowMissed / this.windowFrames;
    const budgetMs = this.every * this.refreshMs;
    const passed = this.windowMs;
    this.windowMs = this.windowFrames = this.windowMissed = 0;
    const { fps } = this;
    if (this.hz > this.topHz * SAME) this.topHz = this.hz;

    const fast = fps > START_FPS;
    const onTrial = this.trialFrom > 0 && fps * SAME >= this.trialFps;
    if (onTrial) this.triedMs += passed;
    const even = fast ? missed <= SHARE_MISSED : averageMs * SHARE_REACHED <= budgetMs;
    if (even) {
      this.bad = Math.max(0, this.bad - 1);
      this.heldMs += passed;
      this.doubtedLimit = 0;
      if (fast) this.doubts = 0;
      if (onTrial && this.triedMs > TRIAL_MS) this.trialFrom = 0;
      else if (this.trialFrom === 0 && fps * SAME >= this.trialFps) this.provenMs += passed;
      if (this.provenMs > PROVEN_MS) this.fails = 0;
      if (this.heldMs >= HELD_MS && this.trialFrom === 0) {
        if (fps > this.heldFps) this.heldFps = fps;
        if (fps >= BACK_FROM_FPS) this.heldScale = this.sharpness?.scale ?? 1;
        this.tryMore();
      }
      return;
    }
    this.heldMs = 0;
    const script = this.usualWork();
    const scriptIsTheLimit = script > budgetMs * 0.85;
    // The screen may just be slowing down.
    if (this.every === 1 && this.slowCount >= 2 && !scriptIsTheLimit && this.doubts < MOST_DOUBTS) return;
    const sharp = this.sharpness;
    if (!scriptIsTheLimit && sharp?.canHelp(fast ? LEAST_FAST_SCALE : LEAST_SCALE) &&
      !(onTrial && this.triedMs > TRIAL_MS)) return;
    this.bad += 1;
    const most = onTrial ? (scriptIsTheLimit || averageMs > budgetMs * 1.3 ? 1 : 2) : fast ? 3 : 4;
    if (this.bad >= most) this.giveWay(script);
  }

  private tryMore() {
    if (this.every === 1 || this.waitMs > 0) return;
    const next = this.hz / (this.every - 1);
    if (next > this.most * SAME) return;
    const isWayBack = this.fps < BACK_FROM_FPS || next <= this.heldFps * SAME;
    if (this.usualWork() > (1000 / next) * (isWayBack ? BACK_SHARE : SCRIPT_SHARE)) return;
    const scale = this.sharpness?.scale ?? 1;
    // Fewer pixels than wanted already: there is nothing to spare, unless the rate was held with no more than these.
    if (scale < (isWayBack && this.heldScale > 0 ? this.heldScale : 1)) return;
    this.trialFrom = this.limit;
    this.trialScale = scale;
    this.trialFps = next;
    this.triedMs = this.provenMs = 0;
    if (isWayBack && this.heldScale > 0 && this.heldScale < scale) this.sharpness?.putBack(this.heldScale);
    this.step(next);
  }

  private giveWay(script: number) {
    const lower = this.trialFrom || this.hz / (this.every + 1);
    if (lower * SAME < LEAST_FPS) return;
    if (this.trialFrom > 0) this.sharpness?.putBack(this.trialScale);
    // It may be the screen that now shows only every second one. Then this is no failure, a few times.
    this.doubts += 1;
    this.doubtedLimit = this.every === 1 && this.doubts <= MOST_DOUBTS && script < this.refreshMs * SCRIPT_SHARE
      ? this.trialFrom || this.limit
      : 0;
    this.trialFrom = 0;
    this.trialFps = Infinity;
    this.waitMs = WAITS_MS[Math.min(this.fails, WAITS_MS.length - 1)];
    this.fails += 1;
    this.step(lower);
  }

  private step(limit: number) {
    this.limit = limit;
    this.heldMs = 0;
    this.recentFps = 0;
    this.clearWindow();
    this.workCount = 0;
    this.pick();
  }
}

/** The one of this page: what it has learned about the phone stands from one play to the next. */
export const phonePace = new PhonePace();
