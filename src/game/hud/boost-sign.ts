import { BoostTiming, type BoostGrade, type BoostStage } from "./boost-timing";

/**
 * Puts the sign for the boost into the page: the frame loop writes straight into
 * its elements (never React state), and nothing at all while there is none.
 */

export const boostTiming = new BoostTiming();

/** How far out the arcs start, in widths of the ring. */
const TRAVEL = 1.9;
/** The same once they have met: they only sink in a little, clear of whoever stands in the middle. */
const TRAVEL_IN = 0.5;
/** With still pictures asked for the arcs stand in their place and come up out of this much instead. */
const STILL_FROM = 0.15;

/** The key stands under the sign until he has done it this often: then he knows. */
const LEARNED_AFTER = 3;
const LEARNED_KEY = "greytrace.boosts.v1";

type Parts = { root: HTMLElement; left: HTMLElement | SVGElement; right: HTMLElement | SVGElement };
let parts: Parts | null = null;
let still: MediaQueryList | null = null;
let written: { stage: BoostStage; grade: BoostGrade | null; shown: number } = { stage: "off", grade: null, shown: 0 };
let boosts = NaN;

/** Ref callback for the sign. After a pause there is a new one, and the next frame fills it. */
export function setBoostSign(root: HTMLElement | null) {
  const left = root?.querySelector<SVGElement>("[data-side=left]");
  const right = root?.querySelector<SVGElement>("[data-side=right]");
  parts = root && left && right ? { root, left, right } : null;
  written = { stage: "off", grade: null, shown: 0 };
  still ??= window.matchMedia("(prefers-reduced-motion: reduce)");
  root?.toggleAttribute("data-teaches", readBoosts() < LEARNED_AFTER);
}

/** Once per live frame, after `boostTiming.step`. */
export function drawBoostSign() {
  const { stage, grade, near } = boostTiming;
  const shown = Math.round(boostTiming.shown * 50) / 50;
  if (!parts || (shown === 0 && written.shown === 0)) return;
  const { root, left, right } = parts;
  // It fades as it was.
  if (stage !== written.stage && stage !== "off") root.dataset.stage = stage;
  if (grade !== written.grade) root.dataset.grade = grade ?? "";
  if (shown !== written.shown) {
    root.style.opacity = String(shown);
    root.style.visibility = shown > 0 ? "visible" : "hidden";
  }
  written = { stage, grade, shown };
  if (stage === "off" || stage === "ready") return;
  const out = still?.matches ? 0 : near * (near < 0 ? TRAVEL_IN : TRAVEL) * 100;
  left.style.transform = `translateX(${(-out).toFixed(2)}%)`;
  right.style.transform = `translateX(${out.toFixed(2)}%)`;
  if (still?.matches) left.style.opacity = right.style.opacity = (STILL_FROM + (1 - STILL_FROM) * Math.min(1, 1 - near) ** 3).toFixed(2);
}

function readBoosts(): number {
  if (!Number.isNaN(boosts)) return boosts;
  try {
    boosts = Number(window.localStorage.getItem(LEARNED_KEY)) || 0;
  } catch {
    boosts = 0;
  }
  return boosts;
}

/** He was thrown on. */
export function countBoost() {
  if (readBoosts() >= LEARNED_AFTER) return;
  boosts += 1;
  if (boosts >= LEARNED_AFTER) parts?.root.removeAttribute("data-teaches");
  try {
    window.localStorage.setItem(LEARNED_KEY, String(boosts));
  } catch {
    // Storage blocked: the key shows again on the next visit.
  }
}
