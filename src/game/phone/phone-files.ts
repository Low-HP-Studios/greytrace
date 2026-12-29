import { isPhone } from "./phone-profile";
import madeFiles from "./phone-set.json";

const ASSETS = "/assets/";

/**
 * The file a phone loads instead: the same model with pictures of half the width and height, at most a third of
 * the bytes and a quarter of the graphics memory, or the same sound packed without loss. Made by
 * scripts/phone/make-phone-set.py, which writes the list too. Without a phone, or for a file that is not on the list, it is the address that was asked for.
 */
export function phoneFile(url: string, phone: boolean = isPhone): string {
  if (!phone || !url.startsWith(ASSETS)) return url;
  const name = url.slice(ASSETS.length);
  return Object.prototype.hasOwnProperty.call(madeFiles, name) ? `${ASSETS}phone/${name.replace(/\.(wav|ogg)$/, ".flac")}` : url;
}

/** The range behind the editor of the buttons, where there is none behind it (editor/LayoutEditor.tsx). */
export const EDITOR_RANGE = "/assets/phone/editor-range.webp";
