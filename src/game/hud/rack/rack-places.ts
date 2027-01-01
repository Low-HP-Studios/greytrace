import { isArrow } from "../../input/focus/find-neighbour";
import { type ActionKeys, isMouseKey } from "../../settings/bindings";
import type { WeaponSlotId } from "../../Weapon";
import type { WeaponId, WeaponLoadout } from "../../weapons/catalog";

/** The only list of the places in the gun menu. Hands learn them: a gun keeps its place for good. */
export type RackBay = {
  id: "primary" | "sidearm";
  /** One over each column, or one over the whole bay. */
  heads: readonly string[];
  columns: number;
  /** Row by row. */
  guns: readonly WeaponId[];
};

export const RACK_BAYS: readonly RackBay[] = [
  {
    id: "primary",
    heads: ["SMGs, shotgun", "Rifles", "Snipers, heavy"],
    columns: 3,
    guns: [
      "viper", "arc", "pike",
      "hush", "forge", "kestrel",
      "breach", "tally", "grinder",
    ],
  },
  {
    id: "sidearm",
    heads: ["Sidearms"],
    columns: 2,
    guns: ["wren", "hornet", "anvil", "lancer"],
  },
];

/** As the gun menu shows them: the sidearms on the left, then the long guns, one kind in a column. */
export const RACK_COLUMNS: readonly { id: RackBay["id"]; head: string; guns: readonly WeaponId[] }[] =
  [...RACK_BAYS].reverse().flatMap(({ id, heads, guns }) =>
    heads.map((head, column) => ({ id, head, guns: guns.filter((_, i) => i % heads.length === column) })));

export const RACK_KEY = "KeyB";
/** The next sight on the gun looked at. In play the player has his camera on it. */
export const SIGHT_KEY = "KeyV";

type LoadoutSlot = RackBay["id"];

export const LOADOUT_SLOTS: readonly LoadoutSlot[] = ["primary", "sidearm"];
export const WEAPON_SLOT: Record<LoadoutSlot, WeaponSlotId> = { primary: "slotA", sidearm: "slotB" };
export const LOADOUT_SLOT: Record<WeaponSlotId, LoadoutSlot> = { slotA: "primary", slotB: "sidearm" };

/** The gun in the hands; null with empty hands. */
export const getGunInHand = (loadout: WeaponLoadout, slot: WeaponSlotId | null) =>
  slot && loadout[LOADOUT_SLOT[slot]];

/**
 * The player's own keys for the two carried guns. One the gun menu uses itself (B, V, an arrow) cannot do
 * both, and the mouse has its own work there: with no key left 1 or 2 takes over, whichever the other gun leaves free.
 */
export function getSlotKeys({ equipRifle, equipSniper }: Pick<ActionKeys, "equipRifle" | "equipSniper">): Record<LoadoutSlot, readonly string[]> {
  const isFree = (code: string) =>
    !isMouseKey(code) && code !== RACK_KEY && code !== SIGHT_KEY && !isArrow(code);
  const rifle = equipRifle.filter(isFree);
  const primary = rifle.length > 0 ? rifle : [equipSniper.includes("Digit1") ? "Digit2" : "Digit1"];
  const sniper = equipSniper.filter((code) => isFree(code) && !primary.includes(code));
  const sidearm = sniper.length > 0 ? sniper : [primary.includes("Digit2") ? "Digit1" : "Digit2"];
  return { primary, sidearm };
}
