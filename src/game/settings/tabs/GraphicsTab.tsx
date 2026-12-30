import { useRef, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { MenuSection, RangeField, SwitchRow } from "../../SettingsPanels";
import { GameSettings, HudOverlayToggles, PictureShape } from "../../types";
import { namedRefreshHz, useDisplayHz } from "../../scene/runtime/display-rate";
import { useHasKeys } from "../../phone/has-keys";
import { isPhone } from "../../phone/phone-profile";
import { PhoneFrameRate } from "../../phone/PhoneFrameRate";
import { isFullscreenSupported } from "../../session-input";
import { PIXEL_RATIO_OPTIONS } from "../settings-constants";
import {
  applyGraphicsPreset,
  FPS_CAP_OPTIONS,
  GRAPHICS_PRESET_OPTIONS,
  MAX_PIXEL_RATIO_OPTIONS,
  withGraphicsChange,
} from "../graphics-presets";
import { STATS_BAR_OPTIONS } from "../stats-bar-mode";
import { TARGET_COLOR_OPTIONS } from "../target-colors";
import { useWindowSize } from "../use-window-size";
import {
  DEFAULT_FOV,
  FOV_ACROSS,
  fovAcross,
  fovFromAcross,
  getDrawnSize,
  getStretchedPicture,
  type WindowSize,
} from "../view-size";

type GraphicsTabProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
  hudPanels: HudOverlayToggles;
  setHudPanels: Dispatch<SetStateAction<HudOverlayToggles>>;
};

type ChoiceRowProps<T> = {
  label: string;
  hint: ReactNode;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; swatch?: string }>;
  onChange: (value: T) => void;
};

function ChoiceRow<T extends string | number>({
  label,
  hint,
  value,
  options,
  onChange,
}: ChoiceRowProps<T>) {
  return (
    <div className="field-row">
      <div>
        <div className="field-label">{label}</div>
        <div className="field-hint">{hint}</div>
      </div>
      <div className="segmented-row compact">
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            className={`chip-btn ${value === option.value ? "active" : ""}`}
            onClick={() => onChange(option.value)}
          >
            {option.swatch
              ? <span className="chip-swatch" style={{ background: option.swatch }} />
              : null}
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const PICTURE_SHAPE_OPTIONS: Array<{ value: PictureShape; label: string }> = [
  { value: "screen", label: "Your screen" },
  { value: "16:10", label: "16:10" },
  { value: "4:3", label: "4:3" },
  { value: "5:4", label: "5:4" },
];

/** A phone's browser has no windows. */
const HERE = isPhone ? { place: "On this screen", name: "screen" } : { place: "In this window", name: "window" };

/** What the picture shape makes of this window, in pixels of the screen. */
function describePicture(settings: GameSettings, window: WindowSize): string {
  const drawn = getDrawnSize(settings, window);
  const size = `${drawn.width} x ${drawn.height}`;
  if (settings.pictureShape === "screen") return `${HERE.place} the game draws ${size}.`;
  if (!getStretchedPicture(settings.pictureShape, window)) {
    return `This ${HERE.name} is not wider than ${settings.pictureShape}, so nothing is stretched: the game draws ${size}.`;
  }
  const full = [window.width, window.height].map((side) => Math.round(side * window.pixelRatio)).join(" x ");
  return `${HERE.place} the game draws ${size} and stretches it to ${full}.`;
}

const SHADOW_OPTIONS = [
  { value: "off", label: "Off" },
  { value: "low", label: "Low" },
  { value: "high", label: "High" },
] as const;

export function GraphicsTab({
  settings,
  setSettings,
  hudPanels,
  setHudPanels,
}: GraphicsTabProps) {
  const shadowValue = settings.shadows ? settings.shadowQuality : "off";
  const windowSize = useWindowSize();
  const hasKeys = useHasKeys();
  const across = fovAcross(settings.fov);
  // A save can hold more than the slider offers: then it reaches as far as that.
  const fovRange = useRef<{ min: number; max: number }>(FOV_ACROSS);
  fovRange.current = {
    min: Math.min(fovRange.current.min, across),
    max: Math.max(fovRange.current.max, across),
  };
  const displayHz = useDisplayHz();
  const fpsCapOptions = FPS_CAP_OPTIONS.map((option) =>
    option.value === 0 && displayHz > 0
      ? { ...option, label: `${option.label} (${namedRefreshHz(displayHz)})` }
      : option
  );

  return (
    <div className="menu-sections">
      {isPhone && !isFullscreenSupported() ? null : <MenuSection
        title="Display"
        blurb={isPhone
          ? "Leaving fullscreen pauses the game."
          : "In fullscreen, Esc pauses and resumes. Hold Esc to leave fullscreen."}
      >
        <SwitchRow
          label="Play in fullscreen"
          hint={isPhone
            ? "Play and Resume take the whole screen, if the browser allows it."
            : "Play opens fullscreen. In a window the browser takes Esc, and resuming needs Enter or a click."}
          checked={settings.windowMode === "fullscreen"}
          onChange={(checked) =>
            setSettings((prev) => ({
              ...prev,
              windowMode: checked ? "fullscreen" : "windowed",
            }))}
        />
      </MenuSection>}
      <MenuSection
        title="View"
        blurb="How much of the range you see, and how wide it is drawn."
      >
        <RangeField
          label="Field of view"
          hint={`Degrees from side to side on a 16:9 screen; ${fovAcross(DEFAULT_FOV)} is the default. Higher shows more around you, but targets look smaller. The gun keeps its size${hasKeys ? " and the mouse its speed" : ""}.`}
          value={across}
          min={fovRange.current.min}
          max={fovRange.current.max}
          step={1}
          suffix="°"
          onChange={(next) => setSettings((prev) => ({ ...prev, fov: fovFromAcross(next) }))}
        />
        <ChoiceRow
          label="Picture shape"
          hint={
            <>
              Stretches a narrower 3D picture over the whole {HERE.name}: targets look wider, but you
              see less at the sides. Menus and text stay sharp.
              <span className="picture-size">{describePicture(settings, windowSize)}</span>
            </>
          }
          value={settings.pictureShape}
          options={PICTURE_SHAPE_OPTIONS}
          onChange={(pictureShape) => setSettings((prev) => ({ ...prev, pictureShape }))}
        />
      </MenuSection>
      <MenuSection
        title="Quality preset"
        blurb={isPhone
          ? "Phone suits most phones. Changing an option under Render quality switches to Custom."
          : "Low suits older laptops; High suits strong desktop GPUs. Changing an option under Render quality switches to Custom."}
      >
        <ChoiceRow
          label="Preset"
          hint={`Sets render scale, pixel ratio, antialiasing${isPhone ? " and shadows" : ", shadows and the FPS cap"}`}
          value={settings.graphicsPreset}
          options={GRAPHICS_PRESET_OPTIONS}
          onChange={(preset) =>
            setSettings((prev) => applyGraphicsPreset(prev, preset))}
        />
        {isPhone ? <PhoneFrameRate settings={settings} setSettings={setSettings} /> : null}
        <SwitchRow
          label="Dynamic resolution"
          hint="Lowers the render scale while the frame rate drops, and raises it again when there is headroom."
          checked={settings.dynamicResolution}
          onChange={(checked) =>
            setSettings((prev) => ({
              ...prev,
              dynamicResolution: checked,
            }))}
        />
      </MenuSection>
      <MenuSection
        title="Visibility"
        blurb="Pick the target color you spot fastest. Purple or blue can help if red is hard for you to see."
      >
        <ChoiceRow
          label="Target color"
          hint="Clothing of the range targets and bots"
          value={settings.targetColor}
          options={TARGET_COLOR_OPTIONS}
          onChange={(targetColor) =>
            setSettings((prev) => ({ ...prev, targetColor }))}
        />
        {isPhone ? null : <SwitchRow
          label="Stance sign"
          hint="A small figure at the bottom left shows if you stand, walk, run, crouch or slide."
          checked={hudPanels.stanceSign}
          onChange={(stanceSign) => setHudPanels((prev) => ({ ...prev, stanceSign }))}
        />}
      </MenuSection>
      <MenuSection
        title="Render quality"
        blurb="Fine-tune the preset. The biggest costs are resolution and shadows."
      >
        <ChoiceRow
          label="Render scale"
          hint="Fraction of the screen resolution the 3D scene renders at"
          value={settings.pixelRatioScale}
          options={PIXEL_RATIO_OPTIONS}
          onChange={(pixelRatioScale) =>
            setSettings((prev) => withGraphicsChange(prev, { pixelRatioScale }))}
        />
        <ChoiceRow
          label="Max pixel ratio"
          hint={isPhone ? "A phone's screen has about 3 pixels to a point. More look sharper and cost speed" : "Limit for high-DPI and scaled laptop screens"}
          value={settings.maxPixelRatio}
          options={MAX_PIXEL_RATIO_OPTIONS}
          onChange={(maxPixelRatio) =>
            setSettings((prev) => withGraphicsChange(prev, { maxPixelRatio }))}
        />
        <SwitchRow
          label="Antialiasing"
          hint="Smooth edges (MSAA). Changing it briefly reloads the 3D view."
          checked={settings.antialias}
          onChange={(antialias) =>
            setSettings((prev) => withGraphicsChange(prev, { antialias }))}
        />
        <ChoiceRow
          label="Shadows"
          hint="Sun shadows near you. Low: characters and walls, on the ground only. High: sharper, the whole scene. Off: soft blobs under characters."
          value={shadowValue}
          options={SHADOW_OPTIONS}
          onChange={(value) =>
            setSettings((prev) =>
              withGraphicsChange(
                prev,
                value === "off"
                  ? { shadows: false }
                  : { shadows: true, shadowQuality: value },
              )
            )}
        />
        {isPhone ? null : <ChoiceRow
          label="FPS cap"
          hint="The most pictures the game draws per second. Monitor rate: one for every refresh of your screen, the most a browser can show. A lower number keeps the PC cooler and quieter."
          value={settings.fpsCap}
          options={fpsCapOptions}
          onChange={(fpsCap) =>
            setSettings((prev) => withGraphicsChange(prev, { fpsCap }))}
        />}
      </MenuSection>
      <MenuSection
        title="Performance display"
        blurb={isPhone
          ? "CPU and GPU show how much of each frame this game's own work fills. GPU is left out where the browser does not report it."
          : "CPU and GPU show how much of each frame this game's own work fills, not how busy the whole PC is, so Task Manager shows other numbers. GPU is left out where the browser does not report it."}
      >
        <ChoiceRow
          label="Stats bar"
          hint={`Top right while you play${hasKeys ? "; P steps through it" : ""}. Full adds the time per frame, the 1% low (your slowest frames in the last 10 seconds, as FPS), CPU and GPU.`}
          value={hudPanels.statsBar}
          options={STATS_BAR_OPTIONS}
          onChange={(statsBar) => setHudPanels((prev) => ({ ...prev, statsBar }))}
        />
      </MenuSection>
    </div>
  );
}
