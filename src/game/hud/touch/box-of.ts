import type { CSSProperties } from "react";
import type { Placed } from "../../../sim/input/touch/layout";

/** The box of a button on the glass, as a style. */
export const boxOf = ({ x, y, halfW, halfH }: Placed<unknown>): CSSProperties =>
  ({ left: x - halfW, top: y - halfH, width: halfW * 2, height: halfH * 2 });
