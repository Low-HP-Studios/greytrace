import type { RandomSource } from "../../sim/contracts";
import { gameRandom } from "../game-random";
import { isLongLook, isPlay, nextBeat, PLAY_WAITS, PRESS_WAITS_MS, ROW, type Trick, TRICK_TIMES, TRICKS, type TimedTrickId, type TrickId, TrickRow } from "./knife-tricks";
import { KnifeSpin, SPIN, type SpinView } from "./knife-spin";
import type { KnifeStance } from "./knife-stance";
import type { MeleeView } from "./melee";

/**
 * What the knife in the empty hand does: which of its motions is on, since when, and what cuts what. It knows no
 * game and no picture: `scene/runtime/knife-hand.ts` draws it, `melee.ts` has the rules of a strike. All times are
 * those of the game clock, so it stands in a pause and goes on after it. Nothing new per frame.
 *
 *  - a strike cuts everything at once, the draw too;
 *  - a gun that comes sends it away at once and waits for nothing;
 *  - the first press of the key is a long look, every other one a trick (knife-tricks.ts): none is lost, and one flows into the next;
 *  - pressed quickly the knife goes round the finger, and the faster he presses the faster it goes (knife-spin.ts);
 *  - all of that goes on while he runs, slides, crouches or jumps, and may begin there; a blow, a gun and a climb end it;
 *  - while he only stands there the hand plays with it by itself, until he does anything.
 */
export type KnifeDoing = "away" | "coming" | "held" | "striking" | "looking" | "going";

export type KnifeView = {
  readonly doing: KnifeDoing;
  /** What it did before, and how far into it that was (ms). */
  readonly from: KnifeDoing;
  readonly fromMs: number;
  /** ... and that was not over yet. */
  readonly cut: boolean;
  /** Goes up with every change, and with every strike. */
  readonly serial: number;
  /** Since it began, and how long it takes: 0 for what has no end of its own (ms). */
  readonly ms: number;
  readonly wholeMs: number;
  /** ... and how far in it began: 0, but for a look that goes on from a later moment of it. */
  readonly startMs: number;
  /** Of a look: the one he sees seldom. */
  readonly rare: boolean;
  /** Another number from 0 to 1 for each time. */
  readonly chance: number;
  /** Of a look: which trick, and how much faster than its own time it goes. */
  readonly trick: TrickId;
  readonly pace: number;
  /** ... and while that is the spin, how far and how fast it is. */
  readonly spin: SpinView;
  /** So many presses came one after the other, and how far the row has grown (0-1). */
  readonly inRow: number;
  readonly grown: number;
  /** It was drawn only a moment ago: the short way. */
  readonly short: boolean;
  /** ... and the long one goes one way or the other, by turns. */
  readonly other: boolean;
};

export type KnifeSituation = {
  /** "none": he has not chosen it. "loading": it cannot be drawn yet, and whatever it did waits. */
  model: "none" | "loading" | "there";
  /** No gun is in the hands, on its way there or still going away. */
  empty: boolean;
  /** Something that goes before a trick: a climb, a menu. */
  busy: boolean;
  /** How he goes, for what depends on it: a crouch, a sprint, a jump. */
  stance?: Readonly<KnifeStance>;
  strike: Readonly<Pick<MeleeView, "active" | "item" | "serial">>;
};

/** Which one the next look is, whatever chance says: for trying it on the dev server (`__trick` in trick-show.ts). */
export const nextLook: { rare: boolean | null; trick: TimedTrickId | null } = { rare: null, trick: null };

const NO_BREAK: Pick<Trick, "away"> = {};
/** Slower than this he stands (m/s). */
const STANDS = 0.3;

export class KnifeState {
  private readonly spin = new KnifeSpin();
  private readonly now: { -readonly [K in keyof KnifeView]: KnifeView[K] } = {
    doing: "away", from: "away", fromMs: 0, cut: false, serial: 0, ms: 0, wholeMs: 0, startMs: 0, rare: false, chance: 0,
    trick: "wheel", pace: 1, spin: this.spin, inRow: 0, grown: 0, short: false, other: true,
  };
  readonly view: KnifeView = this.now;
  /** The last `step` began something. */
  began = false;
  private sinceMs = 0;
  private asked = false;
  private strike = -1;
  private readonly row = new TrickRow();
  /** Presses since the last step; whether one waits for its beat, when that came, and how far into the motion of then. */
  private presses = 0;
  private waits = false;
  private askedAtMs = 0;
  private askedInto = 0;
  /** The last press of all, how long that was after the one before it, and whether the one that waits was quick. */
  private pressedMs = Number.NEGATIVE_INFINITY;
  private gapMs = 0;
  private quick = false;
  private drawnAtMs = Number.NEGATIVE_INFINITY;
  /** The hand plays by itself so long after this. */
  private stoodFromMs = 0;
  private playsAfterMs = PLAY_WAITS.first;

  constructor(private readonly random: RandomSource = gameRandom) {}

  /** The key. It waits for a knife that is still coming, and for nothing else. */
  ask(): void {
    this.asked = true;
    this.presses += 1;
  }

  /** Back to the menu. */
  reset(): void {
    Object.assign(this.now, { doing: "away", from: "away", fromMs: 0, ms: 0, wholeMs: 0, rare: false, inRow: 0, grown: 0 });
    this.asked = this.began = this.waits = this.quick = false;
    this.pressedMs = Number.NEGATIVE_INFINITY;
    this.strike = -1;
    this.presses = 0;
    this.playsAfterMs = PLAY_WAITS.first;
    this.now.other = true;
    this.drawnAtMs = Number.NEGATIVE_INFINITY;
    this.row.reset();
  }

  /**
   * Once per live frame, after the strike of this frame is known. What follows by itself begins at its own moment and not
   * with the frame, so the beat of the finger is the beat of the knife at every frame rate.
   */
  step({ model, empty, busy, strike, stance }: Readonly<KnifeSituation>, nowMs: number): void {
    const { now, row } = this;
    this.began = false;
    const wasMs = now.ms;
    now.ms = nowMs - this.sinceMs;
    const spins = now.doing === "looking" && now.trick === "spin";
    if (spins && model === "there") this.spin.step(nowMs);
    if (model === "loading") return;
    if (model === "none") {
      this.presses = 0;
      this.asked = false;
      if (now.doing !== "away") this.begin("away", 0, nowMs);
      return;
    }
    if (this.presses > 0) {
      if (now.doing === "away" || now.doing === "going") this.asked = false;
      else {
        row.presses += this.presses;
        // (Two in one frame are quick, however long ago the last one was.)
        this.gapMs = this.presses > 1 ? SPIN.togetherMs : nowMs - this.pressedMs;
        this.pressedMs = nowMs;
        // (One that was picked by hand is no spin.)
        this.quick = this.gapMs < SPIN.quickMs && nextLook.trick === null;
        if (spins && !this.spin.over && this.gapMs < SPIN.keepsMs && nextLook.trick === null) {
          this.spin.press(nowMs);
          this.asked = false;
        } else if (!this.waits) {
          this.waits = true;
          this.askedAtMs = nowMs;
          this.askedInto = wasMs;
        }
      }
      this.presses = 0;
    }
    if (!this.asked) this.waits = false;
    else if (now.doing !== "coming" && now.doing !== "looking" && nowMs - this.askedAtMs > PRESS_WAITS_MS) this.asked = this.waits = false;

    const over = spins ? this.spin.over : now.wholeMs > 0 && now.ms >= now.wholeMs;
    const ends = this.sinceMs + (spins ? this.spin.ms : now.wholeMs);
    const stands = stance !== undefined && !busy && stance.speed < STANDS && !stance.inAir && !stance.sliding;
    if (!stands || now.doing !== "held") this.stoodFromMs = nowMs;
    // What the hand does by itself is over with his first step. All the rest goes along with him.
    const goesOn = busy || (isPlay(now.trick) && !stands);
    const strikes = strike.active && strike.item !== "fists";
    if (!empty) {
      if (now.doing === "going") {
        if (over) this.begin("away", 0, nowMs);
      } else if (now.doing !== "away") {
        this.breakRow();
        this.begin("going", TRICK_TIMES.goingMs, nowMs);
      }
    } else if (strikes && (now.doing !== "striking" || strike.serial !== this.strike)) {
      this.strike = strike.serial;
      this.breakRow();
      this.begin("striking", 0, nowMs);
    } else if (now.doing === "away" || now.doing === "going") {
      now.short = nowMs - this.drawnAtMs < TRICK_TIMES.againMs;
      if (!now.short) now.other = !now.other;
      this.drawnAtMs = nowMs;
      this.begin("coming", now.short ? TRICK_TIMES.shortMs : TRICK_TIMES.comingMs, nowMs);
    } else if (now.doing === "striking") {
      if (!strikes) this.begin("held", 0, nowMs);
    } else if (now.doing === "coming") {
      if (over) this.begin("held", 0, nowMs, ends);
      else if (this.asked && this.quick && !busy && now.ms >= TRICK_TIMES.readyMs) this.goRound(nowMs);
      else if (this.asked && !busy && now.ms >= TRICK_TIMES.readyMs) this.play(nowMs, Math.max(this.sinceMs + TRICK_TIMES.readyMs, this.askedAtMs), true);
    } else if (now.doing === "looking") {
      // (A slow press lets the spin come to its end.)
      const beat = now.trick === "spin" ? Number.POSITIVE_INFINITY : nextBeat(TRICKS[now.trick], this.askedInto * now.pace) / now.pace;
      const { away } = now.trick === "spin" ? NO_BREAK : TRICKS[now.trick];
      const into = now.ms * now.pace;
      if (goesOn) this.begin("held", 0, nowMs);
      else if (this.asked && away && into >= away.from && into < away.to) {
        // The other hand has it, and gives it back first.
        if (into >= away.leaves && into < away.back) this.giveBack(away, nowMs);
        this.askedInto = (away.to - 1) / now.pace;
      }
      // (Quickly pressed it waits for no beat.)
      else if (this.asked && this.quick) this.goRound(nowMs);
      else if (this.asked && now.ms >= beat) this.play(nowMs, this.sinceMs + beat);
      else if (over && spins && this.spin.flourish && !this.asked) this.play(nowMs, ends, false, row.flourish());
      else if (over) this.begin("held", 0, nowMs, ends);
    }
    if (now.doing === "held") {
      if (this.asked && this.quick && !busy) this.goRound(nowMs);
      else if (this.asked && !busy) this.play(nowMs, this.began ? this.sinceMs : nowMs, this.began && now.from === "coming");
      else if (now.ms > ROW.endsMs && !this.asked) {
        this.breakRow();
        if (nowMs - this.stoodFromMs > this.playsAfterMs) this.playAlone(nowMs);
      }
    }
    now.inRow = row.presses;
    now.grown = row.grown;
  }

  private breakRow(): void {
    this.row.presses = 0;
    this.asked = this.waits = this.quick = false;
  }

  /** Quick presses: round the finger, at once. */
  private goRound(nowMs: number): void {
    const { now, row } = this;
    if (now.doing === "looking" && isLongLook(now.trick) && now.ms < SPIN.quickMs) row.keepLook();
    now.trick = "spin";
    now.rare = false;
    now.pace = 1;
    this.begin("looking", 0, nowMs);
    this.spin.begin(nowMs, this.gapMs);
    this.asked = this.waits = this.quick = false;
    this.askedInto = 0;
    now.cut = false;
  }

  /** `short`: also as the first of a row. `next`: this one. */
  private play(nowMs: number, atMs: number, short = false, next: TimedTrickId | null = null): void {
    const { now, row } = this;
    // What it did by itself is no part of a row.
    const first = !short && (row.presses <= 1 || (now.doing === "looking" && isPlay(now.trick)));
    const trick = nextLook.trick ?? next ?? (first && nextLook.rare === null ? row.look() : row.next(this.random, nextLook.rare));
    nextLook.rare = nextLook.trick = null;
    now.trick = trick;
    now.rare = trick === "sail";
    now.pace = now.rare || isLongLook(trick) ? 1 : 1 + ROW.faster * row.grown;
    this.begin("looking", TRICKS[trick].ms / now.pace, nowMs, atMs);
    this.asked = this.waits = this.quick = false;
    this.askedInto = 0;
    now.cut = false;
  }

  /** The same look goes on where the knife comes back. */
  private giveBack({ back, pace }: NonNullable<Trick["away"]>, nowMs: number): void {
    const { now } = this;
    now.pace = pace;
    this.begin("looking", TRICKS[now.trick as TimedTrickId].ms / pace, nowMs, nowMs, back / pace);
  }

  private playAlone(nowMs: number): void {
    const { now, row } = this;
    this.playsAfterMs = PLAY_WAITS.least + PLAY_WAITS.more * this.random();
    const trick = nextLook.trick ?? row.play(this.random);
    now.trick = trick;
    nextLook.trick = null;
    now.rare = false;
    now.pace = 1;
    this.begin("looking", TRICKS[trick].ms, nowMs);
  }

  /** `atMs`: when it really began, a little before this frame. `startMs`: so far into it. */
  private begin(doing: KnifeDoing, wholeMs: number, nowMs: number, atMs = nowMs, startMs = 0): void {
    const { now } = this;
    // Two changes in one frame are one.
    if (!this.began) {
      now.from = now.doing;
      now.fromMs = atMs - this.sinceMs;
      now.cut = now.doing === "looking" && now.trick === "spin" ? !this.spin.over : now.wholeMs - now.fromMs > 0.01;
    }
    now.doing = doing;
    now.wholeMs = wholeMs;
    now.serial += 1;
    now.ms = nowMs - atMs + startMs;
    now.startMs = startMs;
    now.chance = this.random();
    this.sinceMs = atMs - startMs;
    this.began = true;
    this.asked = this.asked && (doing === "coming" || this.waits);
  }
}

/** A row of hits is forgotten this long after the last one (ms). */
export const HITS_STAY_MS = 4000;

/** The hits its bars count: each one lights another bar, and a kill takes them all. */
export class KnifeCount {
  private count = 0;
  private lastMs = Number.NEGATIVE_INFINITY;
  private killedAtMs: number | null = null;

  struck(killed: boolean, nowMs: number): void {
    this.count = killed ? 0 : this.hits(nowMs) + 1;
    this.lastMs = nowMs;
    if (killed) this.killedAtMs = nowMs;
  }

  hits(nowMs: number): number {
    return nowMs - this.lastMs < HITS_STAY_MS ? this.count : 0;
  }

  /** Null: there was none. */
  sinceKill(nowMs: number): number | null {
    return this.killedAtMs === null ? null : nowMs - this.killedAtMs;
  }

  reset(): void {
    this.count = 0;
    this.lastMs = Number.NEGATIVE_INFINITY;
    this.killedAtMs = null;
  }
}
