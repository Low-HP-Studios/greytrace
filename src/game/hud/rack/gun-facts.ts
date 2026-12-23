import {
  type FireMode,
  getWeapon,
  resolvePatternKick,
  resolveWeaponDamage,
  WEAPON_CLASS_LABELS,
  type WeaponDefinition,
  type WeaponId,
} from "../../weapons/catalog";
import { TARGET_HEALTH } from "../../types";

/** What the rack says about a gun, all worked out from the catalog. */

/** Half the width of a chest, metres: a pellet cloud this wide lands whole. */
const CHEST_REACH_M = 0.2;

const FIRE_MODES: Record<FireMode, (weapon: WeaponDefinition) => string> = {
  auto: () => "automatic",
  semi: () => "single shots",
  burst: ({ burst }) => `bursts of ${burst?.count ?? 3}`,
  bolt: () => "bolt action",
};

/** "Rifle, automatic" */
export function describeGun(id: WeaponId) {
  const weapon = getWeapon(id);
  return `${WEAPON_CLASS_LABELS[weapon.class]}, ${FIRE_MODES[weapon.fireMode](weapon)}`;
}

/** The middle of its best range, metres: its hits are counted there, and the other gun's too. */
export function getTestDistance(id: WeaponId) {
  const [from, to] = getWeapon(id).bestRange;
  return Math.round((from + to) / 2);
}

/**
 * Hits that kill at a distance, null where no number would be true. A shotgun's
 * count is with every pellet on the body, so it has one only as far as the whole
 * cloud lands there, and never one for the head, which is smaller than the cloud.
 */
export function getHitsToKill(
  id: WeaponId,
  distance: number,
): { body: number | null; head: number | null } {
  const { pellets = 1, pelletSpread = 0 } = getWeapon(id);
  const count = (zone: "head" | "body") =>
    Math.ceil(TARGET_HEALTH / (resolveWeaponDamage(id, zone, distance) * pellets));
  if (pellets === 1) return { body: count("body"), head: count("head") };
  const cloud = distance * Math.tan((pelletSpread * Math.PI) / 180);
  return { body: cloud <= CHEST_REACH_M ? count("body") : null, head: null };
}

/** Automatic guns show the start of a spray. */
const SPRAY_SHOTS = 20;

export type Kick = {
  /** Where the aim is before and after each shot, in degrees: right and up are positive. */
  path: readonly (readonly [right: number, up: number])[];
  shots: string;
  word: "light" | "medium" | "strong";
};

/** Reach of the drawn path in degrees from which the word changes. */
const MEDIUM_KICK = 2.3;
const STRONG_KICK = 2.75;

/** The recoil path the gun really has: a spray, one burst or one shot. */
export function getKick(id: WeaponId): Kick {
  const { burst, fireMode, magazine, pattern } = getWeapon(id);
  const count = fireMode === "auto" ? Math.min(SPRAY_SHOTS, magazine) : burst?.count ?? 1;
  const path: [number, number][] = [[0, 0]];
  let reach = 0;
  for (let shot = 0; shot < count; shot += 1) {
    const [up, right] = resolvePatternKick(pattern, shot);
    const [x, y] = path[shot];
    path.push([x + right, y + up]);
    reach = Math.max(reach, Math.hypot(x + right, y + up));
  }
  return {
    path,
    shots: burst ? "1 burst" : count === 1 ? "1 shot" : `${count} shots`,
    word: reach < MEDIUM_KICK ? "light" : reach < STRONG_KICK ? "medium" : "strong",
  };
}
