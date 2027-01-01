import { bedOf, centerAndSize, hallFloor, hallWalls, type BlockUse, type MapBlock, type MovementMap } from "../../../sim/maps/moves/movement-map";
import type { BlockingVolume, WalkableSurface } from "../../map-layout";
import { MAP_COLORS } from "../map-palette";

/** What the movement maps (sim/maps/moves/) are in the game: their blocks as volumes, so collision comes from the data alone. */

/** Pale: one runs on it. Yellow: hands and feet go on it. Dark: under it in a slide. */
const COLOR: Record<BlockUse, string> = { way: MAP_COLORS.wall, touch: MAP_COLORS.marker, bar: MAP_COLORS.frame, wall: "#8d9598" };
const HALL_COLOR = "#5d6669";

const drawnAs = (block: MapBlock, color = COLOR[block.use]): BlockingVolume => ({
  ...centerAndSize(block), material: "wall", color, noClimb: block.noClimb,
});

export const movesVolumes = (map: MovementMap): BlockingVolume[] =>
  [...map.blocks.map((block) => drawnAs(block)), ...hallWalls(map).map((block) => drawnAs(block, HALL_COLOR))];

export const movesSurfaces = (map: MovementMap): WalkableSurface[] =>
  [{ kind: "slab", ...hallFloor(map) }, ...map.ramps.map((ramp): WalkableSurface => ({ kind: "ramp", ...ramp }))];

/** A round pipe as three boxes inside it: the camera behind the player goes round boxes only. */
export const pipeBoxes = (map: MovementMap): BlockingVolume[] => map.pipes.flatMap(({ x, z, radius }) => {
  const box = (halfX: number, halfZ: number): BlockingVolume =>
    centerAndSize({ minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ, minY: bedOf(map), maxY: map.hall.roofY });
  const long = radius * Math.cos(Math.PI / 8);
  const short = radius * Math.sin(Math.PI / 8);
  return [box(long, short), box(short, long), box(radius * Math.SQRT1_2, radius * Math.SQRT1_2)];
});
