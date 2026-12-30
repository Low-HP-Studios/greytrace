import type { SessionState } from "../session";

/**
 * Going back by accident: the swipe from the edge of the screen and Android's
 * back. Without this one of them ends the game and leaves the site. While he
 * plays, the page keeps a few steps of its own in the browser's history: the
 * first back pauses, the second leads to the menu. Steps are added only in a
 * tap: browsers skip those a page adds by itself. There are more than two for
 * a hand that swipes twice at once.
 */

export const STEPS = 4;
/** A back this soon after the one before belongs to it: it never ends the run (ms). */
export const SAME_BACK_MS = 700;
const KEY = "greytraceStep";

export type BackAnswer = "pause" | "resume" | "menu" | "none";

/** What a back means right now, `sinceMs` after the last one that did something. */
export function answerBack({ phase, overlay, by }: SessionState, sinceMs = Infinity): BackAnswer {
  if (phase === "menu") return "none";
  if (overlay === "pause") return sinceMs < SAME_BACK_MS ? "none" : "menu";
  // The mouse has to be asked for in a click, which this is not.
  if (overlay === "guns") return by === "mouse" ? "none" : "resume";
  return "pause";
}

type Steps = Pick<History, "state" | "pushState" | "go">;

export class BackSteps {
  /** How many of our steps lie behind him. After a reload the browser still has them. */
  private depth: number;
  /** He left play by a button: the browser is on its way back over what is left. */
  private isLeaving = false;
  private fillsLater = false;

  constructor(private readonly history: Steps, private readonly onBack: () => void) {
    this.depth = readStep(history.state);
  }

  /** Call it in a tap. */
  fill() {
    if (this.isLeaving) {
      this.fillsLater = true;
      return;
    }
    while (this.depth < STEPS) {
      this.depth += 1;
      this.history.pushState({ [KEY]: this.depth }, "");
    }
  }

  /** At `popstate`, with its state. */
  popped(state: unknown) {
    this.depth = readStep(state);
    if (!this.isLeaving) {
      this.onBack();
      return;
    }
    this.isLeaving = false;
    if (this.fillsLater) this.fill();
    this.fillsLater = false;
  }

  /** Back in the menu: the next back leaves the site, as on every page. */
  clear() {
    this.fillsLater = false;
    if (this.depth === 0 || this.isLeaving) return;
    this.isLeaving = true;
    this.history.go(-this.depth);
  }
}

function readStep(state: unknown): number {
  const step = typeof state === "object" && state !== null ? (state as Record<string, unknown>)[KEY] : undefined;
  return typeof step === "number" && step > 0 ? Math.min(step, STEPS) : 0;
}
