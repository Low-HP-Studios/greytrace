import type { Dispatch, SetStateAction } from "react";
import { useDevice } from "../../input/hands";
import { MenuSection } from "../../SettingsPanels";

type ImportsTabProps = {
  handleCopySettingsProfile: () => Promise<void>;
  setSettingsImportDraft: Dispatch<SetStateAction<string>>;
  settingsProfileJson: string;
  settingsImportDraft: string;
  handleImportSettingsProfile: () => void;
};

export function ImportsTab({
  handleCopySettingsProfile,
  setSettingsImportDraft,
  settingsProfileJson,
  settingsImportDraft,
  handleImportSettingsProfile,
}: ImportsTabProps) {
  return (
    <div className="menu-sections">
      <MenuSection
        title="Settings profile"
        blurb={useDevice() === "pad"
          ? "All your settings as text. Copy it to keep it or share it. Pasting needs a keyboard."
          : "All your settings as text. Copy it to keep it or share it, or paste one below and import it."}
      >
        <div className="settings-json-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              void handleCopySettingsProfile();
            }}
          >
            Copy current profile
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSettingsImportDraft(settingsProfileJson)}
          >
            Put current profile in the import box
          </button>
        </div>
        <div className="settings-json-block">
          <div className="field-label">Current profile</div>
          <textarea
            className="settings-json-textarea"
            readOnly
            value={settingsProfileJson}
          />
        </div>
        <div className="settings-json-block">
          <div className="field-label">Profile to import</div>
          <textarea
            className="settings-json-textarea"
            value={settingsImportDraft}
            onChange={(event) =>
              setSettingsImportDraft(event.target.value)}
            placeholder="Paste a settings profile here"
          />
        </div>
        <div className="settings-chip-wrap">
          <button
            type="button"
            className="btn"
            onClick={handleImportSettingsProfile}
          >
            Import profile
          </button>
        </div>
      </MenuSection>
    </div>
  );
}
