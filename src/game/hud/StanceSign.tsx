import { memo, useState } from "react";
import { gameNow } from "../game-clock";
import { KeyPrint } from "./KeyPrint";
import { useDevice } from "../input/hands";
import { useStance, useWalkOn } from "./loadout-hud-store";
import { type SlideWait, useSlideWait } from "./slide-wait";
import type { Stance } from "./stance";
import { FIGURES } from "./stance-figures";
import "./stance-sign.css";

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
