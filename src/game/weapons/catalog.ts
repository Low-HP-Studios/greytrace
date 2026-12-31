/**
 * Greytrace weapon catalog: what each gun is and how its sight picture looks.
 * How it shoots is in gun-rules.ts, and part of every definition here. Names
 * and numbers are original to Greytrace.
 */
import { TARGET_RULES } from '../target-health';
import { DEFAULT_FINISH_ID, type FinishId } from './finishes/catalog';
import { damageAt, GUN_FAMILIES, GUN_RULES, type GunRules } from './gun-rules';
import type { MeleeLookId } from './melee-looks';
import type { WeaponSights } from './sight-choice';

export type WeaponId =
  | 'wren'
  | 'hornet'
  | 'anvil'
  | 'lancer'
  | 'viper'
  | 'hush'
  | 'breach'
  | 'arc'
  | 'forge'
  | 'tally'
  | 'pike'
  | 'kestrel'
  | 'grinder';

export type WeaponClass = 'sidearm' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'heavy';

/** Handling class ('sniper': sniper camera, sensitivity, audio); models are per gun id. */
export type WeaponModelKind = 'rifle' | 'sniper';

/** What a gun is, besides how it shoots. */
type WeaponLook = {
  id: WeaponId;
  name: string;
  class: WeaponClass;
  slot: 'primary' | 'sidearm';
  model: WeaponModelKind;
  /**
   * ADS zoom over the player's own hip field of view (weapons/ads.ts); the
   * mouse wheel steps through every entry. 2 and up is a scope, and its zoom is
   * what the scope says. A gun on its irons may have another view: ask
   * `getSightView` (sight-choice.ts), which goes for `adsGunFov` too.
   */
  adsZoom: number[];
  /**
   * Field of view (vertical, degrees) the held gun and the arms are drawn with
   * while aiming, so the sight picture stays the same at any zoom or FOV setting.
   */
  adsGunFov: number;
};

export type WeaponDefinition = WeaponLook & GunRules;

const LOOKS: WeaponLook[] = [
  {
    id: 'wren',
    name: 'Wren',
    class: 'sidearm',
    slot: 'sidearm',
    model: 'rifle',
    adsZoom: [1.2],
    adsGunFov: 38,
  },
  {
    id: 'hornet',
    name: 'Hornet',
    class: 'sidearm',
    slot: 'sidearm',
    model: 'rifle',
    adsZoom: [1.2],
    adsGunFov: 38,
  },
  {
    id: 'anvil',
    name: 'Anvil',
    class: 'sidearm',
    slot: 'sidearm',
    model: 'rifle',
    adsZoom: [1.25],
    adsGunFov: 38,
  },
  {
    id: 'lancer',
    name: 'Lancer',
    class: 'sidearm',
    slot: 'sidearm',
    model: 'rifle',
    adsZoom: [1.2],
    adsGunFov: 38,
  },
  {
    id: 'viper',
    name: 'Viper',
    class: 'smg',
    slot: 'primary',
    model: 'rifle',
    adsZoom: [1.25],
    adsGunFov: 50,
  },
  {
    id: 'hush',
    name: 'Hush',
    class: 'smg',
    slot: 'primary',
    model: 'rifle',
    adsZoom: [1.3],
    adsGunFov: 55,
  },
  {
    id: 'breach',
    name: 'Breach',
    class: 'shotgun',
    slot: 'primary',
    model: 'rifle',
    adsZoom: [1.15],
    adsGunFov: 62,
  },
  {
    id: 'arc',
    name: 'Arc',
    class: 'rifle',
    slot: 'primary',
    model: 'rifle',
    adsZoom: [1.35],
    adsGunFov: 52,
  },
  {
    id: 'forge',
    name: 'Forge',
    class: 'rifle',
    slot: 'primary',
    model: 'rifle',
    adsZoom: [1.5],
    adsGunFov: 50,
  },
  {
    id: 'tally',
    name: 'Tally',
    class: 'rifle',
    slot: 'primary',
    model: 'rifle',
    adsZoom: [2],
    adsGunFov: 43,
  },
  {
    id: 'pike',
    name: 'Pike',
    class: 'sniper',
    slot: 'primary',
    model: 'sniper',
    adsZoom: [3],
    adsGunFov: 43,
  },
  {
    id: 'kestrel',
    name: 'Kestrel',
    class: 'sniper',
    slot: 'primary',
    model: 'sniper',
    adsZoom: [4, 8],
    adsGunFov: 43,
  },
  {
    id: 'grinder',
    name: 'Grinder',
    class: 'heavy',
    slot: 'primary',
    model: 'rifle',
    adsZoom: [1.25],
    adsGunFov: 54,
  },
];

const WEAPONS: WeaponDefinition[] = LOOKS.map((look) => ({ ...look, ...GUN_RULES[look.id] }));

export const WEAPON_CATALOG: Readonly<Record<WeaponId, WeaponDefinition>> =
  Object.fromEntries(WEAPONS.map((weapon) => [weapon.id, weapon])) as Record<
    WeaponId,
    WeaponDefinition
  >;

export const WEAPON_IDS: readonly WeaponId[] = WEAPONS.map((weapon) => weapon.id);

export const PRIMARY_WEAPON_IDS: readonly WeaponId[] = WEAPONS
  .filter((weapon) => weapon.slot === 'primary')
  .map((weapon) => weapon.id);

export const SIDEARM_WEAPON_IDS: readonly WeaponId[] = WEAPONS
  .filter((weapon) => weapon.slot === 'sidearm')
  .map((weapon) => weapon.id);

export const WEAPON_CLASS_LABELS: Record<WeaponClass, string> = {
  sidearm: 'Sidearm',
  smg: 'SMG',
  shotgun: 'Shotgun',
  rifle: 'Rifle',
  sniper: 'Sniper',
  heavy: 'Heavy',
};

export type WeaponLoadout = {
  primary: WeaponId;
  sidearm: WeaponId;
  /** Chosen finish per gun; a gun that is not listed has the factory look. */
  finishes?: WeaponFinishes;
  /** Chosen sight per gun; a gun that is not listed wears its optic, if it has one. */
  sights?: WeaponSights;
  /** What is in the right hand while no gun is. No entry: the bare fists. */
  melee?: MeleeLookId;
};

export type WeaponFinishes = Partial<Record<WeaponId, FinishId>>;

export function getLoadoutFinish(loadout: WeaponLoadout, id: WeaponId): FinishId {
  return loadout.finishes?.[id] ?? DEFAULT_FINISH_ID;
}

/** The loadout with another finish on one gun (kept per gun, equipped or not). */
export function withLoadoutFinish(
  loadout: WeaponLoadout,
  id: WeaponId,
  finish: FinishId,
): WeaponLoadout {
  const finishes = { ...loadout.finishes };
  if (finish === DEFAULT_FINISH_ID) delete finishes[id];
  else finishes[id] = finish;
  return { ...loadout, finishes };
}

export const DEFAULT_WEAPON_LOADOUT: WeaponLoadout = {
  primary: 'arc',
  sidearm: 'wren',
};

export function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === 'string' && value in WEAPON_CATALOG;
}

export function getWeapon(id: WeaponId): WeaponDefinition {
  return WEAPON_CATALOG[id];
}

/** Metres a second, for a bullet fired now: the gun's own number, else its family's. */
export function getBulletSpeed(id: WeaponId): number {
  const { bulletSpeed, family } = WEAPON_CATALOG[id];
  return bulletSpeed ?? GUN_FAMILIES[family].bulletSpeed;
}

/** Damage for one bullet (or pellet) at a distance and hit zone. */
export function resolveWeaponDamage(
  id: WeaponId,
  zone: 'head' | 'body' | 'leg',
  distance: number,
): number {
  return damageAt(WEAPON_CATALOG[id], zone, distance);
}

/** Fewest hits that kill at a distance; for a shotgun, with every pellet on the target or `landing` of them. */
export function hitsToKill(
  id: WeaponId,
  zone: 'head' | 'body',
  distance: number,
  landing = WEAPON_CATALOG[id].pellets?.length ?? 1,
): number {
  return Math.ceil(TARGET_RULES.health / (resolveWeaponDamage(id, zone, distance) * landing));
}
