import { useDevice } from "../input/hands";
import { TOUCH_PLAY } from "../internal";
import { isPhone } from "./phone-profile";

/** May a text name a key or the mouse? Not on a phone, unless he has put a mouse or a keyboard on it and uses it. */
export function useHasKeys(): boolean {
  const device = useDevice();
  return !isPhone || (TOUCH_PLAY && device === "mouse");
}
