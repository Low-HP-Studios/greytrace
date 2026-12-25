import type { WeaponSlotId } from "../../Weapon";
import type { WeaponId, WeaponLoadout } from "../../weapons/catalog";
import { getLoadoutSight, type SightId } from "../../weapons/sight-choice";
import { LOADOUT_SLOT } from "./rack-places";

/** Another gun in a slot. */
export type GunPick = {
  slot: WeaponSlotId;
  from: WeaponId;
  to: WeaponId;
  /** What the hands held before. */
  hand: WeaponSlotId | null;
};

/** Another sight on a gun, carried or not. */
export type SightPick = { gun: WeaponId; from: SightId; to: SightId };

export type Pick = GunPick | SightPick;

export const isSightPick = (pick: Pick): pick is SightPick => "gun" in pick;

/** The picks of this visit to the game, for undo. It outlives closing the rack. */
export class PickHistory {
  private readonly picks: Pick[] = [];

  add(pick: Pick) {
    this.picks.push(pick);
  }

  /** The last pick, if what it chose is still so (the menu may have changed it). */
  last(loadout: WeaponLoadout): Pick | null {
    const pick = this.picks[this.picks.length - 1] as Pick | undefined;
    if (!pick) return null;
    const now = isSightPick(pick) ? getLoadoutSight(loadout, pick.gun) : loadout[LOADOUT_SLOT[pick.slot]];
    return now === pick.to ? pick : null;
  }

  drop() {
    this.picks.pop();
  }
}
