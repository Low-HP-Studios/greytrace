import { useEffect, useState } from "react";
import type { WindowSize } from "../settings/view-size";
import { isPhone } from "./phone-profile";

/** The address bar of a phone comes and goes, over some frames each time. */
export const CALM_MS = 200;

let fingers = 0;
const listeners = new Set<() => void>();

if (isPhone && typeof window !== "undefined") {
  const count = (event: TouchEvent) => {
    fingers = event.touches.length;
    for (const listener of listeners) listener();
  };
  for (const type of ["touchstart", "touchend", "touchcancel"] as const) {
    window.addEventListener(type, count, { capture: true, passive: true });
  }
}

/**
 * The size of the window for the canvas. On a phone it takes a new one only when that has stood still for a moment
 * and no finger is down: a new size empties the canvas and costs a frame. While the phone is upright it keeps the
 * old one, because then nothing of the range is seen. On a PC it is simply the window's.
 */
export function useCalmSize(now: WindowSize): WindowSize {
  const [calm, setCalm] = useState(now);
  useEffect(() => {
    if (!isPhone || calm === now || now.width < now.height) return;
    let timer = 0;
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (fingers === 0) setCalm(now);
      }, CALM_MS);
    };
    wait();
    listeners.add(wait);
    return () => {
      window.clearTimeout(timer);
      listeners.delete(wait);
    };
  }, [calm, now]);
  return isPhone ? calm : now;
}
