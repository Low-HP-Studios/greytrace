import type { WeaponDefinition, WeaponId, WeaponLoadout } from "./catalog";
import { IRON_SIGHTS, IRONS_ONLY } from "./iron-sights";
import type { OpticId } from "./optics";

/**
 * Which sights a gun can wear, and which one the player chose. The iron sights
 * (iron-sights.ts) are on every gun; an optic (optics.ts) goes on the guns that
 * were made for it. Only the dot and the ring can be swapped, because they show
 * the same view: a gun has no other magnification than its own.
 */

export type SightId = "irons" | OpticId;

/** The chosen sight per gun; a gun that is not listed wears its first one. */
export type WeaponSights = Partial<Record<WeaponId, SightId>>;

/** The first one is what the gun ships with, as in public/assets/weapons/weapons.json. */
const OPTICS_THAT_FIT: Partial<Record<WeaponId, readonly OpticId[]>> = {
  viper: ["holo", "dot"],
  forge: ["dot", "holo"],
  tally: ["2x"],
  pike: ["3x"],
  kestrel: ["8x"],
};

export const SIGHT_NAMES: Record<SightId, string> = {
  irons: "Iron sights",
  dot: "Dot sight",
  holo: "Ring sight",
  "2x": "2x scope",
  "3x": "3x scope",
  "8x": "4x and 8x scope",
};

const NONE: readonly never[] = [];

/** The optics that fit the gun; none with `?irons`. */
export const getOpticsOf = (id: WeaponId): readonly OpticId[] =>
  IRONS_ONLY ? NONE : OPTICS_THAT_FIT[id] ?? NONE;

const CHOICES = Object.fromEntries(
  (Object.keys(OPTICS_THAT_FIT) as WeaponId[]).map((id) => [id, [...getOpticsOf(id), "irons"]]),
) as Partial<Record<WeaponId, readonly SightId[]>>;

/** What the player can choose from, the default first; empty where there is no choice. */
export function getSightChoices(id: WeaponId): readonly SightId[] {
  const choices = CHOICES[id];
  return choices && choices.length > 1 ? choices : NONE;
}

export const getDefaultSight = (id: WeaponId): SightId => getOpticsOf(id)[0] ?? "irons";

/** Whether the value names a sight that the gun can wear and that is not its default. */
export function isOtherSight(id: WeaponId, value: unknown): value is SightId {
  const optics = OPTICS_THAT_FIT[id] ?? NONE;
  return optics.length > 0 && value !== optics[0] &&
    (value === "irons" || (optics as readonly unknown[]).includes(value));
}

export function getLoadoutSight({ sights }: WeaponLoadout, id: WeaponId): SightId {
  const chosen = IRONS_ONLY ? undefined : sights?.[id];
  return isOtherSight(id, chosen) ? chosen : getDefaultSight(id);
}

/** The loadout with another sight on one gun (kept per gun, equipped or not). */
export function withLoadoutSight(loadout: WeaponLoadout, id: WeaponId, sight: SightId): WeaponLoadout {
  const sights = { ...loadout.sights };
  if (isOtherSight(id, sight)) sights[id] = sight;
  else delete sights[id];
  return { ...loadout, sights };
}

/** The sight after this one, round and round; null for a gun without a choice. */
export function getNextSight(id: WeaponId, sight: SightId): SightId | null {
  const choices = getSightChoices(id);
  return choices.length === 0 ? null : choices[(choices.indexOf(sight) + 1) % choices.length];
}

/** How the aimed view looks; a change of these numbers (the tuning menu) shows at once. */
export type SightView = Pick<WeaponDefinition, "adsZoom" | "adsGunFov">;

/** The gun's own view, or the one of its irons if it is made for an optic. */
export function getSightView(weapon: WeaponDefinition, sight: SightId): SightView {
  return (sight === "irons" ? IRON_SIGHTS[weapon.id].view : undefined) ?? weapon;
}
