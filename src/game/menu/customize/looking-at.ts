import type { HairId } from "../../suits/hair-catalog";
import type { SuitChoice } from "../../suits/catalog";
import { getLoadoutFinish, type WeaponId, type WeaponLoadout, withLoadoutFinish } from "../../weapons/catalog";
import type { FinishId } from "../../weapons/finishes/catalog";
import { getLoadoutSight, type SightId, withLoadoutSight } from "../../weapons/sight-choice";
import { withLoadoutMelee } from "../melee-choice";

/*
 * Looking at something is not wearing it. What he wears comes from the saved settings; what he looks at is only what
 * is different, and it is held by the page (use-looking-at.ts). The rules here run without one.
 */

/** What can be changed on a gun. */
export type GunWear = { finish: FinishId; sight: SightId };
/** `melee` is the id of a knife, or "fists". */
export type HandWear = { melee: string };
/** The body and everything on it. */
export type BodyWear = SuitChoice & { characterId: string };

/** What Equip hands to the settings, all of it written at once (`handleWear` in use-persisted-settings.ts). */
export type Wear = {
  loadout?: WeaponLoadout;
  characterId?: string;
  /** Only what he changed: hair he never touched may still come with the body. */
  suit?: Partial<SuitChoice>;
};

/** One thing he looks at: `of` says of what (a gun, his hands, his body). */
export type Held<T> = { of: string; look: Partial<T> };

/** Only what differs from what he wears: to look at what he wears is to look at nothing. */
export function onlyOther<T extends object>(worn: T, look: Partial<T>): Partial<T> {
  return Object.fromEntries(Object.entries(look).filter(([key, value]) => value !== worn[key as keyof T])) as Partial<T>;
}

/** What is held, as long as it is of this thing; of another one it is gone. */
export function readHeld<T extends object>(held: Held<T> | null, of: string, worn: T): Partial<T> {
  return held && held.of === of ? onlyOther(worn, held.look) : {};
}

export const isLooking = (look: object) => Object.keys(look).length > 0;

export const getGunWear = (loadout: WeaponLoadout, gun: WeaponId): GunWear =>
  ({ finish: getLoadoutFinish(loadout, gun), sight: getLoadoutSight(loadout, gun) });

/** The gun is changed, which guns he carries is not. */
export function wearOnGun(loadout: WeaponLoadout, gun: WeaponId, { finish, sight }: Partial<GunWear>): Wear {
  let next = loadout;
  if (finish !== undefined) next = withLoadoutFinish(next, gun, finish);
  if (sight !== undefined) next = withLoadoutSight(next, gun, sight);
  return { loadout: next };
}

export const getHandWear = (loadout: WeaponLoadout): HandWear => ({ melee: loadout.melee ?? "fists" });

export const wearInHand = (loadout: WeaponLoadout, { melee }: Partial<HandWear>): Wear =>
  melee === undefined ? {} : { loadout: withLoadoutMelee(loadout, melee) };

export function wearOnBody({ characterId, ...suit }: Partial<BodyWear>): Wear {
  return {
    ...(characterId === undefined ? {} : { characterId }),
    ...(isLooking(suit) ? { suit } : {}),
  };
}

/** What the picture shows. `hairOf`: the hair a body brings as long as he has picked none. */
export function showBody(worn: BodyWear, look: Partial<BodyWear>, hairOf: (characterId: string) => HairId | null): BodyWear {
  const hair = look.characterId === undefined || look.hair !== undefined ? null : hairOf(look.characterId);
  return { ...worn, ...(hair ? { hair } : {}), ...look };
}
