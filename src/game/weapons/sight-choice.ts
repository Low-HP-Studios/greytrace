import type { WeaponDefinition, WeaponId, WeaponLoadout } from "./catalog";
import { IRON_SIGHTS, IRONS_ONLY } from "./iron-sights";
import { type OpticId, OPTICS } from "./optics";

/**
 * Which sights a gun can wear, and which one the player chose. The iron sights
 * (iron-sights.ts), the dot and the ring (optics.ts) are for every gun; a scope
 * only goes on the gun that was made for it. So no gun gets a magnification
 * that it does not have: the dot and the ring show the view of the irons.
 */

export type SightId = "irons" | OpticId;

/** The chosen sight per gun; a gun that is not listed wears the one it ships with. */
export type WeaponSights = Partial<Record<WeaponId, SightId>>;

/** The optic a gun ships with, as in public/assets/weapons/weapons.json; the others ship with their irons. */
const OWN_OPTICS: Partial<Record<WeaponId, OpticId>> = {
  viper: "holo",
  forge: "dot",
  tally: "2x",
  pike: "3x",
  kestrel: "8x",
};
const FIT_EVERY_GUN: readonly OpticId[] = ["dot", "holo"];

export const SIGHT_NAMES: Record<SightId, string> = {
  irons: "Iron sights",
  dot: "Dot sight",
  holo: "Holo sight",
  "2x": "2x scope",
  "3x": "3x scope",
  "8x": "4x and 8x scope",
};

const NONE: readonly never[] = [];

export const getOwnOptic = (id: WeaponId): OpticId | null => OWN_OPTICS[id] ?? null;

const perGun = <Value>(valueOf: (id: WeaponId) => Value) =>
  Object.fromEntries((Object.keys(IRON_SIGHTS) as WeaponId[]).map((id) => [id, valueOf(id)])) as Record<WeaponId, Value>;

/** Its own optic first. */
const OPTICS_THAT_FIT = perGun((id): readonly OpticId[] => {
  const own = getOwnOptic(id);
  return own ? [own, ...FIT_EVERY_GUN.filter((optic) => optic !== own)] : FIT_EVERY_GUN;
});
/** The sight it ships with first, the irons of a gun with an optic of its own last. */
const CHOICES = perGun((id): readonly SightId[] =>
  getOwnOptic(id) ? [...OPTICS_THAT_FIT[id], "irons"] : ["irons", ...OPTICS_THAT_FIT[id]]);

/** The optics that fit the gun; none with `?irons`. */
export const getOpticsOf = (id: WeaponId): readonly OpticId[] => IRONS_ONLY ? NONE : OPTICS_THAT_FIT[id];

/** What the player can choose from, the default first; empty where there is no choice. */
export const getSightChoices = (id: WeaponId): readonly SightId[] => IRONS_ONLY ? NONE : CHOICES[id];

export const getDefaultSight = (id: WeaponId): SightId => IRONS_ONLY ? "irons" : CHOICES[id][0];

/** Whether the value names a sight that the gun can wear and that is not its default. */
export function isOtherSight(id: WeaponId, value: unknown): value is SightId {
  return (CHOICES[id] as readonly unknown[]).indexOf(value) > 0;
}

/** One looks into it, and it has a magnification of its own. */
export const isScope = (sight: SightId) => sight !== "irons" && OPTICS[sight].scope;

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

const ORDER = Object.keys(SIGHT_NAMES) as SightId[];
const IN_ORDER = perGun((id) => ORDER.filter((sight) => CHOICES[id].includes(sight)));

/** The same choices as the gun menu lists them: on every gun the irons first and its scope last. */
export const listSights = (id: WeaponId): readonly SightId[] => IRONS_ONLY ? NONE : IN_ORDER[id];

/** The sight after this one in that list, round and round; null for a gun without a choice. */
export function getNextSight(id: WeaponId, sight: SightId): SightId | null {
  const choices = listSights(id);
  return choices.length === 0 ? null : choices[(choices.indexOf(sight) + 1) % choices.length];
}

/** How the aimed view looks; a change of these numbers (the tuning menu) shows at once. */
export type SightView = Pick<WeaponDefinition, "adsZoom" | "adsGunFov">;

/** The field of view a held gun is drawn with behind a dot or a ring: the Forge's, so the window is as large on every gun. */
const WINDOW_GUN_FOV = 50;

const viewWithIrons = (weapon: WeaponDefinition): SightView => IRON_SIGHTS[weapon.id].view ?? weapon;

/** Of a dot or ring on a gun that was not made for one, made once per gun: read in every frame, and always up to date. */
const windowViews = new Map<WeaponDefinition, SightView>();
function viewThroughWindow(weapon: WeaponDefinition): SightView {
  let view = windowViews.get(weapon);
  if (!view) {
    view = {
      get adsZoom() {
        return viewWithIrons(weapon).adsZoom;
      },
      adsGunFov: WINDOW_GUN_FOV,
    };
    windowViews.set(weapon, view);
  }
  return view;
}

/** How the gun is aimed with this sight. A gun made for an optic has another view with its irons. */
export function getSightView(weapon: WeaponDefinition, sight: SightId): SightView {
  if (sight === "irons") return viewWithIrons(weapon);
  const own = getOwnOptic(weapon.id);
  // A pistol is held at arm's length with every sight, and the dot and the ring are one view.
  if (weapon.slot === "sidearm" || sight === own || (own && !isScope(own))) return weapon;
  return viewThroughWindow(weapon);
}
