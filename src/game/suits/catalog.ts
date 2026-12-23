/**
 * Range suits: free, cosmetic clothes for the player's own body. A suit is a
 * pattern in a colourway, both only data; suit-shader.ts paints it over the
 * body, so a new one costs no download and no texture memory. Shape, hitboxes,
 * holds and motion never change.
 *
 * No colour may come close to the targets' red, purple or blue
 * (settings/target-colors.ts); tests/suits.test.mjs checks it.
 *
 * All designs are our own.
 */

export type SuitPatternId = "drill" | "pennant" | "soundings" | "dazzle";
/** `none`: the T-shirt and shorts the body comes with. */
export type SuitId = "none" | SuitPatternId;
export type SuitColorId = "graphite" | "sailcloth" | "oilskin" | "bottle" | "celadon" | "dune";

export type SuitChoice = { pattern: SuitId; color: SuitColorId };

export type SuitPattern = {
  id: SuitId;
  name: string;
  /** One line for the loadout screen. */
  description: string;
  /** The shader's branch; -1 paints nothing. */
  shader: number;
};

export const SUIT_PATTERNS: readonly SuitPattern[] = [
  { id: "none", name: "No suit", description: "T-shirt, shorts and bare feet.", shader: -1 },
  { id: "drill", name: "Drill", description: "Plain twill with a dark yoke and quilted knees.", shader: 0 },
  { id: "pennant", name: "Pennant", description: "Two raked bands across chest, sleeve and thigh.", shader: 1 },
  { id: "soundings", name: "Soundings", description: "Depth lines off a sea chart, woven into the cloth.", shader: 2 },
  { id: "dazzle", name: "Dazzle", description: "Broken stripes, as ships once wore to spoil the aim.", shader: 3 },
];

export type SuitColors = {
  id: SuitColorId;
  name: string;
  /** sRGB hex. The cloth, and the second tone its pattern is drawn in. */
  main: string;
  tone: string;
  /** Yoke, side panels, inside of the sleeves. */
  panel: string;
  /** Knees, elbows, cuffs, collar and the gloves' rubber. */
  trim: string;
  /** Piping, zip and laces. */
  accent: string;
  sole: string;
};

export const SUIT_COLORS: readonly SuitColors[] = [
  { id: "graphite", name: "Graphite", main: "#504e4a", tone: "#7c7871", panel: "#2b2927", trim: "#191816", accent: "#ff6a1f", sole: "#c9c4b8" },
  { id: "sailcloth", name: "Sailcloth", main: "#bdb5a4", tone: "#7d7668", panel: "#403f3d", trim: "#242322", accent: "#c9831f", sole: "#7d5b3c" },
  { id: "oilskin", name: "Oilskin", main: "#a87c22", tone: "#6f5216", panel: "#312e2a", trim: "#1c1a18", accent: "#ece2c6", sole: "#cfc6b0" },
  { id: "bottle", name: "Bottle", main: "#2f4a34", tone: "#627c5c", panel: "#1f2a20", trim: "#141813", accent: "#c4a35c", sole: "#cbbf9d" },
  { id: "celadon", name: "Celadon", main: "#959d84", tone: "#626a52", panel: "#43352b", trim: "#29211c", accent: "#d3b05c", sole: "#7a5a3a" },
  { id: "dune", name: "Dune", main: "#97866a", tone: "#5a4c3c", panel: "#43452f", trim: "#292a21", accent: "#d9772f", sole: "#c4b79a" },
];

export const DEFAULT_SUIT: SuitChoice = { pattern: "none", color: "graphite" };

export function getSuitPattern(id: SuitId): SuitPattern {
  return SUIT_PATTERNS.find((pattern) => pattern.id === id) ?? SUIT_PATTERNS[0];
}

export function getSuitColors(id: SuitColorId): SuitColors {
  return SUIT_COLORS.find((colors) => colors.id === id) ?? SUIT_COLORS[0];
}

/** A saved choice; whatever it does not know becomes the default. */
export function readSuit(value: unknown): SuitChoice {
  const saved = typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  return {
    pattern: SUIT_PATTERNS.find(({ id }) => id === saved.pattern)?.id ?? DEFAULT_SUIT.pattern,
    color: SUIT_COLORS.find(({ id }) => id === saved.color)?.id ?? DEFAULT_SUIT.color,
  };
}
