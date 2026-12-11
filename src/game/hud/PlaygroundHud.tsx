import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PLAYGROUND_AREAS } from "../scene/playground/layout";
import {
  BOT_DIFFICULTIES,
  BOT_SPEEDS,
  formatCourseTime,
  getPlaygroundHud,
  subscribePlaygroundHud,
} from "../scene/playground/playground-store";
import "./playground-hud.css";

/**
 * Playground overlay: the course timer (start/checkpoints/finish, best time),
 * short toasts, and the area list (H) with the teleport keys. Reads the
 * playground store; the running timer ticks on its own animation frame.
 */
export function PlaygroundHud() {
  const hud = useSyncExternalStore(subscribePlaygroundHud, getPlaygroundHud);
  const timeRef = useRef<HTMLSpanElement>(null);
  const [, forceToastRefresh] = useState(0);
  const course = hud.course;

  useEffect(() => {
    if (course.status !== "running") return;
    let frame = 0;
    const tick = () => {
      if (timeRef.current) {
        timeRef.current.textContent = formatCourseTime(performance.now() - course.startMs);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [course.startMs, course.status]);

  // Hide the toast when it expires.
  const toast = hud.toast;
  useEffect(() => {
    if (!toast) return;
    const remaining = toast.untilMs - performance.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => forceToastRefresh((value) => value + 1), remaining + 20);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!hud.active) return null;
  const toastVisible = toast !== null && toast.untilMs > performance.now();

  return (
    <div className="pg-hud" aria-live="polite">
      {course.status !== "idle"
        ? (
          <div className="pg-hud__course">
            <span className="pg-hud__label">
              {course.status === "ready" ? "Course: go" : course.status === "finished" ? "Finish" : "Course"}
            </span>
            {course.status === "running"
              ? <span key="running" ref={timeRef} className="pg-hud__time" />
              : (
                <span
                  key="static"
                  className={`pg-hud__time${course.status === "finished" && course.newBest ? " pg-hud__time--best" : ""}`}
                >
                  {course.status === "finished" && course.lastMs !== null
                    ? formatCourseTime(course.lastMs)
                    : formatCourseTime(0)}
                </span>
              )}
            <span className="pg-hud__meta">
              {course.status === "running" ? `CP ${course.checkpoint}/${course.checkpointCount}  ·  ` : ""}
              {course.status === "finished" && course.newBest ? "New best" : `Best ${course.bestMs !== null ? formatCourseTime(course.bestMs) : "--"}`}
            </span>
          </div>
        )
        : null}

      {toastVisible ? <div key={toast.id} className="pg-hud__toast">{toast.text}</div> : null}

      {hud.helpOpen
        ? (
          <div className="pg-hud__help">
            <div className="pg-hud__help-title">Playground</div>
            {PLAYGROUND_AREAS.map((area) => (
              <div
                key={area.id}
                className={`pg-hud__row${hud.area === area.id ? " pg-hud__row--here" : ""}`}
              >
                <span className="pg-hud__key">{area.hotkey.replace("Digit", "")}</span>
                <span className="pg-hud__dot" style={{ background: area.accent }} />
                {area.name}
              </div>
            ))}
            <div className="pg-hud__row">
              <span className="pg-hud__key">B</span>
              Bot speed: {BOT_SPEEDS[hud.botSpeed].label}
            </div>
            <div className="pg-hud__row">
              <span className="pg-hud__key">N</span>
              Bot difficulty: {BOT_DIFFICULTIES[hud.botDifficulty].label}
            </div>
            <div className="pg-hud__row">
              <span className="pg-hud__key">G</span>
              Restart course
            </div>
            <div className="pg-hud__row">
              <span className="pg-hud__key">H</span>
              Hide
            </div>
          </div>
        )
        : (
          <div className="pg-hud__help">
            <div className="pg-hud__row">
              <span className="pg-hud__key">H</span>
              Playground areas
            </div>
          </div>
        )}
    </div>
  );
}
