import { useState, type CSSProperties } from "react";
import { gameNow } from "../game-clock";

/** A bolt cycle: when it began (game time) and how long it takes. */
export type BoltCycle = { startedAt: number; durationMs: number };

/**
 * Ring that fills while the bolt cycles. The browser animates it, so the HUD
 * renders once per cycle; mounted late (the scope coming back up) it starts
 * where the cycle is.
 */
export function RechamberRing({ cycle, className }: { cycle: BoltCycle; className: string }) {
  const [elapsed] = useState(() => gameNow() - cycle.startedAt);
  return (
    <svg
      className={`rechamber-ring ${className}`}
      style={
        {
          "--cycle-ms": `${cycle.durationMs}ms`,
          "--cycle-elapsed": `${-elapsed}ms`,
        } as CSSProperties
      }
      aria-hidden="true"
    >
      <circle className="track" cx="50%" cy="50%" r="calc(50% - 1px)" />
      <circle className="fill" cx="50%" cy="50%" r="calc(50% - 1px)" pathLength="1" />
    </svg>
  );
}
