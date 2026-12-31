import type { CSSProperties, Dispatch, SetStateAction } from "react";
import { GunCrosshair } from "../../hud/Crosshair";
import { MenuSection, RangeField, SwitchRow } from "../../SettingsPanels";
import type { CrosshairSettings, GameSettings } from "../../types";
import {
  CROSSHAIR_COLOR_HEX,
  CROSSHAIR_COLOR_OPTIONS,
} from "../crosshair-colors";
import { ChipField } from "../pad/ChipField";
import { findReadyCrosshair, READY_CROSSHAIRS } from "../ready-crosshairs";

/** Radius of the ring in the two small pictures: about the Breach's on a screen 1080 high, and between the two snipers'. */
const GUN_PREVIEWS = [
  { shape: "shotgun", label: "Shotgun", ring: 32 },
  { shape: "sniper", label: "Snipers", ring: 22 },
] as const;

type NormalCrosshairSettingsProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
};

export function NormalCrosshairSettings({ settings, setSettings }: NormalCrosshairSettingsProps) {
  const change = (crosshair: Partial<CrosshairSettings>) =>
    setSettings((prev) => ({ ...prev, crosshair: { ...prev.crosshair, ...crosshair } }));
  const { centerDot, special } = settings.crosshair;
  return (
    <>
        <MenuSection
          title="Base crosshair"
          blurb="Choose the shape, color, and spacing for the main reticle."
        >
          <ChipField
            label="Ready-made"
            hint="Picking one replaces your crosshair"
            value={findReadyCrosshair(settings.crosshair)}
            options={READY_CROSSHAIRS.map(({ id, label }) => ({ value: id, label }))}
            onPick={(id) => change({ ...READY_CROSSHAIRS.find((ready) => ready.id === id)?.crosshair, special })}
          />

          <div className="field-row">
            <div>
              <div className="field-label">Primary color</div>
              <div className="field-hint">
                Applies to center, inner, and outer lines
              </div>
            </div>
            <div className="color-chip-row">
              {CROSSHAIR_COLOR_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`color-chip ${
                    settings.crosshair.color === option.id
                      ? "active"
                      : ""
                  }`}
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      crosshair: {
                        ...prev.crosshair,
                        color: option.id,
                      },
                    }))}
                >
                  <span
                    className="color-chip-swatch"
                    style={{
                      backgroundColor:
                        CROSSHAIR_COLOR_HEX[option.id],
                    }}
                  />
                  {option.label}
                </button>
              ))}
            </div>
          </div>
    
          <SwitchRow
            label="Center dot"
            hint="Enable center mark"
            checked={settings.crosshair.centerDot.enabled}
            onChange={(checked) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  centerDot: {
                    ...prev.crosshair.centerDot,
                    enabled: checked,
                  },
                },
              }))}
          />
          <ChipField
            label="Center shape"
            hint="A round dot, or two small bars"
            value={centerDot.shape}
            options={[{ value: "round", label: "Dot" }, { value: "bars", label: "Bars" }]}
            onPick={(shape) => change({ centerDot: { ...centerDot, shape } })}
          />
          <RangeField
            label="Center size"
            value={settings.crosshair.centerDot.size}
            min={1}
            max={18}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  centerDot: {
                    ...prev.crosshair.centerDot,
                    size: value,
                  },
                },
              }))}
          />
          {centerDot.shape === "bars"
            ? (
              <RangeField
                label="Center thickness"
                value={centerDot.thickness}
                min={1}
                max={12}
                step={0.5}
                onChange={(thickness) => change({ centerDot: { ...centerDot, thickness } })}
              />
            )
            : null}
    
          <SwitchRow
            label="Inner lines"
            hint="Main four lines around center"
            checked={settings.crosshair.innerLines.enabled}
            onChange={(checked) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  innerLines: {
                    ...prev.crosshair.innerLines,
                    enabled: checked,
                  },
                },
              }))}
          />
          <RangeField
            label="Inner length"
            value={settings.crosshair.innerLines.length}
            min={1}
            max={28}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  innerLines: {
                    ...prev.crosshair.innerLines,
                    length: value,
                  },
                },
              }))}
          />
          <RangeField
            label="Inner thickness"
            value={settings.crosshair.innerLines.thickness}
            min={1}
            max={10}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  innerLines: {
                    ...prev.crosshair.innerLines,
                    thickness: value,
                  },
                },
              }))}
          />
          <RangeField
            label="Inner gap"
            value={settings.crosshair.innerLines.gap}
            min={0}
            max={28}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  innerLines: {
                    ...prev.crosshair.innerLines,
                    gap: value,
                  },
                },
              }))}
          />
    
          <SwitchRow
            label="Outer lines"
            hint="Secondary line ring"
            checked={settings.crosshair.outerLines.enabled}
            onChange={(checked) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  outerLines: {
                    ...prev.crosshair.outerLines,
                    enabled: checked,
                  },
                },
              }))}
          />
          <RangeField
            label="Outer length"
            value={settings.crosshair.outerLines.length}
            min={1}
            max={28}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  outerLines: {
                    ...prev.crosshair.outerLines,
                    length: value,
                  },
                },
              }))}
          />
          <RangeField
            label="Outer thickness"
            value={settings.crosshair.outerLines.thickness}
            min={1}
            max={10}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  outerLines: {
                    ...prev.crosshair.outerLines,
                    thickness: value,
                  },
                },
              }))}
          />
          <RangeField
            label="Outer gap"
            value={settings.crosshair.outerLines.gap}
            min={0}
            max={36}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  outerLines: {
                    ...prev.crosshair.outerLines,
                    gap: value,
                  },
                },
              }))}
          />
    
          <SwitchRow
            label="Black outline"
            hint="Adds contrast behind center + lines"
            checked={settings.crosshair.outline.enabled}
            onChange={(checked) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  outline: {
                    ...prev.crosshair.outline,
                    enabled: checked,
                  },
                },
              }))}
          />
          <RangeField
            label="Outline thickness"
            value={settings.crosshair.outline.thickness}
            min={0}
            max={4}
            step={0.1}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  outline: {
                    ...prev.crosshair.outline,
                    thickness: value,
                  },
                },
              }))}
          />
          <RangeField
            label="Outline opacity"
            value={settings.crosshair.outline.opacity}
            min={0}
            max={1}
            step={0.01}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  outline: {
                    ...prev.crosshair.outline,
                    opacity: value,
                  },
                },
              }))}
          />
    
        </MenuSection>
    
        <MenuSection
          title="Guns"
          blurb="These show where the hip shots of the gun really land."
        >
          <SwitchRow
            label="Special crosshairs"
            hint="The shotgun and the snipers get a shape of their own"
            checked={special}
            onChange={(checked) => change({ special: checked })}
          />
          <div className={`gun-crosshair-previews${special ? "" : " is-off"}`}>
            {GUN_PREVIEWS.map(({ shape, label, ring }) => (
              <figure key={shape}>
                <div className="gun-crosshair-stage" style={{ "--ch-spread": ring } as CSSProperties}>
                  <GunCrosshair shape={shape} crosshair={settings.crosshair} />
                </div>
                <figcaption>{label}</figcaption>
              </figure>
            ))}
          </div>
        </MenuSection>

        <MenuSection
          title="Spread"
          blurb="With lines, every hip shot lands inside them. How far they stand apart depends only on the gun, and they close as you aim."
        >
          <SwitchRow
            label="Show real spread"
            hint="The gaps above are the smallest it closes to. Off draws fixed lines. A dot always stays the same."
            checked={settings.crosshair.dynamic.enabled}
            onChange={(checked) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  dynamic: {
                    ...prev.crosshair.dynamic,
                    enabled: checked,
                  },
                },
              }))}
          />
        </MenuSection>

        <MenuSection
          title="Misses"
          blurb="Bullets take a moment to arrive, so a runner needs some lead."
        >
          <SwitchRow
            label="Miss ring"
            hint="A thin ring stands for a moment where your bullet went past a target. Also while aiming."
            checked={settings.missRing}
            onChange={(checked) => setSettings((prev) => ({ ...prev, missRing: checked }))}
          />
        </MenuSection>
    </>
  );
}
