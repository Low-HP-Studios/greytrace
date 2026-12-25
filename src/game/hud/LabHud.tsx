import { useEffect, useRef, useSyncExternalStore } from "react";
import { LAB_COURSE } from "../../sim/movement/lab-course";
import { gameNow } from "../game-clock";
import type { LabReadout } from "../scene/lab/lab-meter";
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
  if ("speed" in ledge) return "thrown on";
  return `${Math.max(0.01, Math.abs(ledge.missedS)).toFixed(2)} s too ${ledge.missedS > 0 ? "early" : "late"}`;
};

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
      </span>
    </div>
  );
}

/**
 * The readout of the movement lab (internal content): the station the player
 * stands at, his speed, and what his last jump, bounce and slide came to. It
 * gives its place to the open help list.
 */
export function LabHud() {
  const { active, stop, readout, course } = useLabHud();
  const helpOpen = useSyncExternalStore(subscribePlaygroundHud, getPlaygroundHud).helpOpen;
  if (!active) return null;
  const { jump, bounce, slide, turn, ledge } = readout;
  return (
    <div className="lab-hud">
      <CourseClockView course={course} />
      <div className="lab-readout" hidden={helpOpen}>
        <div className="lab-readout__stop">
          {stop ? <><b>{stop.number}</b>{stop.name}</> : "MOVEMENT LAB"}
        </div>
        <dl>
          <dt>Speed</dt>
          <dd><span ref={setLabSpeedElement}>0.0</span> m/s</dd>
          <dd className="lab-readout__note" />
          <dt>Jump</dt>
          <dd>{jump ? metres(jump.metres) : "-"}</dd>
          <dd className="lab-readout__note">{jumpNote(jump)}</dd>
          <dt>Bounce</dt>
          <dd>{bounce ? `${Math.round(bounce.quality * 100)}%` : "-"}</dd>
          <dd className="lab-readout__note">
            {bounce ? (bounce.quality >= 1 ? "perfect" : `${bounce.lateS.toFixed(2)} s late`) + (bounce.high ? ", high" : "") : ""}
          </dd>
          <dt>Slide</dt>
          <dd>{slide ? metres(slide.metres) : "-"}</dd>
          <dd className="lab-readout__note">{slide ? (slide.pushed ? "with push" : "too soon, no push") : ""}</dd>
          <dt>Air turn</dt>
          <dd>{turn ? `${Math.round(turn.degrees)}°` : "-"}</dd>
          <dd className="lab-readout__note">{turn ? `${turn.afterS.toFixed(2)} s after the jump` : ""}</dd>
          <dt>Ledge</dt>
          <dd>{ledge && "speed" in ledge ? `${ledge.speed.toFixed(1)} m/s` : "-"}</dd>
          <dd className="lab-readout__note">{ledgeNote(ledge)}</dd>
        </dl>
      </div>
    </div>
  );
}
