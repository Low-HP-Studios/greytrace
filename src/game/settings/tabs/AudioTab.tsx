import type { Dispatch, SetStateAction } from "react";
import { type AudioVolumeSettings, sharedAudioManager } from "../../Audio";
import { KILL_SOUNDS } from "../../audio/kill-sounds";
import { MenuSection, SwitchRow, VolumeSlider } from "../../SettingsPanels";
import type { GameSettings } from "../../types";

const KILL_PREVIEWS = [
  { label: "Kill", head: false, kills: 1 },
  { label: "Head kill", head: true, kills: 1 },
  { label: "Four quick kills", head: false, kills: 4 },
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
      </MenuSection>
      <MenuSection
        title="Kill sound"
        blurb="Plays when a target goes down. Click one to hear it."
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
        {own
          ? (
            <div className="field-row">
              <div>
                <div className="field-label">Listen</div>
                <div className="field-hint">A head kill has one more note.</div>
              </div>
              <div className="segmented-row compact">
                {KILL_PREVIEWS.map(({ label, head, kills }) => (
                  <button
                    key={label}
                    type="button"
                    className="chip-btn"
                    data-own-sound=""
                    onClick={() => void sharedAudioManager.previewKill(killSound, head, kills)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )
          : null}
        {own
          ? (
            <SwitchRow
              label="Rise with quick kills"
              hint="Each kill within 3 seconds of the last one sounds a step higher, up to three steps."
              checked={settings.killRise}
              onChange={(checked) => setSettings((prev) => ({ ...prev, killRise: checked }))}
            />
          )
          : null}
      </MenuSection>
    </div>
  );
}
