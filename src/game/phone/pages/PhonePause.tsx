import { type ComponentProps, useEffect, useRef, useState } from "react";
import { PadPicturePrint } from "../../hud/PadPrint";
import { type HelpProps, HelpRows } from "../../hud/PlaygroundHud";
import { ASSIST_NAMES } from "../../input/device-words";
import { useFocusLayer } from "../../input/focus/use-focus-layer";
import { useDevice } from "../../input/hands";
import { ASSIST_STRENGTHS } from "../../input/pad/pad-settings";
import { REPORT_OPEN } from "../../internal";
import { openGunRack, playHasGuns, resumeSession } from "../../session";
import { ChipField } from "../../settings/pad/ChipField";
import { SettingsModal } from "../../settings/SettingsModal";
import { DEFAULT_TOUCH_SETTINGS, getButtonHint, TOUCH_LIMITS, type TouchSettings } from "../../settings/touch/touch-settings";
import { TILTS, useTiltChoice } from "../../settings/touch/use-tilt-choice";
import { RangeField } from "../../SettingsPanels";
import { closeOnBack } from "../close-on-back";
import { PhoneFrameRate } from "../PhoneFrameRate";
import { openLayoutEditor } from "../editor/layout-editor-store";
import "./phone-pages.css";

/**
 * The pause of a phone: the ways on at the left, and beside them what one changes between two tries. Everything
 * else is behind "All settings", the same window as in the menu; closing it leads back here.
 */

const ASSISTS = ASSIST_STRENGTHS.map((value) => ({ value, label: ASSIST_NAMES[value] }));
const percent = (part: number) => Math.round(part * 100);

type PhonePauseProps = Omit<ComponentProps<typeof SettingsModal>, "isPauseMenu" | "onClose" | "resumeKey"> & { help: HelpProps };

export function PhonePause(props: PhonePauseProps) {
  const { state, saved, mapLabel, onResume, onReturnToLobby, run, help } = props;
  const { settings: { touch, pad, windowMode }, setSettings, audioVolumes, setAudioVolumes } = saved;
  const [allSettings, setAllSettings] = useState(false);
  const [showsHelp, setShowsHelp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const device = useDevice();
  // As he paused: a finger after a key would else move the button away from under itself.
  const [hasEditor] = useState(device === "touch");
  const [hasGuns] = useState(device !== "mouse" && playHasGuns());
  /** Two in a row: with an even number before it the last one has a row of its own. */
  const isBackAlone = (Number(hasGuns) + 1 + (run?.onEnd ? 2 : 1) + Number(hasEditor)) % 2 === 0;
  const setTouch = (part: Partial<TouchSettings>) =>
    setSettings((prev) => ({ ...prev, touch: { ...prev.touch, ...part } }));
  const tilt = useTiltChoice(touch.tilt, setTouch);

  useFocusLayer({
    id: "phone-pause",
    level: 3,
    root: () => rootRef.current,
    start: ".gt-play",
    scroll: ".gt-pp-quick",
    buttons: { east: onResume, menu: onResume },
  }, !allSettings);

  // Android's back closes the window of the settings, not the game behind it.
  useEffect(() => (allSettings ? closeOnBack(() => setAllSettings(false)) : undefined), [allSettings]);

  if (allSettings) {
    return <SettingsModal {...props} isPauseMenu={false} resumeKey="" onClose={() => setAllSettings(false)} />;
  }

  return (
    <div className="gt-pp" ref={rootRef} role="dialog" aria-modal="true" aria-label="Paused" onClick={(event) => event.stopPropagation()}>
      <div className="gt-pp-ways">
        <p className="gt-pp-where">{mapLabel}, paused</p>
        <button type="button" className="gt-play" onClick={onResume}>
          <span className="gt-play-label">Resume</span>
        </button>
        {/* The mouse has to be asked for first: with one on the phone, resume and then the gun menu. */}
        {!hasGuns ? null : (
          <button
            type="button"
            className="gt-btn"
            style={device === "mouse" ? { visibility: "hidden" } : undefined}
            onClick={() => {
              resumeSession();
              openGunRack();
            }}
          >
            Guns
          </button>
        )}
        <button
          type="button"
          className="gt-btn"
          onClick={() => {
            state.setMenuTab(device === "pad" ? "controller" : "touch");
            setAllSettings(true);
          }}
        >
          All settings
        </button>
        {run
          ? null
          : (
            <button type="button" className="gt-btn" aria-pressed={showsHelp} onClick={() => setShowsHelp(!showsHelp)}>
              {showsHelp ? "Hide help" : "Help"}
            </button>
          )}
        {run
          ? (
            <>
              <button type="button" className="gt-btn" onClick={run.onRestart}>Restart run</button>
              {run.onEnd ? <button type="button" className="gt-btn" onClick={run.onEnd}>End run</button> : null}
            </>
          )
          : null}
        {hasEditor ? <button type="button" className="gt-btn" onClick={() => openLayoutEditor(windowMode)}>Edit buttons</button> : null}
        <button type="button" className={`gt-btn gt-btn--quiet${isBackAlone ? " is-wide" : ""}`} onClick={onReturnToLobby}>Back to menu</button>
        {hasEditor && !run ? <p className="gt-pp-hint">{getButtonHint(touch)}</p> : null}
      </div>

      <section className={`gt-pp-quick gt-settings-content${REPORT_OPEN ? " has-report" : ""}`} aria-label="Quick settings">
        {showsHelp && !run ? <div className="gt-pp-help"><HelpRows {...help} /></div> : null}
        {device === "pad"
          ? (
            <>
              <ChipField
                label="Aim assist" hint="Slows and follows your aim near a target." value={pad.assist} options={ASSISTS}
                onPick={(assist) => setSettings((prev) => ({ ...prev, pad: { ...prev.pad, assist } }))}
              />
              <p className="gt-pp-pad"><PadPicturePrint picture="rightStick" /> Sticks, buttons and vibration are in All settings.</p>
            </>
          )
          : (
            <>
              <RangeField
                label="Thumb speed" min={30} max={300} step={5} suffix="%"
                value={percent(touch.thumb / DEFAULT_TOUCH_SETTINGS.thumb)}
                onChange={(value) => setTouch({ thumb: (value / 100) * DEFAULT_TOUCH_SETTINGS.thumb })}
              />
              <ChipField label="Tilt to aim" hint={tilt.hint} value={touch.tilt} options={TILTS} onPick={tilt.pick} />
              {touch.tilt === "off"
                ? null
                : (
                  <RangeField
                    label="Tilt speed" min={TOUCH_LIMITS.tiltRatio[0]} max={TOUCH_LIMITS.tiltRatio[1]} step={0.1}
                    value={touch.tiltRatio} onChange={(tiltRatio) => setTouch({ tiltRatio })}
                  />
                )}
              <ChipField
                label="Aim assist" hint="Slows and follows your aim near a target." value={touch.assist} options={ASSISTS}
                onPick={(assist) => setTouch({ assist })}
              />
              <RangeField
                label="Button size" min={percent(TOUCH_LIMITS.size[0])} max={percent(TOUCH_LIMITS.size[1])} step={5} suffix="%"
                value={percent(touch.size)} onChange={(value) => setTouch({ size: value / 100 })}
              />
              <RangeField
                label="Buttons visible" min={percent(TOUCH_LIMITS.opacity[0])} max={percent(TOUCH_LIMITS.opacity[1])} step={5} suffix="%"
                value={percent(touch.opacity)} onChange={(value) => setTouch({ opacity: value / 100 })}
              />
            </>
          )}
        <PhoneFrameRate settings={saved.settings} setSettings={setSettings} />
        <RangeField
          label="Volume" min={0} max={100} step={5} suffix="%"
          value={percent(audioVolumes.master)} onChange={(value) => setAudioVolumes((prev) => ({ ...prev, master: value / 100 }))}
        />
      </section>
    </div>
  );
}
