/** A window over the pause: Android's back closes it first (PhoneShell.tsx). */
let close: (() => void) | null = null;

/** For as long as the window is there; call what comes back when it goes. */
export function closeOnBack(run: () => void) {
  close = run;
  return () => {
    if (close === run) close = null;
  };
}

/** A back came. True when a window was there to be closed. */
export function closeByBack(): boolean {
  const run = close;
  run?.();
  return run !== null;
}
