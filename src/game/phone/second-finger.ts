import { askedBy } from "../input/who-asks";

/**
 * Browsers make a click only of a finger that is alone on the glass. Who still
 * has a thumb on the stick when the pause opens would tap Resume in vain, so
 * such a tap is clicked here.
 */

/** Points the finger may slip and still be a tap. */
const SLIP = 12;
/** So long the browser has for a click of its own (ms). */
const OWN_CLICK_MS = 60;

type Tap = { id: number; button: HTMLElement; x: number; y: number };

const buttonOf = (target: EventTarget | null) =>
  (target instanceof Element ? target.closest<HTMLElement>("button, [role=tab]") : null);

export function attachSecondFinger(signal: AbortSignal) {
  let tap: Tap | null = null;
  let clicked: EventTarget | null = null;
  const options = { capture: true, passive: true, signal } as const;

  window.addEventListener("touchstart", ({ touches, changedTouches }) => {
    const [touch] = changedTouches;
    const button = buttonOf(touch.target);
    tap = touches.length > 1 && button ? { id: touch.identifier, button, x: touch.clientX, y: touch.clientY } : null;
  }, options);
  window.addEventListener("click", ({ target }) => {
    clicked = buttonOf(target);
  }, options);
  window.addEventListener("touchend", ({ changedTouches }) => {
    const touch = [...changedTouches].find(({ identifier }) => identifier === tap?.id);
    if (!tap || !touch) return;
    const { button, x, y } = tap;
    tap = null;
    if (Math.hypot(touch.clientX - x, touch.clientY - y) > SLIP) return;
    clicked = null;
    window.setTimeout(() => {
      if (clicked !== button && button.isConnected) askedBy("touch", () => button.click());
    }, OWN_CLICK_MS);
  }, options);
  window.addEventListener("touchcancel", () => {
    tap = null;
  }, options);
}
