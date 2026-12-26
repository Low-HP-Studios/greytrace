import type { ComponentType, Dispatch, SetStateAction } from "react";
import type { GameSettings } from "../../types";

/** Buttons on the glass, thumb speed and tilt (`settings.touch`). So far only the place for them. */
export const TouchTab: ComponentType<{
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
}> = () => null;
