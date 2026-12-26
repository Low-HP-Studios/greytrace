import type { WeaponId } from "./catalog";
import type { PlanInput } from "./reload-choreography";
import type { GunLook } from "./collections";
import { GUN_RELOADS } from "./reloads";

/** What the player is doing in this frame. */
export type InspectSituation = {
  /** The gun that is up in his hands, or null (empty hands, a switch, the menu). */
  weaponId: WeaponId | null;
  /** It could fire: no reload, no bolt cycle, nothing left to do before the next shot. */
  ready: boolean;
  /** Something that goes before a look at the gun: trigger, aim, sprint, jump, slide, climb, a menu. */
  busy: boolean;
  /** The collection of the gun in his hands; it may have a look at the gun of its own. */
  look?: GunLook | null;
};

/**
 * The player's look at his gun: starts on the key when nothing else is going
 * on, and ends the moment something is. It changes how the gun is held and
 * nothing else: the choreographer plays it like a reload and lets go of it in
 * 0.13 s, while the shot, the aim or the reload that ended it goes on as if it
 * had not been there.
 */
export class GunInspect {
  private asked = false;
  private startedAtMs = 0;
  /** Reused; its serials count down from -1, those of the reloads up. */
  private readonly input: PlanInput = {
    kind: "inspect", weaponId: null, roundsToLoad: 0, open: false, wholeMs: 0, serial: 0, progress: 0, skip: null,
  };

  /** The key. While one is on it does nothing. */
  ask() {
    this.asked = true;
  }

  stop() {
    this.asked = false;
    this.input.weaponId = null;
  }

  /** Once a frame. What is to be shown, or null. */
  step({ weaponId, ready, busy, look }: InspectSituation, nowMs: number): PlanInput | null {
    const { input, asked } = this;
    this.asked = false;
    if (!weaponId || !ready || busy) {
      input.weaponId = null;
      return null;
    }
    // Another gun was put in the hands.
    if (input.weaponId !== weaponId) input.weaponId = null;
    if (!input.weaponId) {
      if (!asked) return null;
      input.weaponId = weaponId;
      input.serial -= 1;
      input.wholeMs = look?.inspect?.ms ?? GUN_RELOADS[weaponId].inspectMs;
      this.startedAtMs = nowMs;
    }
    input.progress = (nowMs - this.startedAtMs) / input.wholeMs;
    if (input.progress < 1) return input;
    input.weaponId = null;
    return null;
  }
}
