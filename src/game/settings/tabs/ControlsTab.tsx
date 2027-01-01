import type { Dispatch, SetStateAction } from "react";
import { useDevice } from "../../input/hands";
import { MenuSection } from "../../SettingsPanels";
import { formatKeyCode } from "../../settings-labels";
import type { CharacterMotion, GameSettings, GunHand } from "../../types";
import { useHasKeys } from "../../phone/has-keys";
import { type BindingCapture, type BindingKey, isWheel, type KeyMove, type KeyPlace } from "../bindings";
import { ChallengePlatesField } from "../ChallengePlatesField";
import { FIXED_KEYS, type KeyConflict } from "../key-conflicts";
import { BINDING_ROWS } from "../settings-constants";

const CHARACTER_MOTIONS: readonly { value: CharacterMotion; label: string }[] = [
  { value: "new", label: "New" },
  { value: "classic", label: "Classic" },
];

const GUN_HANDS: readonly { value: GunHand; label: string }[] = [
  { value: "right", label: "Right" },
  { value: "left", label: "Left" },
];

type ControlsTabProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
  /** For an action whose key does something else too: what that is. */
  keyConflicts: ReadonlyMap<BindingKey, readonly KeyConflict[]>;
  bindingCapture: BindingCapture | null;
  setBindingCapture: Dispatch<SetStateAction<BindingCapture | null>>;
  /** The key bound last was in use: where, and what is left there. */
  keyMove: KeyMove | null;
  onClearKey: (place: BindingCapture) => void;
};

const PLACES: readonly { place: KeyPlace; name: string }[] = [
  { place: "first", name: "first key" },
  { place: "second", name: "second key" },
];

export function ControlsTab({
  settings,
  setSettings,
  keyConflicts,
  bindingCapture,
  setBindingCapture,
  keyMove,
  onClearKey,
}: ControlsTabProps) {
  const { keybinds, secondKeys } = settings;
  const hasKeys = useHasKeys();
  const byPad = useDevice() === "pad";
  const both = [...Object.values(keybinds), ...Object.values(secondKeys)];
  return (
    <div className="menu-sections">
      <MenuSection
        title="Movement"
        blurb="How bodies move, and which hand has the gun."
      >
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
        <div className="field-row">
          <div>
            <div className="field-label">Gun hand</div>
            <div className="field-hint">
              Which hand holds the gun or knife, in first and third person. Left shows gun, hands and body as in a mirror. Your aim, your shots and the way you lean stay the same.
            </div>
          </div>
          <div className="segmented-row compact" role="group" aria-label="Gun hand">
            {GUN_HANDS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                className={`chip-btn ${settings.gunHand === value ? "active" : ""}`}
                aria-pressed={settings.gunHand === value}
                onClick={() => setSettings((prev) => ({ ...prev, gunHand: value }))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="field-row">
          <div>
            <div className="field-label">Boost timing</div>
            <div className="field-hint">
              Jump again just as you come onto a ledge and you get a boost. Two arcs around the crosshair close in to show when: press as they meet and turn gold. Off: you only see how good a boost was.
            </div>
          </div>
          <div className="segmented-row compact" role="group" aria-label="Boost timing">
            {[true, false].map((on) => (
              <button
                key={String(on)}
                type="button"
                className={`chip-btn ${settings.boostTiming === on ? "active" : ""}`}
                aria-pressed={settings.boostTiming === on}
                onClick={() => setSettings((prev) => ({ ...prev, boostTiming: on }))}
              >
                {on ? "On" : "Off"}
              </button>
            ))}
          </div>
        </div>
      </MenuSection>
      <MenuSection title="On the range" blurb="What shooting the switches does.">
        <ChallengePlatesField />
      </MenuSection>
      {hasKeys ? <MenuSection
        title="Keys"
        blurb={byPad
          ? "The keys of the keyboard, two for everything. Select one, then press the new key there."
          : "Two keys for everything, and both do the same. Click one, then press the new key, a side button of the mouse, or turn the wheel. Esc cancels, Delete clears it."}
      >
        {both.some((code) => code.startsWith("Control"))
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
          <div className="keybind-heads" aria-hidden="true">
            <span>First key</span>
            <span>Second key</span>
          </div>
          {BINDING_ROWS.map((row) => {
            const conflicts = keyConflicts.get(row.key);
            const capturing = bindingCapture?.key === row.key ? bindingCapture.place : null;
            const codes = { first: keybinds[row.key], second: secondKeys[row.key] };
            return (
              <div
                key={row.key}
                className={`keybind-row${capturing ? " capturing" : ""}${conflicts ? " duplicate" : ""}`}
              >
                <div>
                  <div className="keybind-label">
                    {row.label}
                  </div>
                  <div className="keybind-hint">
                    {row.hint}
                  </div>
                  {conflicts?.map(({ code, others }) => (
                    <div key={code} className="keybind-conflict">{formatKeyCode(code)} is also: {others.join(", ")}</div>
                  ))}
                  {row.held && Object.values(codes).some(isWheel)
                    ? <div className="keybind-conflict">The wheel only taps. This needs a key you can hold.</div>
                    : null}
                  {keyMove?.key === row.key
                    ? <div className="keybind-note" role="status">{tellMove(keyMove)}</div>
                    : null}
                </div>
                <div className="keybind-places">
                  {PLACES.map(({ place, name }) => {
                    const code = codes[place];
                    // Beside the place that waits, the other one takes its key away.
                    if (capturing && capturing !== place && codes[capturing] !== "") {
                      return (
                        <button key={place} type="button" className="keybind-btn" onClick={() => onClearKey(bindingCapture!)}>
                          Clear
                        </button>
                      );
                    }
                    return (
                      <button
                        key={place}
                        type="button"
                        className={`keybind-btn${capturing === place ? " active" : ""}${code === "" ? " is-empty" : ""}`}
                        aria-label={`${row.label}, ${name}: ${capturing === place ? "press a key" : formatKeyCode(code)}`}
                        onClick={() => setBindingCapture(capturing === place ? null : { key: row.key, place })}
                      >
                        {capturing === place ? "Press a key" : formatKeyCode(code)}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <div className="settings-chip-wrap">
          <span className="keybind-hint">These stay as they are:</span>
          <span className="pill-chip">Left mouse button: fire</span>
          <span className="pill-chip">Right mouse button: aim</span>
          <span className="pill-chip">{tellWheel(both)}</span>
          {FIXED_KEYS.map((key) => (
            <span key={key.code} className="pill-chip">{formatKeyCode(key.code)}: {key.label.toLowerCase()}</span>
          ))}
        </div>
      </MenuSection> : null}
    </div>
  );
}

const nameOf = (key: BindingKey) => BINDING_ROWS.find((row) => row.key === key)?.label ?? "";

const tellMove = ({ code, from, left }: KeyMove) =>
  `${formatKeyCode(code)} was on ${nameOf(from)}, which has ${left === "" ? "no key" : formatKeyCode(left)} now.`;

/** A scope with two zooms has the wheel while it is up; else the player's own keys on it count. */
function tellWheel(codes: readonly string[]): string {
  const zoom = "4x or 8x while you aim with the Kestrel";
  return codes.some(isWheel) ? `Mouse wheel: your keys, and ${zoom}` : `Mouse wheel: ${zoom}`;
}
