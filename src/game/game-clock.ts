/**
 * The one clock for everything that happens on the range: shots, reloads,
 * flashes, respawns, timers. It is performance.now() without the time the
 * range stood still, so nothing runs out behind the pause menu. Like
 * performance.now() it is never near 0 and it runs on between two frames, so
 * a click keeps its exact moment.
 *
 * Only session.ts freezes and thaws it. Real time (keys, the browser, frame
 * pacing, menus, cost timers) stays on performance.now(); lint asks for the
 * reason there.
 */
export function createGameClock(realNow: () => number) {
  /** Real time that was not game time so far. */
  let behindMs = 0;
  /** The last time anyone was told. */
  let toldMs = realNow();
  let frozenAt: number | null = null;
  let heldAt: number | null = null;
  const now = () => {
    if (heldAt !== null) return heldAt;
    if (frozenAt !== null) return frozenAt;
    toldMs = realNow() - behindMs;
    return toldMs;
  };
  return {
    now,
    /**
     * It stops at the last time it told: that is what the picture shows, and
     * nothing on the range carries a later time than that.
     */
    setFrozen(frozen: boolean) {
      if (frozen === (frozenAt !== null)) return;
      if (frozenAt === null) {
        frozenAt = toldMs;
      } else {
        behindMs = realNow() - frozenAt;
        frozenAt = null;
      }
    },
    isFrozen: () => frozenAt !== null,
    /** One and the same time for everything in a drawn frame; null when the frame is over. */
    hold(ms: number | null) {
      heldAt = ms;
    },
  };
}

const clock = createGameClock(() => performance.now());
const freezeListeners = new Set<(frozen: boolean) => void>();

/** Game time in ms. */
export const gameNow = clock.now;
export const isGameFrozen = clock.isFrozen;
/** For range-frame.ts alone. */
export const holdGameTime = clock.hold;

/** For session.ts alone: the clock follows its state and nothing else. */
export function setGameFrozen(frozen: boolean) {
  if (frozen === clock.isFrozen()) return;
  clock.setFrozen(frozen);
  for (const listener of freezeListeners) listener(frozen);
}

/** Called at once when the range stops and when it goes on; returns the remover. */
export function onGameFreeze(listener: (frozen: boolean) => void) {
  freezeListeners.add(listener);
  return () => {
    freezeListeners.delete(listener);
  };
}
