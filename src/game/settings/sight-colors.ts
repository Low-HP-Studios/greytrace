import type { SightColor } from "../types";
import { CROSSHAIR_COLOR_HEX } from "./crosshair-colors";

/** The colours of the marks in the sights: lime, which no suit and no part of the range has, and the crosshair's. */
export const SIGHT_COLOR_HEX: Record<SightColor, string> = {
  lime: "#b6ff3c",
  ...CROSSHAIR_COLOR_HEX,
};

export const SIGHT_COLOR_OPTIONS = Object.keys(SIGHT_COLOR_HEX) as SightColor[];
