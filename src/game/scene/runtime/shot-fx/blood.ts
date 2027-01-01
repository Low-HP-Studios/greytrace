import type { HitboxZone } from "../../../hitboxes";

/**
 * How much coolant a hit throws: one amount, worked out from the damage it did, for every
 * gun, fist and knife alike. 1 is a rifle's bullet in the body. What is thrown goes by it
 * (impact-particles.ts): the count of everything as the amount itself, sizes and speeds
 * as `bloodSize` of it.
 *
 * The pellets of one shot throw together what one bullet with their whole damage would.
 */
export const BLOOD = {
  /** Of all of it. The slider "Blood" of the tuning menu; 0 is none. */
  amount: 1,
  /** The damage of a hit in the body that counts as 1, ... */
  usual: 24,
  /** ... and how the amount grows with it: 0.4 is twice as much for six times the damage. */
  grows: 0.4,
  /** Sizes and speeds go by this power of the amount: eight times as much of it is twice as large. */
  size: 0.35,
  /** On top of the damage, which for a head is higher already. */
  head: 1.35,
  body: 1,
  leg: 0.6,
  /** What the hit that kills adds, whatever it was. */
  kill: 0.7,
  /** Never more than this. */
  most: 2.6,
  /** A hand opens no hole. */
  hand: 0.6,
  /** The mist behind a body counts as still there for so long, and a spray at him never has more of it than so many of its hits. The one that kills is free of that. */
  mistMs: 340,
  mistHits: 2,
};

export const bloodSize = (amount: number) => amount ** BLOOD.size;
const byDamage = (damage: number) => (damage / BLOOD.usual) ** BLOOD.grows;

/** What a body lost last. One for each, made at its first hit. */
export class Bleeder {
  /** What the last hit throws, ... */
  amount = 0;
  /** ... and what of it is new mist. */
  mist = 0;
  /** What its shot has thrown by now, with all pellets that struck. */
  shot = 0;
  private shotMs = Number.NEGATIVE_INFINITY;
  /** Of this shot so far: its damage, and what it threw. */
  private damage = 0;
  private thrown = 0;
  private hangs = 0;
  private hangsMs = Number.NEGATIVE_INFINITY;

  /** `shotMs`: when the trigger was pulled, the same for all pellets of a shot. */
  hit(damage: number, zone: HitboxZone, killed: boolean, byHand: boolean, shotMs: number, nowMs: number): void {
    if (shotMs !== this.shotMs) this.damage = this.thrown = 0;
    this.shotMs = shotMs;
    const before = byDamage(this.damage);
    this.damage += damage;
    const more = (byDamage(this.damage) - before) * BLOOD[zone] + (killed ? BLOOD.kill : 0);
    const thrown = Math.min(BLOOD.most - this.thrown, more);
    this.thrown += thrown;
    const scale = (byHand ? BLOOD.hand : 1) * BLOOD.amount;
    this.amount = thrown * scale;
    this.shot = this.thrown * scale;

    const left = this.hangs * Math.max(0, 1 - (nowMs - this.hangsMs) / BLOOD.mistMs);
    // A pellet adds to the mist of the ones before it: together they are one hit.
    this.mist = before > 0 || killed ? this.amount : Math.max(0, Math.min(this.amount, this.amount * BLOOD.mistHits - left));
    this.hangs = left + this.mist;
    this.hangsMs = nowMs;
  }
}
