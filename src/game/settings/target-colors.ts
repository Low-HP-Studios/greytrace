import type { TargetColor } from "../types";

export type TargetPalette = {
  label: string;
  /** Top and sleeves. */
  top: string;
  /** Trousers, a shade darker so the body keeps its shape far away. */
  bottom: string;
};

/**
 * Clothing of the range dummies and bots. Dark enough for a contrast ratio of
 * at least 3 against sand, sea, sky and the arena walls at every distance, and
 * saturated enough to be told apart from the scenery. Nothing else in the range
 * may use these colours (see SECTION_LIGHT in scene/playground/layout.ts).
 */
export const TARGET_PALETTES: Record<TargetColor, TargetPalette> = {
  red: { label: "Red", top: "#8e1018", bottom: "#5c0a10" },
  purple: { label: "Purple", top: "#5a1fa0", bottom: "#3a1468" },
  blue: { label: "Blue", top: "#123fa6", bottom: "#0c2a70" },
};

const TARGET_COLORS = Object.keys(TARGET_PALETTES) as TargetColor[];

export const TARGET_COLOR_OPTIONS = TARGET_COLORS.map((value) => ({
  value,
  label: TARGET_PALETTES[value].label,
  swatch: TARGET_PALETTES[value].top,
}));

export function readTargetColor(value: unknown, fallback: TargetColor): TargetColor {
  return TARGET_COLORS.includes(value as TargetColor) ? (value as TargetColor) : fallback;
}
