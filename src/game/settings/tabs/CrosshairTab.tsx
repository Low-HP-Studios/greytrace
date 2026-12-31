import type { Dispatch, SetStateAction } from "react";
import { Crosshair } from "../../hud/Crosshair";
import { NormalCrosshairSettings } from "./NormalCrosshairSettings";
import { SightPreview, SightSettings } from "./SightSettings";
import { GameSettings } from "../../types";
import { CROSSHAIR_COLOR_OPTIONS } from "../crosshair-colors";

type CrosshairTabProps = {
  crosshairSubTab: "crosshair" | "sights";
  settings: GameSettings;
  setCrosshairSubTab: Dispatch<SetStateAction<"crosshair" | "sights">>;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
};

const SUB_TABS = [
  { id: "crosshair", label: "Crosshair" },
  { id: "sights", label: "Sights" },
] as const;

export function CrosshairTab({
  crosshairSubTab,
  settings,
  setCrosshairSubTab,
  setSettings,
}: CrosshairTabProps) {
  return (
    <>
      <div className="crosshair-preview-sticky">
        <div className="crosshair-preview-panel">
          {crosshairSubTab === "crosshair"
            ? (
              <>
                <div className="crosshair-preview-stage">
                  <Crosshair
                    crosshair={settings.crosshair}
                    className="crosshair-preview-instance"
                  />
                </div>
                <div className="settings-chip-wrap">
                  <span className="pill-chip">
                    Color: {CROSSHAIR_COLOR_OPTIONS.find((option) =>
                      option.id === settings.crosshair.color
                    )?.label ?? "White"}
                  </span>
                  {settings.crosshair.innerLines.enabled || settings.crosshair.outerLines.enabled
                    ? (
                      <span className="pill-chip">
                        Real spread: {settings.crosshair.dynamic.enabled ? "On" : "Off"}
                      </span>
                    )
                    : null}
                  <span className="pill-chip">
                    Outline: {settings.crosshair.outline.enabled ? "On" : "Off"}
                  </span>
                </div>
              </>
            )
            : <SightPreview settings={settings} />}
        </div>
      </div>

      <div className="crosshair-sub-tabs">
        {SUB_TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={`crosshair-sub-tab ${crosshairSubTab === id ? "active" : ""}`}
            onClick={() => setCrosshairSubTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="menu-sections">
        {crosshairSubTab === "crosshair"
          ? <NormalCrosshairSettings settings={settings} setSettings={setSettings} />
          : <SightSettings settings={settings} setSettings={setSettings} />}
      </div>
    </>
  );
}
