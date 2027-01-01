import { useEffect, useRef } from "react";
import { useDevice } from "../input/hands";
import { subscribeBoosts } from "./boost-events";
import { setBoostSign } from "./boost-sign";
import type { BoostGrade as Grade } from "./boost-timing";
import { KeyPrint } from "./KeyPrint";
import { ActionPrint } from "./PadPrint";
import "./boost-mark.css";

/**
 * The boost off a ledge, one sign round the crosshair: two arcs close onto their
 * marks and meet when jump has to be pressed (boost-timing.ts, boost-sign.ts),
 * a word under them says what came of it, and a perfect one has streaks at the
 * edges of the picture. Like the hit marks it goes past React. The arcs are
 * written by the frame loop, what follows a press belongs to the browser.
 */

const WORDS: Record<Grade, string> = { early: "Early", good: "Good", perfect: "Perfect", late: "Late" };
const GRADES = Object.keys(WORDS) as Grade[];
const MARK_MS: Record<Grade, number> = { early: 480, good: 620, perfect: 850, late: 480 };
/** The arcs spring out as he is thrown. */
const POP_MS = 240;
const POP: Partial<Record<Grade, number>> = { good: 1.15, perfect: 1.4 };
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
    {grade === "good" || grade === "perfect" ? <Chevrons /> : null}
    <span>{WORDS[grade]}</span>
  </>
);

/** An arc of 32 degrees up and down from the side, on a ring of radius 45. */
const ARC = { left: "M-38.2 -23.8A45 45 0 0 0 -38.2 23.8", right: "M38.2 -23.8A45 45 0 0 1 38.2 23.8" } as const;

const Arcs = ({ side }: { side?: keyof typeof ARC }) => {
  const d = side ? ARC[side] : `${ARC.left}${ARC.right}`;
  return (
    <svg className={side ? "boost-arc" : "boost-marks"} data-side={side} viewBox="-50 -50 100 100" aria-hidden="true">
      <path className="edge" d={d} />
      <path className="core" d={d} />
    </svg>
  );
};

const Ring = () => (
  <>
    <Arcs />
    <Arcs side="left" />
    <Arcs side="right" />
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
      {GRADES.map((grade) => (
        <div key={grade} className={`boost-mark is-${grade}`}><BoostShape grade={grade} /></div>
      ))}
      {(["coming", "perfect"] as const).map((stage) => (
        <div key={stage} className="boost-sign" data-stage={stage}><div className="boost-ring"><Ring /></div></div>
      ))}
      <div ref={streaks} className="boost-streaks"><Streaks /></div>
    </div>
  );
}

/** `jumpKey`: for those who have not done it yet, it stands under the arcs. */
export function BoostMark({ jumpKey }: { jumpKey: string }) {
  const isTouch = useDevice() === "touch";
  const ring = useRef<HTMLDivElement | null>(null);
  const marks = useRef<Partial<Record<Grade, HTMLDivElement | null>>>({});
  const streaks = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let running: Animation[] = [];
    const stop = subscribeBoosts((grade) => {
      for (const animation of running) animation.cancel();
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
      const edge = grade === "perfect" && streak(streaks.current, 0.55);
      const size = POP[grade];
      const pop = size && !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
        ring.current?.animate([{ transform: "scale(1)" }, { transform: `scale(${size})` }], { duration: POP_MS, easing: "cubic-bezier(0.1, 0.8, 0.3, 1)" });
      running = [mark, edge, pop].filter((animation): animation is Animation => !!animation);
    });
    return () => {
      stop();
      for (const animation of running) animation.cancel();
    };
  }, []);

  return (
    <>
      <div ref={streaks} className="boost-streaks"><Streaks /></div>
      <div ref={setBoostSign} className="boost-sign" style={{ visibility: "hidden" }} aria-hidden="true">
        <div ref={ring} className="boost-ring"><Ring /></div>
        <div className="boost-key">
          {isTouch ? "Jump" : <ActionPrint action="jump"><kbd><KeyPrint code={jumpKey} /></kbd></ActionPrint>}
        </div>
      </div>
      {GRADES.map((grade) => (
        <div key={grade} ref={(element) => { marks.current[grade] = element; }} className={`boost-mark is-${grade}`}>
          <BoostShape grade={grade} />
        </div>
      ))}
    </>
  );
}
