import type { CSSProperties } from "react";
import type { PadParts } from "./draw-pad";
import { buttonSign, type ButtonPlace, type PadInfo, PLACES } from "./names";

/** Where the parts of the picture stand, in its own units. */
const SIZE = { width: 640, height: 300 };
const FLAT = ["l1", "r1", "view", "menu"];
const AT: Record<Exclude<ButtonPlace, "l2" | "r2" | "l3" | "r3">, readonly [x: number, y: number, width: number]> = {
  l1: [70, 62, 96], r1: [474, 62, 96],
  view: [262, 112, 52], menu: [326, 112, 52],
  north: [492, 104, 46], west: [440, 148, 46], east: [544, 148, 46], south: [492, 192, 46],
  up: [102, 104, 46], left: [50, 148, 46], right: [154, 148, 46], down: [102, 192, 46],
};
const STICKS = [["l3", 226, 226], ["r3", 414, 226]] as const;
const STICK_RADIUS = 44;
const PULLS = [["l2", 70], ["r2", 474]] as const;

const place = (x: number, y: number, width: number, height: number): CSSProperties => ({
  left: `${(x / SIZE.width) * 100}%`, top: `${(y / SIZE.height) * 100}%`,
  width: `${(width / SIZE.width) * 100}%`, height: `${(height / SIZE.height) * 100}%`,
});

/** Our own picture of a controller: each button fills as far as it is pressed. */
export function PadPicture({ pad, parts }: { pad: PadInfo; parts: PadParts }) {
  const button = (key: ButtonPlace) => (element: HTMLElement | null) => { parts.buttons[key] = element; };
  const word = (key: "l2" | "r2" | "l3" | "r3") => (element: HTMLElement | null) => { parts.words[key] = element; };
  return (
    <div className="pad-picture" style={{ aspectRatio: `${SIZE.width} / ${SIZE.height}` }}>
      {PULLS.map(([key, x]) => (
        <div key={key} className="pad-pull" style={place(x, 14, 96, 38)} ref={button(key)}>
          <span className="pad-fill" />
          {key === "r2" ? <span className="pad-fire-line" ref={(element) => { parts.fireLine = element; }} /> : null}
          <b>{buttonSign(key, pad.id)}</b> <span className="pad-number" ref={word(key)}>0%</span>
        </div>
      ))}
      {PLACES.map((key) => key in AT ? (
        <div
          key={key}
          className={`pad-button${FLAT.includes(key) ? " is-flat" : ""}`}
          style={place(...AT[key as keyof typeof AT], FLAT.includes(key) ? 28 : 40)}
          ref={button(key)}
        >
          <span className="pad-fill" />
          <b>{buttonSign(key, pad.id)}</b>
        </div>
      ) : null)}
      {STICKS.map(([key, x, y], index) => (
        <div key={key}>
          <div
            className="pad-stick" ref={button(key)}
            style={place(x - STICK_RADIUS, y - STICK_RADIUS, 2 * STICK_RADIUS, 2 * STICK_RADIUS)}
          >
            <span className="pad-dot" ref={(element) => { parts.sticks[index] = element; }} />
          </div>
          <div className="pad-stick-word" style={place(x - 60, y + STICK_RADIUS + 4, 120, 22)} ref={word(key)}>at rest</div>
        </div>
      ))}
    </div>
  );
}
