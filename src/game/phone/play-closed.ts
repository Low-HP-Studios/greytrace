import { useSyncExternalStore } from "react";
import { useDevice } from "../input/hands";
import { TOUCH_PLAY } from "../internal";
import { isPhone } from "./phone-profile";

const mayBeClosed = isPhone && !TOUCH_PLAY;
let hasMouse = false;

function onMouse(listener: () => void) {
  if (!mayBeClosed || hasMouse) return () => {};
  const look = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    hasMouse = true;
    listener();
  };
  window.addEventListener("pointermove", look);
  return () => window.removeEventListener("pointermove", look);
}

/** With a controller, or a mouse at a tablet, he can play all the same. */
export function useIsPlayClosed(): boolean {
  const mouse = useSyncExternalStore(onMouse, () => hasMouse);
  const device = useDevice();
  return mayBeClosed && !mouse && device !== "pad";
}
