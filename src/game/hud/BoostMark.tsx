import { useEffect, useRef } from "react";
import { subscribeBoosts } from "./boost-events";
import "./boost-mark.css";

/**
 * The boost off a ledge, seen at once: two strokes and a word under the
 * crosshair, and for a perfect one streaks at the edges of the picture. Like
 * the hit marks it goes past React, and the animations belong to the browser.
 */

const WORDS = { good: "Good", perfect: "Perfect" } as const;
type Grade = keyof typeof WORDS;
const MARK_MS: Record<Grade, number> = { good: 620, perfect: 850 };
const STREAK_MS = 480;

/** Angle and length of each streak, as drawn on 1600 x 900: none at the top and bottom middle, where signs and the sight are. */
const STREAKS = [-34, -22, -12, -3, 7, 17, 28, 146, 158, 169, 178, 188, 199, 211].map((degrees, i) => {
  const [x, y] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const from = 560 + ((i * 53) % 90);
  const to = from + 190 + ((i * 37) % 110);
  // Thin toward the middle, wide outside.
  const wide = 2.2 + (i % 3);
  const at = (far: number, aside: number) => `${(800 + x * far - y * aside).toFixed(1)} ${(450 + y * far + x * aside).toFixed(1)}`;
  return `M${at(from, 0)}L${at(to, wide)}L${at(to, -wide)}Z`;
}).join("");

function Chevrons() {
  return (
    <svg viewBox="-12 -11 24 20" aria-hidden="true">
      {["edge", "core"].map((look) => (
        <g key={look} className={look}>
          <path d="M-8 6L0 -1L8 6" />
          <path className="is-second" d="M-8 -1L0 -8L8 -1" />
        </g>
      ))}
    </svg>
  );
}

const BoostShape = ({ grade }: { grade: Grade }) => (
  <>
    <Chevrons />
    <span>{WORDS[grade]}</span>
  </>
);

const Streaks = () => (
  <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path d={STREAKS} />
  </svg>
);

const streak = (element: HTMLElement | null, most: number) => element?.animate(
  [
    { opacity: 0, transform: "scale(0.94)", visibility: "visible", easing: "ease-out" },
    { opacity: most, transform: "scale(1.02)", visibility: "visible", offset: 0.25 },
    { opacity: 0, transform: "scale(1.22)", visibility: "visible" },
  ],
  { duration: STREAK_MS },
);

/**
 * Drawn once in the menu, too faint to see, so that the first boost costs no
 * long frame. The streaks have to move for it: standing, they are drawn another way.
 */
export function BoostMarkAhead() {
  const streaks = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const moved = streak(streaks.current, 0.01);
    return () => moved?.cancel();
  }, []);
  return (
    <div className="boost-ahead" aria-hidden="true">
      {(["good", "perfect"] as const).map((grade) => (
        <div key={grade} className={`boost-mark is-${grade}`}><BoostShape grade={grade} /></div>
      ))}
      <div ref={streaks} className="boost-streaks"><Streaks /></div>
    </div>
  );
}

export function BoostMark() {
  const marks = useRef<Partial<Record<Grade, HTMLDivElement | null>>>({});
  const streaks = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let running: Animation[] = [];
    const stop = subscribeBoosts((perfect) => {
      for (const animation of running) animation.cancel();
      const grade = perfect ? "perfect" : "good";
      const at = (up: number, scale: number) => `translate(-50%, ${up}px) scale(${scale})`;
      const mark = marks.current[grade]?.animate(
        [
          { opacity: 0, transform: at(10, 0.8), visibility: "visible", easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" },
          { opacity: 1, transform: at(0, 1), visibility: "visible", offset: 0.14 },
          { opacity: 1, transform: at(0, 1), visibility: "visible", offset: 0.55, easing: "ease-in" },
          { opacity: 0, transform: at(-8, 1), visibility: "visible" },
        ],
        { duration: MARK_MS[grade] },
      );
      const edge = perfect && streak(streaks.current, 0.55);
      running = [mark, edge].filter((animation): animation is Animation => !!animation);
    });
    return () => {
      stop();
      for (const animation of running) animation.cancel();
    };
  }, []);

  return (
    <>
      <div ref={streaks} className="boost-streaks"><Streaks /></div>
      {(["good", "perfect"] as const).map((grade) => (
        <div key={grade} ref={(element) => { marks.current[grade] = element; }} className={`boost-mark is-${grade}`}>
          <BoostShape grade={grade} />
        </div>
      ))}
    </>
  );
}
