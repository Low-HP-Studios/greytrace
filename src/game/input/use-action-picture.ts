import { formatKeyCode } from "../settings-labels";
import type { ControlBindings } from "../types";
import { HAND_ACTIONS, type HandAction } from "./actions";

/** What is drawn for an action: so far always the key or the word for the mouse, whatever is in use. */
export function useActionPicture(action: HandAction, keybinds: ControlBindings): string {
  const { key, fixedKey, mouse } = HAND_ACTIONS[action];
  const code = key ? keybinds[key] : fixedKey;
  return code ? formatKeyCode(code) : mouse ?? "";
}
