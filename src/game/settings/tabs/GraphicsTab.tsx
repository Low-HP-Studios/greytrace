import type { Dispatch, SetStateAction } from "react";
import { MenuSection, SwitchRow } from "../../SettingsPanels";
import { GameSettings, HudOverlayToggles } from "../../types";
import { PIXEL_RATIO_OPTIONS } from "../settings-constants";

type GraphicsTabProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
  hudPanels: HudOverlayToggles;
  setHudPanels: Dispatch<SetStateAction<HudOverlayToggles>>;
};

export function GraphicsTab({
  settings,
  setSettings,
  hudPanels,
  setHudPanels,
}: GraphicsTabProps) {
  return (
    <div className="menu-sections">
      <MenuSection
        title="Render quality"
        blurb="Adjust the scene quality and the in-game performance readout."
      >
        <SwitchRow
          label="Shadows"
          hint="Enable real-time sun shadows for the scene and targets."
          checked={settings.shadows}
          onChange={(checked) =>
            setSettings((prev) => ({
              ...prev,
              shadows: checked,
            }))}
        />
        <SwitchRow
          label="Performance HUD"
          hint="Show the top-right panel with FPS and hardware timings."
          checked={hudPanels.statsBar}
          onChange={(checked) =>
            setHudPanels((prev) => ({
              ...prev,
              statsBar: checked,
            }))}
        />
        <div className="field-row">
          <div>
            <div className="field-label">Pixel Ratio</div>
            <div className="field-hint">
              Render scale multiplier
            </div>
          </div>
          <div className="segmented-row compact">
            {PIXEL_RATIO_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip-btn ${
                  settings.pixelRatioScale === option.value
                    ? "active"
                    : ""
                }`}
                onClick={() =>
                  setSettings((prev) => ({
                    ...prev,
                    pixelRatioScale: option.value,
                  }))}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </MenuSection>
    </div>
  );
}
