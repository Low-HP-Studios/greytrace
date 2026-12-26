import type { Device } from "./hands";
import type { AssistStrength } from "./pad/pad-settings";

/** The words for a device and for the strength of its aim assist, the same wherever the player reads them. */
export const DEVICE_NAMES: Readonly<Record<Device, string>> = { mouse: "Mouse", pad: "Controller", touch: "Touch" };

export const ASSIST_NAMES: Readonly<Record<AssistStrength, string>> = {
  off: "Off",
  light: "Light",
  standard: "Standard",
  strong: "Strong",
};

/** Behind a score: ", Standard". Nothing for one without an aim assist to choose, as all of the mouse. */
export function assistNote(help: AssistStrength | undefined): string {
  if (!help) return "";
  return help === "off" ? ", no assist" : `, ${ASSIST_NAMES[help]}`;
}
