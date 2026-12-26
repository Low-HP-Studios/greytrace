import type { Dispatch, SetStateAction } from "react";
import type { GameSettings } from "../../types";

/** Buttons on the glass, thumb speed and tilt (`settings.touch`). So far only the place for them. */
export function TouchTab(_: {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
}) {
  return null;
}
