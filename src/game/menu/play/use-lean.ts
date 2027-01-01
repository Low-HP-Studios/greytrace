import { type RefObject, useEffect } from "react";
import { hands } from "../../input/hands";

/** The picture gives way by so many pixels at the edge of the window, against the mouse. */
const MOST = { x: 10, y: 6 };
/** How fast it follows (1/s). */
const PACE = 5;

/** A soft movement of the picture with the mouse: it seems to lie behind the page. Not for fingers, a controller or reduced motion. */
export function useLean(target: RefObject<HTMLElement | null>, isOn: boolean) {
  useEffect(() => {
    const element = target.current;
    if (!isOn || !element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const at = { x: 0, y: 0 };
    const to = { x: 0, y: 0 };
    let frame = 0;
    let last = 0;
    const step = (now: number) => {
      const share = 1 - Math.exp(-PACE * Math.min(0.05, (now - last) / 1000));
      last = now;
      at.x += (to.x - at.x) * share;
      at.y += (to.y - at.y) * share;
      const isThere = Math.abs(to.x - at.x) + Math.abs(to.y - at.y) < 0.05;
      element.style.transform = `translate3d(${at.x.toFixed(2)}px, ${at.y.toFixed(2)}px, 0)`;
      frame = isThere ? 0 : requestAnimationFrame(step);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || hands.device !== "mouse") return;
      to.x = (1 - (2 * event.clientX) / window.innerWidth) * MOST.x;
      to.y = (1 - (2 * event.clientY) / window.innerHeight) * MOST.y;
      if (frame) return;
      last = event.timeStamp;
      frame = requestAnimationFrame(step);
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
      element.style.transform = "";
    };
  }, [target, isOn]);
}
