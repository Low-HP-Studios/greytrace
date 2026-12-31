import type { HandAction } from "../actions";
import type { PadPictures } from "./brand";
import { getPadLayout, PAUSE_BUTTON, type PadSettings } from "./pad-settings";
import type { PadButton } from "./pad-state";

/** What can be drawn of a controller: its buttons, a stick that is moved, and the whole d-pad. */
export type PadPicture = PadButton | "leftStick" | "rightStick" | "dpad";
/** Walking has no button of its own, and is named on signs and in the help. */
export type PicturedAction = Exclude<HandAction, "lookAround"> | "move";

type Names = Record<"south" | "east" | "west" | "north" | "l1" | "r1" | "l2" | "r2" | "view" | "menu", string>;
const NAMES: Record<PadPictures, Names> = {
  letters: { south: "A", east: "B", west: "X", north: "Y", l1: "LB", r1: "RB", l2: "LT", r2: "RT", view: "View", menu: "Menu" },
  shapes: {
    south: "Cross", east: "Circle", west: "Square", north: "Triangle", l1: "L1", r1: "R1", l2: "L2", r2: "R2",
    view: "Create", menu: "Options",
  },
  dots: {
    south: "Bottom button", east: "Right button", west: "Left button", north: "Top button", l1: "Left bumper", r1: "Right bumper",
    l2: "Left trigger", r2: "Right trigger", view: "View", menu: "Menu",
  },
};
const SAME_ON_ALL = {
  l3: "Left stick press", r3: "Right stick press", up: "D-pad up", down: "D-pad down", left: "D-pad left", right: "D-pad right",
  leftStick: "Left stick", rightStick: "Right stick", dpad: "D-pad",
} as const;

/** The name of a button in sentences and for screen readers. */
export const padName = (picture: PadPicture, set: PadPictures): string =>
  picture in SAME_ON_ALL ? SAME_ON_ALL[picture as keyof typeof SAME_ON_ALL] : NAMES[set][picture as keyof Names];

const SHORT: Partial<Record<PadPicture, string>> = {
  l3: "Stick press", r3: "Stick press", leftStick: "Stick", rightStick: "Stick",
};
/** The same where there is room for one word: the signs on the movement map. */
export const padShortName = (picture: PadPicture, set: PadPictures): string =>
  SHORT[picture] ?? padName(picture, set).replace(" button", "");

/** The button that does it. Gun keys, camera, help and pause have no row in the button list; empty hands and help are held. */
export function getPadPicture(action: PicturedAction, settings: PadSettings): PadPicture {
  const layout = getPadLayout(settings);
  switch (action) {
    case "move":
      return settings.swapSticks ? "rightStick" : "leftStick";
    case "sprint":
      return settings.sprint === "push" ? getPadPicture("move", settings) : layout.sprint;
    case "primary":
    case "sidearm":
    case "unarm":
      return layout.otherGun;
    case "zoom":
    case "view":
      return layout.zoomOrView;
    case "help":
      return layout.botLevel;
    case "pause":
      return PAUSE_BUTTON;
    default:
      return layout[action];
  }
}
