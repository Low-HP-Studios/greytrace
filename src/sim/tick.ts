import type { TickTime } from "./contracts";

/** The simulation steps 120 times a second at every frame rate. */
export const TICK_HZ = 120;
export const TICK_MS = 1000 / TICK_HZ;

/** Closer to the next tick than this is that tick: float error, not time. */
const SNAP_MS = 1e-7;

export function toTickTime(ms: number): TickTime {
  const tick = Math.floor((ms + SNAP_MS) / TICK_MS);
  return { tick, offsetMs: Math.max(0, ms - tick * TICK_MS) };
}

export function toMs({ tick, offsetMs }: TickTime): number {
  return tick * TICK_MS + offsetMs;
}
