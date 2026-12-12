import { DEFAULT_PERF_METRICS, type PerfMetrics } from "../types";

/**
 * Perf readout store. The scene publishes metrics a few times per second; only
 * the stats bar subscribes, so the samples never re-render GameRoot.
 */
type PerfReadout = PerfMetrics & {
  /** Current dynamic render scale (1 = full preset resolution). */
  renderScale: number;
};

let current: PerfReadout = { ...DEFAULT_PERF_METRICS, renderScale: 1 };
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function publishPerfMetrics(metrics: PerfMetrics) {
  current = { ...metrics, renderScale: current.renderScale };
  emit();
}

export function publishRenderScale(renderScale: number) {
  if (current.renderScale === renderScale) return;
  current = { ...current, renderScale };
  emit();
}

export function subscribePerfReadout(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPerfReadout() {
  return current;
}
