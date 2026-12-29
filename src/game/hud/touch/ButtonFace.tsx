import type { CSSProperties } from "react";
import type { Placed } from "../../../sim/input/touch/layout";
import type { GlassPlace } from "../../input/touch/touch-play";
import { TouchIcon } from "./touch-icons";

/** How a button on the glass looks, in play and in the editor of the layouts (phone/editor/). */

/** Under the pictures of the sheet. */
const WORDS: Partial<Record<GlassPlace, string>> = { guns: "Guns", view: "Camera", inspect: "Inspect" };

/** The ground of a button, as round as the place where a finger counts: see-through, with a light line and a dark one round it, for sand and for sky. */
export const Ground = () => (
  <svg className="touch-ground" viewBox="0 0 100 100">
    <circle className="edge" cx="50" cy="50" r="50" />
    <circle className="face" cx="50" cy="50" r="50" />
  </svg>
);

export function ButtonFace({ place, withWord }: { place: GlassPlace; withWord: boolean }) {
  const word = withWord ? WORDS[place] : undefined;
  return (
    <>
      <Ground />
      <TouchIcon place={place} />
      {word ? <b className="touch-word">{word}</b> : null}
    </>
  );
}

export const boxOf = ({ x, y, halfW, halfH }: Placed<unknown>): CSSProperties =>
  ({ left: x - halfW, top: y - halfH, width: halfW * 2, height: halfH * 2 });
