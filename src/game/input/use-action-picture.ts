import type { ControlBindings } from "../types";
import { keyWord } from "./action-word";
import { useDevice } from "./hands";
import { padName, type PicturedAction } from "./pad/pad-names";
import { usePadPicture, usePadPictures } from "./use-pad-look";

/** The word for what does it on the device in use: a key, a button of the controller, nothing on a phone. */
export function useActionPicture(action: PicturedAction, keybinds: ControlBindings): string {
  const device = useDevice();
  const picture = usePadPicture(action);
  const set = usePadPictures();
  if (picture) return padName(picture, set);
  return device === "touch" ? "" : keyWord(action, keybinds);
}
