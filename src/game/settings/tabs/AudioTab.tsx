import type { Dispatch, SetStateAction } from "react";
import { type AudioVolumeSettings, sharedAudioManager } from "../../Audio";
import { KILL_SOUNDS, type KillSoundId, type SkinKillSoundId } from "../../audio/kill-sounds";
import { isPhone } from "../../phone/phone-profile";
import { MenuSection, SwitchRow, VolumeSlider } from "../../SettingsPanels";
import type { GameSettings } from "../../types";

const KILL_PREVIEWS = [
  { label: "Kill", head: false },
  { label: "Head kill", head: true },
];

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
  const { killSound } = settings;
  const own = killSound !== "classic" && killSound !== "off";
  return (
    <div className="menu-sections">
      <MenuSection
        title="Volume mixer"
        blurb="Set the mix for weapons, footsteps, hits, kills, and UI."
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
          label="Kill"
          value={audioVolumes.kill}
          onChange={(value) =>
            setAudioVolumes((prev) => ({
              ...prev,
              kill: value,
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
      <MenuSection
        title="Kill sound"
        blurb={`Plays when a target goes down. ${isPhone ? "Tap" : "Click"} one to hear it.`}
      >
        <div className="field-row">
          <div>
            <div className="field-label">Sound</div>
            <div className="field-hint">
              {KILL_SOUNDS.find(({ id }) => id === killSound)?.about}
            </div>
          </div>
          <div className="segmented-row compact">
            {KILL_SOUNDS.map(({ id, name }) => (
              <button
                key={id}
                type="button"
                className={`chip-btn ${killSound === id ? "active" : ""}`}
                aria-pressed={killSound === id}
                data-own-sound={id === "off" ? undefined : ""}
                onClick={() => {
                  setSettings((prev) => ({ ...prev, killSound: id }));
                  void sharedAudioManager.previewKill(id);
                }}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
        {own ? <KillPreviews label="Listen" hint={killSound === "real" ? "A head kill is a little brighter." : "A head kill has one more note."} sound={killSound} /> : null}
        {killSound !== "off"
          ? (
            <SwitchRow
              label="Skins use their own kill sound"
              hint="Guns wearing Strake shoot through a tomato, for a head kill through one with a hard shell. All other guns play the sound above."
              checked={settings.skinKillSounds}
              onChange={(checked) => setSettings((prev) => ({ ...prev, skinKillSounds: checked }))}
            />
          )
          : null}
        {killSound !== "off" && settings.skinKillSounds
          ? <KillPreviews label="Strake" hint="What a gun wearing Strake plays." sound="squash" />
          : null}
      </MenuSection>
    </div>
  );
}

function KillPreviews({ label, hint, sound }: { label: string; hint: string; sound: KillSoundId | SkinKillSoundId }) {
  return (
    <div className="field-row">
      <div>
        <div className="field-label">{label}</div>
        <div className="field-hint">{hint}</div>
      </div>
      <div className="segmented-row compact">
        {KILL_PREVIEWS.map((preview) => (
          <button
            key={preview.label}
            type="button"
            className="chip-btn"
            data-own-sound=""
            onClick={() => void sharedAudioManager.previewKill(sound, preview.head)}
          >
            {preview.label}
          </button>
        ))}
      </div>
    </div>
  );
}
