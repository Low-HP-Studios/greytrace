import { isPhone } from "../../phone/phone-profile";
import { type Dispatch, type SetStateAction, useState } from "react";
import { MenuSection, RangeField, SwitchRow } from "../../SettingsPanels";
import { brandOf } from "../../input/pad/brand";
import { usePadInfo } from "../../input/pad/pad-info";
import {
  ASSIST_STRENGTHS,
  DEFAULT_PAD_SETTINGS,
  PAD_LIMITS,
  type PadSettings,
} from "../../input/pad/pad-settings";
import { ASSIST_NAMES } from "../../input/device-words";
import type { GameSettings } from "../../types";
import { ButtonList } from "../pad/ButtonList";
import { ChipField } from "../pad/ChipField";
import { MeasureButton } from "../pad/MeasureButton";
import { controllerName } from "../pad/pad-words";
import { StickFields } from "../pad/StickFields";
import { PadFeel } from "./PadFeel";
import "../pad/pad-tab.css";

export type PadTabProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
};

const PICTURES = [
  { value: "auto", label: "Automatic" },
  { value: "letters", label: "Letters" },
  { value: "shapes", label: "Shapes" },
  { value: "dots", label: "Dots" },
] as const;
const FEELS = [
  { value: "fine", label: "Fine" },
  { value: "normal", label: "Normal" },
  { value: "quick", label: "Quick" },
  { value: "straight", label: "Straight" },
] as const;
const ASSISTS = ASSIST_STRENGTHS.map((value) => ({ value, label: ASSIST_NAMES[value] }));
const SPRINTS = [{ value: "press", label: "Press" }, { value: "push", label: "At full push" }] as const;
const CROUCHES = [{ value: "tap", label: "Tap" }, { value: "hold", label: "Hold" }] as const;
const LAYOUTS = [
  { value: "standard", label: "Standard" },
  { value: "thumbs", label: "Thumbs stay" },
  { value: "own", label: "Own" },
] as const;

/** Sticks, buttons, dead zones and aim assist (`settings.pad`). Without a controller there is nothing to set. */
export function ControllerTab(props: PadTabProps) {
  const { id, unknown } = usePadInfo();
  return (
    <div className="menu-sections">
      {id === null ? <NoController unknown={unknown} /> : <Controller {...props} id={id} />}
    </div>
  );
}

function NoController({ unknown }: { unknown: boolean }) {
  return (
    <MenuSection title="Your controller" blurb={isPhone ? "Play with a controller, by cable or Bluetooth." : "Play with a controller in place of mouse and keyboard."}>
      {unknown
        ? (
          <>
            <p className="warning-note">This controller has a layout the browser does not know.</p>
            <p className="field-hint">
              Many controllers have a second mode. Look for X or XInput on a switch or in the manual, then plug it in again.
            </p>
          </>
        )
        : <p className="field-hint">Press any button on your controller.</p>}
    </MenuSection>
  );
}

function Controller({ id, settings, setSettings }: PadTabProps & { id: string }) {
  const { pad } = settings;
  const change = (next: (pad: PadSettings) => PadSettings) =>
    setSettings((prev) => ({ ...prev, pad: next(prev.pad) }));
  const set = (part: Partial<PadSettings>) => change((now) => ({ ...now, ...part }));
  const pictures = pad.pictures === "auto" ? brandOf(id) : pad.pictures;

  /** A share, shown in percent. */
  const share = (key: Exclude<keyof typeof PAD_LIMITS, "turn">) => ({
    value: Math.round(pad[key] * 100),
    min: PAD_LIMITS[key][0] * 100,
    max: PAD_LIMITS[key][1] * 100,
    suffix: "%",
    onChange: (percent: number) => set({ [key]: percent / 100 }),
  });

  return (
    <>
      <MenuSection title="Your controller" blurb={`${controllerName(id)}. The dots show your sticks, the rings their dead zones.`}>
        <StickFields pad={pad} />
        <ChipField
          label="Button pictures"
          hint="Automatic goes by the name of your controller"
          value={pad.pictures}
          options={PICTURES}
          onPick={(next) => set({ pictures: next })}
        />
      </MenuSection>

      <MenuSection title="Looking" blurb="How far the view turns with the stick.">
        <RangeField
          label="Turn speed"
          hint="With the stick all the way out, not aiming"
          value={pad.turn}
          min={PAD_LIMITS.turn[0]}
          max={PAD_LIMITS.turn[1]}
          step={5}
          suffix="°/s"
          onChange={(turn) => set({ turn })}
        />
        <RangeField label="Up and down" hint="Share of the turn speed" step={5} {...share("upDown")} />
        <ChipField
          label="Stick feel"
          hint="Fine is slow near the middle, Straight goes with your thumb"
          value={pad.feel}
          options={FEELS}
          onPick={(feel) => set({ feel })}
        />
        <RangeField
          label="Aimed"
          hint="Share of the turn speed with the sight up. The zoom slows it further"
          step={5}
          {...share("aimed")}
        />
        <RangeField label="Behind a scope" hint="On top of that, from 2x on" step={5} {...share("scoped")} />
        <SwitchRow
          label="Invert up and down"
          hint="Push the stick up to look down"
          checked={pad.invert}
          onChange={(invert) => set({ invert })}
        />
      </MenuSection>

      <MenuSection title="Aim assist" blurb="Slows and follows your aim near a target. Your bullets fly the same.">
        <ChipField
          label="Strength"
          hint="Only while you move the stick yourself. Your best scores say what you played with"
          value={pad.assist}
          options={ASSISTS}
          onPick={(assist) => set({ assist })}
        />
      </MenuSection>

      <MenuSection title="Moving">
        <ChipField
          label="Sprint"
          hint="Press: push the stick in once. At full push: it starts by itself"
          value={pad.sprint}
          options={SPRINTS}
          onPick={(sprint) => set({ sprint })}
        />
        <ChipField
          label="Crouch"
          hint="Tap: one press down, one press up. Hold: down while you hold the button"
          value={pad.crouch}
          options={CROUCHES}
          onPick={(crouch) => set({ crouch })}
        />
        <SwitchRow
          label="Swap sticks"
          hint="Move with the right stick, look with the left"
          checked={pad.swapSticks}
          onChange={(swapSticks) => set({ swapSticks })}
        />
      </MenuSection>

      <MenuSection title="Dead zones" blurb="How far a stick has to go before it counts. Larger if your view drifts.">
        <RangeField label="Left stick" step={1} {...share("deadLeft")} />
        <RangeField label="Right stick" step={1} {...share("deadRight")} />
        <MeasureButton onMeasured={set} />
      </MenuSection>

      <MenuSection title="Buttons" blurb="Pick a row, then press the button you want for it.">
        <ChipField
          label="Layout"
          hint="Thumbs stay: jump and crouch never take your thumb off the right stick"
          value={pad.layout}
          options={LAYOUTS}
          onPick={(layout) => set({ layout })}
        />
        <ButtonList pad={pad} pictures={pictures} onChange={change} />
      </MenuSection>

      <PadFeel settings={settings} setSettings={setSettings} />

      <StartValues onReset={() => set({ ...DEFAULT_PAD_SETTINGS })} />
    </>
  );
}

function StartValues({ onReset }: { onReset: () => void }) {
  const [isAsked, setIsAsked] = useState(false);
  if (!isAsked) {
    return (
      <div className="pad-reset">
        <button type="button" className="btn" onClick={() => setIsAsked(true)}>Back to the start values</button>
      </div>
    );
  }
  return (
    <div className="pad-reset" role="alertdialog" aria-label="Are you sure?">
      <p>Set everything on this page back, your own buttons too?</p>
      <button
        type="button"
        className="btn"
        onClick={() => {
          onReset();
          setIsAsked(false);
        }}
      >
        Set back
      </button>
      <button type="button" className="btn" autoFocus onClick={() => setIsAsked(false)}>Keep them</button>
    </div>
  );
}
