import { DOORWAY_WALLS, hallAt } from "./halls";

/** From one hall's lamps to the next one's: all rows, from the shooter to the targets. */
const SWITCH_S = 0.6;
/** He has to be this far through the way before the lamps change, so nobody makes them flicker on the sill. */
const PAST_WALL = 0.35;
/** Further than this in one frame is no step: a start, a challenge, a test. */
const JUMP = 3;

/**
 * Which hall is lit: the one he stands in. The others go dark but for the small
 * lights that always burn. A pure rule: `level` is how far each hall's lamps are.
 */
export class HallLevels {
  readonly level: [number, number, number] = [0, 1, 0];
  private lit = 1;
  private x = Number.NaN;

  /** At once, without a way there. */
  place(x: number) {
    this.x = x;
    this.lit = hallAt(x).index;
    for (let i = 0; i < 3; i += 1) this.level[i] = i === this.lit ? 1 : 0;
  }

  /** `held`: a challenge is on, nothing switches. */
  step(x: number, held: boolean, delta: number) {
    if (Number.isNaN(this.x) || Math.abs(x - this.x) > JUMP) {
      this.place(x);
      return;
    }
    this.x = x;
    const next = hallAt(x).index;
    if (!held && next !== this.lit && DOORWAY_WALLS.every((wall) => Math.abs(x - wall) > PAST_WALL)) this.lit = next;
    for (let i = 0; i < 3; i += 1) {
      const way = (i === this.lit ? 1 : -1) * (delta / SWITCH_S);
      this.level[i] = Math.min(1, Math.max(0, this.level[i] + way));
    }
  }
}
