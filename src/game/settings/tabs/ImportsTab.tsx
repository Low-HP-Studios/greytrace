import type { Dispatch, SetStateAction } from "react";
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
        blurb="Copy the current profile or import one from JSON."
      >
        <div className="settings-json-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              void handleCopySettingsProfile();
            }}
          >
            Copy Current Profile
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSettingsImportDraft(settingsProfileJson)}
          >
            Load Current to Import Box
          </button>
        </div>
        <div className="settings-json-block">
          <div className="field-label">Current Profile</div>
          <textarea
            className="settings-json-textarea"
            readOnly
            value={settingsProfileJson}
          />
        </div>
        <div className="settings-json-block">
          <div className="field-label">Import Profile JSON</div>
          <textarea
            className="settings-json-textarea"
            value={settingsImportDraft}
            onChange={(event) =>
              setSettingsImportDraft(event.target.value)}
            placeholder="Paste settings JSON here"
          />
        </div>
        <div className="settings-chip-wrap">
          <button
            type="button"
            className="btn"
            onClick={handleImportSettingsProfile}
          >
            Import Profile
          </button>
        </div>
      </MenuSection>
    </div>
  );
}
