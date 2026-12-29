/** Windows over the pause or the menu, the newest last: Android's back closes that one first (PhoneShell.tsx). */
const windows: (() => void)[] = [];
type Watcher = { opened: () => void; lastClosed: () => void };
let watcher: Watcher | null = null;

/** `opened` comes in the tap that opens one: over the menu a back would leave the site without a step to go back over. */
export function watchWindows(next: Watcher | null) {
  watcher = next;
}

/** For as long as the window is there; call what comes back when it goes. */
export function closeOnBack(run: () => void) {
  windows.push(run);
  watcher?.opened();
  return () => {
    const at = windows.lastIndexOf(run);
    if (at >= 0) windows.splice(at, 1);
    // An effect that only runs anew has put it back by then.
    queueMicrotask(() => {
      if (windows.length === 0) watcher?.lastClosed();
    });
  };
}

/** One is open. */
export const hasWindows = () => windows.length > 0;

/** A back came. True when a window was there to be closed. */
export function closeByBack(): boolean {
  const run = windows[windows.length - 1];
  run?.();
  return run !== undefined;
}
