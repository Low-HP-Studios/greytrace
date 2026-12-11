import type { Dispatch, SetStateAction } from "react";
import { MenuSection, RangeField } from "../../SettingsPanels";
import { GameSettings } from "../../types";

type SensitivityTabProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
  effectiveRifleAds: string;
  effectiveSniperAds: string;
};

export function SensitivityTab({
  settings,
  setSettings,
  effectiveRifleAds,
  effectiveSniperAds,
}: SensitivityTabProps) {
  return (
    <div className="menu-sections">
      <MenuSection
        title="Mouse look"
        blurb="Tune mouse aim speed and ADS multipliers. Changes apply live."
      >
        <RangeField
          label="Look speed"
          hint="Base mouse speed while hip-firing."
          value={settings.sensitivity.look}
          min={0.05}
          max={3}
          step={0.01}
          onChange={(value) =>
            setSettings((prev) => ({
              ...prev,
              sensitivity: {
                ...prev.sensitivity,
                look: value,
              },
            }))}
        />
        <RangeField
          label="Rifle ADS multiplier"
          hint="Mouse speed multiplier while aiming the rifle."
          value={settings.sensitivity.rifleAds}
          min={0.05}
          max={2.5}
          step={0.01}
          onChange={(value) =>
            setSettings((prev) => ({
              ...prev,
              sensitivity: {
                ...prev.sensitivity,
                rifleAds: value,
              },
            }))}
        />
        <RangeField
          label="Sniper ADS multiplier"
          hint="Mouse speed multiplier while aiming the sniper."
          value={settings.sensitivity.sniperAds}
          min={0.05}
          max={2}
          step={0.01}
          onChange={(value) =>
            setSettings((prev) => ({
              ...prev,
              sensitivity: {
                ...prev.sensitivity,
                sniperAds: value,
              },
            }))}
        />
        <RangeField
          label="Vertical Multiplier"
          hint="Adjust vertical mouse speed without changing horizontal aim."
          value={settings.sensitivity.vertical}
          min={0.3}
          max={2}
          step={0.01}
          onChange={(value) =>
            setSettings((prev) => ({
              ...prev,
              sensitivity: {
                ...prev.sensitivity,
                vertical: value,
              },
            }))}
        />
        <div className="settings-chip-wrap">
          <span className="pill-chip">
            Effective Rifle ADS: {effectiveRifleAds}
          </span>
          <span className="pill-chip">
            Effective Sniper ADS: {effectiveSniperAds}
          </span>
          <span className="pill-chip">
            Applies live while aiming
          </span>
        </div>
      </MenuSection>
    </div>
  );
}
