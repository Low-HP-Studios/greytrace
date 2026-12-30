import { WEAPON_IDS, type WeaponId } from "../weapons/catalog";
import { getFinishChoices, getGunLook, isCollection } from "../weapons/collections";
import { DEFAULT_FINISH_ID, type FinishId } from "../weapons/finishes/catalog";
import { getDefaultSight, getSightChoices, isOtherSight, type SightId } from "../weapons/sight-choice";

/** The small outlines of the guns in the HUD, drawn by scripts/weapons/make-marks.mjs, which reads this file. */

/** File name without its ending: paint does not change an outline, a collection and another sight do. */
export function getMarkName(gun: WeaponId, sight: SightId, finish: FinishId): string {
  const look = getGunLook(gun, finish) ? `${gun}-${finish}` : gun;
  return isOtherSight(gun, sight) ? `${look}.${sight}` : look;
}

/** Everything a gun can wear that has an outline of its own; the normal gun with its own sight comes first. */
export function listOutlines(gun: WeaponId): { sight: SightId; finish: FinishId }[] {
  const sights = [...new Set([getDefaultSight(gun), ...getSightChoices(gun)])];
  const finishes = [DEFAULT_FINISH_ID, ...getFinishChoices(gun).map(({ id }) => id).filter(isCollection)];
  return finishes.flatMap((finish) => sights.map((sight) => ({ sight, finish })));
}

export const markUrl = (gun: WeaponId, sight: SightId, finish: FinishId) =>
  `/assets/weapons/marks/${getMarkName(gun, sight, finish)}.png`;

/** Kept, so the browser neither fetches nor decodes them again. */
let marks: HTMLImageElement[] = [];

/** All marks at once, in the menu, on a PC (a phone: phone/file-plan.ts): 40 KB together. Loaded with the gun block they are missing in its first frames. */
export function preloadGunMarks() {
  if (marks.length > 0) return;
  marks = WEAPON_IDS.flatMap((gun) =>
    listOutlines(gun).map(({ sight, finish }) => {
      const image = new Image();
      image.src = markUrl(gun, sight, finish);
      image.decode().catch(() => undefined);
      return image;
    })
  );
}
