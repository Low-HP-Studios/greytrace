import { useSyncExternalStore } from "react";
import type { LabStop } from "./lab-layout";
import { type LabMove, NO_READOUT, type LabReadout } from "./lab-meter";

/**
 * What the readout of the movement map shows (hud/LabHud.tsx). LabController writes
 * it when a move, a gate or a station changes, never per frame; the speed goes
 * straight into its element.
 */
export type LabHudState = {
  /** On the movement map, with play going on. */
  active: boolean;
  stop: LabStop | null;
  readout: LabReadout;
  /** Which of its lines is the newest. */
  lastMove: LabMove | null;
  course: {
    status: "idle" | "ready" | "running" | "finished";
    /** Game time at the start of the run. */
    startMs: number;
    lastMs: number;
    bestMs: number | null;
    newBest: boolean;
    gate: number;
  };
};

/** `v1` has the times of the slower movement up to 24 December 2026: another race, so they do not count on. */
const BEST_KEY = "greytrace.movement-lab.v2";
/** Best times of the course that the lab replaced. */
const OLD_COURSE_KEY = "greytrace.course.v1";

function loadBestMs(): number | null {
  try {
    localStorage.removeItem(OLD_COURSE_KEY);
    const best = (JSON.parse(localStorage.getItem(BEST_KEY) ?? "null") as { courseBestMs?: unknown } | null)?.courseBestMs;
    return typeof best === "number" && Number.isFinite(best) && best > 0 ? best : null;
  } catch {
    return null;
  }
}

let state: LabHudState = {
  active: false,
  stop: null,
  readout: NO_READOUT,
  lastMove: null,
  course: { status: "idle", startMs: 0, lastMs: 0, bestMs: loadBestMs(), newBest: false, gate: 0 },
};
const listeners = new Set<() => void>();
let speedElement: HTMLElement | null = null;
let shownSpeed = "";

export function setLabHud(next: Partial<LabHudState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export const getLabHud = () => state;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useLabHud = () => useSyncExternalStore(subscribe, getLabHud);

const nextGate = () => (state.course.status === "ready" || state.course.status === "running" ? state.course.gate : -1);
/** The gate a run has to pass next, -1 while there is no run. */
export const useNextGate = () => useSyncExternalStore(subscribe, nextGate);

export const setLabCourse = (next: Partial<LabHudState["course"]>) => setLabHud({ course: { ...state.course, ...next } });

/** A finished run; says whether it is the best one so far, and keeps it. */
export function finishLabCourse(timeMs: number): boolean {
  const { bestMs } = state.course;
  const newBest = bestMs === null || timeMs < bestMs;
  if (newBest) {
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify({ courseBestMs: timeMs, savedAt: new Date().toISOString() }));
    } catch {
      // Storage full or blocked: the time counts until the page is closed.
    }
  }
  setLabCourse({ status: "finished", lastMs: timeMs, bestMs: newBest ? timeMs : bestMs, newBest });
  return newBest;
}

/** Ref callback for the element of the speed. */
export function setLabSpeedElement(element: HTMLElement | null) {
  speedElement = element;
  shownSpeed = "";
}

export function showLabSpeed(metresPerSecond: number) {
  if (!speedElement) return;
  const text = metresPerSecond.toFixed(1);
  if (text === shownSpeed) return;
  shownSpeed = text;
  speedElement.textContent = text;
}

export function formatLabTime(ms: number) {
  const hundredths = Math.floor(ms / 10);
  const seconds = String(Math.floor((hundredths % 6000) / 100)).padStart(2, "0");
  return `${Math.floor(hundredths / 6000)}:${seconds}.${String(hundredths % 100).padStart(2, "0")}`;
}
