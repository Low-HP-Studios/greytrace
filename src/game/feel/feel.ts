import type { ReloadCue } from "../weapons/reloads/plan";
import type { WeaponFireState } from "../Weapon";
import type { WeaponId } from "../weapons/catalog";

/**
 * What the hands feel: vibration and the push back of the triggers. The game
 * calls these at the places where it makes the sounds; so far nothing answers.
 */

/** A movement that is felt. `strength` 0 to 1 where it has one. */
export type FeltMove = "landed" | "padLaunched" | "slideStarted";

/** The gun in the hands, for the triggers. One object, used again; read it, never keep it. */
export type Felt = {
  /** The one that is drawn, also on its way up or down; null with empty hands. */
  gun: WeaponId | null;
  /** Why a pull would not fire; "none": it would. */
  blockedBy: WeaponFireState["reason"];
  /** The trigger is held. */
  firing: boolean;
  /** 0 to 1. */
  raise: number;
};

export type Feel = {
  shot(gun: WeaponId, lastRound: boolean): void;
  dryFire(gun: WeaponId): void;
  cue(gun: WeaponId, cue: ReloadCue): void;
  moved(move: FeltMove): void;
  /** One of his bullets struck somebody, or killed him. */
  hit(head: boolean): void;
  kill(head: boolean): void;
  /** 3, 2, 1, then Go. */
  count(beat: number): void;
  go(): void;
  /** Once per live frame. */
  step(nowMs: number, felt: Readonly<Felt>): void;
  /** Nothing shakes and no trigger pushes back any more: a pause, the menu, a lost controller, a closed page. */
  stop(): void;
};

const nothing = () => undefined;

export const feel: Feel = {
  shot: nothing, dryFire: nothing, cue: nothing, moved: nothing, hit: nothing, kill: nothing, count: nothing, go: nothing,
  step: nothing, stop: nothing,
};
