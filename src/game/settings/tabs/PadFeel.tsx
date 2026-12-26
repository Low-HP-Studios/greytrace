import { type ReactNode, useEffect } from "react";
import { feel, feltPad, tryOut } from "../../feel/feel";
import { type FeltPadInfo, type Ps5Way, useFeltPad } from "../../feel/felt-pad";
import { useTryOut } from "../../feel/try-out";
import { usePadInfo } from "../../input/pad/pad-info";
import type { PadSettings } from "../../input/pad/pad-settings";
import { MenuSection, RangeField } from "../../SettingsPanels";
import { getWeapon } from "../../weapons/catalog";
import type { PadTabProps } from "./ControllerTab";

const PS5_WORDS: Record<Ps5Way, string> = {
  off: "Not connected.",
  asking: "Pick the controller in the browser's window.",
  on: "Connected by cable.",
  lost: "Unplugged. Plug it in and connect it again: by cable the browser forgets it each time.",
  browser: "Your browser cannot do this. Chrome and Edge on a computer can.",
  none: "Not connected: no controller was picked.",
  click: "Click this button with the mouse.",
  bluetooth: "It is connected by Bluetooth. Works by cable for now.",
  busy: "It does not answer. Another program may be using it: close Steam and connect again.",
  load: "Could not load. Check your connection and try again, or reload the page.",
};

const FELT: readonly (readonly [keyof PadSettings["felt"], string])[] = [
  ["shots", "Shots"], ["kills", "Kills"], ["reload", "Reload"], ["movement", "Movement"], ["hits", "Hits"],
];

const PUSH_BACK: readonly (readonly [PadSettings["triggers"], string, string])[] = [
  ["off", "Off", "The triggers stay loose."],
  ["light", "Light", "Only the kick of each shot."],
  ["full", "Full", "A pressure point where the gun fires, and the kick of each shot."],
];

/** What this controller cannot do here, and why; null: nothing is missing, or the row above says it already. */
function whatIsMissing({ motors, triggerMotors, isPs5, ps5 }: FeltPadInfo): string | null {
  if (isPs5) return null;
  if (!motors) return "This browser cannot make this controller vibrate. Chrome and Edge can, with most controllers.";
  if (ps5 === "on") return null;
  return triggerMotors
    ? "The triggers of this controller buzz with each shot. They cannot push back."
    : "The triggers of this controller have no motors, so they cannot push back.";
}

/** Vibration and the push back of the triggers. Shows only what the player's controller can do. */
export function PadFeel({ settings, setSettings }: PadTabProps) {
  const { id } = usePadInfo();
  const info = useFeltPad(feltPad);
  const isTrying = useTryOut(tryOut);
  useEffect(() => () => {
    if (tryOut.isOn()) feel.stop();
  }, []);
  if (id === null) return null;

  const { pad, loadout } = settings;
  const change = (next: Partial<PadSettings>) => setSettings((prev) => ({ ...prev, pad: { ...prev.pad, ...next } }));
  const pushesBack = info.isPs5 && info.ps5 === "on";
  const canVibrate = info.motors || pushesBack;
  const gun = getWeapon(loadout.primary);
  const missing = whatIsMissing(info);
  const nothingOn = pad.vibration === 0 && !(pushesBack && pad.triggers !== "off");
  return (
    <MenuSection title="Vibration and triggers" blurb="What you feel in your hands. You can see or hear all of it, too.">
      {info.isPs5 ? <Ps5Row info={info} /> : null}
      {canVibrate ? (
        <>
          <RangeField
            label="Vibration" hint="How strong the motors run. 0 is off." min={0} max={100} step={5} suffix="%"
            value={Math.round(pad.vibration * 100)} onChange={(value) => change({ vibration: value / 100 })}
          />
          <Row label="What you feel" hint="Each one on or off. Hits are off at first: under the shots you hardly notice them.">
            {FELT.map(([key, name]) => (
              <Chip key={key} isOn={pad.felt[key]} onClick={() => change({ felt: { ...pad.felt, [key]: !pad.felt[key] } })}>{name}</Chip>
            ))}
          </Row>
        </>
      ) : null}
      {pushesBack ? (
        <Row label="Push back" hint={PUSH_BACK.find(([value]) => value === pad.triggers)?.[2] ?? ""}>
          {PUSH_BACK.map(([value, name]) => (
            <Chip key={value} isOn={pad.triggers === value} onClick={() => change({ triggers: value })}>{name}</Chip>
          ))}
        </Row>
      ) : null}
      {canVibrate ? (
        <Row
          label="Try it"
          hint={isTrying && pushesBack && pad.triggers === "full"
            ? "Pull the fire trigger slowly past its pressure point, then keep it pulled."
            : `One shot of your ${gun.name}, three in a row, then a kill.${pushesBack ? " Nothing to feel? Close Steam, or switch off its PlayStation controller support." : ""}`}
        >
          <button type="button" className="btn" disabled={nothingOn} onClick={() => (isTrying ? feel.stop() : tryOut.start(gun))}>
            {isTrying ? "Stop" : "Try it"}
          </button>
        </Row>
      ) : null}
      {missing ? <p className="field-hint">{missing}</p> : null}
    </MenuSection>
  );
}

/** Asks the browser for the way to the triggers, or gives it back. */
function Ps5Row({ info: { ps5, motors } }: { info: FeltPadInfo }) {
  return (
    <div className="field-row">
      <div>
        <div className="field-label">PS5 controller</div>
        <div className="field-hint">
          The browser asks you first. Needed for the push back of the triggers{motors ? "" : " and for vibration"}.
        </div>
        <div className="field-hint" role="status">{PS5_WORDS[ps5]}</div>
      </div>
      {ps5 === "on"
        ? <button type="button" className="btn" onClick={() => void feltPad.forget()}>Forget</button>
        : (
          // While it asks a second press does nothing; `disabled` would send the controller to the top of the page.
          <button type="button" className="btn" disabled={ps5 === "browser"} aria-busy={ps5 === "asking"} onClick={() => void feltPad.connect(true)}>
            Connect PS5 controller
          </button>
        )}
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="field-row">
      <div>
        <div className="field-label">{label}</div>
        <div className="field-hint">{hint}</div>
      </div>
      <div className="segmented-row compact">{children}</div>
    </div>
  );
}

function Chip({ isOn, onClick, children }: { isOn: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`chip-btn ${isOn ? "active" : ""}`} aria-pressed={isOn} onClick={onClick}>
      {children}
    </button>
  );
}
