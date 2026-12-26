import { DEFAULT_PAD_SETTINGS } from "../../input/pad/pad-settings";
import type { PadState } from "../../input/pad/pad-state";

/** Time to take the thumbs off, then so long it is watched (ms). */
export const LET_GO_MS = 700;
export const WATCH_MS = 1000;
/** Twice the largest rest that was seen, and at most this. */
const ROOM = 2;
const MOST = 0.25;
/** Nobody's stick rests out here: there is a thumb on it. */
const HELD = 0.35;

export type RestResult =
  | { state: "held" }
  | { state: "done"; deadLeft: number; deadRight: number; loose: "left" | "right" | "both" | null };

/** Watches both sticks while nobody touches them, and says how large their dead zones have to be. */
export class RestMeasure {
  private left = 0;
  private right = 0;

  see({ leftX, leftY, rightX, rightY }: PadState) {
    this.left = Math.max(this.left, Math.hypot(leftX, leftY));
    this.right = Math.max(this.right, Math.hypot(rightX, rightY));
  }

  result(): RestResult {
    const { left, right } = this;
    if (left > HELD || right > HELD) return { state: "held" };
    const isLeftLoose = left * ROOM > MOST;
    const isRightLoose = right * ROOM > MOST;
    return {
      state: "done",
      deadLeft: deadZoneFor(left, DEFAULT_PAD_SETTINGS.deadLeft),
      deadRight: deadZoneFor(right, DEFAULT_PAD_SETTINGS.deadRight),
      loose: isLeftLoose && isRightLoose ? "both" : isLeftLoose ? "left" : isRightLoose ? "right" : null,
    };
  }
}

/** Whole percents, as on the slider. */
function deadZoneFor(rest: number, start: number): number {
  return Math.max(start, Math.min(MOST, Math.ceil(rest * ROOM * 100 - 1e-9) / 100));
}
