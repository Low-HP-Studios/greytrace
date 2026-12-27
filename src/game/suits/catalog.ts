/**
 * The player's free clothes and hair. A suit is an outfit (what is worn), a cloth (its
 * pattern), a colour and a hat. The fitted suit is painted over the body
 * (suit-shader.ts); the outfits after it have a shape of their own
 * (outfit-meshes.ts) in the same cloths and colours. Hitboxes, holds and
 * motion never change.
 *
 * No colour may come close to the targets' red, purple or blue
 * (settings/target-colors.ts); tests/suits.test.mjs checks it.
 *
 * All designs are our own.
 */

import { HAIR_COLORS, HAIR_STYLES, type HairColorId, type HairId } from "./hair-catalog";

/** `none`: the T-shirt and shorts the body comes with. */
export type OutfitId = "none" | "fitted" | "watch" | "marshal" | "marram" | "squall";
export type SuitPatternId = "drill" | "pennant" | "soundings" | "dazzle";
export type SuitColorId = "graphite" | "sailcloth" | "oilskin" | "bottle" | "celadon" | "dune";

/** `hat` counts only for an outfit that has one. */
export type SuitChoice = {
  outfit: OutfitId;
  pattern: SuitPatternId;
  color: SuitColorId;
  hat: boolean;
  /** Not clothes, but it is put on with them: a hat presses it flat. */
  hair: HairId;
  hairColor: HairColorId;
};

export type Outfit = {
  id: OutfitId;
  name: string;
  /** One line for the loadout screen. */
  line: string;
  /** The same with the hat off, for an outfit that has one. */
  lineBare?: string;
  /** Its files in public/assets/models/character/outfits; null: no shape of its own, and no hat. */
  files: string | null;
  /** Metres the gun on the back hangs further out than on the bare back. */
  backRoom: number;
  /** Metres above the elbow where its sleeve ends: it hides the arm down to there. */
  coversTo: number;
  /** For the narrow card in the menu. */
  cardName?: string;
  /** Shorts: the painted leggings of the fitted suit show under them. */
  leggings?: boolean;
  /** What the switch in the menu calls its hat, when "Hat" is not the word. */
  hatName?: string;
};

export const OUTFITS: readonly Outfit[] = [
  { id: "none", name: "T-shirt", line: "T-shirt, shorts and bare feet.", files: null, backRoom: 0, coversTo: 0 },
  { id: "fitted", name: "Fitted suit", cardName: "Fitted", line: "A zipped top and shorts over a close layer, with padded knees and light shoes.", files: null, backRoom: 0, coversTo: 0 },
  {
    id: "watch", name: "Watch",
    line: "Heavy sweater, cuffed pants and a knit cap.", lineBare: "Heavy sweater and cuffed pants.",
    files: "watch", backRoom: 0.03, coversTo: 0.055,
  },
  {
    id: "marshal", name: "Marshal",
    line: "Range vest, work pants, cap and ear muffs.", lineBare: "Range vest and work pants.",
    files: "marshal", backRoom: 0.03, coversTo: 0.055,
  },
  {
    id: "marram", name: "Marram",
    line: "Long sun shirt, shorts, gaiters and a cap with a neck cloth.", lineBare: "Long sun shirt, shorts and gaiters.",
    files: "marram", backRoom: 0.03, coversTo: 0.055, leggings: true,
  },
  {
    id: "squall", name: "Squall",
    line: "Hooded spray smock with a storm cape, and sea boots.", lineBare: "Spray smock with a storm cape, and sea boots.",
    files: "squall", backRoom: 0.042, coversTo: 0.055, hatName: "Hood",
  },
];

export type SuitPattern = {
  id: SuitPatternId;
  name: string;
  /** One line for the loadout screen. */
  description: string;
  /** The shader's branch. */
  shader: number;
};

export const SUIT_PATTERNS: readonly SuitPattern[] = [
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
  { id: "celadon", name: "Celadon", main: "#959d84", tone: "#626a52", panel: "#34382f", trim: "#20221c", accent: "#d3b05c", sole: "#7a5a3a" },
  { id: "dune", name: "Dune", main: "#97866a", tone: "#5a4c3c", panel: "#43452f", trim: "#292a21", accent: "#d9772f", sole: "#c4b79a" },
];

export const DEFAULT_SUIT: SuitChoice = {
  outfit: "none", pattern: "drill", color: "graphite", hat: true, hair: "crop", hairColor: "brown",
};

export function getOutfit(id: OutfitId): Outfit {
  return OUTFITS.find((outfit) => outfit.id === id) ?? OUTFITS[0];
}

export function getSuitPattern(id: SuitPatternId): SuitPattern {
  return SUIT_PATTERNS.find((pattern) => pattern.id === id) ?? SUIT_PATTERNS[0];
}

export function getSuitColors(id: SuitColorId): SuitColors {
  return SUIT_COLORS.find((colors) => colors.id === id) ?? SUIT_COLORS[0];
}

/**
 * A saved choice; whatever it does not know becomes the default. Before there
 * were outfits a save held only a pattern and a colour: `none` was the T-shirt,
 * any other pattern the fitted suit. A save from before there was hair gets the default.
 */
export function readSuit(value: unknown): SuitChoice {
  const saved = typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  const pattern = SUIT_PATTERNS.find(({ id }) => id === saved.pattern)?.id;
  return {
    outfit: OUTFITS.find(({ id }) => id === saved.outfit)?.id ?? (pattern ? "fitted" : DEFAULT_SUIT.outfit),
    pattern: pattern ?? DEFAULT_SUIT.pattern,
    color: SUIT_COLORS.find(({ id }) => id === saved.color)?.id ?? DEFAULT_SUIT.color,
    hat: typeof saved.hat === "boolean" ? saved.hat : DEFAULT_SUIT.hat,
    hair: HAIR_STYLES.find(({ id }) => id === saved.hair)?.id ?? DEFAULT_SUIT.hair,
    hairColor: HAIR_COLORS.find(({ id }) => id === saved.hairColor)?.id ?? DEFAULT_SUIT.hairColor,
  };
}
