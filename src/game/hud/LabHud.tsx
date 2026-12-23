import { useEffect, useRef } from "react";
import { LAB_COURSE } from "../../sim/movement/lab-course";
import { gameNow } from "../game-clock";
import type { LabReadout } from "../scene/lab/lab-meter";
import { formatLabTime, type LabHudState, setLabSpeedElement, useLabHud } from "../scene/lab/lab-store";
import "./lab-hud.css";

const metres = (value: number) => `${value.toFixed(value < 3 ? 2 : 1)} m`;

const jumpNote = (jump: LabReadout["jump"]) => {
  if (!jump) return "";
  if (jump.bounces === 0) return `high, ${jump.far.toFixed(1)} m far`;
  return `high, ${jump.bounces} bounce${jump.bounces > 1 ? "s" : ""}`;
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
 * stands at, his speed, and what his last jump, bounce and slide came to.
 */
export function LabHud() {
  const { active, measured, stop, readout, course } = useLabHud();
  if (!active) return null;
  const { jump, bounce, slide } = readout;
  return (
    <div className="lab-hud">
      <CourseClockView course={course} />
      <div className="lab-readout">
        <div className="lab-readout__stop">
          {stop ? <><b>{stop.number}</b>{stop.name}</> : "MOVEMENT LAB"}
        </div>
        {measured
          ? (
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
            </dl>
          )
          : <p>
              This lab is built for the new movement. {import.meta.env.DEV
                ? "Open the page with ?move2 in the address."
                : "This build does not have it yet."}
            </p>}
      </div>
    </div>
  );
}
