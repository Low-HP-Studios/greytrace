const listeners = new Set<(perfect: boolean) => void>();

/** Shows on the HUD that the boost off a ledge came, good or perfect; the game loop calls it once per boost. */
export function showBoost(perfect: boolean) {
  for (const listener of listeners) listener(perfect);
}

export function subscribeBoosts(listener: (perfect: boolean) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
