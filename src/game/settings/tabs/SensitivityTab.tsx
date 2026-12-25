import { useRef, type Dispatch, type SetStateAction } from "react";
import { MenuSection, RangeField } from "../../SettingsPanels";
import { GameSettings } from "../../types";

type SensitivityTabProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
};

const ADS_SLIDER_MAX = 2.5;

/**
 * Slider end for an ADS multiplier. Values converted from older saves can lie
 * past the normal end; the slider then reaches them for as long as it is open.
 */
function useAdsSliderMax(value: number) {
  const max = useRef(ADS_SLIDER_MAX);
  max.current = Math.max(max.current, value);
  return max.current;
}

export function SensitivityTab({
  settings,
  setSettings,
}: SensitivityTabProps) {
  const rifleAdsMax = useAdsSliderMax(settings.sensitivity.rifleAds);
  const sniperAdsMax = useAdsSliderMax(settings.sensitivity.sniperAds);

  return (
    <div className="menu-sections">
      <MenuSection
        title="Mouse look"
        blurb="Aiming slows the mouse by the gun's zoom, so the aim crosses the screen as fast as from the hip. The ADS multipliers come on top. Changes apply live."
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
          label="ADS multiplier"
          hint="1 matches the hip on screen. For every sight but a sniper scope."
          value={settings.sensitivity.rifleAds}
          min={0.05}
          max={rifleAdsMax}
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
          label="Sniper scope multiplier"
          hint="1 matches the hip on screen, at every zoom step. For the scopes of the Pike and Kestrel."
          value={settings.sensitivity.sniperAds}
          min={0.05}
          max={sniperAdsMax}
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
          label="Vertical multiplier"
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
      </MenuSection>
    </div>
  );
}
