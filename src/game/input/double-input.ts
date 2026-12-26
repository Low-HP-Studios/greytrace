import { toast } from "sonner";
import { hands } from "./hands";
import type { PadButton } from "./pad/pad-state";
import { whoAsks } from "./who-asks";

/**
 * Steam and Windows can turn a controller into keys and a mouse as well, and
 * then one press arrives twice. Of such a pair the second one is dropped,
 * whichever it is. Here is also where mouse and keys say that they are in use.
 */

const PAIR_MS = 100;
/** Without a press on a controller in this time nobody looks for pairs. */
const PAD_PLAYS_MS = 10_000;
/** The mouse is in use after so many pixels in so long, with the sticks at rest for a while. */
const MOVED_PIXELS = 12;
const MOVED_WITHIN_MS = 200;
const STICKS_REST_MS = 300;
/** Mouse and sticks so long together are one hand on a controller. */
const TOGETHER_MS = 2000;
const TOGETHER_GAP_MS = 150;

const TWICE: readonly PadButton[] = ["south", "east", "menu", "r2"];
const TWICE_KEYS: readonly string[] = ["Enter", "NumpadEnter", "Escape", "Space"];

export class DoubleInput {
  private padAt = Number.NEGATIVE_INFINITY;
  private pairAt = Number.NEGATIVE_INFINITY;
  private keyAt = Number.NEGATIVE_INFINITY;
  private movedFrom = Number.NEGATIVE_INFINITY;
  private moved = 0;
  private togetherFrom = Number.NEGATIVE_INFINITY;
  private togetherAt = Number.NEGATIVE_INFINITY;
  private told = false;

  constructor(private readonly tell: () => void) {}

  /** A button of the controller goes down. False: the keys were first, this one is the second of the pair. */
  padPressed(button: PadButton, nowMs: number): boolean {
    const wasPlaying = nowMs - this.padAt < PAD_PLAYS_MS;
    this.padAt = nowMs;
    if (!TWICE.includes(button)) return true;
    if (wasPlaying && nowMs - this.keyAt < PAIR_MS) return false;
    this.pairAt = nowMs;
    return true;
  }

  /** A key of the pairs or a click. True: drop it. */
  isSecond(nowMs: number): boolean {
    if (nowMs - this.pairAt < PAIR_MS) return true;
    this.keyAt = nowMs;
    return false;
  }

  /** Right after a press on the controller a key says nothing about the hands. */
  comesFromPad(nowMs: number): boolean {
    return nowMs - this.padAt < PAIR_MS;
  }

  /** The mouse moved by so many pixels. True: he has taken it in his hand. */
  mouseMoved(pixels: number, sticksOutAt: number, nowMs: number): boolean {
    if (nowMs - sticksOutAt < STICKS_REST_MS) {
      this.moved = 0;
      if (nowMs - this.togetherAt > TOGETHER_GAP_MS) this.togetherFrom = nowMs;
      this.togetherAt = nowMs;
      if (!this.told && nowMs - this.togetherFrom >= TOGETHER_MS) {
        this.told = true;
        this.tell();
      }
      return false;
    }
    if (nowMs - this.movedFrom > MOVED_WITHIN_MS) {
      this.movedFrom = nowMs;
      this.moved = 0;
    }
    this.moved += pixels;
    return this.moved > MOVED_PIXELS;
  }
}

/** `getSticksOutAt`: when a stick was last out of the middle; null without a controller. */
export function watchDevices(getSticksOutAt: () => number | null, touches: boolean, signal: AbortSignal): DoubleInput {
  const double = new DoubleInput(() => {
    toast.warning("Your controller also moves the mouse.", {
      description: "In Steam: Settings, Controller, Desktop Layout, Disable Steam Input.",
      duration: 12_000,
    });
  });
  // eslint-disable-next-line no-restricted-properties -- real time: the hands, not the range
  const now = () => performance.now();
  const drop = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const options = { capture: true, signal } as const;

  window.addEventListener("keydown", (event) => {
    // An arrow that the controller sends to a chart of the menu.
    if (!event.isTrusted && whoAsks() === "pad") return;
    if (getSticksOutAt() !== null && event.isTrusted) {
      const nowMs = now();
      if (!event.repeat && TWICE_KEYS.includes(event.code) && double.isSecond(nowMs)) return drop(event);
      if (double.comesFromPad(nowMs)) return;
    }
    hands.used("mouse");
  }, options);

  // The click comes after the button is up again, so its own press decides.
  let droppedMouse = false;
  window.addEventListener("mousedown", (event) => {
    if (getSticksOutAt() === null || !event.isTrusted) return;
    droppedMouse = event.button === 0 && double.isSecond(now());
    if (droppedMouse) drop(event);
  }, options);
  window.addEventListener("click", (event) => {
    if (droppedMouse && event.isTrusted) drop(event);
    droppedMouse = false;
  }, options);

  window.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") {
      if (touches) hands.used("touch");
    } else if (getSticksOutAt() === null || !double.comesFromPad(now())) {
      hands.used("mouse");
    }
  }, options);

  window.addEventListener("pointermove", (event) => {
    // Nothing to do for whoever plays with the mouse.
    if (hands.device === "mouse" || event.pointerType !== "mouse") return;
    const moved = Math.abs(event.movementX) + Math.abs(event.movementY);
    if (moved > 0 && double.mouseMoved(moved, getSticksOutAt() ?? Number.NEGATIVE_INFINITY, now())) hands.used("mouse");
  }, { ...options, passive: true });

  return double;
}
