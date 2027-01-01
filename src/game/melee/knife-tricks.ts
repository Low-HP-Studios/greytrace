import type { RandomSource } from "../../sim/contracts";

/**
 * The first press of the inspect key is a long look at the knife. Every other one flows into the next short trick at the next
 * beat of what is under way, in its middle or at its end, for as long as he presses; pressed quickly it goes round the finger
 * instead (`spin`, knife-spin.ts). And while he only stands there the hand plays with it by itself. Here is which of them comes
 * and when; `knife-state.ts` keeps the time, `scene/runtime/trick-moves.ts` has what is seen of them. No game and no picture
 * here.
 */
export type ShortTrickId = "wheel" | "snap" | "toss" | "back" | "roll" | "sail";
export type LongLookId = "turnOver" | "chain" | "bothHands";
export type PlayId = "dip" | "lift" | "swing";
/** One with a length of its own, and the spin, which goes on for as long as he presses quickly. */
export type TimedTrickId = ShortTrickId | LongLookId | PlayId;
export type TrickId = TimedTrickId | "spin";

export type Trick = {
  /** From the press until the knife is on its way home (ms), and where another trick may begin; the last beat is the end. */
  ms: number;
  beats: readonly number[];
  /**
   * From `from` to `to` the other hand has it, and no other trick can begin: first the right one has to have it back. Pressed
   * from `leaves` on, it goes on at `back`, and a little faster, where that begins (ms).
   */
  away?: { from: number; leaves: number; back: number; to: number; pace: number };
};

/** One that may be left all the time: a press never waits for more than this (ms). */
const everywhere = (ms: number): Trick => ({ ms, beats: Array.from({ length: Math.ceil(ms / 120) }, (_, i) => Math.min(ms, (i + 1) * 120)) });

export const TRICKS: Record<TimedTrickId, Trick> = {
  /** Lifted before his eyes, the claw up; then the hand turns over, the palm to him and the knife level. */
  turnOver: everywhere(5000),
  /** Ten turns, the hand on another side after every two or three. */
  chain: everywhere(6900),
  /** Hung from the finger, swung up, looked at, taken by the left hand and thrown back. */
  bothHands: { ...everywhere(11600), away: { from: 5740, leaves: 6100, back: 7960, to: 8640, pace: 1.35 } },
  /** By itself: under the edge and up again on the finger; slowly to his eye and back; once over the open hand. */
  dip: everywhere(1250),
  lift: everywhere(1500),
  swing: everywhere(950),
  /** Two turns round the finger. */
  wheel: { ms: 430, beats: [215, 430] },
  /** Over the finger, it stands, and snaps back. */
  snap: { ms: 460, beats: [230, 460] },
  /** Off the finger, two turns in the air, caught on the ring. */
  toss: { ms: 540, beats: [270, 540] },
  /** The hand turned over, two turns the other way round. */
  back: { ms: 430, beats: [215, 430] },
  /** Once round on the backs of the fingers, flipped off and caught. */
  roll: { ms: 580, beats: [400, 580] },
  /** The rare one: thrown high it sails on its boards, and is caught into a long turn that runs out. */
  sail: { ms: 1640, beats: [900, 1270, 1640] },
};
/** The first time in this order, after that mixed. */
export const TRICK_ORDER = ["wheel", "snap", "toss", "back", "roll"] as const satisfies readonly TrickId[];
/** By turns. */
export const LOOK_ORDER = ["turnOver", "chain", "bothHands"] as const satisfies readonly TrickId[];
export const PLAYS = ["dip", "lift", "swing"] as const satisfies readonly TrickId[];
/** Out of a really fast spin, by turns. */
export const FLOURISHES = ["toss", "roll"] as const satisfies readonly TrickId[];
const isOneOf = (list: readonly TrickId[]) => (trick: TrickId) => list.includes(trick);
export const isLongLook = isOneOf(LOOK_ORDER);
export const isPlay = isOneOf(PLAYS);
/** So long he stands there before the hand plays by itself: at least, and as much more by chance; the first time sooner (ms). */
export const PLAY_WAITS = { first: 4500, least: 6000, more: 7000 };

/**
 * Drawn: until the grip is on its way into the palm; a strike cuts it at once, and a trick from `readyMs` on. Drawn again within
 * `againMs` it is the short one. Put away. The last bit is the way home.
 */
export const TRICK_TIMES = { comingMs: 860, readyMs: 260, shortMs: 110, againMs: 8000, goingMs: 170, homeMs: 160 } as const;

/** One in so many is the rare one, and after so many without it the next one is. */
export const RARE_TRICK = { oneIn: 12, latest: 20 };
/** Each press in a row makes it a little faster, up to the fifth. */
export const ROW = { grows: 5, faster: 0.15, endsMs: 900 };
/** Pressed while he strikes or his hands are busy it still counts for this long (ms). */
export const PRESS_WAITS_MS = 600;

/** The first beat that is not over at `ms` of its own time. */
export function nextBeat({ beats }: Trick, ms: number): number {
  for (const beat of beats) if (ms < beat) return beat;
  return beats[beats.length - 1];
}

/** Which trick is next, and how many presses came one after the other. */
export class TrickRow {
  /** Of the presses that hang together. */
  presses = 0;
  private taken = 0;
  private sinceRare = 0;
  private last: TrickId | null = null;
  private before: TrickId | null = null;
  private looks = 0;
  private played: PlayId | null = null;
  private flourishes = 0;

  /** 0-1: how far the row has grown. */
  get grown(): number {
    return Math.min(1, Math.max(0, this.presses - 1) / (ROW.grows - 1));
  }

  /** `rare`: null leaves it to chance. */
  next(random: RandomSource, rare: boolean | null = null): TimedTrickId {
    const { last, before } = this;
    let trick: TimedTrickId;
    if (rare ?? (this.taken >= TRICK_ORDER.length && last !== "sail" && (this.sinceRare >= RARE_TRICK.latest - 1 || random() * RARE_TRICK.oneIn < 1))) trick = "sail";
    else if (this.taken < TRICK_ORDER.length) trick = TRICK_ORDER[this.taken];
    else {
      // None of the last two: no trick comes twice, and no two take turns.
      let left = 0;
      for (const one of TRICK_ORDER) if (one !== last && one !== before) left += 1;
      let pick = Math.min(left - 1, Math.floor(random() * left));
      trick = TRICK_ORDER[0];
      for (const one of TRICK_ORDER) {
        if (one === last || one === before) continue;
        if (pick === 0) trick = one;
        pick -= 1;
      }
    }
    if (trick === "sail") this.sinceRare = 0;
    else {
      this.taken += 1;
      this.sinceRare += 1;
    }
    this.before = last;
    this.last = trick;
    return trick;
  }

  /** The next long look. */
  look(): TimedTrickId {
    this.looks += 1;
    return LOOK_ORDER[(this.looks - 1) % LOOK_ORDER.length];
  }

  /** It had only begun: it is still the next one. */
  keepLook(): void {
    this.looks -= 1;
  }

  flourish(): TimedTrickId {
    this.flourishes += 1;
    this.before = this.last;
    this.last = FLOURISHES[(this.flourishes - 1) % FLOURISHES.length];
    return this.last as TimedTrickId;
  }

  /** What the hand does by itself: never the same twice in a row. */
  play(random: RandomSource): TimedTrickId {
    const at = this.played === null ? 0 : PLAYS.indexOf(this.played) + 1 + Math.floor(random() * (PLAYS.length - 1) * 0.9999);
    this.played = PLAYS[at % PLAYS.length];
    return this.played;
  }

  /** Another run. */
  reset(): void {
    this.presses = this.taken = this.sinceRare = this.looks = this.flourishes = 0;
    this.last = this.before = this.played = null;
  }
}
