import { type GlassArea, type Placed, placeSpot } from "../../../sim/input/touch/layout";
import {
  getSizeLimits, type ReadyLayout, TOUCH_LIMITS, type TouchButton, type TouchLayout, type TouchPlace, type TouchSettings,
} from "../../settings/touch/touch-settings";

/** The ready layouts as data: millimetres from the edges of the safe area. His own ones are in his settings (phone/editor/). */

type Side = "left" | "right";
type Edge = "top" | "bottom";
type Rest = Partial<Pick<TouchButton, "look" | "press">>;

const at = (fromX: Side, x: number, fromY: Edge, y: number, size: number, rest: Rest = {}): TouchButton =>
  ({ fromX, x, fromY, y, size, opacity: 1, look: false, press: "hold", ...rest });

const LOOKS: Rest = { look: true };
const TAPS: Rest = { press: "tap" };
const MIXED: Rest = { press: "mixed" };
const SIGHT: Rest = { look: true, press: "mixed" };
const STRIKES: Rest = { look: true, press: "tap" };

/**
 * The eye button. It is pressed and then slid, to both sides: so it stands far enough from the edge for a thumb to
 * go right as well. On a glass lower than `LOW_BELOW` (millimetres; a browser with its bars) there is no room up there.
 */
const EYE_SIZE = 8.6;
const LOW_BELOW = { two: 50, three: 50, four: 53 };
const LOW_EYES: Record<ReadyLayout, TouchButton> = {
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

export const READY_LAYOUTS: Record<ReadyLayout, TouchLayout> = {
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
    // Between them, on the way of the thumb from jump and off that from fire to the sight.
    melee: at("right", 24.6, "bottom", 14.8, 8, STRIKES),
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
    melee: at("right", 24.8, "bottom", 16, 8, STRIKES),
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
    // The thumb's: the finger that jumps is up there. Clear of the guns also with large buttons on a small phone.
    melee: at("right", 27.7, "bottom", 11.8, 7.6, STRIKES),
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
/** So far apart, and so far from the button that opens them, in a layout of his own. */
const SHEET = { apart: 11, away: 10 };

/** The sheet of a layout. In one of his own it hangs on its button, and what he has put on the glass is not in it. */
export function getMoreButtons(touch: Pick<TouchSettings, "layout" | "own">): TouchLayout {
  if (isReady(touch.layout)) return touch.layout === "four" ? MORE_BUTTONS_OF_FOUR : MORE_BUTTONS;
  const layout = getTouchLayout(touch);
  const { more } = layout;
  if (!more) return {};
  const left = (Object.entries(MORE_BUTTONS) as [TouchPlace, TouchButton][]).filter(([place]) => !layout[place]);
  const first = Math.max(6, more.x - ((left.length - 1) * SHEET.apart) / 2);
  return Object.fromEntries(left.map(([place, button], at) => {
    // The first one is furthest to the left.
    const step = more.fromX === "left" ? at : left.length - 1 - at;
    return [place, { ...button, fromX: more.fromX, x: first + step * SHEET.apart, fromY: more.fromY, y: more.y + SHEET.away }];
  }));
}

const isReady = (layout: TouchSettings["layout"]): layout is ReadyLayout => layout in READY_LAYOUTS;

/** `high`: the height of the glass in millimetres of the layout; on a low one the eye stands elsewhere. */
export function getTouchLayout({ layout, own }: Pick<TouchSettings, "layout" | "own">, high = Number.POSITIVE_INFINITY): TouchLayout {
  if (!isReady(layout)) return own[layout] ?? getTouchLayout({ layout: "two", own }, high);
  const ready = READY_LAYOUTS[layout];
  return high < LOW_BELOW[layout] ? { ...ready, lookAround: LOW_EYES[layout] } : ready;
}

/** How clearly a button is seen, 0 to 1. */
export function getSeenShare(touch: Pick<TouchSettings, "layout" | "own" | "opacity">, place: TouchPlace): number {
  const own = getTouchLayout(touch)[place]?.opacity ?? 1;
  const [least, most] = TOUCH_LIMITS.opacity;
  return Math.min(most, Math.max(least, place === "plates" ? own : own * touch.opacity));
}

/** The plates of the guns, millimetres: the one of the last gun in the hands is wide. They keep their sides. */
const PLATE = { wide: 21.5, small: 14, high: 7.6, gap: 1, bottom: 0.2 };
/** What stands left and right of them on the lower edge. */
const PLATES_FROM = { left: 25, right: 32.7 };
export const PLATES_SIZE = PLATE.high;

/** Both plates as one place: in the middle of the lower edge, or where he has put them. */
export function placePlates(area: GlassArea, perMm: number, { layout, own, mirror }: Pick<TouchSettings, "layout" | "own" | "mirror">): Placed<"plates"> {
  const spot = getTouchLayout({ layout, own }).plates;
  const [least, most] = getSizeLimits("plates");
  const high = Math.min(most, Math.max(least, spot?.size ?? PLATE.high));
  const halfH = (high * perMm) / 2;
  const halfW = ((PLATE.wide + PLATE.gap + PLATE.small) / PLATE.high) * halfH;
  if (spot) {
    // Placed like a button, and then kept on the glass with its true width.
    const { x, y } = placeSpot("plates", { ...spot, size: 0 }, area, perMm, mirror);
    return {
      place: "plates", halfW, halfH, round: false,
      x: Math.min(area.right - halfW, Math.max(area.left + halfW, x)), y: Math.min(area.bottom - halfH, Math.max(area.top + halfH, y)),
    };
  }
  const { left, right } = PLATES_FROM;
  const from = area.left + (mirror ? right : left) * perMm;
  const to = area.right - (mirror ? left : right) * perMm;
  return { place: "plates", x: (from + to) / 2, y: area.bottom - PLATE.bottom * perMm - halfH, halfW, halfH, round: false };
}

/** On a map without guns: back to the checkpoint, and from the start. In the place of the plates. */
export function splitRunPlates({ x, y, halfW, halfH }: Placed<"plates">): Placed<"reload" | "reset">[] {
  const half = halfW - (PLATE.gap / PLATE.high) * halfH;
  const back = half * 0.56;
  return [
    { place: "reload", x: x - halfW + back, y, halfW: back, halfH, round: false },
    { place: "reset", x: x + halfW - (half - back), y, halfW: half - back, halfH, round: false },
  ];
}

export function splitPlates({ x, y, halfW, halfH }: Placed<"plates">, isShort: boolean): Placed<"longGun" | "shortGun">[] {
  const scale = halfH / PLATE.high;
  const long = (isShort ? PLATE.small : PLATE.wide) * scale;
  const short = (isShort ? PLATE.wide : PLATE.small) * scale;
  return [
    { place: "longGun", x: x - halfW + long, y, halfW: long, halfH, round: false },
    { place: "shortGun", x: x + halfW - short, y, halfW: short, halfH, round: false },
  ];
}
