import {
  getWeapon,
  resolveWeaponDamage,
  WEAPON_CLASS_LABELS,
  type WeaponDefinition,
  type WeaponId,
} from "../../weapons/catalog";
import { type FireMode, kickAt, pelletReach } from "../../weapons/gun-rules";
import { TARGET_HEALTH } from "../../target-health";

/** What the rack says about a gun, all worked out from its rules. */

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
  const weapon = getWeapon(id);
  const pellets = weapon.pellets?.length ?? 1;
  const count = (zone: "head" | "body") =>
    Math.ceil(TARGET_HEALTH / (resolveWeaponDamage(id, zone, distance) * pellets));
  if (pellets === 1) return { body: count("body"), head: count("head") };
  const cloud = distance * Math.tan((pelletReach(weapon) * Math.PI) / 180);
  return { body: cloud <= CHEST_REACH_M ? count("body") : null, head: null };
}

/** Automatic guns show the start of a spray. */
const SPRAY_SHOTS = 20;

export type Kick = {
  /** Where the aim is before and after each shot, in degrees: right and up are positive. */
  path: readonly (readonly [right: number, up: number])[];
  shots: string;
  word: "light" | "medium" | "strong";
  /** The view jumps with every shot and settles by itself; the path does not show that. */
  jumps: boolean;
};

/** Reach of the drawn path in degrees from which the word changes: a spray adds up, one shot does not. */
const SPRAY_LIMITS = { medium: 3, strong: 4.8 };
const SHOT_LIMITS = { medium: 1.2, strong: 3 };

/** The recoil path the gun really has: a spray, one burst or one shot. */
export function getKick(id: WeaponId): Kick {
  const weapon = getWeapon(id);
  const { burst, fireMode, magazine, hopUp = 0 } = weapon;
  const spray = fireMode === "auto";
  const count = spray ? Math.min(SPRAY_SHOTS, magazine) : burst?.count ?? 1;
  const path: [number, number][] = [[0, 0]];
  let reach = 0;
  for (let shot = 0; shot < count; shot += 1) {
    const [up, right] = kickAt(weapon, shot);
    const [x, y] = path[shot];
    path.push([x + right, y + up]);
    reach = Math.max(reach, Math.hypot(x + right, y + up));
  }
  const { medium, strong } = spray ? SPRAY_LIMITS : SHOT_LIMITS;
  return {
    path,
    shots: burst ? "1 burst" : count === 1 ? "1 shot" : `${count} shots`,
    word: reach < medium ? "light" : reach < strong ? "medium" : "strong",
    jumps: hopUp > 0,
  };
}
