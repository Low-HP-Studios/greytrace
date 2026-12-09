import type { Dispatch, SetStateAction } from "react";
import { AudioVolumeSettings } from "../../Audio";
import { MenuSection, VolumeSlider } from "../../SettingsPanels";

type AudioTabProps = {
  audioVolumes: AudioVolumeSettings;
  setAudioVolumes: Dispatch<SetStateAction<AudioVolumeSettings>>;
};

export function AudioTab({
  audioVolumes,
  setAudioVolumes,
}: AudioTabProps) {
  return (
    <div className="menu-sections">
      <MenuSection
        title="Volume Mixer"
        blurb="Set the mix for music, weapons, footsteps, hit sounds, and UI."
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
          label="Music"
          value={audioVolumes.music}
          onChange={(value) =>
            setAudioVolumes((prev) => ({
              ...prev,
              music: value,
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
          label="Hit / Kill"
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
      </MenuSection>
    </div>
  );
}
