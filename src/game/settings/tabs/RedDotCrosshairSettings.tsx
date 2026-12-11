import type { Dispatch, SetStateAction } from "react";
import { MenuSection, RangeField, SwitchRow } from "../../SettingsPanels";
import type { GameSettings } from "../../types";
import {
  CROSSHAIR_COLOR_HEX,
  CROSSHAIR_COLOR_OPTIONS,
} from "../crosshair-colors";

type RedDotCrosshairSettingsProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
};

export function RedDotCrosshairSettings({ settings, setSettings }: RedDotCrosshairSettingsProps) {
  return (
    <>
        <MenuSection
          title="Red Dot Crosshair"
          blurb="Shape and color for the rifle ADS reticle."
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
                  key={`rd-color-${option.id}`}
                  type="button"
                  className={`color-chip ${
                    settings.crosshair.redDot.color === option.id
                      ? "active"
                      : ""
                  }`}
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      crosshair: {
                        ...prev.crosshair,
                        redDot: {
                          ...prev.crosshair.redDot,
                          color: option.id,
                        },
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
            checked={settings.crosshair.redDot.centerDot.enabled}
            onChange={(checked) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    centerDot: {
                      ...prev.crosshair.redDot.centerDot,
                      enabled: checked,
                    },
                  },
                },
              }))}
          />
          <RangeField
            label="Center Size"
            value={settings.crosshair.redDot.centerDot.size}
            min={1}
            max={18}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    centerDot: {
                      ...prev.crosshair.redDot.centerDot,
                      size: value,
                    },
                  },
                },
              }))}
          />
          <RangeField
            label="Center Thickness"
            value={settings.crosshair.redDot.centerDot.thickness}
            min={1}
            max={12}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    centerDot: {
                      ...prev.crosshair.redDot.centerDot,
                      thickness: value,
                    },
                  },
                },
              }))}
          />
    
          <SwitchRow
            label="Inner Lines"
            hint="Main four lines around center"
            checked={settings.crosshair.redDot.innerLines.enabled}
            onChange={(checked) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    innerLines: {
                      ...prev.crosshair.redDot.innerLines,
                      enabled: checked,
                    },
                  },
                },
              }))}
          />
          <RangeField
            label="Inner Length"
            value={settings.crosshair.redDot.innerLines.length}
            min={1}
            max={28}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    innerLines: {
                      ...prev.crosshair.redDot.innerLines,
                      length: value,
                    },
                  },
                },
              }))}
          />
          <RangeField
            label="Inner Thickness"
            value={settings.crosshair.redDot.innerLines.thickness}
            min={1}
            max={10}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    innerLines: {
                      ...prev.crosshair.redDot.innerLines,
                      thickness: value,
                    },
                  },
                },
              }))}
          />
          <RangeField
            label="Inner Gap"
            value={settings.crosshair.redDot.innerLines.gap}
            min={0}
            max={28}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    innerLines: {
                      ...prev.crosshair.redDot.innerLines,
                      gap: value,
                    },
                  },
                },
              }))}
          />
    
          <SwitchRow
            label="Outer Lines"
            hint="Secondary line ring"
            checked={settings.crosshair.redDot.outerLines.enabled}
            onChange={(checked) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    outerLines: {
                      ...prev.crosshair.redDot.outerLines,
                      enabled: checked,
                    },
                  },
                },
              }))}
          />
          <RangeField
            label="Outer Length"
            value={settings.crosshair.redDot.outerLines.length}
            min={1}
            max={28}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    outerLines: {
                      ...prev.crosshair.redDot.outerLines,
                      length: value,
                    },
                  },
                },
              }))}
          />
          <RangeField
            label="Outer Thickness"
            value={settings.crosshair.redDot.outerLines.thickness}
            min={1}
            max={10}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    outerLines: {
                      ...prev.crosshair.redDot.outerLines,
                      thickness: value,
                    },
                  },
                },
              }))}
          />
          <RangeField
            label="Outer Gap"
            value={settings.crosshair.redDot.outerLines.gap}
            min={0}
            max={36}
            step={0.5}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    outerLines: {
                      ...prev.crosshair.redDot.outerLines,
                      gap: value,
                    },
                  },
                },
              }))}
          />
    
          <SwitchRow
            label="Black Outline"
            hint="Adds contrast behind center + lines"
            checked={settings.crosshair.redDot.outline.enabled}
            onChange={(checked) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    outline: {
                      ...prev.crosshair.redDot.outline,
                      enabled: checked,
                    },
                  },
                },
              }))}
          />
          <RangeField
            label="Outline Thickness"
            value={settings.crosshair.redDot.outline.thickness}
            min={0}
            max={4}
            step={0.1}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    outline: {
                      ...prev.crosshair.redDot.outline,
                      thickness: value,
                    },
                  },
                },
              }))}
          />
          <RangeField
            label="Outline Opacity"
            value={settings.crosshair.redDot.outline.opacity}
            min={0}
            max={1}
            step={0.01}
            onChange={(value) =>
              setSettings((prev) => ({
                ...prev,
                crosshair: {
                  ...prev.crosshair,
                  redDot: {
                    ...prev.crosshair.redDot,
                    outline: {
                      ...prev.crosshair.redDot.outline,
                      opacity: value,
                    },
                  },
                },
              }))}
          />
        </MenuSection>
    </>
  );
}
