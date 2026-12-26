/**
 * The player's hair as data: styles, colors, and where hair grows on each body.
 * The locks are made by scripts/blender/make_hair.py, one file per body and
 * style; the scalp between and under them is painted (hair-shader.ts), and
 * `buzz` is that paint alone. Bots and range dummies have no hair.
 *
 * All designs are our own. No color may come close to the targets' red, purple
 * or blue; tests/suits.test.mjs checks it.
 */

export type HairId = "none" | "buzz" | "crop" | "swept" | "curls" | "bob" | "layers" | "knot";
export type HairColorId = "black" | "brown" | "chestnut" | "copper" | "blond" | "silver" | "teal" | "lime";

export type HairStyle = {
  id: HairId;
  name: string;
  /** Its files in public/assets/models/character/hair; null: nothing but paint, or not even that. */
  file: string | null;
  /** The paint on the scalp is full above the first height and thin below the second (degrees over the middle of the head). */
  fade: readonly [number, number];
};

/** Fades nowhere: the paint is full down to the hairline. */
const WHOLE = [-60, -61] as const;

export const HAIR_STYLES: readonly HairStyle[] = [
  { id: "none", name: "Shaved", file: null, fade: WHOLE },
  { id: "buzz", name: "Buzz", file: null, fade: [-20, -45] },
  { id: "crop", name: "Crop", file: "crop", fade: [12, -26] },
  { id: "swept", name: "Swept", file: "swept", fade: [12, -26] },
  { id: "curls", name: "Curls", file: "curls", fade: [-26, -44] },
  { id: "bob", name: "Bob", file: "bob", fade: WHOLE },
  { id: "layers", name: "Layers", file: "layers", fade: WHOLE },
  { id: "knot", name: "Knot", file: "knot", fade: WHOLE },
];

export type HairColor = {
  id: HairColorId;
  name: string;
  /** sRGB hex, at the skin and at the tips. The sun makes both look lighter. */
  root: string;
  main: string;
  /** The color of the brows, when they do not go along. */
  brows?: HairColorId;
};

export const HAIR_COLORS: readonly HairColor[] = [
  { id: "black", name: "Black", root: "#0b0a0a", main: "#1a1817" },
  { id: "brown", name: "Brown", root: "#1a120d", main: "#392a20" },
  { id: "chestnut", name: "Chestnut", root: "#23160f", main: "#4c3427" },
  { id: "copper", name: "Copper", root: "#331d12", main: "#6b4631" },
  { id: "blond", name: "Blond", root: "#4d4030", main: "#9d8b71" },
  { id: "silver", name: "Silver", root: "#5d5c59", main: "#a9a7a1" },
  { id: "teal", name: "Teal", root: "#0a2a24", main: "#2c7a6c", brows: "brown" },
  { id: "lime", name: "Lime", root: "#3a4312", main: "#9aa53c", brows: "brown" },
];

export type HairHead = {
  /** The point heights and turns are measured from, in metres of the rest pose. */
  middle: readonly [number, number, number];
  /** Height of the hairline in degrees over `middle`, at each turn of HAIRLINE_TURNS. */
  line: readonly number[];
};

/** Degrees away from straight ahead, to either side. */
export const HAIRLINE_TURNS: readonly number[] = [0, 25, 42, 55, 64, 70, 77, 84, 100, 110, 122, 140, 180];

/** By body. scripts/blender/hair/head.py has the same numbers, and tests/hair.test.mjs compares them with the files. */
export const HAIR_HEADS: Record<"m" | "f", HairHead> = {
  m: { middle: [0, 1.695, -0.02013], line: [34, 35, 35.5, 32, 5, -12, -6, 4, 6, 0, -20, -36, -42] },
  f: { middle: [0, 1.5813, -0.02608], line: [44, 43.5, 39, 27, 4, -10, -5, 4, 6, 0, -20, -37, -44] },
};

/** The hair a new player gets with each body, until he picks some himself. */
export const FIRST_HAIR: Readonly<Record<"m" | "f", HairId>> = { m: "crop", f: "layers" };

export function getHairStyle(id: HairId): HairStyle {
  return HAIR_STYLES.find((style) => style.id === id) ?? HAIR_STYLES[0];
}

export function getHairColor(id: HairColorId): HairColor {
  return HAIR_COLORS.find((color) => color.id === id) ?? HAIR_COLORS[0];
}
