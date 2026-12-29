/** A window over the pause or the menu: Android's back closes it first (PhoneShell.tsx). */
let close: (() => void) | null = null;
let opened: (() => void) | null = null;

/** Told in the tap that opens one: over the menu a back would leave the site without a step to go back over. */
export function onWindowOpen(run: (() => void) | null) {
  opened = run;
}

/** For as long as the window is there; call what comes back when it goes. */
export function closeOnBack(run: () => void) {
  close = run;
  opened?.();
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
