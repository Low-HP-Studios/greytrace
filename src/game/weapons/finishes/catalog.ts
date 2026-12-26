import type { WeaponId } from "../catalog";
import type { FinishZone } from "./zones";

/**
 * Weapon finishes: free, cosmetic looks for the guns. A finish is only data;
 * finish-shader.ts draws it over the gun's own textures, so a new one costs no
 * download and no texture memory. Finishes never touch shape, sights, hits or
 * handling, and every zone left out keeps the factory look.
 *
 * All designs are our own.
 */

export type FinishId =
  | "factory"
  | "sea-chart"
  | "regatta"
  | "saltglaze"
  | "weld-bloom"
  | "boathouse"
  | "windrow"
  | "strake";

/** How a zone's colours are laid out (the numbers are the shader's branches). */
export const FINISH_PATTERNS = {
  /** One coat of `base`, a little uneven. */
  coat: 0,
  /** Depth steps from `base` to `second` with `line` contour lines. */
  contours: 1,
  /** Broad raked bands of `second` with a thin `line` beside them. */
  bands: 2,
  /** Glaze: a net of fine `line` cracks, thinning to `second` on the edges. */
  crackle: 3,
  /** Heat colours on bare metal, strongest at the edges and the muzzle. */
  heat: 4,
  /** Varnished timber: `base` with `second` grain and `line` pores. */
  timber: 5,
  /** Wind ripples in three tones. */
  ripples: 6,
  /** Brushed metal. */
  brushed: 7,
  /** Ruled paper: a fine `line` grid on `base`. */
  grid: 8,
} as const;

export type FinishPattern = keyof typeof FINISH_PATTERNS;

export type ZoneFinish = {
  pattern: FinishPattern;
  /** sRGB hex colours. `second` and `line` default to `base`. */
  base: string;
  second?: string;
  line?: string;
  roughness: number;
  metalness: number;
  /** Edge wear: 0 none, 1 well used. */
  wear: number;
  /** 0..1: a thin `line` that follows the outline of each panel. */
  coachline?: number;
};

export type WeaponFinish = {
  id: FinishId;
  name: string;
  /** One line for the loadout screen. */
  description: string;
  /** Three colours for a plain swatch, where the zones do not say enough. */
  swatch?: readonly [string, string, string];
  zones: Partial<Record<FinishZone, ZoneFinish>>;
  /**
   * Guns whose barrel wears the receiver's paint instead of the `barrel` zone's.
   * While aiming down the sights it still shows the factory steel.
   */
  paintedBarrels?: readonly WeaponId[];
  /** Guns with a long scope, whose `optic` is painted differently: the tube is close to the eye and as large as the gun. */
  scopes?: { guns: readonly WeaponId[]; optic: ZoneFinish };
};

/**
 * Where the bands cross a gun, mm: `middle` along the barrel (the middle of the
 * receiver if left out), `front` how far ahead of it the small copy sits. From
 * the hip only part of a gun is in view, and that part should carry them.
 */
export const GUN_BANDS: Partial<Record<WeaponId, { middle?: number; front?: number }>> = {
  breach: { front: 345 },
  // The scope and its rail cover the rear of the receiver.
  pike: { middle: 128, front: 285 },
};
export const DEFAULT_BAND_FRONT = 215;

/** From the hip the barrel is most of what is seen of the Breach. */
const PAINTED_BARRELS: readonly WeaponId[] = ["breach"];
/**
 * Guns whose barrel shows through the front sight while aiming: there it is
 * factory steel in every finish, painted or not.
 */
export const BARRELS_UNDER_SIGHTS: readonly WeaponId[] = ["breach"];

const BLACK_GRIP: ZoneFinish = {
  pattern: "coat", base: "#1b1d20", roughness: 0.78, metalness: 0, wear: 0.15,
};
const BLACK_BARREL: ZoneFinish = {
  pattern: "brushed", base: "#2b2d31", second: "#3a3d42", roughness: 0.42, metalness: 0.75, wear: 0.5,
};

export const WEAPON_FINISHES: readonly WeaponFinish[] = [
  {
    id: "factory",
    name: "Factory",
    description: "Graphite metal and sand polymer, as it left the works.",
    swatch: ["#3b4048", "#2a2d32", "#b79f78"],
    zones: {},
  },
  {
    id: "sea-chart",
    name: "Sea Chart",
    description: "Printed depth contours over deep water, with chart paper furniture and brass parts.",
    paintedBarrels: PAINTED_BARRELS,
    zones: {
      shell: { pattern: "contours", base: "#12394a", second: "#7fb0a6", line: "#efe6c9", roughness: 0.46, metalness: 0.05, wear: 0.55 },
      guard: { pattern: "contours", base: "#12394a", second: "#7fb0a6", line: "#efe6c9", roughness: 0.46, metalness: 0.05, wear: 0.55 },
      furniture: { pattern: "grid", base: "#d8caa2", second: "#c9b88b", line: "#2f6d78", roughness: 0.66, metalness: 0, wear: 0.4 },
      mag: { pattern: "grid", base: "#d8caa2", second: "#c9b88b", line: "#2f6d78", roughness: 0.66, metalness: 0, wear: 0.4 },
      grip: { pattern: "coat", base: "#17303a", roughness: 0.74, metalness: 0, wear: 0.2 },
      barrel: BLACK_BARREL,
      action: { pattern: "brushed", base: "#8d7340", second: "#b1945c", roughness: 0.34, metalness: 0.95, wear: 0.4 },
      accent: { pattern: "coat", base: "#d8492f", roughness: 0.5, metalness: 0, wear: 0.1 },
      optic: { pattern: "contours", base: "#0f2e3c", second: "#2a5a66", line: "#a9b8a6", roughness: 0.5, metalness: 0.05, wear: 0.45 },
    },
  },
  {
    id: "regatta",
    name: "Regatta",
    description: "Gloss hull white with raked navy bands and a racing red line.",
    paintedBarrels: [...PAINTED_BARRELS, "pike"],
    zones: {
      shell: { pattern: "bands", base: "#d8d6ce", second: "#1a2946", line: "#b5302c", roughness: 0.24, metalness: 0, wear: 0.35 },
      guard: { pattern: "bands", base: "#d8d6ce", second: "#1a2946", line: "#b5302c", roughness: 0.24, metalness: 0, wear: 0.35 },
      furniture: { pattern: "coat", base: "#1a2946", roughness: 0.34, metalness: 0, wear: 0.35 },
      mag: { pattern: "coat", base: "#1a2946", line: "#d8d6ce", roughness: 0.34, metalness: 0, wear: 0.4, coachline: 1 },
      grip: BLACK_GRIP,
      barrel: BLACK_BARREL,
      action: { pattern: "brushed", base: "#9a9ea5", second: "#c3c6cb", roughness: 0.28, metalness: 0.95, wear: 0.2 },
      accent: { pattern: "coat", base: "#b5302c", roughness: 0.35, metalness: 0, wear: 0.1 },
      optic: { pattern: "coat", base: "#1a2946", line: "#d6d4cc", roughness: 0.36, metalness: 0, wear: 0.35, coachline: 1 },
    },
  },
  {
    id: "saltglaze",
    name: "Saltglaze",
    description: "Pale celadon stoneware with a crackled glaze over iron brown.",
    paintedBarrels: PAINTED_BARRELS,
    zones: {
      shell: { pattern: "crackle", base: "#b9cdb8", second: "#87603a", line: "#4a3320", roughness: 0.17, metalness: 0, wear: 0.12 },
      guard: { pattern: "crackle", base: "#b9cdb8", second: "#87603a", line: "#4a3320", roughness: 0.17, metalness: 0, wear: 0.12 },
      furniture: { pattern: "crackle", base: "#44291c", second: "#7d5230", line: "#1f120b", roughness: 0.2, metalness: 0, wear: 0.12 },
      mag: { pattern: "crackle", base: "#44291c", second: "#7d5230", line: "#1f120b", roughness: 0.2, metalness: 0, wear: 0.12 },
      grip: { pattern: "coat", base: "#2b211b", roughness: 0.82, metalness: 0, wear: 0.2 },
      barrel: { pattern: "brushed", base: "#3b2c22", second: "#54402f", roughness: 0.4, metalness: 0.8, wear: 0.5 },
      action: { pattern: "brushed", base: "#785440", second: "#94705a", roughness: 0.32, metalness: 0.95, wear: 0.3 },
      accent: { pattern: "coat", base: "#d9b45a", roughness: 0.3, metalness: 0, wear: 0.1 },
      optic: { pattern: "crackle", base: "#44291c", second: "#7d5230", line: "#1f120b", roughness: 0.24, metalness: 0, wear: 0.12 },
    },
  },
  {
    id: "weld-bloom",
    name: "Weld Bloom",
    description: "Bare brushed titanium with heat colors blooming from every edge.",
    swatch: ["#a9a6a0", "#8a4f86", "#3f62a8"],
    zones: {
      shell: { pattern: "heat", base: "#a9a6a0", roughness: 0.36, metalness: 0.9, wear: 0 },
      guard: { pattern: "heat", base: "#a9a6a0", roughness: 0.36, metalness: 0.9, wear: 0 },
      barrel: { pattern: "heat", base: "#a9a6a0", roughness: 0.28, metalness: 0.95, wear: 0 },
      furniture: { pattern: "coat", base: "#26282c", roughness: 0.6, metalness: 0, wear: 0.4 },
      mag: { pattern: "brushed", base: "#55575b", second: "#6b6d72", roughness: 0.38, metalness: 0.9, wear: 0.3 },
      grip: BLACK_GRIP,
      action: { pattern: "brushed", base: "#3a3c42", second: "#50535a", roughness: 0.3, metalness: 0.95, wear: 0.4 },
      accent: { pattern: "coat", base: "#5a3fd0", roughness: 0.35, metalness: 0.4, wear: 0.1 },
      optic: { pattern: "brushed", base: "#3c3e44", second: "#52555c", roughness: 0.36, metalness: 0.85, wear: 0.4 },
    },
  },
  {
    id: "boathouse",
    name: "Boathouse",
    description: "Bottle green enamel with gold pinstripes, varnished mahogany and brass.",
    paintedBarrels: PAINTED_BARRELS,
    zones: {
      shell: { pattern: "coat", base: "#12362b", line: "#c9a65a", roughness: 0.26, metalness: 0, wear: 0.4, coachline: 1 },
      guard: { pattern: "timber", base: "#6b3a1d", second: "#36190b", line: "#1c0c05", roughness: 0.27, metalness: 0, wear: 0.15 },
      furniture: { pattern: "timber", base: "#6b3a1d", second: "#36190b", line: "#1c0c05", roughness: 0.27, metalness: 0, wear: 0.15 },
      grip: { pattern: "timber", base: "#4d2813", second: "#2a1308", line: "#1c0c05", roughness: 0.42, metalness: 0, wear: 0.15 },
      mag: { pattern: "coat", base: "#12362b", line: "#c9a65a", roughness: 0.3, metalness: 0, wear: 0.45, coachline: 1 },
      barrel: BLACK_BARREL,
      action: { pattern: "brushed", base: "#947a45", second: "#b89c62", roughness: 0.28, metalness: 0.95, wear: 0.25 },
      accent: { pattern: "coat", base: "#efe2bd", roughness: 0.4, metalness: 0, wear: 0.1 },
      optic: { pattern: "coat", base: "#12362b", line: "#c9a65a", roughness: 0.32, metalness: 0, wear: 0.4, coachline: 1 },
    },
  },
  {
    id: "windrow",
    name: "Windrow",
    description: "Matte dune ripples in bone, ochre and umber with olive grips.",
    paintedBarrels: PAINTED_BARRELS,
    zones: {
      shell: { pattern: "ripples", base: "#b3a182", second: "#63533f", line: "#e4dcc9", roughness: 0.68, metalness: 0, wear: 0.7 },
      guard: { pattern: "ripples", base: "#b3a182", second: "#63533f", line: "#e4dcc9", roughness: 0.68, metalness: 0, wear: 0.7 },
      furniture: { pattern: "ripples", base: "#b3a182", second: "#63533f", line: "#e4dcc9", roughness: 0.72, metalness: 0, wear: 0.5 },
      mag: { pattern: "coat", base: "#474b36", roughness: 0.7, metalness: 0, wear: 0.5 },
      grip: { pattern: "coat", base: "#3a3d2c", roughness: 0.8, metalness: 0, wear: 0.2 },
      barrel: { pattern: "brushed", base: "#3a3129", second: "#4d4238", roughness: 0.5, metalness: 0.6, wear: 0.6 },
      action: { pattern: "brushed", base: "#2e2b28", second: "#403c37", roughness: 0.42, metalness: 0.8, wear: 0.7 },
      accent: { pattern: "coat", base: "#d06a28", roughness: 0.6, metalness: 0, wear: 0.1 },
      optic: { pattern: "ripples", base: "#5d5140", second: "#352c22", line: "#7d705b", roughness: 0.7, metalness: 0, wear: 0.5 },
    },
  },
];

/**
 * Finishes that give a gun another shape (weapons/collections/). Not in WEAPON_FINISHES: that list is
 * also the order of the swatch sheets. Here they only paint the optic, which is the normal one.
 */
export const COLLECTION_FINISHES: readonly WeaponFinish[] = [
  {
    id: "strake",
    name: "Strake",
    description: "Another shape, with sounds of its own. Shoots exactly like the normal gun.",
    zones: {
      optic: { pattern: "coat", base: "#1b6066", roughness: 0.36, metalness: 0.7, wear: 0.1 },
      // The tab on the zoom ring of the 8x scope: orange from the factory, and that means a target. Bone, as what a hand touches.
      accent: { pattern: "coat", base: "#b4af9f", roughness: 0.6, metalness: 0, wear: 0.1 },
    },
    // All in petrol the tube was the largest plain face of the whole collection. Dark like the core of the gun, with raked bands.
    scopes: {
      guns: ["pike", "kestrel"],
      optic: { pattern: "bands", base: "#23292c", second: "#1b6066", line: "#b9c2c0", roughness: 0.4, metalness: 0.7, wear: 0.1 },
    },
  },
];

export const DEFAULT_FINISH_ID: FinishId = "factory";

const FINISH_BY_ID = new Map([...WEAPON_FINISHES, ...COLLECTION_FINISHES].map((finish) => [finish.id, finish]));

export function getFinish(id: FinishId): WeaponFinish {
  return FINISH_BY_ID.get(id) ?? WEAPON_FINISHES[0];
}
