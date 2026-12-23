import type { WeaponSlotId } from "../../Weapon";
import type { WeaponId, WeaponLoadout } from "../../weapons/catalog";
import { LOADOUT_SLOT } from "./rack-places";

export type Pick = {
  slot: WeaponSlotId;
  from: WeaponId;
  to: WeaponId;
  /** What the hands held before. */
  hand: WeaponSlotId | null;
};

/** The picks of this visit to the game, for undo. It outlives closing the rack. */
export class PickHistory {
  private readonly picks: Pick[] = [];

  add(pick: Pick) {
    this.picks.push(pick);
  }

  /** The last pick, if its gun is still the one carried (the menu may have changed it). */
  last(loadout: WeaponLoadout): Pick | null {
    const pick = this.picks[this.picks.length - 1] as Pick | undefined;
    return pick && loadout[LOADOUT_SLOT[pick.slot]] === pick.to ? pick : null;
  }

  drop() {
    this.picks.pop();
  }
}
