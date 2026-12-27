import { formatKeyCode } from "../settings-labels";
import type { ControlBindings } from "../types";
import { HAND_ACTIONS } from "./actions";
import { handSettings } from "./hand-settings";
import { hands } from "./hands";
import { brandOf, type PadPictures } from "./pad/brand";
import { getPadInfo } from "./pad/pad-info";
import { getPadPicture, padName, type PicturedAction } from "./pad/pad-names";

/** For what is written outside of React: messages, and the signs on the movement map. */

export function getPadPictures(): PadPictures {
  const { pictures } = handSettings.pad;
  return pictures === "auto" ? brandOf(getPadInfo().id ?? "") : pictures;
}

/** The key, or the word for the mouse. */
export function keyWord(action: PicturedAction, keybinds?: ControlBindings): string {
  if (action === "move") return "";
  const { key, fixedKey, mouse } = HAND_ACTIONS[action];
  const code = key ? keybinds?.[key] : fixedKey;
  return code ? formatKeyCode(code) : mouse ?? "";
}

/** What does it on the device in use now; "" on a phone, which has no words for it. */
export function getActionWord(action: PicturedAction, keybinds?: ControlBindings): string {
  if (hands.device === "touch") return "";
  if (hands.device === "mouse") return keyWord(action, keybinds);
  return padName(getPadPicture(action, handSettings.pad), getPadPictures());
}
