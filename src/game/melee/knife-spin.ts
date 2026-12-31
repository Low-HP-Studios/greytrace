import { smoothstep } from "../anim/ease";

/**
 * The key for a look pressed quickly: the knife goes round the finger for as long as he keeps pressing, and the faster he
 * presses the faster it goes. No press starts it anew, each only says how fast. When he lets go it runs out to the end of its
 * turn and is caught, or, out of a really fast one, goes on into a toss or a roll (`knife-state.ts`).
 *
 * It is worked out in small steps of the game's time from its first moment on, so it is the same at every frame rate.
 */
export const SPIN = {
  /** Pressed again within this it is a quick press, and once it goes round a little later is still soon enough (ms). */
  quickMs: 450, keepsMs: 560, togetherMs: 100,
  /** So many presses a second make so many turns a second, and between the two as much between. */
  slow: { presses: 1000 / 450, turns: 2.5 },
  fast: { presses: 8, turns: 7 },
  /** How much one press changes what is known of his finger; and how soon the knife is as fast as that (seconds). */
  learns: 0.4,
  follows: 0.1,
  /** He has let go after so many of his own gaps, and within these (ms). */
  lateBy: 1.75, late: { least: 200, most: 450 },
  /** It runs out about this fast, as a share of how fast it was, for so long (seconds), and not less than so far (turns). */
  runs: { mean: 0.62, least: 0.3, most: 0.62 },
  /** Turns a second as it comes home, and as it goes on into a flourish; from how fast on it does. */
  ends: { home: 0.6, wild: 4 }, wildFrom: 5,
  /** The fingers shut on it or open (seconds). */
  shuts: 0.075,
  /** Caught, and then home (ms). */
  dipMs: 130,
} as const;

const STEP_MS = 2;
const STEP_S = STEP_MS / 1000;
/** Not caught, and not on its way there: long before it (ms). */
const FAR_OFF = -1e6;
/** What a rattling key can do at most (ms). */
const LEAST_GAP_MS = 60;
/** What is left of its pace turns the knife a hair too far in the fist, and back (seconds). */
const SETTLES = 0.03;
const clamp = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));

/** Turns a second for so many presses a second. */
export const turnsFor = (presses: number): number =>
  SPIN.slow.turns + clamp((presses - SPIN.slow.presses) / (SPIN.fast.presses - SPIN.slow.presses), 0, 1) * (SPIN.fast.turns - SPIN.slow.turns);

export type SpinView = {
  /** Since it began (ms), so many turns by now, and how many a second. */
  readonly ms: number;
  readonly turns: number;
  readonly speed: number;
  /** 0-1: the fist is shut on the grip. */
  readonly shut: number;
  /** 0-1: how crazy it is. */
  readonly wild: number;
  /** Since the grip was in the palm again (ms); less than 0 before that. */
  readonly caughtMs: number;
};

export class KnifeSpin implements SpinView {
  ms = 0;
  turns = 0;
  speed = 0;
  shut = 0;
  wild = 0;
  caughtMs = FAR_OFF;
  /** All of it is done, at `ms`; and it asks for a flourish. */
  over = false;
  flourish = false;
  private fromMs = 0;
  private steps = 0;
  /** As of the last whole step. */
  private at = 0;
  private pace = 0;
  private closed = 0;
  /** Of his finger: presses a second, and the last one (ms since it began). */
  private presses = 0;
  private pressedMs = 0;
  /** Running out: since when, from where, how fast, how far and for how long (ms, turns, seconds). */
  private outMs = -1;
  private outFrom = 0;
  private outPace = 0;
  private outFar = 0;
  private outTakes = 1;
  private wildly = false;

  /** The second quick press. `gapMs`: since the first one. */
  begin(nowMs: number, gapMs: number): void {
    this.fromMs = nowMs;
    this.steps = this.at = this.closed = this.pressedMs = 0;
    this.outMs = -1;
    this.over = this.flourish = this.wildly = false;
    this.presses = SPIN.slow.presses;
    this.learn(gapMs);
    this.pace = turnsFor(this.presses);
    this.show(0);
  }

  press(nowMs: number): void {
    const ms = nowMs - this.fromMs;
    this.learn(ms - this.pressedMs);
    this.pressedMs = ms;
    this.outMs = -1;
  }

  step(nowMs: number): void {
    const ms = nowMs - this.fromMs;
    while (!this.over && (this.steps + 1) * STEP_MS <= ms) this.go();
    this.show(this.over ? 0 : ms - this.steps * STEP_MS);
  }

  private learn(gapMs: number): void {
    const presses = 1000 / clamp(gapMs, LEAST_GAP_MS, SPIN.quickMs);
    this.presses += (Math.min(presses, SPIN.fast.presses * 1.2) - this.presses) * SPIN.learns;
  }

  private show(restMs: number): void {
    this.ms = this.steps * STEP_MS + restMs;
    this.turns = this.at + (this.pace * restMs) / 1000;
    this.speed = this.pace;
    this.shut = smoothstep(this.closed);
    this.wild = smoothstep((this.pace - 3.5) / 3.5);
    this.caughtMs = this.outMs >= 0 && !this.wildly ? this.ms - this.outMs - this.outTakes * 1000 : FAR_OFF;
  }

  private go(): void {
    this.steps += 1;
    const ms = this.steps * STEP_MS;
    if (this.outMs < 0 && ms - this.pressedMs > clamp((SPIN.lateBy * 1000) / this.presses, SPIN.late.least, SPIN.late.most)) this.letGo(ms - STEP_MS);
    let shuts = false;
    if (this.outMs < 0) {
      this.pace += (turnsFor(this.presses) - this.pace) * (1 - Math.exp(-STEP_S / SPIN.follows));
      this.at += this.pace * STEP_S;
    } else {
      const s = (ms - this.outMs) / 1000 - this.outTakes;
      const ends = this.wildly ? SPIN.ends.wild : SPIN.ends.home;
      shuts = !this.wildly && s > -SPIN.shuts;
      if (s < 0) this.runOut(1 + s / this.outTakes, ends);
      else if (this.wildly) {
        this.at = this.outFrom + this.outFar;
        this.pace = ends;
        this.over = this.flourish = true;
      } else {
        const stays = Math.exp(-s / SETTLES);
        this.at = this.outFrom + this.outFar + ends * s * stays;
        this.pace = ends * (1 - s / SETTLES) * stays;
        this.over = s * 1000 >= SPIN.dipMs;
      }
    }
    this.closed = clamp(this.closed + (shuts ? STEP_S : -STEP_S) / SPIN.shuts, 0, 1);
  }

  /** From here to the end of a turn: which one, so that it neither stops short nor hurries. */
  private letGo(ms: number): void {
    const { runs, wildFrom } = SPIN;
    this.outMs = ms;
    this.outFrom = this.at;
    this.outPace = this.pace;
    this.wildly = this.pace > wildFrom;
    const least = Math.max(0.35, this.pace * 0.25 - 0.15);
    this.outFar = Math.ceil(this.at + least) - this.at;
    this.outTakes = clamp(this.outFar / (runs.mean * this.pace), runs.least, runs.most);
  }

  private runOut(t: number, ends: number): void {
    const [first, last] = [this.outPace * this.outTakes, ends * this.outTakes];
    const far = this.outFar;
    const bends = 3 * far - 2 * first - last;
    const back = first + last - 2 * far;
    this.at = this.outFrom + t * (first + t * (bends + t * back));
    this.pace = (first + t * (2 * bends + t * 3 * back)) / this.outTakes;
  }
}
