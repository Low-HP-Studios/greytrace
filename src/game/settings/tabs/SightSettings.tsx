import type { Dispatch, SetStateAction } from "react";
import { MenuSection, RangeField } from "../../SettingsPanels";
import { SIGHT_SIZE_RANGE, type GameSettings, type SightSettings as Sight } from "../../types";
import { SIGHT_COLOR_HEX, SIGHT_COLOR_OPTIONS } from "../sight-colors";
import { TARGET_PALETTES } from "../target-colors";

/** As in scene/runtime/sight-look.ts: a dot and a ring grow only so far. */
const LARGEST_DOT = 1.5;

/** Ring, 2x and scope, drawn as the glass shows them (scene/runtime/sight-glass.ts). */
function SightMarks({ sight }: { sight: Sight }) {
  const color = SIGHT_COLOR_HEX[sight.color];
  const dot = Math.min(sight.size, LARGEST_DOT);
  const marks = [
    <g key="ring" transform={`scale(${dot})`}>
      <circle r="26" className="sight-edge" strokeWidth="3.6" />
      <circle r="26" fill="none" stroke={color} strokeWidth="1.6" />
      <circle r="3.1" className="sight-core-edge" />
      <circle r="2.1" fill={color} />
    </g>,
    <g key="arrow" transform={`scale(${sight.size})`}>
      <path d="M-3.9 4.6 L0 0.9 L3.9 4.6" className="sight-edge" strokeWidth="3.8" />
      <path d="M-3.9 4.6 L0 0.9 L3.9 4.6" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </g>,
    <g key="cross">
      <path d={`M${-14 * dot} 0H-34M${14 * dot} 0H34M0 ${14 * dot}V34`} className="sight-line" strokeWidth={2 * dot} />
      <circle r={3 * sight.size} className="sight-core-edge" />
      <circle r={2 * sight.size} fill={color} />
    </g>,
  ];
  return (
    <svg viewBox="0 0 240 90" aria-hidden="true">
      {marks.map((mark, index) => (
        <g key={mark.key} transform={`translate(${50 + index * 70} 45)`}>{mark}</g>
      ))}
    </svg>
  );
}

/** The marks on what one aims at: a suit, the sand and the sky. */
export function SightPreview({ settings }: { settings: GameSettings }) {
  const grounds = [TARGET_PALETTES[settings.targetColor].top, "#d9c39a", "#a9cfe8"];
  return (
    <div className="sight-preview">
      {grounds.map((background) => (
        <div key={background} style={{ background }}>
          <SightMarks sight={settings.sight} />
        </div>
      ))}
    </div>
  );
}

type SightSettingsProps = {
  settings: GameSettings;
  setSettings: Dispatch<SetStateAction<GameSettings>>;
};

export function SightSettings({ settings, setSettings }: SightSettingsProps) {
  const change = (sight: Partial<Sight>) =>
    setSettings((prev) => ({ ...prev, sight: { ...prev.sight, ...sight } }));
  return (
    <MenuSection
      title="Mark in the sights"
      blurb="The bright mark on iron sights, the dot sight, the holo sight and the mark in every scope."
    >
      <div className="field-row">
        <div>
          <div className="field-label">Color</div>
          <div className="field-hint">Lime stands out from every target</div>
        </div>
        <div className="color-chip-row">
          {SIGHT_COLOR_OPTIONS.map((color) => (
            <button
              key={color}
              type="button"
              className={`color-chip ${settings.sight.color === color ? "active" : ""}`}
              onClick={() => change({ color })}
            >
              <span className="color-chip-swatch" style={{ backgroundColor: SIGHT_COLOR_HEX[color] }} />
              {color[0].toUpperCase() + color.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <RangeField
        label="Size"
        hint="Iron sights, the dot sight and the holo sight grow to 1.5 at most"
        value={settings.sight.size}
        {...SIGHT_SIZE_RANGE}
        onChange={(size) => change({ size })}
      />
    </MenuSection>
  );
}
