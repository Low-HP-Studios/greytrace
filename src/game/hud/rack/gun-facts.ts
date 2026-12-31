import {
  getWeapon,
  hitsToKill,
  WEAPON_CLASS_LABELS,
  type WeaponDefinition,
  type WeaponId,
} from "../../weapons/catalog";
import { type FireMode, type GunRules, kickAt } from "../../weapons/gun-rules";

/**
 * What the rack says about a gun, all worked out from its rules each time it is
 * shown: the tuning menu changes them.
 */

/** How far from the middle of a chest a pellet still lands on the body, metres. Below it there is more of it. */
const CHEST = { side: 0.2, up: 0.23, down: 0.5 };
/** Below this share of the pellets the gun is too far away. */
const FEWEST_PELLETS = 0.5;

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

/** How many pellets of the gun's pattern land on a body when the shot is at the middle of the chest. */
function getPelletsOnBody(pellets: NonNullable<GunRules["pellets"]>, distance: number) {
  const metres = (degrees: number) => distance * Math.tan((degrees * Math.PI) / 180);
  return pellets.filter(([right, up]) =>
    Math.abs(metres(right)) <= CHEST.side && metres(up) <= CHEST.up && metres(up) >= -CHEST.down
  ).length;
}

/**
 * Hits that kill at a distance, null where no number would be true. A shotgun's
 * pellets always leave in the same pattern, so the ones that land are counted.
 * It has no number once most of them miss, and never one for the head, which
 * is smaller than the pattern.
 */
export function getHitsToKill(
  id: WeaponId,
  distance: number,
): { body: number | null; head: number | null } {
  const { pellets } = getWeapon(id);
  if (!pellets) return { body: hitsToKill(id, "body", distance), head: hitsToKill(id, "head", distance) };
  const landing = getPelletsOnBody(pellets, distance);
  return {
    body: landing >= pellets.length * FEWEST_PELLETS ? hitsToKill(id, "body", distance, landing) : null,
    head: null,
  };
}

/** How many hits come with one click of a burst gun, else null. */
export const getHitsPerBurst = (id: WeaponId) => getWeapon(id).burst?.count ?? null;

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
const SPRAY_LIMITS = { medium: 3.3, strong: 4.8 };
const SHOT_LIMITS = { medium: 1.2, strong: 3 };

/** A smaller jump, in degrees, is part of how the shot feels and nothing to be told. */
const JUMP_FROM = 0.5;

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
    jumps: hopUp >= JUMP_FROM,
  };
}
