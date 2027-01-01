import type { Dispatch, SetStateAction } from "react";
import type { AudioVolumeSettings } from "../../Audio";
import { isPhone } from "../../phone/phone-profile";
import { MenuSection, SwitchRow, VolumeSlider } from "../../SettingsPanels";
import type { GameSettings } from "../../types";

type AudioTabProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
  audioVolumes: AudioVolumeSettings;
  setAudioVolumes: Dispatch<SetStateAction<AudioVolumeSettings>>;
};

export function AudioTab({
  settings,
  setSettings,
  audioVolumes,
  setAudioVolumes,
}: AudioTabProps) {
  return (
    <div className="menu-sections">
      <MenuSection
        title="Volume mixer"
        blurb="Set the mix for weapons, footsteps, hits, and UI."
      >
        <VolumeSlider
          label="Master"
          value={audioVolumes.master}
          onChange={(value) =>
            setAudioVolumes((prev) => ({
              ...prev,
              master: value,
            }))}
        />
        <VolumeSlider
          label="Gunshots"
          value={audioVolumes.gunshot}
          onChange={(value) =>
            setAudioVolumes((prev) => ({
              ...prev,
              gunshot: value,
            }))}
        />
        <VolumeSlider
          label="Footsteps"
          value={audioVolumes.footsteps}
          onChange={(value) =>
            setAudioVolumes((prev) => ({
              ...prev,
              footsteps: value,
            }))}
        />
        <VolumeSlider
          label="Hit"
          value={audioVolumes.hit}
          onChange={(value) =>
            setAudioVolumes((prev) => ({
              ...prev,
              hit: value,
            }))}
        />
        <VolumeSlider
          label="UI"
          value={audioVolumes.ui}
          onChange={(value) =>
            setAudioVolumes((prev) => ({
              ...prev,
              ui: value,
            }))}
        />
        <SwitchRow
          label="Voice"
          hint="A short breath or grunt when you punch. Its volume is Hit."
          checked={settings.voice}
          onChange={(voice) => setSettings((prev) => ({ ...prev, voice }))}
        />
        {isPhone && "audioSession" in navigator
          ? (
            <SwitchRow
              label="Play when the phone is on silent"
              hint="No sound? Your iPhone may be on silent."
              checked={settings.touch.playWhenSilent}
              onChange={(playWhenSilent) => setSettings((prev) => ({ ...prev, touch: { ...prev.touch, playWhenSilent } }))}
            />
          )
          : null}
      </MenuSection>
    </div>
  );
}
