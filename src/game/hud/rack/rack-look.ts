import type { WeaponSlotId } from "../../Weapon";
import type { WeaponId, WeaponLoadout } from "../../weapons/catalog";
import { LOADOUT_SLOT } from "./rack-places";

/** Which gun the panel of the rack shows, and so which gun V means. */
export type RackLook = {
  /** The gun under the mouse or the arrow keys. */
  gun: WeaponId | null;
  /** What the panel shows when no gun is looked at. */
  slot: WeaponSlotId;
  /** The mouse has had its say in this cell, or a key was pressed since: it must leave the cell first. */
  mouseSpent: boolean;
};

export type RackLookEvent =
  | { type: "open"; slot: WeaponSlotId }
  | { type: "mouseEnter" }
  | { type: "mouseMove"; gun: WeaponId }
  | { type: "mouseLeaveWall" }
  /** A click on a gun, or the arrow keys. */
  | { type: "look"; gun: WeaponId }
  /** A carried gun: taken in hand, or its button in the panel. */
  | { type: "showSlot"; slot: WeaponSlotId }
  /** A key that leaves the gun looked at as it is: V, or U for a sight. */
  | { type: "key" };

export const RACK_LOOK_START: RackLook = { gun: null, slot: "slotA", mouseSpent: false };

/**
 * A mouse that only rests on a gun does not count, so V right after B means
 * the gun in the hand. The first real move in a cell takes the look, once:
 * after a key the hand on the mouse must not take it back by a pixel.
 */
export const stepRackLook = (look: RackLook, event: RackLookEvent): RackLook => {
  switch (event.type) {
    case "open":
      return { gun: null, slot: event.slot, mouseSpent: false };
    case "mouseEnter":
      return look.mouseSpent ? { ...look, mouseSpent: false } : look;
    case "mouseMove":
      return look.mouseSpent ? look : { ...look, gun: event.gun, mouseSpent: true };
    case "mouseLeaveWall":
      return look.gun ? { ...look, gun: null } : look;
    case "look":
      return { ...look, gun: event.gun, mouseSpent: true };
    case "showSlot":
      return { gun: null, slot: event.slot, mouseSpent: true };
    case "key":
      return look.mouseSpent ? look : { ...look, mouseSpent: true };
  }
};

export const getShownGun = ({ gun, slot }: RackLook, loadout: WeaponLoadout): WeaponId =>
  gun ?? loadout[LOADOUT_SLOT[slot]];
