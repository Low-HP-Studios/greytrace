import type { Dispatch, SetStateAction } from "react";
import { MenuSection, RangeField, SwitchRow } from "../../SettingsPanels";
import type { GameSettings } from "../../types";
import {
  CROSSHAIR_COLOR_HEX,
  CROSSHAIR_COLOR_OPTIONS,
} from "../crosshair-colors";

type NormalCrosshairSettingsProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
};

export function NormalCrosshairSettings({ settings, setSettings }: NormalCrosshairSettingsProps) {
  return (
    <>
        <MenuSection
          title="Base crosshair"
          blurb="Choose the shape, color, and spacing for the main reticle."
        >
          <div className="field-row">
            <div>
              <div className="field-label">Primary Color</div>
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
            label="Center Dot"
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
          <RangeField
            label="Center Size"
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
          <RangeField
            label="Center Thickness"
            value={settings.crosshair.centerDot.thickness}
            min={1}
            max={12}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  centerDot: {
                    ...prev.crosshair.centerDot,
                    thickness: value,
                  },
                },
              }))}
          />
    
          <SwitchRow
            label="Inner Lines"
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
            label="Inner Length"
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
            label="Inner Thickness"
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
            label="Inner Gap"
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
            label="Outer Lines"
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
            label="Outer Length"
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
            label="Outer Thickness"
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
            label="Outer Gap"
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
            label="Black Outline"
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
            label="Outline Thickness"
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
            label="Outline Opacity"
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
          title="Spread"
          blurb="Every hip shot lands inside the lines. How far they stand apart depends only on the gun, and they close as you aim."
        >
          <SwitchRow
            label="Show real spread"
            hint="The gaps above are the smallest it closes to. Off draws a fixed crosshair."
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
