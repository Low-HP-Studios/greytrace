/**
 * A finger on a slider of a phone. The slider lies in a list that slides, so nobody knows at the landing which
 * of the two he means: the number changes only once the finger went sideways. A tap is the browser's own click.
 */

/**
 * So far (points) a finger goes before it means anything. Browsers begin to slide a list at about 15, and up to
 * there it is still a tap for them. A thumb goes a little sideways, too, before it goes up.
 */
const SLIP = { sideways: 14, upward: 10 };
/** Longer (ms) is a finger that rests there, and no tap. */
const LONGEST_TAP_MS = 500;
/** Sideways, or up and down, by this much more than the other way. In between it stays open. */
const CLEARLY = 1.3;
/** Up or down so far, and twice as far as ever sideways: a thumb that turned about its root to slide the list. */
const AFTER_ALL = 30;

export type SlideAsks = "nothing" | "take" | "putBack";

export class FingerSlide {
  private way: "open" | "sideways" | "list" = "open";
  private furthest = 0;

  constructor(readonly fromX: number, private readonly fromY: number, private readonly downAt = 0) {}

  /** What the number does now that the finger is here. */
  moveTo(x: number, y: number): SlideAsks {
    if (this.way === "list") return "nothing";
    const [sideways, upward] = [Math.abs(x - this.fromX), Math.abs(y - this.fromY)];
    this.furthest = Math.max(this.furthest, sideways);
    if (this.way === "open") {
      if (upward >= SLIP.upward && upward > sideways * CLEARLY) this.way = "list";
      else if (sideways >= SLIP.sideways && sideways > upward * CLEARLY) this.way = "sideways";
      return this.way === "sideways" ? "take" : "nothing";
    }
    if (upward < AFTER_ALL || upward < this.furthest * 2) return "take";
    this.way = "list";
    return "putBack";
  }

  /** The browser took the finger, to slide the list or for a gesture of the phone. */
  cancel(): SlideAsks {
    const wasSideways = this.way === "sideways";
    this.way = "list";
    return wasSideways ? "putBack" : "nothing";
  }

  /** A click after this finger is a tap on the slider. */
  isTap(upAt: number): boolean {
    return this.way === "open" && upAt - this.downAt <= LONGEST_TAP_MS;
  }
}

export type SliderScale = { min: number; max: number; step: number };

/** The number at a place on the line, as a slider of the browser has it: the knob never leaves the line. */
export function numberAt(x: number, line: { left: number; width: number }, knob: number, { min, max, step }: SliderScale): number {
  const share = Math.min(1, Math.max(0, (x - line.left - knob / 2) / Math.max(1, line.width - knob)));
  const steps = Math.min(Math.round((share * (max - min)) / step), Math.floor((max - min) / step + 1e-6));
  // 0.5 + 25 steps of 0.1 is 3, not 3.0000000000000004.
  return Number((min + steps * step).toFixed(6));
}
