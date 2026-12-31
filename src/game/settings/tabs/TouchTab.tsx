import { type Dispatch, type SetStateAction, useState } from "react";
import { ASSIST_NAMES } from "../../input/device-words";
import { ASSIST_STRENGTHS } from "../../input/pad/pad-settings";
import { openLayoutEditor } from "../../phone/editor/layout-editor-store";
import { MenuSection, RangeField, SwitchRow } from "../../SettingsPanels";
import type { GameSettings } from "../../types";
import { ChipField } from "../pad/ChipField";
import {
  DEFAULT_TOUCH_SETTINGS, getButtonHint, getLayoutName, OWN_NAMES, READY_NAMES, type SightSpeeds, TOUCH_LIMITS, type TouchSettings,
} from "../touch/touch-settings";
import { TILTS, useTiltChoice } from "../touch/use-tilt-choice";

const { thumb: START_THUMB } = DEFAULT_TOUCH_SETTINGS;
const ASSISTS = ASSIST_STRENGTHS.map((value) => ({ value, label: ASSIST_NAMES[value] }));

/** The hip has the speeds themselves. */
type Sight = Exclude<keyof SightSpeeds, "hip">;
const SIGHTS: readonly { value: Sight; label: string }[] = [
  { value: "low", label: "Irons, dot" },
  { value: "x2", label: "2x" },
  { value: "x3", label: "3x" },
  { value: "x4", label: "4x" },
  { value: "x8", label: "8x" },
];

const percent = (share: number) => Math.round(share * 100);
const [LEAST_SPEED, MOST_SPEED] = TOUCH_LIMITS.sightSpeed;
const SPEED = { min: percent(LEAST_SPEED), max: percent(MOST_SPEED), step: 5, suffix: "%" };

/** Thumb, tilt, aim assist and the buttons on the glass (`settings.touch`). */
export function TouchTab({ settings: { touch, windowMode }, setSettings }: {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
}) {
  const change = (next: (touch: TouchSettings) => Partial<TouchSettings>) =>
    setSettings((prev) => ({ ...prev, touch: { ...prev.touch, ...next(prev.touch) } }));
  const set = (part: Partial<TouchSettings>) => change(() => part);
  const tilt = useTiltChoice(touch.tilt, set);
  const tilts = touch.tilt !== "off";
  const [sight, setSight] = useState<Sight>("low");
  const setSpeed = (list: "thumbBy" | "tiltBy", value: number) =>
    change((now) => ({ [list]: { ...now[list], [sight]: value / 100 } }));

  const layouts = [...READY_NAMES, ...OWN_NAMES.filter((name) => touch.own[name])]
    .map((value) => ({ value, label: getLayoutName(touch, value) }));

  return (
    <div className="menu-sections">
      <MenuSection title="Aiming">
        <RangeField
          label="Thumb speed" hint="How far the view turns when your thumb moves. 100% is the start value."
          min={30} max={300} step={5} suffix="%"
          value={percent(touch.thumb / START_THUMB)} onChange={(value) => set({ thumb: (value / 100) * START_THUMB })}
        />
        <ChipField label="Tilt to aim" hint={tilt.hint} value={touch.tilt} options={TILTS} onPick={tilt.pick} />
        {tilts
          ? (
            <RangeField
              label="Tilt speed" hint="At 3 the view turns 3 times as far as the phone."
              min={TOUCH_LIMITS.tiltRatio[0]} max={TOUCH_LIMITS.tiltRatio[1]} step={0.1}
              value={touch.tiltRatio} onChange={(tiltRatio) => set({ tiltRatio })}
            />
          )
          : null}
        <ChipField
          label="Aim assist" hint="Slows and follows near a target, only while your thumb turns the view. Bullets fly the same."
          value={touch.assist} options={ASSISTS} onPick={(assist) => set({ assist })}
        />
      </MenuSection>

      <MenuSection title="Speed for each sight" blurb="At 100% a sight feels as fast on the screen as without one.">
        <ChipField label="Sight" hint="Each has its own speeds" value={sight} options={SIGHTS} onPick={setSight} />
        <RangeField label="Thumb" {...SPEED} value={percent(touch.thumbBy[sight])} onChange={(value) => setSpeed("thumbBy", value)} />
        {tilts
          ? <RangeField label="Tilt" {...SPEED} value={percent(touch.tiltBy[sight])} onChange={(value) => setSpeed("tiltBy", value)} />
          : null}
      </MenuSection>

      <MenuSection title="Buttons" blurb={getButtonHint(touch)}>
        <ChipField
          label="Layout" hint="Three and four fingers have buttons at the top, too. Your own ones follow."
          value={touch.layout} options={layouts} onPick={(layout) => set({ layout })}
        />
        <div className="field-row">
          <div>
            <div className="field-label">Your own layout</div>
            <div className="field-hint">Move, size, fade, add and remove every button. A copied settings profile holds your layouts, too.</div>
          </div>
          <div className="segmented-row compact">
            <button type="button" className="chip-btn" onClick={() => openLayoutEditor(windowMode)}>Edit buttons</button>
          </div>
        </div>
        <RangeField
          label="Size" hint="All buttons at once." min={percent(TOUCH_LIMITS.size[0])} max={percent(TOUCH_LIMITS.size[1])} step={5} suffix="%"
          value={percent(touch.size)} onChange={(value) => set({ size: value / 100 })}
        />
        <RangeField
          label="Visibility" hint="How clearly you see them." min={percent(TOUCH_LIMITS.opacity[0])} max={percent(TOUCH_LIMITS.opacity[1])} step={5} suffix="%"
          value={percent(touch.opacity)} onChange={(value) => set({ opacity: value / 100 })}
        />
        <SwitchRow
          label="Hold jump to kick off walls" hint="Keep your thumb on jump: you push off the next wall you touch."
          checked={touch.holdJumpKicks} onChange={(holdJumpKicks) => set({ holdJumpKicks })}
        />
      </MenuSection>

      <MenuSection title="More for the thumb and the tilt">
        <SwitchRow
          label="Quick swipes turn further" hint="Only sideways and without a sight. Swiping back slowly does not undo it."
          checked={touch.swipeBoost} onChange={(swipeBoost) => set({ swipeBoost })}
        />
        <SwitchRow
          label="Thumb: up and down swapped" hint="Your thumb goes up, the view goes down."
          checked={touch.invert} onChange={(invert) => set({ invert })}
        />
        {tilts
          ? (
            <SwitchRow
              label="Tilt: up and down swapped" hint="You tip the phone up, the view goes down."
              checked={touch.tiltInvert} onChange={(tiltInvert) => set({ tiltInvert })}
            />
          )
          : null}
      </MenuSection>
    </div>
  );
}
