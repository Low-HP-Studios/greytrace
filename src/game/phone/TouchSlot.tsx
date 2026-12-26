import type { ComponentType } from "react";
import { useDevice } from "../input/hands";
import { TOUCH_PLAY } from "../internal";

/**
 * The place of the buttons on the glass, over the combat HUD. What goes here is
 * loaded only on a phone and only when a finger plays; so far there is nothing.
 */
export const TouchSlot: ComponentType<{ paused: boolean }> = () => {
  const device = useDevice();
  if (!TOUCH_PLAY || device !== "touch") return null;
  return null;
};
