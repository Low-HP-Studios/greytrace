import { useSyncExternalStore } from "react";
import { handSettings, onHandSettings } from "./hand-settings";
import { useDevice } from "./hands";
import { brandOf, type PadPictures } from "./pad/brand";
import { usePadInfo } from "./pad/pad-info";
import { getPadPicture, type PadPicture, type PicturedAction } from "./pad/pad-names";

const getPad = () => handSettings.pad;

/** Letters, shapes or dots: what the player chose, or what belongs on his controller. */
export function usePadPictures(): PadPictures {
  const { pictures } = useSyncExternalStore(onHandSettings, getPad);
  const { id } = usePadInfo();
  return pictures === "auto" ? brandOf(id ?? "") : pictures;
}

/** The button for this action while the controller is in use; null with the mouse and on a phone. */
export function usePadPicture(action: PicturedAction): PadPicture | null {
  const pad = useSyncExternalStore(onHandSettings, getPad);
  return useDevice() === "pad" ? getPadPicture(action, pad) : null;
}
