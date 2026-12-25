/**
 * The optics as data. The models come from `scripts/blender/make_review_guns.py`
 * (`gt_opt_<id>.glb`): their mesh `sight_glass` has the exact outline of the
 * opening, and the game draws the reticle in it (scene/runtime/sight-glass.ts).
 * Which one a gun ships with is in `public/assets/weapons/weapons.json`, and
 * which ones fit it in sight-choice.ts.
 */
export type OpticId = "dot" | "holo" | "2x" | "3x" | "8x";

/** What the glass shows on the point the bullet goes to. */
export type Reticle = "dot" | "ring" | "arrow" | "cross";

export type Optic = {
  reticle: Reticle;
  /** One looks into it: eyepiece, eye shadow, a darker view beside the glass. */
  scope: boolean;
  /** How far the cross's thin lines reach, 1 being the edge of the glass. */
  lines: number;
  /** Small lights at the foot of the glass that show the zoom step. */
  zoomLights: boolean;
};

export const OPTICS: Record<OpticId, Optic> = {
  dot: { reticle: "dot", scope: false, lines: 0, zoomLights: false },
  holo: { reticle: "ring", scope: false, lines: 0, zoomLights: false },
  "2x": { reticle: "arrow", scope: true, lines: 0, zoomLights: false },
  "3x": { reticle: "cross", scope: true, lines: 0.55, zoomLights: false },
  "8x": { reticle: "cross", scope: true, lines: 0.8, zoomLights: true },
};

export const opticUrl = (id: OpticId) => `/assets/weapons/gt_opt_${id}.glb`;

/** The optic a model file holds, null for one the game does not know. */
export function opticOfModel(url: string): OpticId | null {
  const id = /gt_opt_(\w+)\.glb$/.exec(url)?.[1];
  return id !== undefined && id in OPTICS ? id as OpticId : null;
}

/** Where a scope is between its smallest (0) and its largest step (1). */
export function zoomStepShare(zoom: number, steps: readonly number[]): number {
  const first = steps[0];
  const last = steps[steps.length - 1];
  if (!(last > first)) return 0;
  return Math.min(1, Math.max(0, Math.log(zoom / first) / Math.log(last / first)));
}
