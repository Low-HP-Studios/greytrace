import { getLoadoutFinish, type WeaponId, type WeaponLoadout } from "../../weapons/catalog";
import { getFinishChoices } from "../../weapons/collections";
import { getPictureUrls, getRackPictureUrls } from "./gun-pictures";

/** Kept, so the browser neither fetches nor decodes them again. */
const images = new Map<string, HTMLImageElement>();

/** False: it did not come. */
export function loadPicture(url: string): Promise<boolean> {
  let image = images.get(url);
  if (!image) {
    image = new Image();
    image.src = url;
    images.set(url, image);
  }
  // A missing picture leaves an empty place; the rack works without it.
  return image.decode().then(() => true, () => {
    // The next one who wants it asks again.
    if (images.get(url) === image && image.naturalWidth === 0) images.delete(url);
    return false;
  });
}

/** What the rack shows at first: every gun in its finish, and all finish tiles. */
export async function preloadRackPictures(loadout: WeaponLoadout) {
  await Promise.all(getRackPictureUrls((id) => getLoadoutFinish(loadout, id)).map(loadPicture));
}

/** The gun in every finish, for when the player changes it. */
export function preloadFinishPictures(gun: WeaponId) {
  for (const finish of getFinishChoices(gun)) {
    for (const url of getPictureUrls(gun, finish.id)) void loadPicture(url);
  }
}
