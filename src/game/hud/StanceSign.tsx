import { memo } from "react";
import { formatKeyCode } from "../settings-labels";
import { type Stance, useStance } from "./loadout-hud-store";
import "./stance-sign.css";

/** Our own figures, from the side and heading right: legs and arms as strokes, the trunk as a thick one. */
const FIGURES: Record<Stance, { head: [x: number, y: number]; trunk: string; legs: string; arms: string }> = {
  stand: {
    head: [28.5, 8],
    trunk: "M28 20.5 27.5 30",
    legs: "M29.3 33 30.5 43 30 52.5M25.8 33 25 43 22.5 52.5",
    arms: "M31.5 19.5 35 27 40 24.5",
  },
  walk: {
    head: [29.5, 8],
    trunk: "M28.5 20.5 27 30",
    legs: "M28.5 33 35 41.5 39.5 52M25.5 33 21 42.5 11.5 50.5",
    arms: "M31.5 19.5 35.5 27 41 25M25 19.5 19.5 27.5",
  },
  crouch: {
    head: [31.5, 20],
    trunk: "M28.5 31.5 23 40",
    legs: "M23.5 42 36.5 39.5 37.5 52.5M22 42.5 24.5 52.5 12 52.5",
    arms: "M32.5 31 38 34.5 43.5 31.5",
  },
  slide: {
    head: [13, 28.5],
    trunk: "M16.5 40 23.5 46.5",
    legs: "M26 48.5 38 49.5 52 52.5M26 47.5 35 38 41.5 45.5",
    arms: "M19 37 27.5 34.5M12 41.5 5 52",
  },
};
const STANCES = Object.keys(FIGURES) as Stance[];
const WORDS: Record<Stance, string> = { stand: "Stand", walk: "Walk", crouch: "Crouch", slide: "Slide" };

/**
 * How the player stands, bottom middle: quiet while standing or running, solid
 * otherwise. The figures differ in height and direction, so no colour is
 * needed. A change shows at once, with its word for a moment; walk is a toggle
 * and keeps its key in the corner for as long as it is on.
 */
export const StanceSign = memo(function StanceSign({ walkKey }: { walkKey: string }) {
  const stance = useStance();
  const key = walkKey === "" ? "" : formatKeyCode(walkKey);
  return (
    <div className={`stance-sign is-${stance}`} role="img" aria-label={WORDS[stance]}>
      {STANCES.map((id) => {
        const { head, trunk, legs, arms } = FIGURES[id];
        return (
          <svg key={id} className={`stance-sign__${id}${id === stance ? " is-on" : ""}`} viewBox="0 0 56 56">
            <circle cx={head[0]} cy={head[1]} r="5.6" />
            <path strokeWidth="10" d={trunk} />
            <path strokeWidth="6.2" d={legs} />
            <path strokeWidth="4.4" d={arms} />
          </svg>
        );
      })}
      {/* The corner beside the figure's head has room for a letter, not for "L-Shift". */}
      {stance === "walk" && key.length <= 2 ? <kbd>{key}</kbd> : null}
      {stance === "stand" ? null : <em key={stance}>{WORDS[stance]}</em>}
    </div>
  );
});
