import type { HitMarkerKind } from "../scene/runtime/types";

export type Hit = { kind: HitMarkerKind; damage: number; targetId: string };

const listeners = new Set<(hit: Hit) => void>();

/** Shows a hit on the HUD; the game loop calls it for every bullet or pellet that lands. */
export function showHit(kind: HitMarkerKind, damage: number, targetId: string) {
  for (const listener of listeners) listener({ kind, damage, targetId });
}

export function subscribeHits(listener: (hit: Hit) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
