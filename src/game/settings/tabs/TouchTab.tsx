import type { Dispatch, SetStateAction } from "react";
import { ASSIST_NAMES } from "../../input/device-words";
import { ASSIST_STRENGTHS } from "../../input/pad/pad-settings";
import { MenuSection, RangeField, SwitchRow } from "../../SettingsPanels";
import type { GameSettings } from "../../types";
import { ChipField } from "../pad/ChipField";
import { DEFAULT_TOUCH_SETTINGS, TOUCH_LIMITS, type TouchSettings } from "../touch/touch-settings";

const { thumb: START_THUMB } = DEFAULT_TOUCH_SETTINGS;
const ASSISTS = ASSIST_STRENGTHS.map((value) => ({ value, label: ASSIST_NAMES[value] }));

/** Buttons on the glass and thumb speed (`settings.touch`). Tilt, speeds per sight and the layouts are still to come. */
export function TouchTab({ settings: { touch }, setSettings }: {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
}) {
  const set = (part: Partial<TouchSettings>) => setSettings((prev) => ({ ...prev, touch: { ...prev.touch, ...part } }));
  return (
    <div className="menu-sections">
      <MenuSection title="Looking">
        <RangeField
          label="Thumb speed" hint="How far the view turns when your thumb moves. 100% is the start value."
          min={30} max={300} step={5} suffix="%"
          value={Math.round((touch.thumb / START_THUMB) * 100)} onChange={(value) => set({ thumb: (value / 100) * START_THUMB })}
        />
        <ChipField
          label="Aim assist" hint="Slows and follows your aim near a target. Your bullets fly the same"
          value={touch.assist} options={ASSISTS} onPick={(assist) => set({ assist })}
        />
        <SwitchRow
          label="Up and down swapped" hint="Your thumb goes up, the view goes down."
          checked={touch.invert} onChange={(invert) => set({ invert })}
        />
      </MenuSection>
      <MenuSection title="Buttons">
        <RangeField
          label="Size" hint="All buttons at once." min={TOUCH_LIMITS.size[0] * 100} max={TOUCH_LIMITS.size[1] * 100} step={5} suffix="%"
          value={Math.round(touch.size * 100)} onChange={(value) => set({ size: value / 100 })}
        />
        <RangeField
          label="Visibility" hint="How clearly you see them." min={TOUCH_LIMITS.opacity[0] * 100} max={TOUCH_LIMITS.opacity[1] * 100} step={5} suffix="%"
          value={Math.round(touch.opacity * 100)} onChange={(value) => set({ opacity: value / 100 })}
        />
        <SwitchRow
          label="Hold jump to kick off walls" hint="Keep your thumb on jump: you push off the next wall you touch."
          checked={touch.holdJumpKicks} onChange={(holdJumpKicks) => set({ holdJumpKicks })}
        />
      </MenuSection>
    </div>
  );
}
