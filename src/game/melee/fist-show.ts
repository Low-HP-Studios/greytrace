import type { RandomSource } from "../../sim/contracts";
import { gameRandom } from "../game-random";
import type { MeleeView } from "./melee";

/**
 * What his fists do with nobody near: he cracks his fingers as the guns go away, and boxes the air on the key for a look.
 * Here is which move is on, since when, what comes next and what ends it. It knows no game and no picture:
 * `scene/runtime/fist-ways.ts` has the ways of the hands. It hits nobody. All times are those of the game clock, so it
 * stands in a pause. Nothing new per frame.
 *
 *  - pressed once it is a round (`ROUND`); pressed again while something is on, the next move sets off at once, and with it
 *    the rhythm is that of his finger;
 *  - the moves come out of a shuffled bag, so all of them are seen soon and none twice in a row, and seldom there is the rare one;
 *  - a strike, a gun and a run end it in the same frame.
 */
export type BoxMove = "jab" | "cross" | "slip" | "hook" | "uppercut" | "roll";
export type FistMove = BoxMove | "bump" | "breath" | "crack" | "squeeze";
/** Something to be heard; `FIST_CUES` in audio/melee-sounds.ts says what it sounds like. */
export type FistCue = "air" | "crack" | "squeeze" | "knock" | "neck" | "breath";

/** The left hand, or the right one; `mirrored` turns the whole move round. */
export type Side = "left" | "right";
export type FistTiming = {
  /** Home again (ms). */
  readonly wholeMs: number;
  /** It is all the way out: a press before this waits for it, so that every blow is seen to arrive (ms). */
  readonly landMs: number;
  /** The hand it is written for. */
  readonly side: Side;
  /** It may be done with the other hand as well. */
  readonly turns: boolean;
  readonly cues: readonly { readonly ms: number; readonly cue: FistCue }[];
};
/** The swing is made for a fist that lands this long after it sets off (`SWING_LANDS_MS` in audio/melee-sounds.ts). */
const AIR_LANDS_MS = 120;
const air = (landMs: number): FistTiming["cues"] => [{ ms: Math.max(0, landMs - AIR_LANDS_MS), cue: "air" }];

export const FIST_MOVES: Record<FistMove, FistTiming> = {
  jab: { wholeMs: 400, landMs: 105, side: "left", turns: false, cues: air(105) },
  cross: { wholeMs: 460, landMs: 120, side: "right", turns: false, cues: air(120) },
  hook: { wholeMs: 520, landMs: 135, side: "left", turns: true, cues: air(135) },
  uppercut: { wholeMs: 540, landMs: 140, side: "right", turns: true, cues: air(140) },
  /** The head goes out of the way of a fist that is not there. */
  slip: { wholeMs: 500, landMs: 130, side: "right", turns: true, cues: [{ ms: 90, cue: "breath" }] },
  /** Both round each other, as at a small ball on a string. */
  roll: { wholeMs: 640, landMs: 130, side: "left", turns: true, cues: [{ ms: 60, cue: "air" }, { ms: 300, cue: "air" }] },
  bump: {
    wholeMs: 1500, landMs: 215, side: "left", turns: true,
    cues: [{ ms: 215, cue: "knock" }, { ms: 430, cue: "knock" }, { ms: 830, cue: "neck" }, { ms: 1130, cue: "neck" }],
  },
  breath: { wholeMs: 620, landMs: 0, side: "left", turns: false, cues: [{ ms: 150, cue: "breath" }] },
  crack: { wholeMs: 900, landMs: 0, side: "left", turns: false, cues: [{ ms: 330, cue: "crack" }, { ms: 575, cue: "crack" }] },
  squeeze: { wholeMs: 350, landMs: 0, side: "left", turns: false, cues: [{ ms: 170, cue: "squeeze" }] },
};

/** One press: when each move sets off (ms). */
export const ROUND: readonly { readonly ms: number; readonly move: FistMove; readonly side: Side }[] = [
  { ms: 0, move: "jab", side: "left" },
  { ms: 250, move: "jab", side: "left" },
  { ms: 500, move: "cross", side: "right" },
  { ms: 850, move: "slip", side: "right" },
  { ms: 1200, move: "hook", side: "left" },
  { ms: 1550, move: "uppercut", side: "right" },
  { ms: 1960, move: "breath", side: "left" },
];
const BAG: readonly BoxMove[] = ["jab", "cross", "hook", "uppercut", "slip", "roll"];
/** One press in so many is the rare one. */
export const RARE_BUMP = 12;
/** After the long crack only the short squeeze, for so long (ms). */
export const CRACKS_AGAIN_MS = 8000;
/** After this many moves of his own rhythm he takes a breath. */
const BREATHES_AFTER = 4;
/** Pressed this long before a strike is home, it still counts (ms). */
const ASKED_EARLY_MS = 250;

/** The next move, whatever chance says: for trying it on the dev server (`__fistShow` in fist-ways.ts). */
export const nextFistMove: { move: FistMove | null } = { move: null };

export type FistShowView = {
  /** Null: he stands in his guard. */
  readonly move: FistMove | null;
  /** It is done the other way round than it is written. */
  readonly mirrored: boolean;
  /** Goes up with every change. */
  readonly serial: number;
  /** Since it began (ms). */
  readonly ms: number;
  /** Another number from 0 to 1 for each time. */
  readonly chance: number;
};

export type FistShowSituation = {
  /** There is nothing but fists: no knife is chosen. */
  bare: boolean;
  /** No gun is in the hands, on its way there or still going away. */
  empty: boolean;
  /** Something that goes before it: a sprint, a jump, a slide, a climb, a menu. */
  busy: boolean;
  strike: Readonly<Pick<MeleeView, "active">>;
};

export class FistShow {
  private readonly now: { -readonly [K in keyof FistShowView]: FistShowView[K] } = { move: null, mirrored: false, serial: 0, ms: 0, chance: 0.5 };
  readonly view: FistShowView = this.now;
  /** What is to be heard in this frame. Reused. */
  readonly cues: FistCue[] = [];
  /** The last `step` cut a move short. */
  cut = false;
  private sinceMs = 0;
  /** The key was pressed, and when. */
  private asked = false;
  private askedMs = 0;
  /** The next one of the round, or -1: he goes by his own rhythm. */
  private inRound = -1;
  private roundMs = 0;
  /** Moves in his own rhythm so far. */
  private inRow = 0;
  private readonly bag: BoxMove[] = [];
  private lastSide: Side = "right";
  private lastMove: FistMove | null = null;
  private wasEmpty: boolean | null = null;
  private crackedMs = Number.NEGATIVE_INFINITY;
  /** Its sounds up to here have been told (ms into the move). */
  private heardMs = -1;

  constructor(private readonly random: RandomSource = gameRandom) {}

  /** The key. */
  ask(nowMs: number): void {
    this.asked = true;
    this.askedMs = nowMs;
  }

  /** Back to the menu, or a new start: nothing is on, and nobody cracks his fingers for it. */
  reset(): void {
    this.now.move = null;
    this.now.ms = 0;
    this.asked = this.cut = false;
    this.cues.length = 0;
    this.inRound = -1;
    this.inRow = 0;
    this.wasEmpty = null;
    this.crackedMs = Number.NEGATIVE_INFINITY;
  }

  /** Once per live frame, after the strike of this frame is known. */
  step({ bare, empty, busy, strike }: Readonly<FistShowSituation>, nowMs: number): void {
    const { now } = this;
    this.cut = false;
    this.cues.length = 0;
    const emptied = empty && this.wasEmpty === false;
    this.wasEmpty = empty;
    if (!bare || !empty || busy || strike.active) {
      if (now.move !== null) this.stop(true);
      // Under a strike it waits a moment, else it is forgotten.
      this.asked &&= bare && empty && !busy && nowMs - this.askedMs < ASKED_EARLY_MS;
      return;
    }
    if (emptied) {
      const again = nowMs - this.crackedMs < CRACKS_AGAIN_MS;
      if (!again) this.crackedMs = nowMs;
      this.begin(again ? "squeeze" : "crack", false, nowMs);
    } else if (this.asked && this.isOpen(nowMs)) this.next(nowMs);
    else if (now.move !== null) this.goOn(nowMs);
    this.hear(nowMs);
    now.ms = now.move === null ? 0 : nowMs - this.sinceMs;
  }

  /** The move under way has got where it goes. One that the round began by itself makes no finger wait. */
  private isOpen(nowMs: number): boolean {
    const { move } = this.now;
    return move === null || this.inRound > 1 || nowMs - this.sinceMs >= FIST_MOVES[move].landMs;
  }

  /** A press: the round if nothing is on, else the next move. */
  private next(nowMs: number): void {
    const { move } = this.now;
    const boxes = move !== null && move !== "crack" && move !== "squeeze";
    this.asked = false;
    const forced = nextFistMove.move;
    nextFistMove.move = null;
    const rare = this.random() * RARE_BUMP < 1 && this.lastMove !== "bump";
    if (forced !== null || rare) {
      this.inRound = -1;
      this.play(forced ?? "bump", nowMs);
      return;
    }
    if (!boxes) {
      this.inRow = 0;
      this.inRound = 1;
      this.roundMs = nowMs;
      this.begin(ROUND[0].move, false, nowMs);
      return;
    }
    this.inRound = -1;
    this.inRow += 1;
    this.play(this.draw(), nowMs);
  }

  /** Out of the bag, and never the one before. */
  private draw(): BoxMove {
    const { bag } = this;
    if (bag.length === 0) for (const one of BAG) bag.push(one);
    let at = Math.min(bag.length - 1, Math.floor(this.random() * bag.length));
    if (bag[at] === this.lastMove) {
      if (bag.length === 1) for (const one of BAG) if (one !== this.lastMove) bag.push(one);
      at = (at + 1) % bag.length;
    }
    const [move] = bag.splice(at, 1);
    return move;
  }

  /** With the hand that did not do the last one, if it can. */
  private play(move: FistMove, nowMs: number): void {
    const { side, turns } = FIST_MOVES[move];
    this.begin(move, turns && side === this.lastSide, nowMs);
  }

  private goOn(nowMs: number): void {
    const { move } = this.now;
    if (move === null) return;
    const next = this.inRound < 0 ? undefined : ROUND[this.inRound];
    if (next) {
      if (nowMs - this.roundMs < next.ms) return;
      this.inRound += 1;
      // At the time it was meant for, whatever the frames are.
      this.begin(next.move, next.side !== FIST_MOVES[next.move].side, this.roundMs + next.ms);
      return;
    }
    if (nowMs - this.sinceMs < FIST_MOVES[move].wholeMs) return;
    if (this.inRow >= BREATHES_AFTER && move !== "breath") this.begin("breath", false, nowMs);
    else this.stop(false);
  }

  private begin(move: FistMove, mirrored: boolean, nowMs: number): void {
    const { now } = this;
    const { side } = FIST_MOVES[move];
    this.cut = now.move !== null;
    now.move = move;
    now.mirrored = mirrored;
    now.serial += 1;
    now.ms = 0;
    now.chance = this.random();
    this.sinceMs = nowMs;
    this.heardMs = -1;
    this.lastMove = move;
    this.lastSide = mirrored ? (side === "left" ? "right" : "left") : side;
    if (move === "breath") this.inRow = 0;
  }

  private stop(cut: boolean): void {
    const { now } = this;
    now.move = null;
    now.ms = 0;
    now.serial += 1;
    this.cut = cut;
    this.inRound = -1;
    this.inRow = 0;
  }

  private hear(nowMs: number): void {
    const { move } = this.now;
    if (move === null) return;
    const ms = nowMs - this.sinceMs;
    for (const { ms: at, cue } of FIST_MOVES[move].cues) if (at > this.heardMs && at <= ms) this.cues.push(cue);
    this.heardMs = ms;
  }
}
