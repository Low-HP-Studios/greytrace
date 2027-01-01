import { type ActionKeys, isMouseKey } from "../../settings/bindings";
import type { WeaponSlotId } from "../../Weapon";
import type { WeaponId, WeaponLoadout } from "../../weapons/catalog";

/**
 * The only list of the places in the gun menu. The long guns lie as their keys
 * lie on the keyboard, so hands learn both at once: a gun that changes its
 * job may move here once, before release, and never again.
 */
export type RackPlace = { code: string; gun: WeaponId };

export type RackBay = {
  id: "primary" | "sidearm";
  /** One over each column, or one over the whole bay. */
  heads: readonly string[];
  columns: number;
  /** Row by row. */
  places: readonly RackPlace[];
};

export const RACK_BAYS: readonly RackBay[] = [
  {
    id: "primary",
    heads: ["SMGs, shotgun", "Rifles", "Snipers, heavy"],
    columns: 3,
    places: [
      { code: "KeyQ", gun: "viper" },
      { code: "KeyW", gun: "arc" },
      { code: "KeyE", gun: "pike" },
      { code: "KeyA", gun: "hush" },
      { code: "KeyS", gun: "forge" },
      { code: "KeyD", gun: "kestrel" },
      { code: "KeyZ", gun: "breach" },
      { code: "KeyX", gun: "tally" },
      { code: "KeyC", gun: "grinder" },
    ],
  },
  {
    id: "sidearm",
    heads: ["Sidearms"],
    columns: 2,
    places: [
      { code: "KeyR", gun: "wren" },
      { code: "KeyT", gun: "hornet" },
      { code: "KeyF", gun: "anvil" },
      { code: "KeyG", gun: "lancer" },
    ],
  },
];

/** As the gun menu shows them: the sidearms on the left, then the long guns, one kind in a column. */
export const RACK_COLUMNS: readonly { id: RackBay["id"]; head: string; places: readonly RackPlace[] }[] =
  [...RACK_BAYS].reverse().flatMap(({ id, heads, places }) =>
    heads.map((head, column) => ({ id, head, places: places.filter((_, i) => i % heads.length === column) })));

export const RACK_KEY = "KeyB";
/** The next sight on the gun looked at. In play the player has his camera on it. */
export const SIGHT_KEY = "KeyV";

export const GUN_BY_KEY: ReadonlyMap<string, WeaponId> = new Map(
  RACK_BAYS.flatMap((bay) => bay.places.map(({ code, gun }) => [code, gun] as const)),
);

type LoadoutSlot = RackBay["id"];

export const LOADOUT_SLOTS: readonly LoadoutSlot[] = ["primary", "sidearm"];
export const WEAPON_SLOT: Record<LoadoutSlot, WeaponSlotId> = { primary: "slotA", sidearm: "slotB" };
export const LOADOUT_SLOT: Record<WeaponSlotId, LoadoutSlot> = { slotA: "primary", slotB: "sidearm" };

/** The gun in the hands; null with empty hands. */
export const getGunInHand = (loadout: WeaponLoadout, slot: WeaponSlotId | null) =>
  slot && loadout[LOADOUT_SLOT[slot]];

/**
 * The player's own keys for the two carried guns, the first one is shown. One the
 * rack uses itself (a gun's letter, B or V) cannot do both, and the mouse has its
 * own work there: with no key left 1 or 2 takes over, whichever the other gun leaves free.
 */
export function getSlotKeys({ equipRifle, equipSniper }: Pick<ActionKeys, "equipRifle" | "equipSniper">): Record<LoadoutSlot, readonly string[]> {
  const isFree = (code: string) =>
    !isMouseKey(code) && code !== RACK_KEY && code !== SIGHT_KEY && !GUN_BY_KEY.has(code);
  const rifle = equipRifle.filter(isFree);
  const primary = rifle.length > 0 ? rifle : [equipSniper.includes("Digit1") ? "Digit2" : "Digit1"];
  const sniper = equipSniper.filter((code) => isFree(code) && !primary.includes(code));
  const sidearm = sniper.length > 0 ? sniper : [primary.includes("Digit2") ? "Digit1" : "Digit2"];
  return { primary, sidearm };
}
