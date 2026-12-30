import { useSyncExternalStore } from "react";
import { isPhone } from "./phone-profile";

/**
 * A phone and no tablet: its shorter side has fewer than 600 points. Those get pages of their own (`pages/`);
 * a tablet has the room for the pages of a PC. Held upright it stays one, so turning it changes no page.
 */
const LOW = "(max-height: 599px), (max-width: 599px)";

const watched = isPhone && typeof window !== "undefined" && window.matchMedia ? window.matchMedia(LOW) : null;

const subscribe = (listener: () => void) => {
  watched?.addEventListener("change", listener);
  return () => watched?.removeEventListener("change", listener);
};

const isLow = () => watched?.matches ?? false;

/** Always false on a PC, whatever the size of its window. */
export const useLowGlass = (): boolean => useSyncExternalStore(subscribe, isLow, () => false);
