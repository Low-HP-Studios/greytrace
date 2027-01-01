import { useEffect, useRef } from "react";

/** Runs `tick` before every picture of the browser. Writes into elements only, no React state. */
export function useEveryFrame(tick: () => void) {
  const tickRef = useRef(tick);
  useEffect(() => {
    tickRef.current = tick;
  });
  useEffect(() => {
    let frame = 0;
    const step = () => {
      tickRef.current();
      frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, []);
}

/** Changes the text only when it is another one: the browser lays out again otherwise. */
export function write(element: HTMLElement | null, text: string) {
  if (element && element.textContent !== text) element.textContent = text;
}
