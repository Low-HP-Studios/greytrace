import type { ReactNode } from "react";
import type { GlassPlace } from "../../input/touch/touch-play";
import { type Figure, FIGURES } from "../stance-figures";

/** Our own pictures on the buttons, on the field of 56 x 56 that the stance figures have. */

const JUMP: Figure = {
  head: [31, 7],
  trunk: "M29 18.5 27 28",
  legs: "M28.5 30.5 39 32 36.5 42M25.5 31 22 41 13 44.5",
  arms: "M32 17.5 40 14 43 5.5M25.5 17.5 17 21 13 14",
};

const Person = ({ figure: { head, trunk, legs, arms }, className }: { figure: Figure; className?: string }) => (
  <g className={className}>
    <circle className="full" cx={head[0]} cy={head[1]} r="5.6" />
    <path strokeWidth="10" d={trunk} />
    <path strokeWidth="6" d={legs} />
    <path strokeWidth="4.4" d={arms} />
  </g>
);

export const Runner = () => <Person figure={FIGURES.run} />;

/** A wall and somebody leaning out behind it, to the right. */
const Peek = () => (
  <>
    <path className="full" opacity="0.55" d="M5 3h17v50H5z" />
    <circle className="full" cx="39" cy="14" r="7" />
    <path strokeWidth="11" d="M33.5 29 30 35" />
    <path strokeWidth="5" d="M38 28 51 26" />
    <path strokeWidth="6.5" d="M29.5 38V52" />
  </>
);

const Rounds = () => (
  <path
    className="full"
    d="M9 26q0-9 5-14 5 5 5 14v18H9zM23 22q0-9 5-14 5 5 5 14v26H23zM37 26q0-9 5-14 5 5 5 14v18H37z"
  />
);

const FIST = (
  <>
    <path
      className="full"
      d="M4 15q0-5 5-5t5 5v11H4zM16.7 12q0-5 5-5t5 5v14h-10zM29.3 12q0-5 5-5t5 5v14h-10zM42 15q0-5 5-5t5 5v11H42z"
    />
    <path className="full" d="M4 29h28q6 0 6 5.5T32 40H4zM41 29h11v6q0 8-7 11.5V54H14v-7.5Q8.5 45 6 43h27q8 0 8-8.5z" />
  </>
);

const ICONS: Partial<Record<GlassPlace, ReactNode>> = {
  fire: <Rounds />,
  fireLeft: <Rounds />,
  // With empty hands the same button is the heavy fist: larger strokes fly off what it hits.
  aim: (
    <>
      <g className="with-gun">
        <circle strokeWidth="4.6" cx="28" cy="25" r="17" />
        <circle className="full" cx="28" cy="25" r="4.2" />
        <path strokeWidth="4.6" d="M28 42v10M18 52h20M3 25h7M46 25h7" />
      </g>
      <g className="with-fists">
        <g transform="translate(6.5 15.5) scale(0.76)">{FIST}</g>
        <path strokeWidth="4.6" d="M28 2v8M10 5l4 7M46 5l-4 7" />
      </g>
    </>
  ),
  jump: <Person figure={JUMP} />,
  // While he sprints the same button slides.
  crouch: (
    <>
      <Person figure={FIGURES.crouch} className="on-foot" />
      <Person figure={FIGURES.slide} className="in-sprint" />
    </>
  ),
  peekLeft: <g transform="matrix(-1 0 0 1 56 0)"><Peek /></g>,
  peekRight: <Peek />,
  reload: (
    <>
      <path strokeWidth="4.6" d="M10 6h17l-1 13 6 30H16L10 20z" />
      <path strokeWidth="4" d="M17 27h9M19 36h9" />
      <path strokeWidth="4.6" d="M45 50V20M37 28l8-9 8 9" />
    </>
  ),
  // A fist: four fingers, the thumb across them, the wrist.
  melee: FIST,
  pause: <path strokeWidth="7" d="M20 14v28M36 14v28" />,
  more: <path className="full" d="M9 24h8v8H9zM24 24h8v8h-8zM39 24h8v8h-8z" />,
  // Two guns on their pegs.
  guns: (
    <>
      <path className="full" d="M4 12h38v5h10v3H42v2H22l-3 9h-7l2-9H4z" />
      <path className="full" d="M16 38h32v7H31l-3 8h-7l2-8h-7z" />
    </>
  ),
  // The camera behind his shoulder.
  view: (
    <>
      <circle className="full" cx="17" cy="16" r="6.5" />
      <path className="full" d="M6 47V34q0-9 11-9t11 9v13z" />
      <path strokeWidth="4.4" d="M35 19h13v11H35zM48 22l5-3v11l-5-3M36 40l6 6 6-6" />
    </>
  ),
  // An open hand.
  unarm: (
    <path strokeWidth="5.4" d="M17 33V15M25 30V8M33 30V9M41 32V15M17 32 9 26M17 31q0 19 13 19 11 0 11-18" />
  ),
  otherGun: (
    <>
      <path className="full" d="M8 22h34v8H25l-3 11h-8l2-11H8z" />
      <path strokeWidth="4.4" d="M12 13h30l-6-7M44 49H16l6 6" />
    </>
  ),
  // A target that stands up again.
  reset: (
    <>
      <circle className="full" cx="28" cy="29" r="6" />
      <path strokeWidth="4.8" d="M45 20A19 19 0 1 0 47 32M46 8v13H33" />
    </>
  ),
  // Steps up.
  botLevel: <path className="full" d="M7 36h10v14H7zM23 24h10v26H23zM39 10h10v40H39z" />,
  // An eye, and the two ways round.
  lookAround: (
    <>
      <path strokeWidth="4.4" d="M4 26q24-27 48 0-24 27-48 0z" />
      <circle className="full" cx="28" cy="26" r="7.4" />
      <path strokeWidth="4.4" d="M16 45l-7 4 7 5M40 45l7 4-7 5" />
    </>
  ),
  inspect: (
    <>
      <path className="full" d="M8 22h34v8H25l-3 11h-8l2-11H8z" />
      <path strokeWidth="4.4" d="M10 12q18-10 36 0M47 4v9h-9M46 47q-12 7-24 4" />
    </>
  ),
};

export const TouchIcon = ({ place }: { place: GlassPlace }) => (
  <svg className="touch-icon" viewBox="0 0 56 56">{ICONS[place]}</svg>
);
