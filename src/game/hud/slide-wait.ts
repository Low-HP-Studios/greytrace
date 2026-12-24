import { useSyncExternalStore } from "react";
import type { MovementView } from "../../sim/movement/movement-sim";

/**
 * The wait until the next slide gets its push again (game time), for the line
 * under the stance sign. The game loop calls `publishSlideWait` every frame of
 * play; it wakes the sign only when a wait begins, ends or grows, which it
 * does after a slide that came too early. The browser runs the line.
 */
export type SlideWait = Readonly<{ startedAt: number; durationMs: number }>;

/** The same wait worked out in two frames differs by less than this (ms). */
const SAME_MS = 0.5;

let wait: SlideWait | null = null;
const listeners = new Set<() => void>();

export function publishSlideWait({ ready, startedAtMs, durationMs }: MovementView["slideReady"]) {
  if (ready ? wait === null : (
    wait !== null &&
    Math.abs(wait.startedAt - startedAtMs) < SAME_MS &&
    Math.abs(wait.durationMs - durationMs) < SAME_MS
  )) return;
  wait = ready ? null : { startedAt: startedAtMs, durationMs };
  for (const listener of listeners) listener();
}

export const getSlideWait = () => wait;

export function subscribeSlideWait(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useSlideWait = () => useSyncExternalStore(subscribeSlideWait, getSlideWait);
