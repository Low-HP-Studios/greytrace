import type { StatsBarMode } from "../types";

/** One graph column covers this long; the text changes every second column. */
export const PERF_TICK_MS = 250;
/** Graph columns: 40 × 250 ms, the same ten seconds the 1% low looks at. */
export const PERF_GRAPH_COLUMNS = 40;

/**
 * What the stats bar shows. The frame meter (scene/runtime/frame-meter.ts)
 * writes into this one object a few times per second and calls
 * `notifyPerfReadout`; only the bar listens, and nothing here is React state.
 */
export const perfReadout = {
  /** False until the first half second is measured. */
  ready: false,
  fps: 0,
  /** Average time between frames. */
  frameMs: 0,
  /** Frame rate of the slowest 1% of the last ten seconds' frames; 0: too few frames yet. */
  lowFps: 0,
  /** Main-thread work as a share of the time between frames, 0 to 100. */
  cpuPercent: 0,
  /** GPU time as a share of the time between frames; -1: no sample yet. */
  gpuPercent: -1,
  /** The browser reports GPU times at all. */
  gpuTiming: true,
  /** Drawn resolution relative to the chosen render scale (dynamic resolution). */
  renderScale: 1,
  /** Real problems, held back until they last (see FrameMeter). */
  slow: false,
  uneven: false,
  cpuLimits: false,
  gpuLimits: false,
  /** Longest frame per tick, in frame budgets; a ring, newest at `graphHead - 1`. */
  graph: new Float32Array(PERF_GRAPH_COLUMNS),
  /** 1 where the tick's longest frame was a visible hitch. */
  graphHitch: new Uint8Array(PERF_GRAPH_COLUMNS),
  graphHead: 0,
  /** Counts text updates, so the bar can skip the ticks that only move the graph. */
  textVersion: 0,
};

let mode: StatsBarMode = "off";
const listeners = new Set<() => void>();

/** What the mounted stats bar needs measured; "off" stops the meter. */
export function setPerfMeterMode(next: StatsBarMode) {
  mode = next;
}

export function getPerfMeterMode() {
  return mode;
}

export function notifyPerfReadout() {
  for (const listener of listeners) listener();
}

export function subscribePerfReadout(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
