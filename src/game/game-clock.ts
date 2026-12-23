/**
 * The one clock for everything that happens on the range: shots, reloads,
 * flashes, respawns, timers. It is performance.now() without the time the
 * range stood still, so nothing runs out behind the pause menu. Like
 * performance.now() it is never near 0 and it runs on between two frames, so
 * a click keeps its exact moment.
 *
 * Nothing freezes it yet. Real time (keys, the browser, frame pacing, menus,
 * cost timers) stays on performance.now(); lint asks for the reason there.
 */
export function createGameClock(realNow: () => number) {
  /** All frozen time so far. */
  let frozenMs = 0;
  let frozenAt: number | null = null;
  return {
    now: () => (frozenAt ?? realNow()) - frozenMs,
    setFrozen(frozen: boolean) {
      if (frozen === (frozenAt !== null)) return;
      if (frozenAt === null) {
        frozenAt = realNow();
      } else {
        frozenMs += realNow() - frozenAt;
        frozenAt = null;
      }
    },
    isFrozen: () => frozenAt !== null,
  };
}

const clock = createGameClock(() => performance.now());

/** Game time in ms. */
export const gameNow = clock.now;
export const setGameFrozen = clock.setFrozen;
export const isGameFrozen = clock.isFrozen;
