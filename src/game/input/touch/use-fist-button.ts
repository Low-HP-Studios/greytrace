import { useSyncExternalStore } from "react";
import { hasFistButton } from "../../settings/touch/touch-settings";
import { handSettings, onHandSettings } from "../hand-settings";

const getHas = () => hasFistButton(handSettings.touch);

/** Whether the glass he plays with has the button for melee. */
export const useFistButton = (): boolean => useSyncExternalStore(onHandSettings, getHas);
