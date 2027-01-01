import { legsOf } from "./moves-data";

/** A leg counts only if it lost at least this much (seconds). */
const LEAST_S = 0.3;

/** The leg on which a run lost the most against another one, or null when it lost nothing much. */
export function worstLeg(splitsS: readonly number[], than: readonly number[] | undefined): { leg: number; lostS: number } | null {
  if (!than || than.length !== splitsS.length) return null;
  const other = legsOf(than);
  let worst: { leg: number; lostS: number } | null = null;
  legsOf(splitsS).forEach((s, leg) => {
    const lostS = s - other[leg];
    if (lostS >= LEAST_S && lostS > (worst?.lostS ?? 0)) worst = { leg, lostS };
  });
  return worst;
}
