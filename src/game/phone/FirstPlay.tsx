import { useEffect, useRef } from "react";
import { useFocusLayer } from "../input/focus/use-focus-layer";
import type { TouchSettings } from "../settings/touch/touch-settings";
import { TILTS, useTiltChoice } from "../settings/touch/use-tilt-choice";
import { closeOnBack } from "./close-on-back";
import "./first-play.css";

/** Where the fingers lie on the glass, in shares of it. */
const HOLDS = [
  { value: "two", name: "Two thumbs", what: "Easiest to start with", fingers: [[17, 76], [83, 76]] },
  { value: "three", name: "Three fingers", what: "Left first finger fires", fingers: [[17, 76], [83, 76], [12, 20]] },
  { value: "four", name: "Four fingers", what: "Both first fingers on top", fingers: [[17, 76], [83, 76], [12, 20], [88, 20]] },
] as const;

/** Before the very first play by touch, asked once (`settings.touch.asked`). All of it can be changed in the settings. */
export default function FirstPlay({ touch, onChange, onPlay, onBack }: {
  touch: TouchSettings;
  onChange: (part: Partial<TouchSettings>) => void;
  /** Runs inside the tap: the browser only then gives fullscreen. */
  onPlay: () => void;
  /** The phone's own back: to the menu, and it is asked again at the next Play. */
  onBack: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const tilt = useTiltChoice(touch.tilt, onChange);
  useFocusLayer({ id: "first-play", level: 3, root: () => root.current, start: ".gt-play" }, true);
  useEffect(() => root.current?.focus(), []);
  useEffect(() => closeOnBack(onBack), [onBack]);
  return (
    <div ref={root} className="gt-first" role="dialog" aria-modal="true" aria-labelledby="gt-first-title" tabIndex={-1}>
      <header>
        <h1 id="gt-first-title" className="gt-display">How do you hold your phone?</h1>
        <p>Asked once. In the settings you can change it, and move every button.</p>
      </header>
      <div className="gt-first-holds" role="group" aria-label="Fingers">
        {HOLDS.map(({ value, name, what, fingers }) => (
          <button
            key={value} type="button" aria-pressed={touch.layout === value}
            className={`gt-first-hold${touch.layout === value ? " is-on" : ""}`} onClick={() => onChange({ layout: value })}
          >
            <span className="gt-first-glass" aria-hidden="true">
              {fingers.map(([x, y]) => <i key={`${x} ${y}`} style={{ left: `${x}%`, top: `${y}%` }} />)}
            </span>
            <b className="gt-display">{name}</b>
            <span>{what}</span>
          </button>
        ))}
      </div>
      <div className="gt-first-tilt" role="group" aria-label="Tilt to aim">
        <h2>Tilt to aim</h2>
        <div className="gt-first-choices">
          {TILTS.map(({ value, label }) => (
            <button
              key={value} type="button" aria-pressed={touch.tilt === value}
              className={touch.tilt === value ? "is-on" : undefined} onClick={() => tilt.pick(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <p role={tilt.hasTrouble ? "alert" : undefined} className={tilt.hasTrouble ? "is-trouble" : undefined}>{tilt.hint}</p>
      </div>
      <button type="button" className="gt-play" onClick={onPlay}><span className="gt-play-label">Play</span></button>
    </div>
  );
}
