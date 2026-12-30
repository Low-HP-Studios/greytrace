import { useSyncExternalStore } from "react";

/**
 * The display's refresh rate, measured from requestAnimationFrame while the
 * menu is open. In play the game's own load holds frames up, and a slow game
 * would pass for a slow screen, so a rate from the menu stands until the next
 * visit there.
 */

/** Frame intervals per reading ... */
const SAMPLE_FRAMES = 120;
/** ... but fewer for the first one in the menu, which a quick player leaves at once. */
const FIRST_SAMPLE_FRAMES = 40;
/** The window may move to another screen while the menu is open: read again after this long. */
const READ_AGAIN_MS = 2000;
/** Two rates this close (as a share) are the same. */
const SAME_RATE = 0.03;

const samples = new Float32Array(SAMPLE_FRAMES);
let displayHz = 0;
let measuredInMenu = false;
const listeners = new Set<() => void>();

/**
 * Refresh rate behind frame intervals (ms), 0 if they show none. Single
 * intervals swing by a tenth and more around the true one, so no percentile is
 * the rate. They follow each other on the display's grid, though: the time
 * over many of them, divided by the refreshes it covers, is right to about 1% (3% for a first, short reading).
 */
export function estimateRefreshHz(intervals: Float32Array) {
  const sorted = Float32Array.from(intervals).sort();
  // The fast end leads to the group of frames that took one refresh.
  let refreshMs = sorted[Math.floor(sorted.length / 10)];
  let single = 0;
  for (let pass = 0; pass < 3; pass += 1) {
    let sum = 0;
    single = 0;
    for (const ms of sorted) {
      if (ms < refreshMs * 0.65 || ms > refreshMs * 1.4) continue;
      sum += ms;
      single += 1;
    }
    if (single === 0) return 0;
    refreshMs = sum / single;
  }
  if (single < sorted.length / 2) return 0;

  let ms = 0;
  let refreshes = 0;
  for (const interval of sorted) {
    const count = Math.round(interval / refreshMs);
    if (count < 1 || count > 4) continue;
    ms += interval;
    refreshes += count;
  }
  return Math.round((1000 * refreshes) / ms);
}

/** Rates screens are sold with. */
const SCREEN_RATES = [60, 72, 75, 90, 100, 120, 144, 160, 165, 170, 175, 180, 200, 240, 280, 300, 360, 480, 500, 540];

/** A measured rate as the player knows it from the box: 199 is a 200 Hz screen. */
export function namedRefreshHz(hz: number) {
  const nearest = SCREEN_RATES.reduce((a, b) => (Math.abs(b - hz) < Math.abs(a - hz) ? b : a));
  return Math.abs(nearest - hz) <= hz * 0.02 ? nearest : hz;
}

const sameRate = (a: number, b: number) => Math.abs(a - b) <= SAME_RATE * Math.max(a, b);

function setDisplayHz(hz: number) {
  if (sameRate(hz, displayHz)) return;
  displayHz = hz;
  for (const listener of listeners) listener();
}

/**
 * Keeps the rate up to date while the menu is open. In play it only looks for
 * one if the menu was left too soon, and then only ever goes up. Returns a
 * function that stops it.
 */
export function watchDisplayRate(inMenu: boolean) {
  let rafId = 0;
  let timer = 0;
  let lastMs = 0;
  let count = 0;
  /** A slower reading waits here until the next one agrees. */
  let slowerHz = 0;

  const read = () => {
    const hz = estimateRefreshHz(samples.subarray(0, count));
    if (hz === 0) return;
    if (hz >= displayHz || sameRate(hz, displayHz)) {
      setDisplayHz(hz);
      slowerHz = 0;
    } else if (inMenu && sameRate(hz, slowerHz)) {
      setDisplayHz(hz);
      slowerHz = 0;
    } else {
      slowerHz = hz;
      return;
    }
    if (inMenu) measuredInMenu = true;
  };
  const tick = (now: number) => {
    if (lastMs > 0 && now > lastMs) {
      samples[count] = now - lastMs;
      count += 1;
    }
    lastMs = now;
    if (count < (measuredInMenu ? SAMPLE_FRAMES : FIRST_SAMPLE_FRAMES)) {
      rafId = window.requestAnimationFrame(tick);
      return;
    }
    read();
    if (inMenu && !measuredInMenu) start();
    else timer = window.setTimeout(start, READ_AGAIN_MS);
  };
  const start = () => {
    lastMs = 0;
    count = 0;
    rafId = window.requestAnimationFrame(tick);
  };

  if (inMenu || !measuredInMenu) start();
  return () => {
    window.cancelAnimationFrame(rafId);
    window.clearTimeout(timer);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getDisplayHz = () => displayHz;

/** The display's refresh rate, 0 until it is known. */
export function useDisplayHz() {
  return useSyncExternalStore(subscribe, getDisplayHz);
}
