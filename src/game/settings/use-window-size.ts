import { useSyncExternalStore } from "react";
import { isPhone } from "../phone/phone-profile";
import type { WindowSize } from "./view-size";

let size: WindowSize = { width: 0, height: 0, pixelRatio: 1 };

function subscribe(listener: () => void) {
  // Also when the browser's zoom or the monitor changes.
  window.addEventListener("resize", listener);
  // The bar of a phone's browser comes and goes without that event in some of them.
  const bar = isPhone ? window.visualViewport : null;
  bar?.addEventListener("resize", listener);
  return () => {
    window.removeEventListener("resize", listener);
    bar?.removeEventListener("resize", listener);
  };
}

/** The same object until something changed. */
function read(): WindowSize {
  // Not innerWidth, which is rounded: on a scaled screen a line at the edge would stay free.
  const { width, height } = document.documentElement.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;
  if (size.width !== width || size.height !== height || size.pixelRatio !== pixelRatio) {
    size = { width, height, pixelRatio };
  }
  return size;
}

export function useWindowSize(): WindowSize {
  return useSyncExternalStore(subscribe, read);
}
