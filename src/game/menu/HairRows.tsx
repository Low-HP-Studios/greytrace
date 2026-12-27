import { type CSSProperties, type FocusEvent, useEffect, useRef } from "react";
import { hands } from "../input/hands";
import type { SuitChoice } from "../suits/catalog";
import { HAIR_COLORS, HAIR_STYLES, type HairColor, type HairStyle } from "../suits/hair-catalog";
import { Tiles } from "./Choices";

/** The mouse has to stay this long, or the picture would jump to the head on its way to the rows below. */
const DWELL_MS = 160;

/** The sun makes a color look this much lighter on the head. */
const SUNLIT = 1.45;
const lift = (hex: string) =>
  `rgb(${[1, 3, 5].map((at) => Math.min(255, Math.round(parseInt(hex.slice(at, at + 2), 16) * SUNLIT))).join()})`;
/** Tips and roots. A soft gradient or a filter would hold up the page for 60 ms at its first drawing; flat fields do not. */
const getColorStyle = ({ root, main }: HairColor): CSSProperties => ({
  backgroundImage: `linear-gradient(115deg, ${lift(main)} 0 72%, ${lift(root)} 72% 100%)`,
});

/** Hair and its color. `onHair` tells whether the mouse or the keyboard is on them: the page then shows the head without a hat. */
export function HairRows({ suit, hiddenBy, getStyle, onLook, onPick, onHair }: {
  suit: SuitChoice;
  /** What is worn over it: "Hat" or "Hood". */
  hiddenBy: string | null;
  getStyle: (style: HairStyle) => CSSProperties | undefined;
  onLook: (suit: SuitChoice | null) => void;
  onPick: (suit: SuitChoice) => void;
  onHair: (on: boolean) => void;
}) {
  const on = useRef({ mouse: false, keys: false });
  const timer = useRef(0);
  const rows = useRef<HTMLDivElement>(null);
  const change = (part: Partial<{ mouse: boolean; keys: boolean }>) => {
    Object.assign(on.current, part);
    window.clearTimeout(timer.current);
    if (on.current.mouse || on.current.keys) timer.current = window.setTimeout(() => onHair(true), DWELL_MS);
    else onHair(false);
  };
  const latest = useRef(change);
  useEffect(() => {
    latest.current = change;
  });
  useEffect(() => {
    // Whoever takes the mouse leaves the focus of the controller behind. A key says so by itself.
    const stop = hands.onDevice(() =>
      latest.current({ keys: hands.device === "pad" && rows.current !== null && rows.current.contains(document.activeElement) }));
    return () => {
      stop();
      window.clearTimeout(timer.current);
    };
  }, []);
  const bald = suit.hair === "none";
  return (
    <div
      ref={rows}
      className="gt-hair-rows"
      onPointerEnter={() => change({ mouse: true })}
      onPointerLeave={() => change({ mouse: false })}
      // Not after a click, which leaves the focus here when the mouse has gone.
      onFocus={(event: FocusEvent<HTMLElement>) =>
        (hands.device === "pad" || event.target.matches(":focus-visible")) && change({ keys: true })}
      onKeyDown={() => change({ keys: true })}
      onBlur={(event) => event.currentTarget.contains(event.relatedTarget) || change({ keys: false })}
    >
      <Tiles
        name="Hair"
        kind="hair"
        options={HAIR_STYLES}
        current={suit.hair}
        note={hiddenBy && !bald ? `The ${hiddenBy.toLowerCase()} hides most of it` : null}
        getStyle={getStyle}
        onPick={({ id }) => onPick({ ...suit, hair: id })}
        onLook={(entry) => onLook(entry && { ...suit, hair: entry.id })}
      />
      <Tiles
        name="Hair color"
        kind="hair-color"
        options={HAIR_COLORS}
        current={suit.hairColor}
        disabled={bald}
        getStyle={getColorStyle}
        onPick={({ id }) => onPick({ ...suit, hairColor: id })}
        onLook={(entry) => onLook(entry && { ...suit, hairColor: entry.id })}
      />
    </div>
  );
}
