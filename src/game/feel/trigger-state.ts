import { type FeltGun, type GunTrigger, gunTrigger, LOOSE, type TriggerFeel } from "./feel-data";

/** Light: only the kick. Full: also the pressure point where the shot breaks. */
export type PushBack = "off" | "light" | "full";

/**
 * What the fire trigger of a PS5 controller does: the gun's pressure point while
 * it is ready, a kick when it fires, loose while it cannot fire. It hands out the
 * same object as long as nothing changes, so a caller knows when to send.
 */
export class TriggerState {
  pushBack: PushBack = "full";
  private gun: GunTrigger | null = null;
  private rules: FeltGun | null = null;
  private kickUntilMs = -Infinity;

  /** The gun in the hands, or null. The same one again changes nothing, unless `refresh` was called. */
  hold(rules: FeltGun | null): void {
    if (rules === this.rules) return;
    this.rules = rules;
    this.gun = rules && gunTrigger(rules);
    this.kickUntilMs = -Infinity;
  }

  /** A number of the gun or of the feel was changed while it is in the hands. */
  refresh(): void {
    this.gun = this.rules && gunTrigger(this.rules);
  }

  shot(nowMs: number): void {
    if (!this.gun || !this.rules) return;
    // A burst is one row of beats, counted from its first shot.
    if (this.rules.burst && nowMs < this.kickUntilMs) return;
    this.kickUntilMs = nowMs + this.gun.kickMs;
  }

  /** The trigger is up: a gun that is held down stops at once, a burst or a single kick runs out. */
  letGo(): void {
    if (this.rules?.fireMode === "auto") this.kickUntilMs = -Infinity;
  }

  /** `ready`: the gun could fire now. */
  look(nowMs: number, ready: boolean): TriggerFeel {
    if (!this.gun || this.pushBack === "off") return LOOSE;
    if (nowMs < this.kickUntilMs) return this.gun.kick;
    return ready && this.pushBack === "full" ? this.gun.wall : LOOSE;
  }

  /** Cuts a kick; the wall comes back with the next look, with the numbers as they are by then. */
  stop(): void {
    this.kickUntilMs = -Infinity;
    this.refresh();
  }
}
