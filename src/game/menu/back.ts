import { useEffect, useRef } from "react";

/** What a step back in the menu undoes before it leaves the page, the newest last. */
const steps: (() => void)[] = [];

/** Esc, or the back button of a controller: undoes the newest. False when there is nothing, then the page itself is left. */
export function stepBack(): boolean {
  const run = steps[steps.length - 1];
  run?.();
  return run !== undefined;
}

export function addBack(run: () => void) {
  steps.push(run);
  return () => {
    const at = steps.lastIndexOf(run);
    if (at >= 0) steps.splice(at, 1);
  };
}

/** While `active`, a step back calls `run` and stays on the page: for a page over a page, or something only looked at. */
export function useBack(run: () => void, active: boolean) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => active ? addBack(() => latest.current()) : undefined, [active]);
}
