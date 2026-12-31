import type { RandomSource } from "../../sim/contracts";

/**
 * The look at a karambit is made for a key that is pressed again and again: every press flows into the next trick at the next
 * beat of the one under way, in its middle or at its end. Here is which trick comes and when; `knife-state.ts` keeps the
 * time, `scene/runtime/trick-show.ts` has what is seen of them. No game and no picture here.
 */
export type TrickId = "wheel" | "snap" | "toss" | "back" | "roll" | "sail";

export type Trick = {
  /** From the press until the knife is on its way home (ms), and where another trick may begin; the last beat is the end. */
  ms: number;
  beats: readonly number[];
};

export const TRICKS: Record<TrickId, Trick> = {
  /** Two turns round the finger. */
  wheel: { ms: 430, beats: [215, 430] },
  /** Over the finger, it stands, and snaps back. */
  snap: { ms: 460, beats: [230, 460] },
  /** Off the finger, two turns in the air, caught on the ring. */
  toss: { ms: 540, beats: [270, 540] },
  /** The hand turned over, two turns the other way round. */
  back: { ms: 430, beats: [215, 430] },
  /** Once round on the backs of the fingers, flipped off and caught. */
  roll: { ms: 580, beats: [290, 580] },
  /** The rare one: thrown high it sails on its boards, and is caught into a long turn that runs out. */
  sail: { ms: 1640, beats: [900, 1270, 1640] },
};
/** The first time in this order, after that mixed. */
export const TRICK_ORDER = ["wheel", "snap", "toss", "back", "roll"] as const satisfies readonly TrickId[];

/** Drawn: until the grip is on its way into the palm; drawn again within `againMs` it is the short one. Put away. The last bit is the way home. */
export const TRICK_TIMES = { comingMs: 260, shortMs: 110, againMs: 8000, goingMs: 170, homeMs: 160 } as const;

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

  /** 0-1: how far the row has grown. */
  get grown(): number {
    return Math.min(1, Math.max(0, this.presses - 1) / (ROW.grows - 1));
  }

  /** `rare`: null leaves it to chance. */
  next(random: RandomSource, rare: boolean | null = null): TrickId {
    const { last, before } = this;
    let trick: TrickId;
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

  /** Another run. */
  reset(): void {
    this.presses = this.taken = this.sinceRare = 0;
    this.last = this.before = null;
  }
}
