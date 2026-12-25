import { createRandom } from "../../sim/random";
import type { RandomSource } from "../../sim/contracts";
import { getPlaygroundArea, RANGE_DUMMIES } from "../scene/playground/layout";

/**
 * Who stands up next in First shot: the row by shuffled bags, so near and far
 * come equally often in every run, and in the row one that needs a real turn of
 * the view but no search behind the back.
 */

/** A target stands this long after the last one fell, and the fallen one is gone a little later. */
export const NEXT_AFTER_MS = 250;
export const FALLEN_GOES_AFTER_MS = 700;

/** Metres from the line. One of each is in every bag, two rows share the first. */
const BAG: readonly (readonly number[])[] = [[10, 20], [20], [30], [30], [50]];
const LEAST_TURN = 8;
const MOST_TURN = 42;
/** Degrees from straight ahead; at 50 m only what is well inside the lane. */
const WIDEST = 36.5;
const WIDEST_FAR = 17;
const FAR = 50;

export type FirstShotTarget = { id: string; metres: number; degrees: number };

/** Measured from the spawn of the range. The ids are those of `createDefaultTargets`. */
export const FIRST_SHOT_POOL: readonly FirstShotTarget[] = RANGE_DUMMIES.map(({ position }, index) => {
  const [x, , z] = getPlaygroundArea("range").spawn.position;
  const ahead = z - position[2];
  return {
    id: `t${index + 1}`,
    metres: Math.round(ahead),
    degrees: (Math.atan2(position[0] - x, ahead) * 180) / Math.PI,
  };
}).filter(({ metres, degrees }) =>
  metres <= FAR && Math.abs(degrees) <= (metres === FAR ? WIDEST_FAR : WIDEST)
);

export class FirstShotOrder {
  private readonly random: RandomSource;
  private bag: (readonly number[])[] = [];
  private last: FirstShotTarget | null = null;
  private beforeLast: FirstShotTarget | null = null;

  constructor(seed: number) {
    this.random = createRandom(seed);
  }

  next(): FirstShotTarget {
    if (this.bag.length === 0) this.bag = this.shuffle([...BAG]);
    const row = this.bag.pop() ?? BAG[0];
    const inRow = FIRST_SHOT_POOL.filter((target) =>
      row.includes(target.metres) && target !== this.last && target !== this.beforeLast
    );
    const { last } = this;
    const good = last
      ? inRow.filter(({ degrees }) => {
        const turn = Math.abs(degrees - last.degrees);
        return turn >= LEAST_TURN && turn <= MOST_TURN;
      })
      : inRow;
    const from = good.length > 0 ? good : inRow;
    const next = from[Math.floor(this.random() * from.length)];
    this.beforeLast = this.last;
    this.last = next;
    return next;
  }

  private shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
}
