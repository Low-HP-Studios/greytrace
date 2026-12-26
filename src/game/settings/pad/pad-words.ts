import type { PadPictures } from "../../input/pad/brand";
import type { PadButton } from "../../input/pad/pad-state";

/** What to call the player's controller, from the text the browser gives it. */
export function controllerName(id: string): string {
  if (/054c.*?(0ce6|0df2)|dualsense/i.test(id)) return "PS5 controller";
  if (/054c.*?(05c4|09cc)|dualshock 4/i.test(id)) return "PS4 controller";
  return /045e|xbox|xinput/i.test(id) ? "Xbox controller" : "Controller";
}

type Words = Readonly<Record<PadButton, string>>;

const CROSS = { up: "Cross pad up", down: "Cross pad down", left: "Cross pad left", right: "Cross pad right" };
const STICKS = { l3: "Press left stick", r3: "Press right stick" };

const WORDS: Readonly<Record<PadPictures, Words>> = {
  letters: {
    south: "A", east: "B", west: "X", north: "Y", l1: "LB", r1: "RB", l2: "LT", r2: "RT", view: "View", menu: "Menu",
    ...STICKS, ...CROSS,
  },
  shapes: {
    south: "Cross", east: "Circle", west: "Square", north: "Triangle", l1: "L1", r1: "R1", l2: "L2", r2: "R2",
    view: "Create", menu: "Options", ...STICKS, ...CROSS,
  },
  dots: {
    south: "Bottom button", east: "Right button", west: "Left button", north: "Top button", l1: "Left shoulder",
    r1: "Right shoulder", l2: "Left trigger", r2: "Right trigger", view: "Small left button", menu: "Small right button",
    ...STICKS, ...CROSS,
  },
};

/** A button in words, by the pictures in use. */
export const buttonWord = (button: PadButton, pictures: PadPictures): string => WORDS[pictures][button];
