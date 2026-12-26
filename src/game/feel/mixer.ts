import { FEEL } from "./feel-data";

/** How strong the motors run now, 0 to 1. `trigger` is the small motor inside the right trigger of an Xbox controller. */
export type Level = { readonly strong: number; readonly weak: number; readonly trigger: number };

/** More at once than anybody can tell apart. */
const PLACES = 8;
/** The steady run of a quick gun has a place of its own, so shots never fill the others. */
const RUN = PLACES;

/**
 * Turns what happens into one level: the strongest that runs now, for each motor
 * by itself, and nothing adds up. There is no queue, so nothing can come late.
 * A pulse that began and ended between two looks still counts until its level
 * has been sent once: a long frame swallows no shot.
 *
 * No objects per pulse or per look.
 */
export class Mixer implements Level {
  /** The player's strength slider, 0 to 1. */
  strength = 1;
  strong = 0;
  weak = 0;
  trigger = 0;

  private readonly from = new Float64Array(PLACES + 1);
  private readonly to = new Float64Array(PLACES + 1).fill(-Infinity);
  private readonly strongs = new Float64Array(PLACES + 1);
  private readonly weaks = new Float64Array(PLACES + 1);
  private readonly triggers = new Float64Array(PLACES + 1);
  /** Not sent yet. */
  private readonly owed = new Uint8Array(PLACES + 1);
  private lookedAtMs = -Infinity;

  /** `fromMs` may lie ahead, as for the second kill of a shot. */
  add(fromMs: number, ms: number, strong: number, weak: number, trigger = 0): void {
    // A free place, or the one that is over first.
    let place = 0;
    for (let i = 0; i < PLACES; i += 1) {
      if (!this.owed[i] && this.to[i] <= this.lookedAtMs) {
        place = i;
        break;
      }
      if (this.to[i] < this.to[place]) place = i;
    }
    this.write(place, fromMs, fromMs + ms, strong, weak, trigger);
  }

  /** Starts the steady run or carries it on. True: it is a new one. */
  carryRun(nowMs: number, toMs: number, strong: number, weak: number, trigger = 0): boolean {
    const isNew = this.to[RUN] <= nowMs;
    this.write(RUN, isNew ? nowMs : this.from[RUN], toMs, strong, weak, trigger);
    return isNew;
  }

  /** The run stops then, if not before. */
  endRun(atMs: number): void {
    this.to[RUN] = Math.min(this.to[RUN], atMs);
  }

  /** What has not begun yet does not come any more. */
  dropAhead(nowMs: number): void {
    for (let i = 0; i < PLACES; i += 1) {
      if (this.from[i] <= nowMs) continue;
      this.to[i] = -Infinity;
      this.owed[i] = 0;
    }
  }

  /** Works out the level now. */
  look(nowMs: number): void {
    this.lookedAtMs = nowMs;
    let strong = 0;
    let weak = 0;
    let trigger = 0;
    for (let i = 0; i <= PLACES; i += 1) {
      if (nowMs < this.from[i] || (nowMs >= this.to[i] && !this.owed[i])) continue;
      strong = Math.max(strong, this.strongs[i]);
      weak = Math.max(weak, this.weaks[i]);
      trigger = Math.max(trigger, this.triggers[i]);
    }
    this.strong = this.scaled(strong);
    this.weak = this.scaled(weak);
    this.trigger = this.scaled(trigger);
  }

  /** The level of the last look has gone out. */
  sent(nowMs: number): void {
    for (let i = 0; i <= PLACES; i += 1) if (nowMs >= this.from[i]) this.owed[i] = 0;
  }

  clear(): void {
    this.to.fill(-Infinity);
    this.owed.fill(0);
    this.lookedAtMs = -Infinity;
    this.strong = this.weak = this.trigger = 0;
  }

  private write(place: number, from: number, to: number, strong: number, weak: number, trigger: number): void {
    this.from[place] = from;
    this.to[place] = to;
    this.strongs[place] = strong;
    this.weaks[place] = weak;
    this.triggers[place] = trigger;
    this.owed[place] = 1;
  }

  private scaled(value: number): number {
    const level = Math.min(1, value * this.strength);
    return level < FEEL.leastStrength ? 0 : level;
  }
}
