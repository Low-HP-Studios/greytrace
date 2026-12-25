import { WEAPON_IDS, type WeaponId } from "../weapons/catalog";
import { getDefaultSight, getSightChoices, isOtherSight, type SightId } from "../weapons/sight-choice";

/** The outlines in the gun block (GunHud.tsx), made from our own models by scripts/weapons/make-marks.mjs. */
export const markUrl = (gun: WeaponId, sight: SightId) =>
  `/assets/weapons/marks/${isOtherSight(gun, sight) ? `${gun}.${sight}` : gun}.png`;

/** Kept, so the browser neither fetches nor decodes them again. */
let marks: HTMLImageElement[] = [];

/** All marks at once, in the menu: 30 KB together. Loaded with the gun block they are missing in its first frames. */
export function preloadGunMarks() {
  if (marks.length > 0) return;
  marks = WEAPON_IDS.flatMap((gun) =>
    [...new Set([getDefaultSight(gun), ...getSightChoices(gun)])].map((sight) => {
      const image = new Image();
      image.src = markUrl(gun, sight);
      image.decode().catch(() => undefined);
      return image;
    })
  );
}
