import type { WeaponId } from "../weapons/catalog";
import { type RecoilPoint, recoilAt } from "../weapons/gun-rules";

/**
 * What the recoil sliders mean. Most of them are percents, and a percent needs
 * something that stays: `SLIDER_PATHS`, the paths the sliders were made with.
 * They are not the guns' own paths (GUN_RULES in gun-rules.ts) and never
 * change. So 160 % is the same path in every save, and the number a save holds
 * is never put on top of a path that has it already.
 *
 * `OWN_SHAPES` says where the sliders stand for a gun's own path. Whoever
 * changes a path in GUN_RULES changes its line here too; the test in
 * tests/gun-rules.test.mjs works the one out of the other.
 */
export type PathShape = {
  up: number;
  /** What the aim has moved right at the end of the path (guns fired shot by shot: with each shot). */
  side: number;
  sway: number;
  /** The shot from which it leans to the side; for the Grinder the shot where it has settled. */
  bend: number;
  first: number;
};

const SLIDER_PATHS: Readonly<Record<WeaponId, readonly RecoilPoint[]>> = {
  wren: [[0, 0, 0], [1, 0.7, 0]],
  hornet: [[0, 0, 0], [20, 4.4, 2.2]],
  anvil: [[0, 0, 0], [1, 4, 0]],
  lancer: [[0, 0, 0], [1, 0.2, -0.06]],
  viper: [[0, 0, 0], [4, 1.2, 0], [27, 5.4, -4.2]],
  hush: [[0, 0, 0], [30, 3.6, 0]],
  breach: [[0, 0, 0], [1, 3.2, 0]],
  arc: [[0, 0, 0], [2, 0.5, 0], [26, 4.8, 3.4]],
  forge: [[0, 0, 0], [14, 6.3, 0]],
  tally: [[0, 0, 0], [1, 0.9, 0]],
  pike: [[0, 0, 0], [1, 1.6, 0]],
  kestrel: [[0, 0, 0], [1, 1.2, 0]],
  grinder: [[0, 0, 0], [5, 1.5, 0.7], [10, 3, -0.7], [15, 4, 0], [80, 5.7, 0]],
};

/** Guns that are not listed have the path of the sliders as it is. */
const OWN_SHAPES: Partial<Record<WeaponId, Partial<PathShape>>> = {
  hornet: { up: 80, side: 0.7 },
  anvil: { up: 45 },
  viper: { up: 95, side: -1.5, bend: 2, first: 30 },
  hush: { up: 215, side: 0.8, bend: 2, first: 190 },
  breach: { up: 110, side: -0.22, first: 120 },
  arc: { up: 160, side: 2.4, bend: 1 },
  forge: { up: 60, side: -0.5, first: 70 },
  tally: { up: 200, side: 0.32, first: 130 },
  pike: { up: 70 },
  grinder: { sway: 65, bend: 33, first: 270 },
};

/** One step, the same with every shot. */
export const isStep = (id: WeaponId) => SLIDER_PATHS[id].length === 2 && SLIDER_PATHS[id][1][0] === 1;
/** The Grinder: swings from side to side until it settles. */
export const settles = (id: WeaponId) => id === "grinder";
const lastPoint = (id: WeaponId) => SLIDER_PATHS[id][SLIDER_PATHS[id].length - 1];
/** The shot at the end of the path. */
export const lastShotOf = (id: WeaponId) => lastPoint(id)[0];

/** Where the slider's path starts to lean, or has settled (0: it leans from the first shot, or never). */
function sliderBend(id: WeaponId) {
  if (settles(id)) return 15;
  if (lastPoint(id)[2] === 0) return 0;
  return Math.max(...SLIDER_PATHS[id].filter(([, , right]) => right === 0).map(([shots]) => shots));
}

/** Where the sliders stand for the gun's own path. */
export const ownShape = (id: WeaponId): PathShape =>
  ({ up: 100, side: lastPoint(id)[2], sway: 100, bend: sliderBend(id), first: 100, ...OWN_SHAPES[id] });

/** Up and right after so many shots, without the extra of the first shot. */
export function plainPath(id: WeaponId, { up, side, sway, bend }: PathShape, shots: number): [up: number, right: number] {
  const path = { recoil: SLIDER_PATHS[id] };
  if (isStep(id)) return [recoilAt(path, shots)[0] * up / 100, side * shots];
  const last = lastShotOf(id);
  // The Grinder reaches the shot where it settles sooner or later.
  const settled = sliderBend(id);
  const at = !settles(id)
    ? shots
    : shots <= bend
    ? shots * settled / bend
    : settled + (shots - bend) * (last - settled) / (last - bend);
  const [pathUp, pathRight] = recoilAt(path, at);
  const lean = side * Math.max(0, shots - bend) / (last - bend);
  return [pathUp * up / 100, lean + (settles(id) ? pathRight * sway / 100 : 0)];
}

const round = (value: number) => Number(value.toFixed(4));

/** The path as it goes into the gun. */
export function shapedPath(id: WeaponId, shape: PathShape): RecoilPoint[] {
  const [firstUp, firstRight] = plainPath(id, shape, 1);
  const extra = shape.first / 100 - 1;
  const at = (shots: number): RecoilPoint => {
    const [up, right] = plainPath(id, shape, shots);
    return shots === 0 ? [0, 0, 0] : [shots, round(up + extra * firstUp), round(right + extra * firstRight)];
  };
  const shots = new Set<number>([1]);
  if (isStep(id)) {
    if (extra !== 0) shots.add(2);
  } else {
    if (extra === 0) shots.delete(1);
    const settled = sliderBend(id);
    for (const [point] of SLIDER_PATHS[id]) {
      shots.add(settles(id) && point <= settled ? Number((point * shape.bend / settled).toFixed(2)) : point);
    }
    if (shape.side !== 0) shots.add(shape.bend);
  }
  shots.delete(0);
  return [at(0), ...[...shots].sort((a, b) => a - b).map(at)];
}
