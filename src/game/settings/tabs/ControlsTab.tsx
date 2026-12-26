import type { Dispatch, SetStateAction } from "react";
import { useDevice } from "../../input/hands";
import { MenuSection } from "../../SettingsPanels";
import { formatKeyCode } from "../../settings-labels";
import { type CharacterMotion, GameSettings, ControlBindings } from "../../types";
import { FIXED_KEYS } from "../key-conflicts";
import { BINDING_ROWS } from "../settings-constants";

const CHARACTER_MOTIONS: readonly { value: CharacterMotion; label: string }[] = [
  { value: "new", label: "New" },
  { value: "classic", label: "Classic" },
];

type ControlsTabProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
  /** For an action whose key does something else too: what that is. */
  keyConflicts: ReadonlyMap<keyof ControlBindings, readonly string[]>;
  bindingCapture: keyof ControlBindings | null;
  setBindingCapture: Dispatch<SetStateAction<keyof ControlBindings | null>>;
};

export function ControlsTab({
  settings,
  setSettings,
  keyConflicts,
  bindingCapture,
  setBindingCapture,
}: ControlsTabProps) {
  return (
    <div className="menu-sections">
      <MenuSection
        title="Movement"
        blurb="How you crouch, and how bodies move."
      >
        <div className="field-row">
          <div>
            <div className="field-label">Crouch mode</div>
            <div className="field-hint">
              Hold: you crouch while the key is down. Toggle: one press down, one press up.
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
        title="Keys"
        blurb={useDevice() === "pad"
          ? "The keys of the keyboard. Select a row, then press the new key there."
          : "Click a row, then press the new key. Esc cancels."}
      >
        {Object.values(settings.keybinds).some((code) => code.startsWith("Control"))
          ? (
            <p className="warning-note">
              In a window, Ctrl with W closes the browser tab and the game cannot stop it.
            </p>
          )
          : null}
        {keyConflicts.size > 0
          ? (
            <p className="warning-note">
              Some keys do two things at once. The rows with a red border say which.
            </p>
          )
          : null}
        <div className="keybind-grid">
          {BINDING_ROWS.map((row) => {
            const code = settings.keybinds[row.key];
            const others = keyConflicts.get(row.key);
            const capturing = bindingCapture === row.key;
            return (
              <div
                key={row.key}
                className={`keybind-row${capturing ? " capturing" : ""}${others ? " duplicate" : ""}`}
                // The button's own clicks come up to here too.
                onClick={() => setBindingCapture((prev) => (prev === row.key ? null : row.key))}
              >
                <div>
                  <div className="keybind-label">
                    {row.label}
                  </div>
                  <div className="keybind-hint">
                    {row.hint}
                  </div>
                  {others
                    ? <div className="keybind-conflict">{formatKeyCode(code)} is also: {others.join(", ")}</div>
                    : null}
                </div>
                <button
                  type="button"
                  className={`keybind-btn ${capturing ? "active" : ""}`}
                >
                  {capturing ? "Press a key" : formatKeyCode(code)}
                </button>
              </div>
            );
          })}
        </div>
        <div className="settings-chip-wrap">
          <span className="keybind-hint">These stay as they are:</span>
          <span className="pill-chip">Left mouse button: fire</span>
          <span className="pill-chip">Right mouse button: aim</span>
          <span className="pill-chip">Mouse wheel: 4x or 8x while you aim with the Kestrel</span>
          {FIXED_KEYS.map((key) => (
            <span key={key.code} className="pill-chip">{formatKeyCode(key.code)}: {key.label.toLowerCase()}</span>
          ))}
        </div>
      </MenuSection>
    </div>
  );
}
