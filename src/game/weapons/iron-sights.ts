import type { WeaponId } from "./catalog";

/**
 * The iron sights, everything that is not in the models. The dark parts are
 * made by scripts/blender/make_review_guns.py (`IronSight`), which leaves two
 * empties on the line the bullet takes: `sight_eye_iron` at the rear sight and
 * `sight_mark` just in front of the post. The bright mark on the post is drawn
 * by the game from here (scene/runtime/sight-mark.ts).
 */
export type IronSight = {
  /** What the shape is called. */
  name: string;
  /** From the eye to the rear sight while aiming (the Breach: to its bead), metres. */
  eyeRelief: number;
  /** The view with the irons, for guns whose optic has another one in the catalog (sight-choice.ts). */
  view?: { adsZoom: number[]; adsGunFov: number };
  /**
   * The bright core of the mark, in pixels of a picture 1080 high while aiming:
   * x to the right, y up from its own top edge. A dark line runs round all of
   * it, and the bullet goes to the top edge of that line.
   */
  marks: readonly MarkOutline[];
};

export type MarkOutline = readonly (readonly [number, number])[];

const bar = (left: number, right: number, bottom: number, top: number): MarkOutline =>
  [[left, bottom], [right, bottom], [right, top], [left, top]];

/** A bead that hangs from the hit line. */
const bead = (radius: number, corners = 32): MarkOutline =>
  Array.from({ length: corners }, (_, i) => {
    const angle = (2 * Math.PI * i) / corners;
    return [radius * Math.cos(angle), radius * Math.sin(angle) - radius] as const;
  });

/** A stock at the shoulder: the eye is close behind the rear sight. */
const AT_THE_STOCK = 0.077;
/** A pistol in two hands held out, not at the nose: the hands are in the picture and the wrists stay straight. */
const AT_ARMS_LENGTH = 0.32;

export const IRON_SIGHTS: Readonly<Record<WeaponId, IronSight>> = {
  wren: { name: "Cup", eyeRelief: AT_ARMS_LENGTH, marks: [bar(-1.9, 1.9, -4.6, 0)] },
  hornet: { name: "Feelers", eyeRelief: AT_ARMS_LENGTH, marks: [bar(-4, 4, -3.2, 0)] },
  anvil: { name: "Fangs", eyeRelief: AT_ARMS_LENGTH, marks: [bar(-1.4, 1.4, -14, 0)] },
  lancer: {
    name: "Brackets",
    eyeRelief: AT_ARMS_LENGTH,
    marks: [bar(-1.2, 1.2, -9, 0), bar(3.4, 5.4, -15, -7), bar(-5.4, -3.4, -15, -7)],
  },
  viper: { name: "Crescent", eyeRelief: AT_THE_STOCK, view: { adsZoom: [1.25], adsGunFov: 58 }, marks: [bead(2.1)] },
  hush: { name: "Halo", eyeRelief: AT_THE_STOCK, marks: [bead(1.95)] },
  breach: { name: "Bead on a rib", eyeRelief: 0.753, marks: [bead(2.5)] },
  arc: { name: "Tent", eyeRelief: AT_THE_STOCK, marks: [[[-1.9, -11], [1.9, -11], [0.9, 0], [-0.9, 0]]] },
  forge: {
    name: "Diamond",
    eyeRelief: AT_THE_STOCK,
    view: { adsZoom: [1.5], adsGunFov: 52 },
    marks: [[[-3.2, -7.2], [3.2, -7.2], [0.6, 0], [-0.6, 0]]],
  },
  tally: {
    name: "Split hoop",
    eyeRelief: AT_THE_STOCK,
    view: { adsZoom: [1.35], adsGunFov: 52 },
    marks: [bar(-1.2, 1.2, -9, 0)],
  },
  pike: {
    name: "Ladder",
    eyeRelief: AT_THE_STOCK,
    view: { adsZoom: [1.35], adsGunFov: 50 },
    marks: [[[-3.1, -14], [3.1, -14], [0.95, 0], [-0.95, 0]]],
  },
  kestrel: {
    name: "Horizon",
    eyeRelief: AT_THE_STOCK,
    view: { adsZoom: [1.35], adsGunFov: 50 },
    marks: [bead(1.8)],
  },
  grinder: { name: "Arch", eyeRelief: 0.08, marks: [bar(-1.1, 1.1, -4.5, 0)] },
};

/** `?irons`: every gun wears its irons, whatever is chosen, to look at all of them. */
export const IRONS_ONLY = typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("irons");
