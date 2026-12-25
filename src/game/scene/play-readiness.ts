/**
 * What play still waits for: a gun, a finish, clothes or a body picked in the
 * menu is loaded, compiled and drawn once unseen before the first frame of the
 * range. Whoever has such work holds play for as long as it takes, and the
 * click on Play (GameRoot.tsx) asks here.
 */

const holds = new Set<symbol>();
const listeners = new Set<() => void>();

/** Holds play back; returns what lets it go. Take a new hold before you let go of the old one, or in the same task. */
export function holdPlay(): () => void {
  const hold = Symbol();
  holds.add(hold);
  return () => {
    if (!holds.delete(hold) || holds.size > 0) return;
    for (const listener of [...listeners]) listener();
  };
}

export const isReadyForPlay = () => holds.size === 0;

/** Resolves once nothing holds play any more, but after `limitMs` at the latest: a slow download must not keep him out. */
export function whenReadyForPlay(limitMs: number): Promise<void> {
  if (isReadyForPlay()) return Promise.resolve();
  return new Promise((resolve) => {
    const end = () => {
      listeners.delete(look);
      window.clearTimeout(timer);
      resolve();
    };
    // Not at once: the end of one piece of work can be the start of the next.
    const look = () => void Promise.resolve().then(() => isReadyForPlay() && end());
    const timer = window.setTimeout(end, limitMs);
    listeners.add(look);
  });
}
