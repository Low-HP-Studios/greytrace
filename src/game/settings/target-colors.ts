import type { TargetColor } from "../types";

export type TargetPalette = {
  label: string;
  /** Trunk and arms, and what stands for the colour in the settings. */
  top: string;
  /** Legs, a shade darker. */
  bottom: string;
  /** Head, brighter than the rest: the three hit zones are told apart by brightness. */
  head: string;
  /**
   * Glow of the whole body for a moment after a hit. A bright shade of the same
   * colour, not white: under rapid fire a pale body would vanish into the sand.
   */
  flash: string;
};

/**
 * Paint of the range dummies and bots. Trunk and legs are dark enough for a contrast ratio of
 * at least 3 against sand, sea, sky and the arena walls at every distance, and
 * saturated enough to be told apart from the scenery. Nothing else in the range
 * may use these colours (see SECTION_LIGHT in scene/playground/layout.ts).
 */
export const TARGET_PALETTES: Record<TargetColor, TargetPalette> = {
  red: { label: "Red", top: "#8e1018", bottom: "#5c0a10", head: "#c8232c", flash: "#ff5a36" },
  purple: { label: "Purple", top: "#5a1fa0", bottom: "#3a1468", head: "#7d3fd0", flash: "#b98aff" },
  blue: { label: "Blue", top: "#123fa6", bottom: "#0c2a70", head: "#2a66dd", flash: "#6aaeff" },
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
