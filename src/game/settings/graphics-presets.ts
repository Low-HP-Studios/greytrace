import type {
  FpsCap,
  GameSettings,
  GraphicsPreset,
  MaxPixelRatio,
  PixelRatioScale,
  ShadowQuality,
} from "../types";

/** The settings a graphics preset sets. Dynamic resolution stays separate. */
export type GraphicsPresetValues = {
  pixelRatioScale: PixelRatioScale;
  maxPixelRatio: MaxPixelRatio;
  antialias: boolean;
  shadows: boolean;
  shadowQuality: ShadowQuality;
  fpsCap: FpsCap;
};

export const GRAPHICS_PRESETS: Record<
  Exclude<GraphicsPreset, "custom">,
  GraphicsPresetValues
> = {
  low: {
    pixelRatioScale: 0.75,
    maxPixelRatio: 1,
    antialias: false,
    shadows: false,
    shadowQuality: "low",
    fpsCap: 60,
  },
  // Cheap sun shadows (sun-shadow.ts "low"): 1024 map, only the floor receives.
  medium: {
    pixelRatioScale: 1,
    maxPixelRatio: 1.5,
    antialias: true,
    shadows: true,
    shadowQuality: "low",
    fpsCap: 0,
  },
  high: {
    pixelRatioScale: 1,
    maxPixelRatio: 2,
    antialias: true,
    shadows: true,
    shadowQuality: "high",
    fpsCap: 0,
  },
};

export const DEFAULT_GRAPHICS_PRESET: Exclude<GraphicsPreset, "custom"> = "medium";

export const GRAPHICS_PRESET_OPTIONS: Array<{
  value: GraphicsPreset;
  label: string;
}> = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "custom", label: "Custom" },
];

export const FPS_CAP_OPTIONS: Array<{ value: FpsCap; label: string }> = [
  { value: 60, label: "60" },
  { value: 120, label: "120" },
  { value: 144, label: "144" },
  { value: 240, label: "240" },
  { value: 0, label: "Monitor rate" },
];

export const MAX_PIXEL_RATIO_OPTIONS: Array<{
  value: MaxPixelRatio;
  label: string;
}> = [
  { value: 1, label: "1x" },
  { value: 1.5, label: "1.5x" },
  { value: 2, label: "2x" },
];

const PRESET_KEYS = Object.keys(
  GRAPHICS_PRESETS.low,
) as Array<keyof GraphicsPresetValues>;

/** The preset the settings match exactly, or "custom". */
export function matchGraphicsPreset(
  settings: Pick<GameSettings, keyof GraphicsPresetValues>,
): GraphicsPreset {
  for (const name of ["low", "medium", "high"] as const) {
    const preset = GRAPHICS_PRESETS[name];
    if (PRESET_KEYS.every((key) => settings[key] === preset[key])) {
      return name;
    }
  }
  return "custom";
}

/** Settings with one preset applied ("custom" keeps the current values). */
export function applyGraphicsPreset(
  settings: GameSettings,
  preset: GraphicsPreset,
): GameSettings {
  if (preset === "custom") {
    return { ...settings, graphicsPreset: "custom" };
  }
  return { ...settings, ...GRAPHICS_PRESETS[preset], graphicsPreset: preset };
}

/** Changes graphics settings by hand and re-labels the preset to match. */
export function withGraphicsChange(
  settings: GameSettings,
  change: Partial<GraphicsPresetValues>,
): GameSettings {
  const next = { ...settings, ...change };
  return { ...next, graphicsPreset: matchGraphicsPreset(next) };
}

/**
 * Detail level of the beach environment (sea, sand, palms, sky clouds). It
 * follows the graphics settings instead of being a setting of its own: Low,
 * or a custom set with shadows off and a reduced render scale, is "low";
 * high-quality shadows are "high"; everything else is "medium".
 */
export type EnvironmentQuality = "low" | "medium" | "high";

export function getEnvironmentQuality(
  settings: Pick<GameSettings, "graphicsPreset" | "shadows" | "shadowQuality" | "pixelRatioScale">,
): EnvironmentQuality {
  if (settings.graphicsPreset === "low") return "low";
  if (!settings.shadows && settings.pixelRatioScale < 1) return "low";
  if (settings.shadows && settings.shadowQuality === "high") return "high";
  return "medium";
}
