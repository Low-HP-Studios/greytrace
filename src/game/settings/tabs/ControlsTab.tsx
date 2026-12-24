import type { Dispatch, SetStateAction } from "react";
import { MenuSection } from "../../SettingsPanels";
import { formatKeyCode } from "../../settings-labels";
import { type CharacterMotion, GameSettings, ControlBindings } from "../../types";
import { BINDING_ROWS } from "../settings-constants";

const CHARACTER_MOTIONS: readonly { value: CharacterMotion; label: string }[] = [
  { value: "new", label: "New" },
  { value: "classic", label: "Classic" },
];

type ControlsTabProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
  duplicateBindingCodes: Set<string>;
  bindingCapture: keyof ControlBindings | null;
  setBindingCapture: Dispatch<SetStateAction<keyof ControlBindings | null>>;
};

export function ControlsTab({
  settings,
  setSettings,
  duplicateBindingCodes,
  bindingCapture,
  setBindingCapture,
}: ControlsTabProps) {
  return (
    <div className="menu-sections">
      <MenuSection
        title="Input behavior"
        blurb="Set the basics for movement."
      >
        <div className="field-row">
          <div>
            <div className="field-label">Crouch mode</div>
            <div className="field-hint">
              Hold keeps crouch active while the button is down. Toggle switches stance each press.
            </div>
          </div>
          <div className="segmented-row compact">
            <button
              type="button"
              className={`chip-btn ${
                settings.crouchMode === "hold" ? "active" : ""
              }`}
              onClick={() =>
                setSettings((prev) => ({
                  ...prev,
                  crouchMode: "hold",
                }))}
            >
              Hold
            </button>
            <button
              type="button"
              className={`chip-btn ${
                settings.crouchMode === "toggle" ? "active" : ""
              }`}
              onClick={() =>
                setSettings((prev) => ({
                  ...prev,
                  crouchMode: "toggle",
                }))}
            >
              Toggle
            </button>
          </div>
        </div>
        <div className="field-row">
          <div>
            <div className="field-label">Character motion</div>
            <div className="field-hint">
              How your body, the bots and the range dummies move. New peeks 40 cm and uses the hands on cover and walls; Classic plays the older animations. Your speeds and moves are the same.
            </div>
          </div>
          <div className="segmented-row compact">
            {CHARACTER_MOTIONS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                className={`chip-btn ${settings.characterMotion === value ? "active" : ""}`}
                onClick={() => setSettings((prev) => ({ ...prev, characterMotion: value }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </MenuSection>
      <MenuSection
        title="Keyboard bindings"
        blurb="Click a row, press a key, and press Escape to cancel."
      >
        <div className="keybind-grid">
          {BINDING_ROWS.map((row) => {
            const code = settings.keybinds[row.key];
            const duplicated = duplicateBindingCodes.has(
              code,
            );
            return (
              <div
                key={row.key}
                className={`keybind-row ${
                  bindingCapture === row.key
                    ? "capturing"
                    : ""
                } ${duplicated ? "duplicate" : ""}`}
              >
                <div>
                  <div className="keybind-label">
                    {row.label}
                  </div>
                  <div className="keybind-hint">
                    {row.hint}
                  </div>
                </div>
                <button
                  type="button"
                  className={`keybind-btn ${
                    bindingCapture === row.key
                      ? "active"
                      : ""
                  }`}
                  onClick={() => {
                                                      setBindingCapture((
                      prev,
                    ) => (prev === row.key
                      ? null
                      : row.key)
                    );
                  }}
                >
                  {bindingCapture === row.key
                    ? "Press key..."
                    : formatKeyCode(code)}
                </button>
              </div>
            );
          })}
        </div>
        <div className="settings-chip-wrap">
          <span className="pill-chip">
            Mouse Left: Fire
          </span>
          <span className="pill-chip">
            Mouse Right: ADS
          </span>
          <span className="pill-chip">
            Escape cancels key capture
          </span>
        </div>
        {Object.values(settings.keybinds).some((code) => code.startsWith("Control"))
          ? (
            <p className="warning-note">
              In a window, Ctrl with W closes the browser tab and the game cannot stop it.
            </p>
          )
          : null}
        {duplicateBindingCodes.size > 0
          ? (
            <p className="warning-note">
              Duplicate keys are allowed, but they can still create chaos.
            </p>
          )
          : null}
      </MenuSection>
    </div>
  );
}
