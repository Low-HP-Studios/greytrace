/** Windows over the pause, the newest last: Android's back closes that one first (PhoneShell.tsx). */
const windows: (() => void)[] = [];

/** For as long as the window is there; call what comes back when it goes. */
export function closeOnBack(run: () => void) {
  windows.push(run);
  return () => {
    const at = windows.lastIndexOf(run);
    if (at >= 0) windows.splice(at, 1);
  };
}

/** A back came. True when a window was there to be closed. */
export function closeByBack(): boolean {
  const run = windows[windows.length - 1];
  run?.();
  return run !== undefined;
}
