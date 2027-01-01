import type { Room } from "../inspector/live-view";

/** A phone with all the bars of its browser: there the model stands between the three parts and its name. The same height is in phone.css. */
const TINY_GLASS = 300;
/** A small phone; in phone.css, too. */
export const NARROW_GLASS = 843;

export const getRoomHere = (isLowGlass: boolean, room: Room, low: Room, tiny: Room): Room =>
  !isLowGlass ? room : window.innerHeight > TINY_GLASS ? low : tiny;
