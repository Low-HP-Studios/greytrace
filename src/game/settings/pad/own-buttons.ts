import { getPadLayout, PAD_ACTIONS, type PadAction, type PadSettings, PAUSE_BUTTON } from "../../input/pad/pad-settings";
import type { PadButton } from "../../input/pad/pad-state";

/**
 * Gives an action a button. The one that had it gets the action's old button,
 * so nothing is ever without one. It starts from the layout in use and makes it
 * the player's own. Pausing keeps its button.
 */
export function giveButton(pad: PadSettings, action: PadAction, button: PadButton): PadSettings {
  const layout = getPadLayout(pad);
  if (button === PAUSE_BUTTON || layout[action] === button) return pad;
  const buttons = { ...layout, [action]: button };
  const other = PAD_ACTIONS.find((one) => one !== action && layout[one] === button);
  if (other) buttons[other] = layout[action];
  return { ...pad, layout: "own", buttons };
}
