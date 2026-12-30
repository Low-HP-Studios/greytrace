import { useSyncExternalStore } from "react";

type LockableOrientation = ScreenOrientation & { lock?: (orientation: "landscape") => Promise<void> };

const getOrientation = () => (typeof screen === "undefined" ? undefined : screen.orientation as LockableOrientation | undefined);

export const canLockLandscape = () => typeof getOrientation()?.lock === "function";

/** Android, in fullscreen only. Everybody else says no, and then he turns it himself. */
export function lockLandscape() {
  try {
    getOrientation()?.lock?.("landscape").catch(() => {});
  } catch {
    // Some browsers throw instead.
  }
}

const upright = typeof matchMedia === "undefined" ? null : matchMedia("(orientation: portrait)");

export const isUpright = () => upright?.matches ?? false;

export function onTurn(listener: () => void) {
  upright?.addEventListener("change", listener);
  return () => upright?.removeEventListener("change", listener);
}

export const useIsUpright = () => useSyncExternalStore(onTurn, isUpright);
