import { TOUCH_PLAY } from "../internal";
import type { Device } from "./hands";

/**
 * Which device makes the click that is running right now. Play, Resume and the
 * like are ordinary buttons with ordinary click handlers; only this tells
 * whether the mouse has to be asked for. Ask at the start of a handler: after
 * a wait nobody knows any more.
 */

let marked: Device | null = null;
/** The last thing that touched the page: older Safari does not say it in the click. */
let lastPointer = "";

/** For the whole of `run`, a click made by code belongs to `device`. */
export function askedBy<T>(device: Device, run: () => T): T {
  const before = marked;
  marked = device;
  try {
    return run();
  } finally {
    marked = before;
  }
}

/** Is this event the work of a finger? */
export function isByFinger(event: Event | undefined): boolean {
  if (!event) return false;
  if (event.type.startsWith("touch")) return true;
  const { pointerType, detail } = event as Partial<PointerEvent>;
  if (pointerType) return pointerType === "touch";
  // Enter on a button clicks it too, with a detail of 0.
  return event.type === "click" && Boolean(detail) && lastPointer === "touch";
}

export function whoAsks(): Device {
  if (marked) return marked;
  return TOUCH_PLAY && isByFinger(window.event) ? "touch" : "mouse";
}

if (TOUCH_PLAY && typeof window !== "undefined") {
  window.addEventListener("pointerdown", (event) => {
    lastPointer = event.pointerType;
  }, { capture: true, passive: true });
}
