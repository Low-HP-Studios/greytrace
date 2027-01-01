import { useEffect, useRef, useSyncExternalStore } from "react";
import { LAB_COURSE } from "../../sim/movement/lab-course";
import { gameNow } from "../game-clock";
import type { LabMove, LabReadout } from "../scene/lab/lab-meter";
import { formatLabTime, type LabHudState, setLabSpeedElement, useLabHud } from "../scene/lab/lab-store";
import { getPlaygroundHud, subscribePlaygroundHud } from "../scene/playground/playground-store";
import "./lab-hud.css";

const metres = (value: number) => `${value.toFixed(value < 3 ? 2 : 1)} m`;

const jumpNote = (jump: LabReadout["jump"]) => {
  if (!jump) return "";
  if (jump.bounces === 0) return `high, ${jump.far.toFixed(1)} m far`;
  return `high, ${jump.bounces} bounce${jump.bounces > 1 ? "s" : ""}`;
};

const ledgeNote = (ledge: LabReadout["ledge"]) => {
  if (!ledge) return "";
  if ("speed" in ledge) return ledge.perfect ? "perfect" : "good";
  return `${Math.max(0.01, Math.abs(ledge.missedS)).toFixed(2)} s too ${ledge.missedS > 0 ? "early" : "late"}`;
};

const bounceNote = ({ quality, lateS }: NonNullable<LabReadout["bounce"]>) =>
  quality >= 1 ? "perfect" : `${lateS.toFixed(2)} s late`;
const slideNote = ({ pushed }: NonNullable<LabReadout["slide"]>) => (pushed ? "with push" : "too soon, no push");

/** One line for the small readout: what the newest move was, and what it came to. */
function moveLine(move: LabMove | null, { jump, bounce, slide, turn, ledge }: LabReadout): [what: string, note: string] {
  if (move === "jump" && jump) return [`Jump ${metres(jump.far)}`, `${metres(jump.metres)} high`];
  if (move === "bounce" && bounce) return ["Wall bounce", bounceNote(bounce)];
  if (move === "slide" && slide) return [`Slide ${metres(slide.metres)}`, slideNote(slide)];
  if (move === "turn" && turn) return [`Air turn ${Math.round(turn.degrees)}°`, ""];
  if (move === "ledge" && ledge) return ["speed" in ledge ? `Boost ${ledge.speed.toFixed(1)} m/s` : "Boost", ledgeNote(ledge)];
  return ["-", ""];
}

/** The three times to beat; the ones `timeMs` is under are lit. */
function Goals({ timeMs }: { timeMs: number | null }) {
  return (
    <span className="lab-goals">
      Goals
      {LAB_COURSE.goalsS.map((seconds) => {
        const reached = timeMs !== null && timeMs < seconds * 1000;
        return <span key={seconds} className={reached ? "is-reached" : undefined}>{reached ? "✓ " : ""}{seconds} s</span>;
      })}
    </span>
  );
}

function CourseClockView({ course }: { course: LabHudState["course"] }) {
  const timeRef = useRef<HTMLSpanElement>(null);
  const running = course.status === "running";
  useEffect(() => {
    if (!running) return;
    let frame = 0;
    const tick = () => {
      if (timeRef.current) timeRef.current.textContent = formatLabTime(Math.max(0, gameNow() - course.startMs));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [course.startMs, running]);

  if (course.status === "idle") return null;
  const finished = course.status === "finished";
  return (
    <div className="lab-clock">
      <span className="lab-clock__label">{finished ? "Finish" : running ? "Course" : "Course: go"}</span>
      {running
        ? <span key="running" ref={timeRef} className="lab-clock__time" />
        : (
          <span key="still" className={`lab-clock__time${finished && course.newBest ? " is-best" : ""}`}>
            {formatLabTime(finished ? course.lastMs : 0)}
          </span>
        )}
      <span className="lab-clock__meta">
        {running ? <span>Gate {course.gate} of {LAB_COURSE.gates.length}</span> : null}
        <span>
          {finished && course.newBest
            ? "New best"
            : `Best ${course.bestMs === null ? "none yet" : formatLabTime(course.bestMs)}`}
        </span>
        {running ? null : <Goals timeMs={finished ? course.lastMs : course.bestMs} />}
      </span>
    </div>
  );
}

/**
 * The readout of the movement map: the station the player stands at, his speed
 * and his last move. `full` (testing content) is the table of all of them. It
 * gives its place to the open help list.
 */
export function LabHud({ full }: { full: boolean }) {
  const { active, stop, readout, lastMove, course } = useLabHud();
  const helpOpen = useSyncExternalStore(subscribePlaygroundHud, getPlaygroundHud).helpOpen;
  if (!active) return null;
  const { jump, bounce, slide, turn, ledge } = readout;
  const [move, note] = moveLine(lastMove, readout);
  return (
    <div className="lab-hud">
      <CourseClockView course={course} />
      <div className="lab-readout" hidden={helpOpen}>
        <div className="lab-readout__stop">
          {stop ? <><b>{stop.number}</b>{stop.name}</> : "MOVEMENT"}
        </div>
        <dl>
          <dt>Speed</dt>
          <dd><span ref={setLabSpeedElement}>0.0</span> m/s</dd>
          <dd className="lab-readout__note" />
          {full
            ? null
            : (
              <>
                <dt>Last</dt>
                <dd className="lab-readout__move">{move}<span className="lab-readout__note">{note}</span></dd>
              </>
            )}
        </dl>
        {full ? <dl>
          <dt>Jump</dt>
          <dd>{jump ? metres(jump.metres) : "-"}</dd>
          <dd className="lab-readout__note">{jumpNote(jump)}</dd>
          <dt>Bounce</dt>
          <dd>{bounce ? `${Math.round(bounce.quality * 100)}%` : "-"}</dd>
          <dd className="lab-readout__note">{bounce ? bounceNote(bounce) + (bounce.high ? ", high" : "") : ""}</dd>
          <dt>Slide</dt>
          <dd>{slide ? metres(slide.metres) : "-"}</dd>
          <dd className="lab-readout__note">{slide ? slideNote(slide) : ""}</dd>
          <dt>Air turn</dt>
          <dd>{turn ? `${Math.round(turn.degrees)}°` : "-"}</dd>
          <dd className="lab-readout__note">{turn ? `${turn.afterS.toFixed(2)} s after the jump` : ""}</dd>
          <dt>Boost</dt>
          <dd>{ledge && "speed" in ledge ? `${ledge.speed.toFixed(1)} m/s` : "-"}</dd>
          <dd className="lab-readout__note">{ledgeNote(ledge)}</dd>
        </dl> : null}
      </div>
    </div>
  );
}
