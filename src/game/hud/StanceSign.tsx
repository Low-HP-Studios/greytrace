import { memo, useState } from "react";
import { gameNow } from "../game-clock";
import { KeyPrint } from "./KeyPrint";
import { useDevice } from "../input/hands";
import { useStance, useWalkOn } from "./loadout-hud-store";
import { type SlideWait, useSlideWait } from "./slide-wait";
import type { Stance } from "./stance";
import "./stance-sign.css";

/** Our own figures, heading right: legs and arms as strokes, the trunk as a thick one. */
const FIGURES: Record<Stance, { head: [x: number, y: number]; trunk: string; legs: string; arms: string }> = {
  // From the front, at rest: the only one that is the same on both sides.
  stand: {
    head: [28, 8],
    trunk: "M28 20.5V31",
    legs: "M25.2 33 23.6 52.5M30.8 33 32.4 52.5",
    arms: "M21.6 19.5 18.6 26 18 33M34.4 19.5 37.4 26 38 33",
  },
  // Upright, a short step, arms hanging.
  walk: {
    head: [28.5, 8],
    trunk: "M28 20.5 27.5 30",
    legs: "M28.5 33 32 42.5 36.5 52.5M26.5 33 25 43 18.5 51.5",
    arms: "M31 19.5 34.5 26.5 38.5 31.5M25 19.5 21.5 26.5 20 33",
  },
  // Leaning in, a knee high, a foot thrown back, elbows bent.
  run: {
    head: [37, 8.5],
    trunk: "M32 20 26.5 30",
    legs: "M28 32.5 39.5 36 38 47.5M25 33 20.5 43.5 7.5 45",
    arms: "M34.5 19.5 40 28 48.5 23.5M28.5 18 17.5 19.5 14 28.5",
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
const WORDS: Record<Stance, string> = {
  stand: "Stand",
  walk: "Walk",
  run: "Run",
  crouch: "Crouch",
  slide: "Slide",
};
/** The same strokes, wide and faint to narrow and dark, are the soft shadow: a CSS filter could freeze its first frame. */
const LAYERS = ["shade-4", "shade-3", "shade-2", "shade-1", "body"] as const;

/** Fills until the next slide has its push again; the browser moves it. One that grows keeps its place. */
function SlideLine({ wait: { startedAt, durationMs } }: { wait: SlideWait }) {
  const [elapsed] = useState(() => gameNow() - startedAt);
  return (
    <span className="stance-sign__line">
      <i style={{ animationDuration: `${durationMs}ms`, animationDelay: `${-elapsed}ms` }} />
    </span>
  );
}

/**
 * What the player's body does, lower left, without a ground: the figures carry
 * their own dark edge. A change shows at once. Crouch, slide and the walk key
 * also say their word for a moment; walk is a toggle, so its key stays beside
 * the figure for as long as it is on, also while standing still. The line under
 * the feet is the wait for the next pushed slide.
 */
export const StanceSign = memo(function StanceSign({ walkKey }: { walkKey: string }) {
  // A stick walks as slowly as it is pushed.
  const hasKeys = useDevice() === "mouse";
  const stance = useStance();
  const low = stance === "crouch" || stance === "slide";
  const walkOn = useWalkOn() && !low;
  const slideWait = useSlideWait();
  const word = low ? WORDS[stance] : walkOn ? WORDS.walk : null;
  // Back from the pause menu nothing has changed: no word is said again.
  const [known, setKnown] = useState(word);
  if (known !== null && known !== word) setKnown(null);
  return (
    <div className="stance-sign" data-stance={stance} role="img" aria-label={WORDS[stance]}>
      {STANCES.map((id) => {
        const { head, trunk, legs, arms } = FIGURES[id];
        return (
          <svg key={id} className={`stance-sign__${id}${id === stance ? " is-on" : ""}`} viewBox="0 0 56 56">
            {LAYERS.map((layer) => (
              <g key={layer} className={`stance-sign__${layer}`}>
                <circle className="head" cx={head[0]} cy={head[1]} r="5.6" />
                <path className="trunk" d={trunk} />
                <path className="legs" d={legs} />
                <path className="arms" d={arms} />
              </g>
            ))}
          </svg>
        );
      })}
      {slideWait ? <SlideLine key={slideWait.startedAt} wait={slideWait} /> : null}
      <span className="stance-sign__note">
        {walkOn && hasKeys && walkKey !== "" ? <kbd><KeyPrint code={walkKey} /></kbd> : null}
        {word && word !== known ? <em key={word}>{word}</em> : null}
      </span>
    </div>
  );
});
