import type { Dispatch, JSX, SetStateAction } from "react";
import { NormalCrosshairSettings } from "./NormalCrosshairSettings";
import { RedDotCrosshairSettings } from "./RedDotCrosshairSettings";
import { GameSettings } from "../../types";
import { CROSSHAIR_COLOR_OPTIONS } from "../crosshair-colors";

type CrosshairTabProps = {
  crosshairSubTab: "normal" | "redDot";
  renderCrosshair: (className?: string, showProgress?: boolean) => JSX.Element;
  renderRedDotCrosshair: (className?: string) => JSX.Element;
  settings: GameSettings;
  setCrosshairSubTab: Dispatch<SetStateAction<"normal" | "redDot">>;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
};

export function CrosshairTab({
  crosshairSubTab,
  renderCrosshair,
  renderRedDotCrosshair,
  settings,
  setCrosshairSubTab,
  setSettings,
}: CrosshairTabProps) {
  return (
    <>
      <div className="crosshair-preview-sticky">
        <div className="crosshair-preview-panel">
          <div className="crosshair-preview-stage">
            {crosshairSubTab === "normal"
              ? renderCrosshair("crosshair-preview-instance")
              : renderRedDotCrosshair("crosshair-preview-instance")}
          </div>
          <div className="settings-chip-wrap">
            {crosshairSubTab === "normal"
              ? (
                <>
                  <span className="pill-chip">
                    Color: {CROSSHAIR_COLOR_OPTIONS.find((option) =>
                      option.id === settings.crosshair.color
                    )?.label ?? "White"}
                  </span>
                  <span className="pill-chip">
                    Dynamic spread: {settings.crosshair.dynamic.enabled ? "On" : "Off"}
                  </span>
                  <span className="pill-chip">
                    Outline: {settings.crosshair.outline.enabled ? "On" : "Off"}
                  </span>
                </>
              )
              : (
                <>
                  <span className="pill-chip">
                    Color: {CROSSHAIR_COLOR_OPTIONS.find((option) =>
                      option.id === settings.crosshair.redDot.color
                    )?.label ?? "Red"}
                  </span>
                  <span className="pill-chip">
                    Outline: {settings.crosshair.redDot.outline.enabled ? "On" : "Off"}
                  </span>
                </>
              )}
          </div>
        </div>
      </div>
    
      <div className="crosshair-sub-tabs">
        <button
          type="button"
          className={`crosshair-sub-tab ${crosshairSubTab === "normal" ? "active" : ""}`}
          onClick={() => setCrosshairSubTab("normal")}
        >
          Normal
        </button>
        <button
          type="button"
          className={`crosshair-sub-tab ${crosshairSubTab === "redDot" ? "active" : ""}`}
          onClick={() => setCrosshairSubTab("redDot")}
        >
          Red Dot (ADS)
        </button>
      </div>
    
      <div className="menu-sections">
        {crosshairSubTab === "normal"
          ? <NormalCrosshairSettings settings={settings} setSettings={setSettings} />
          : <RedDotCrosshairSettings settings={settings} setSettings={setSettings} />}
      </div>
    </>
  );
}
