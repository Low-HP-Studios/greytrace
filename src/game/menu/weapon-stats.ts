/**
 * Menu-only weapon stat bars, derived from the catalog. Each stat is scaled
 * 0..1 against the whole catalog so the bars compare guns with each other.
 */
import {
  getWeapon,
  WEAPON_IDS,
  weaponRpm,
  type WeaponDefinition,
  type WeaponId,
} from "../weapons/catalog";

export type WeaponStatId = "damage" | "fireRate" | "precision" | "handling" | "magazine";

export type WeaponStat = {
  id: WeaponStatId;
  label: string;
  /** 0..1 against the catalog. */
  amount: number;
  /** Human-readable value shown next to the bar. */
  value: string;
};

type StatDefinition = {
  id: WeaponStatId;
  label: string;
  /** Raw number where higher is better. */
  raw: (weapon: WeaponDefinition) => number;
  format: (weapon: WeaponDefinition) => string;
};

/** Body damage of one trigger pull at close range (all pellets for shotguns). */
function bodyDamagePerShot(weapon: WeaponDefinition) {
  return weapon.damage[0].body * (weapon.pellets ?? 1) *
    (weapon.burst?.count ?? 1);
}

/** Aimed cone in degrees; smaller is tighter. */
function aimedCone(weapon: WeaponDefinition) {
  return weapon.spread.base * weapon.spread.adsMultiplier;
}

const STAT_DEFINITIONS: StatDefinition[] = [
  {
    id: "damage",
    label: "Damage",
    raw: bodyDamagePerShot,
    format: (weapon) =>
      weapon.pellets
        ? `${weapon.damage[0].body}×${weapon.pellets}`
        : `${bodyDamagePerShot(weapon)}`,
  },
  {
    id: "fireRate",
    label: "Fire rate",
    raw: (weapon) => weaponRpm(weapon),
    format: (weapon) => `${weaponRpm(weapon)} rpm`,
  },
  {
    id: "precision",
    label: "Precision",
    // Log scale: sniper cones are two orders of magnitude tighter than SMGs.
    raw: (weapon) => -Math.log(aimedCone(weapon) + 0.01),
    format: (weapon) => `${aimedCone(weapon).toFixed(2)}°`,
  },
  {
    id: "handling",
    label: "Handling",
    raw: (weapon) => -(weapon.reloadMs + weapon.equipMs),
    format: (weapon) => `${(weapon.reloadMs / 1000).toFixed(1)} s reload`,
  },
  {
    id: "magazine",
    label: "Magazine",
    raw: (weapon) => Math.log(weapon.magazine),
    format: (weapon) => `${weapon.magazine}`,
  },
];

const MIN_BAR = 0.08;

const STAT_RANGES = STAT_DEFINITIONS.map((stat) => {
  const values = WEAPON_IDS.map((id) => stat.raw(getWeapon(id)));
  return { min: Math.min(...values), max: Math.max(...values) };
});

const STAT_CACHE = new Map<WeaponId, WeaponStat[]>();

export function getWeaponStats(id: WeaponId): WeaponStat[] {
  const cached = STAT_CACHE.get(id);
  if (cached) {
    return cached;
  }
  const weapon = getWeapon(id);
  const stats = STAT_DEFINITIONS.map((stat, index) => {
    const { min, max } = STAT_RANGES[index];
    const t = max > min ? (stat.raw(weapon) - min) / (max - min) : 1;
    return {
      id: stat.id,
      label: stat.label,
      amount: MIN_BAR + (1 - MIN_BAR) * t,
      value: stat.format(weapon),
    };
  });
  STAT_CACHE.set(id, stats);
  return stats;
}
