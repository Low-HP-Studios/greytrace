import type { BoostGrade } from "./boost-timing";

const listeners = new Set<(grade: BoostGrade) => void>();

/** Says on the HUD what came of a press for the boost off a ledge; the game loop calls it once per press. */
export function showBoost(grade: BoostGrade) {
  for (const listener of listeners) listener(grade);
}

export function subscribeBoosts(listener: (grade: BoostGrade) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
