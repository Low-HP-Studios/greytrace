import { centerAndSize, SALTERN_BLOCKS, type SalternBlock, type SalternKind } from "../../../sim/maps/saltern";
import type { BlockingVolume, BlockingVolumeMaterial } from "../../map-layout";
import type { GreyboxPropBox } from "../greybox-geometry";
import { MAP_COLORS } from "../map-palette";

/** What the blocks of Saltern (sim/maps/saltern.ts) are drawn as. */

/**
 * As on the ranges: pale concrete and boards bound a place and nobody gets over
 * them, cool panels are cover and can be climbed where they are low. White salt
 * can always be gone over.
 */
const LOOK: Record<SalternKind, BlockingVolumeMaterial> = {
  building: "timber", wall: "wall", shed: "timber", high: "cover", sluice: "wall", tank: "fixture", low: "cover", gate: "timber",
  rail: "cover", salt: "salt", sill: "cover", deck: "cover", step: "cover", lining: "cover", pumps: "timber", table: "timber", tableEnd: "timber",
};

/** Weathered boards in the west, limewashed ones in the east: one look tells which side it is. */
export const timberAt = (x: number) => (x < 0 ? MAP_COLORS.timberWest : MAP_COLORS.timberEast);
const TANK = "#c3cccd";
const PUMP_EAVES = 4.7;

function drawnAs(block: SalternBlock): BlockingVolume {
  const { kind, minX, maxX, minY, maxY, noClimb } = block;
  const material = LOOK[kind];
  const middle = (minX + maxX) / 2;
  return {
    ...centerAndSize(block),
    material,
    noClimb,
    ...(material === "timber" ? { color: middle === 0 ? MAP_COLORS.timberEast : timberAt(middle) } : {}),
    ...(kind === "tank" ? { color: TANK } : {}),
    // Its roof is drawn by saltern-dressing.ts.
    ...(kind === "pumps" ? { shown: centerAndSize({ ...block, maxY: PUMP_EAVES }) } : {}),
    ...(block.shown ? { shown: centerAndSize({ ...block.shown, minY, maxY }) } : {}),
  };
}

export const SALTERN_VOLUMES: readonly BlockingVolume[] = SALTERN_BLOCKS.map(drawnAs);

/** Ridge of the stores' roofs, and their middle. */
export const STORE_ROOF = { eaves: 4, ridge: 6.5, over: 0.35 };
/** The open roofs of the drying sheds. */
export const SHED_ROOF = { eaves: 3.2, ridge: 5.4 };
export const SHED_TRUSSES = [27.8, 24.6, 21.4, 18.2, 15, 11.2] as const;

/** Things without collision whose shade on the sand is worked out too: roofs and the tie beams of the sheds. */
export const SALTERN_FRAMES: readonly GreyboxPropBox[] = [-1, 1].flatMap((side): GreyboxPropBox[] => [
  ...[-19, 19].map((z): GreyboxPropBox => ({ center: [side * 36.25, 5, z], size: [3.6, 1.6, 12.4], color: MAP_COLORS.roof })),
  ...SHED_TRUSSES.map((x): GreyboxPropBox => ({ center: [side * x, 3.28, 18], size: [0.16, 0.16, 14], color: MAP_COLORS.timberWest })),
]);
