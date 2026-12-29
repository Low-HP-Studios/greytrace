import type { TouchButton, TouchLayout, TouchPlace, TouchSettings } from "../../settings/touch/touch-settings";

/** The ready layouts as data: millimetres from the edges of the safe area. Only two thumbs can be chosen so far. */

type Side = "left" | "right";
type Edge = "top" | "bottom";
type Rest = Partial<Pick<TouchButton, "look" | "press">>;

const at = (fromX: Side, x: number, fromY: Edge, y: number, size: number, rest: Rest = {}): TouchButton =>
  ({ fromX, x, fromY, y, size, opacity: 1, look: false, press: "hold", ...rest });

const LOOKS: Rest = { look: true };
const TAPS: Rest = { press: "tap" };
const MIXED: Rest = { press: "mixed" };
const SIGHT: Rest = { look: true, press: "mixed" };

/**
 * The eye button. It is pressed and then slid, to both sides: so it stands far enough from the edge for a thumb to
 * go right as well. On a glass lower than `LOW_BELOW` (millimetres; a browser with its bars) there is no room up there.
 */
const EYE_SIZE = 8.6;
const LOW_BELOW = { two: 50, three: 50, four: 53 };
const LOW_EYES: Record<"two" | "three" | "four", TouchButton> = {
  two: at("right", 22.25, "bottom", 37.9, 6.4),
  three: at("right", 22.5, "bottom", 37.9, 6.2),
  four: at("right", 30.5, "bottom", 21, 8.4),
};

const EVERYWHERE: TouchLayout = {
  stick: at("left", 15, "bottom", 17, 20),
  more: at("right", 37, "top", 4.6, 6.6, TAPS),
  pause: at("right", 29, "top", 4.6, 6.6, TAPS),
};
const TOP_LEFT: TouchLayout = {
  fireLeft: at("left", 7, "top", 12, 11.3, LOOKS),
  peekLeft: at("left", 18, "top", 10, 7.3, MIXED),
  peekRight: at("left", 26, "top", 10, 7.3, MIXED),
};

export const READY_LAYOUTS: Record<"two" | "three" | "four", TouchLayout> = {
  two: {
    ...EVERYWHERE,
    fireLeft: at("left", 6, "bottom", 35, 9.3, LOOKS),
    peekLeft: at("left", 15, "bottom", 35, 7.3, MIXED),
    peekRight: at("left", 24, "bottom", 35, 7.3, MIXED),
    fire: at("right", 14, "bottom", 22, 12.6, LOOKS),
    aim: at("right", 6, "bottom", 37, 9.6, SIGHT),
    zoom: at("right", 15.5, "bottom", 37, 6.6, TAPS),
    lookAround: at("right", 20, "bottom", 45.2, EYE_SIZE),
    jump: at("right", 5, "bottom", 10, 9.9, LOOKS),
    crouch: at("right", 18, "bottom", 6, 8.9, MIXED),
    reload: at("right", 29, "bottom", 6, 7.3, TAPS),
  },
  three: {
    ...EVERYWHERE,
    ...TOP_LEFT,
    fire: at("right", 15, "bottom", 23, 10.3, LOOKS),
    aim: at("right", 6, "bottom", 35, 10.3, SIGHT),
    zoom: at("right", 16, "bottom", 35, 6.6, TAPS),
    lookAround: at("right", 20, "bottom", 45.2, EYE_SIZE),
    jump: at("right", 5.3, "bottom", 10, 10.6, LOOKS),
    crouch: at("right", 18, "bottom", 7, 9.6, MIXED),
    reload: at("right", 30, "bottom", 6, 7.3, TAPS),
  },
  four: {
    ...EVERYWHERE,
    ...TOP_LEFT,
    aim: at("right", 18, "top", 12, 10.9, SIGHT),
    zoom: at("right", 28, "top", 13.5, 6.6, TAPS),
    lookAround: at("right", 19, "top", 22.1, 8.4),
    jump: at("right", 6, "top", 17, 10.9, LOOKS),
    crouch: at("right", 6, "bottom", 11, 9.9, MIXED),
    fire: at("right", 19, "bottom", 20, 9.6, LOOKS),
    reload: at("right", 18, "bottom", 6, 7.3, TAPS),
  },
};

/** Under "More", for as long as it is open. `x`: the button nearest to the edge. */
const moreFrom = (x: number): TouchLayout => ({
  guns: at("right", x + 22, "top", 14.6, 10.2, TAPS),
  view: at("right", x + 11, "top", 14.6, 10.2, TAPS),
  inspect: at("right", x, "top", 14.6, 10.2, TAPS),
});
const MORE_BUTTONS = moreFrom(22.4);
/** Beside the sight, which is up there. */
const MORE_BUTTONS_OF_FOUR = moreFrom(29.8);
export const MORE_PLACES = Object.keys(MORE_BUTTONS) as readonly TouchPlace[];

export const getMoreButtons = ({ layout }: Pick<TouchSettings, "layout">): TouchLayout =>
  layout === "four" ? MORE_BUTTONS_OF_FOUR : MORE_BUTTONS;

/** `high`: the height of the glass in millimetres of the layout. */
export function getTouchLayout({ layout, own }: TouchSettings, high = Number.POSITIVE_INFINITY): TouchLayout {
  if (layout === "two" || layout === "three" || layout === "four") {
    const ready = READY_LAYOUTS[layout];
    return high < LOW_BELOW[layout] ? { ...ready, lookAround: LOW_EYES[layout] } : ready;
  }
  return own[layout] ?? READY_LAYOUTS.two;
}
