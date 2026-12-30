import type { Dispatch, SetStateAction } from "react";
import { namedRefreshHz, useDisplayHz } from "../scene/runtime/display-rate";
import { PhonePace, phonePace } from "../scene/runtime/phone-pace";
import { PHONE_FPS_OPTIONS } from "../settings/graphics-presets";
import { ChipField } from "../settings/pad/ChipField";
import type { FpsCap, GameSettings } from "../types";

/** What this pick means on the screen as it was measured. Nothing is said before that, or when it is just the number. */
function describe(goal: FpsCap, screenHz: number): string {
  if (screenHz === 0) return "";
  const screen = namedRefreshHz(Math.round(screenHz));
  const drawn = Math.round(PhonePace.drawnOn(screen, goal));
  if (screen <= 62) return goal === 60 ? "" : ` So far your screen has shown ${screen} at most.`;
  if (goal === 0) return ` Your screen has shown up to ${screen}.`;
  return drawn === goal ? "" : ` Your screen has shown up to ${screen}, and ${drawn} is the nearest that runs evenly on it.`;
}

/** How many pictures a second a phone draws, in its pause and in the Graphics tab. */
export function PhoneFrameRate({ settings, setSettings }: {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
}) {
  const screenHz = Math.max(useDisplayHz(), phonePace.topHz);
  return (
    <ChipField
      label="Frame rate"
      hint={`The most pictures a second. Goes up while your phone keeps up, and down when it gets warm.${describe(settings.fpsCap, screenHz)}`}
      value={settings.fpsCap}
      options={PHONE_FPS_OPTIONS}
      onPick={(fpsCap) => setSettings((prev) => ({ ...prev, fpsCap }))}
    />
  );
}
