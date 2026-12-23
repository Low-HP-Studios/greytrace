import { getLoadoutFinish, type WeaponId, type WeaponLoadout } from "../../weapons/catalog";
import { WEAPON_FINISHES } from "../../weapons/finishes/catalog";
import { getPictureLayers, getRackPictureUrls } from "./gun-pictures";

/** Kept, so the browser neither fetches nor decodes them again. */
const images = new Map<string, HTMLImageElement>();

function load(url: string): Promise<void> {
  let image = images.get(url);
  if (!image) {
    image = new Image();
    image.src = url;
    images.set(url, image);
  }
  // A missing picture leaves an empty place; the rack works without it.
  return image.decode().catch(() => undefined);
}

/** What the rack shows at first: every gun in its finish, and all finish tiles. */
export async function preloadRackPictures(loadout: WeaponLoadout) {
  await Promise.all(getRackPictureUrls((id) => getLoadoutFinish(loadout, id)).map(load));
}

/** The gun in every finish, for when the player changes it. */
export function preloadFinishPictures(gun: WeaponId) {
  for (const finish of WEAPON_FINISHES) {
    for (const layer of getPictureLayers(gun, finish.id)) void load(layer.url);
  }
}
