import { FLINCH, FLINCH_PLACES } from "./flinch-data";
import type { MeleeHand } from "./melee";

/**
 * How far a struck body is out of its pose at any moment: the rules alone, without a body.
 * `scene/runtime/target-flinch.ts` puts it on one.
 *
 * It is worked out from the time since the blow, never step by step, so it is the same at any
 * frame rate and stands while the game clock stands. At its end every number is exactly 0.
 */

/** For each place that can be struck: the way (to the body's left, ahead of it) and the turn (+ left), in blows. */
const PER_PLACE = 3;
const COUNT = FLINCH_PLACES.length * PER_PLACE + 1;
/** The struck leg: + the left one, - the right one. */
const SIDE = COUNT - 1;
/** A second blow keeps this much of what the first one has left. */
const KEEPS = 0.5;

export type Blow = {
  zone: "head" | "body" | "leg";
  /** Seen from the body: the way of the blow over the ground (length 1), to its left and ahead of it. */
  left: number;
  ahead: number;
  /** How high on the trunk it landed: 0 the belly, 1 the chest. */
  chest: number;
  /** On its left half (+1) or its right one (-1). */
  side: number;
  hand: MeleeHand;
  /** 1: a punch. */
  power: number;
};

let menuVisits = 0;
/** Back to the menu: nobody has anything left of a blow. */
export function endFlinches(): void {
  menuVisits += 1;
}

export class Flinch {
  /** What `take` found: see `placeOf` and `side`. */
  readonly now = new Float64Array(COUNT);
  /** `now` is not all 0. */
  moves = false;
  private readonly from = new Float64Array(COUNT);
  private readonly to = new Float64Array(COUNT);
  private struckAtMs: number | null = null;
  private visit = 0;

  /** The body has to be posed in this frame, whatever its rate: it flinches, or still shows the last of it. */
  get on(): boolean {
    return this.struckAtMs !== null;
  }

  /** Where the way and the turn of a place are in `now`. */
  static placeOf(place: number): number {
    return place * PER_PLACE;
  }

  get side(): number {
    return this.now[SIDE];
  }

  strike(blow: Readonly<Blow>, nowMs: number): void {
    if (FLINCH.amount <= 0 || !(blow.power > 0)) return;
    // From where the body is, not from where it was going.
    this.read(nowMs);
    const { from, to, now } = this;
    from.set(now);
    for (let i = 0; i < COUNT; i += 1) to[i] = from[i] * KEEPS;
    if (blow.zone === "body") {
      this.add("chest", blow, blow.power * blow.chest);
      this.add("belly", blow, blow.power * (1 - blow.chest));
    } else this.add(blow.zone, blow, blow.power);
    if (blow.zone === "leg") to[SIDE] += blow.power * blow.side;
    this.struckAtMs = nowMs;
    this.visit = menuVisits;
  }

  /** Once per pose. The last one after a blow is all 0, and then it is over. */
  take(nowMs: number): void {
    this.read(nowMs);
    if (!this.moves) this.struckAtMs = null;
    const { now } = this;
    const { amount, most } = FLINCH;
    for (let i = 0; i < SIDE; i += PER_PLACE) {
      const length = Math.hypot(now[i], now[i + 1]) * amount;
      const share = length > most ? (most / length) * amount : amount;
      now[i] *= share;
      now[i + 1] *= share;
      now[i + 2] = limit(now[i + 2] * amount, most);
    }
    now[SIDE] = limit(now[SIDE] * amount, most);
  }

  /** As if nobody had ever struck it. */
  clear(): void {
    this.struckAtMs = null;
    this.moves = false;
    this.now.fill(0);
  }

  /** Into `now`, at full amount. */
  private read(nowMs: number): void {
    const { now, from, to, struckAtMs } = this;
    const { riseMs, homeMs } = FLINCH;
    const gone = struckAtMs === null ? Number.POSITIVE_INFINITY : Math.max(0, nowMs - struckAtMs);
    if (gone >= riseMs + homeMs || this.visit !== menuVisits) {
      now.fill(0);
      this.moves = false;
      return;
    }
    this.moves = true;
    if (gone < riseMs) {
      // Off at once and softly there: it is a blow.
      const there = Math.sin((gone / riseMs) * (Math.PI / 2));
      for (let i = 0; i < COUNT; i += 1) now[i] = from[i] + (to[i] - from[i]) * there;
      return;
    }
    const left = 1 - (gone - riseMs) / homeMs;
    const share = left ** 3 * (4 - 3 * left);
    for (let i = 0; i < COUNT; i += 1) now[i] = to[i] * share;
  }

  private add(place: (typeof FLINCH_PLACES)[number], { left, ahead, hand }: Readonly<Blow>, power: number): void {
    const at = Flinch.placeOf(FLINCH_PLACES.indexOf(place));
    this.to[at] += left * power;
    this.to[at + 1] += ahead * power;
    // A fist beside the middle turns what it pushes, whichever way the body faces.
    this.to[at + 2] += hand === "left" ? -power : power;
  }
}

const limit = (value: number, most: number) => Math.min(most, Math.max(-most, value));
