import type { RandomSource } from "../../sim/contracts";
import { gameRandom } from "../game-random";
import type { MeleeView } from "./melee";

/**
 * What the knife in the empty hand does: which of its motions is on, since when, and what cuts what. It knows no
 * game and no picture: `scene/runtime/knife-hand.ts` draws it, `melee.ts` has the rules of a strike. All times are
 * those of the game clock, so it stands in a pause and goes on after it. Nothing new per frame.
 *
 *  - a strike cuts everything at once, the draw too;
 *  - a gun that comes sends it away at once and waits for nothing;
 *  - the look at it starts only from a knife that is held, and ends as a gun's does.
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
  /** Of a look: the second one, which he sees seldom. */
  readonly rare: boolean;
  /** Another number from 0 to 1 for each time. */
  readonly chance: number;
};

/** How long the motions take, by whoever makes them (`KNIFE_TIMES` in knife-show.ts). */
export type KnifeTimes = Readonly<{ comingMs: number; goingMs: number; lookMs: number; rareLookMs: number }>;

export type KnifeSituation = {
  /** "none": he has not chosen it. "loading": it cannot be drawn yet, and whatever it did waits. */
  model: "none" | "loading" | "there";
  /** No gun is in the hands, on its way there or still going away. */
  empty: boolean;
  /** Something that goes before a look at it: a sprint, a jump, a slide, a climb, a menu. */
  busy: boolean;
  strike: Readonly<Pick<MeleeView, "active" | "item" | "serial">>;
};

/** One look in so many is the other one. */
export const RARE_LOOK = 12;
/** Which one the next look is, whatever chance says: for trying it on the dev server (`__knifeLook` in knife-show.ts). */
export const nextLook: { rare: boolean | null } = { rare: null };

export class KnifeState {
  private readonly now: { -readonly [K in keyof KnifeView]: KnifeView[K] } = {
    doing: "away", from: "away", fromMs: 0, cut: false, serial: 0, ms: 0, wholeMs: 0, rare: false, chance: 0,
  };
  readonly view: KnifeView = this.now;
  /** The last `step` began something. */
  began = false;
  private sinceMs = 0;
  private asked = false;
  private strike = -1;

  constructor(private readonly times: KnifeTimes, private readonly random: RandomSource = gameRandom) {}

  /** The key. It waits for a knife that is still coming, and for nothing else. */
  ask(): void {
    this.asked = true;
  }

  /** Back to the menu. */
  reset(): void {
    Object.assign(this.now, { doing: "away", from: "away", fromMs: 0, ms: 0, wholeMs: 0, rare: false });
    this.asked = this.began = false;
    this.strike = -1;
  }

  /** Once per live frame, after the strike of this frame is known. */
  step({ model, empty, busy, strike }: Readonly<KnifeSituation>, nowMs: number): void {
    const { now, times } = this;
    this.began = false;
    now.ms = nowMs - this.sinceMs;
    if (model === "loading") return;
    const { asked } = this;
    this.asked = asked && now.doing === "coming";
    if (model === "none") {
      if (now.doing !== "away") this.begin("away", 0, nowMs);
      return;
    }
    const over = now.wholeMs > 0 && now.ms >= now.wholeMs;
    if (!empty) {
      if (now.doing === "going") {
        if (over) this.begin("away", 0, nowMs);
      } else if (now.doing !== "away") this.begin("going", times.goingMs, nowMs);
      return;
    }
    const strikes = strike.active && strike.item !== "fists";
    if (strikes && (now.doing !== "striking" || strike.serial !== this.strike)) {
      this.strike = strike.serial;
      this.begin("striking", 0, nowMs);
      return;
    }
    if (now.doing === "away" || now.doing === "going") this.begin("coming", times.comingMs, nowMs);
    else if (now.doing === "striking" ? !strikes : now.doing === "looking" ? over || busy : now.doing === "coming" && over) this.begin("held", 0, nowMs);
    if (now.doing !== "held" || !asked || busy) return;
    now.rare = nextLook.rare ?? (this.random() * RARE_LOOK < 1);
    nextLook.rare = null;
    this.begin("looking", now.rare ? times.rareLookMs : times.lookMs, nowMs);
  }

  private begin(doing: KnifeDoing, wholeMs: number, nowMs: number): void {
    const { now } = this;
    // Two changes in one frame are one.
    if (!this.began) {
      now.from = now.doing;
      now.fromMs = now.ms;
      now.cut = now.wholeMs > now.ms;
    }
    now.doing = doing;
    now.wholeMs = wholeMs;
    now.serial += 1;
    now.ms = 0;
    now.chance = this.random();
    this.sinceMs = nowMs;
    this.began = true;
    this.asked = this.asked && doing === "coming";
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
