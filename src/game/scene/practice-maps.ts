import type { BlockingVolume, JumpPad, WalkableSurface } from '../map-layout';
import type { CollisionCircle, CollisionRect, MapId, TargetState, WorldBounds } from '../types';
import { createDefaultTargets } from '../target-logic';
import { getMovementMap } from '../../sim/maps/moves';
import type { MovementMapId } from '../../sim/maps/moves/movement-map';
import { SALTERN_BOUNDS, salternFloors, SALTERN_SPAWNS } from '../../sim/maps/saltern';
import { MOVEMENT_MAP_OPEN, SALTERN_OPEN } from '../internal';
import { getPlayerBounds, getShoreSurfaces } from './beach/beach-layout';
import { type Land, MOVEMENT_LAND, SALTERN_LAND } from './beach/land';
import type { GreyboxPropBox } from './greybox-geometry';
import { HALLS } from './hall/halls';
import { LAB_ARCH_BOXES, LAB_FRAMES, LAB_SPAWN, LAB_SURFACES, LAB_VOLUMES } from './lab/lab-layout';
import { movesSurfaces, movesVolumes, pipeBoxes } from './moves/moves-map';
import {
  createPlaygroundTargets,
  getPlaygroundArea,
  type PlaygroundAreaId,
  PLAYGROUND_BLOCKING_VOLUMES,
} from './playground/layout';
import { createSalternTargets } from './saltern/saltern-bots';
import { SALTERN_FRAMES, SALTERN_VOLUMES } from './saltern/saltern-map';

export type OccluderVolume = {
  center: [number, number, number];
  size: [number, number, number];
};

/**
 * A piece of land with all that is built on it. Several maps can start in one
 * world: then only the spawn and the section that is on differ, and going from
 * one to the other builds nothing.
 */
export type WorldId = 'range' | 'movement' | 'saltern' | 'moves';

export type PracticeMapDefinition = {
  id: MapId;
  world: WorldId;
  label: string;
  description: string;
  supportsStressMode: boolean;
  /** The flat ground; sea, dunes and palms are worked out from it. None: under a roof, as the range (scene/hall/) and the movement maps (scene/moves/). */
  land?: Land;
  worldBounds: WorldBounds;
  playerBounds?: WorldBounds;
  collisionRects: readonly CollisionRect[];
  occluderVolumes: readonly OccluderVolume[];
  playerSpawn: {
    position: [number, number, number];
    yaw: number;
    pitch: number;
  };
  targets: readonly TargetState[];
  walkableSurfaces?: readonly WalkableSurface[];
  blockingVolumes?: readonly BlockingVolume[];
  /** Round and as high as the map: nobody gets through, and nobody kicks off it. */
  circles?: readonly CollisionCircle[];
  /** Beside the blocks, for the camera alone. */
  cameraVolumes?: readonly BlockingVolume[];
  /** Thin things without collision (sign frames, arches), for their shade on the sand. */
  frames: readonly GreyboxPropBox[];
  jumpPads?: readonly JumpPad[];
};

function areaSpawn(id: PlaygroundAreaId): PracticeMapDefinition['playerSpawn'] {
  const { position, yaw, pitch } = getPlaygroundArea(id).spawn;
  return { position: [...position], yaw, pitch };
}

// ── Practice Range ─────────────────────────────────────────

/** The floor: with any walkable surface present, ground must be a surface too. */
const floorOf = ({ minX, maxX, minZ, maxZ }: WorldBounds): WalkableSurface => ({ kind: 'slab', minX, maxX, minZ, maxZ, y: 0 });

// The range has no invisible colliders: the two old 4 x 4 m blocks (one in
// the bot arena at x 53..57, z 38..42, one at x -62..-58, z -42..-38) had no
// mesh and only blocked the player. Everything solid is a blocking volume.
const RANGE_COLLIDERS: readonly CollisionRect[] = [];

/** From the outer wall of the first hall to that of the last; the walls themselves are blocks. */
const RANGE_BOUNDS: WorldBounds = {
  minX: HALLS[0].minX, maxX: HALLS[2].maxX, minZ: Math.min(...HALLS.map(({ minZ }) => minZ)), maxZ: HALLS[0].maxZ,
};

// ── Map definitions ────────────────────────────────────────

export const RANGE_PRACTICE_MAP: PracticeMapDefinition = {
  id: 'range',
  world: 'range',
  label: 'Target range',
  description:
    'Static dummies, with the bot range and the drone range beside them.',
  supportsStressMode: true,
  worldBounds: RANGE_BOUNDS,
  playerBounds: RANGE_BOUNDS,
  collisionRects: RANGE_COLLIDERS,
  occluderVolumes: [],
  playerSpawn: areaSpawn('range'),
  // Range dummies, then the playground's bots and drones (scene/playground).
  targets: [...createDefaultTargets(), ...createPlaygroundTargets()],
  walkableSurfaces: [floorOf(RANGE_BOUNDS)],
  blockingVolumes: PLAYGROUND_BLOCKING_VOLUMES,
  frames: [],
};

/** The stations and the course (scene/lab/) on a beach of their own. */
const MOVEMENT_PRACTICE_MAP: PracticeMapDefinition = {
  id: 'lab',
  world: 'movement',
  label: 'Movement',
  description: 'A station for every move, and a course against the clock.',
  supportsStressMode: false,
  land: MOVEMENT_LAND,
  worldBounds: MOVEMENT_LAND,
  playerBounds: getPlayerBounds(MOVEMENT_LAND),
  collisionRects: [],
  occluderVolumes: [],
  playerSpawn: { position: LAB_SPAWN, yaw: 0, pitch: -0.05 },
  targets: [],
  walkableSurfaces: [floorOf(MOVEMENT_LAND), ...LAB_SURFACES, ...getShoreSurfaces(MOVEMENT_LAND)],
  blockingVolumes: LAB_VOLUMES,
  frames: [...LAB_FRAMES, ...LAB_ARCH_BOXES],
};

/** The salt works (sim/maps/saltern.ts), for two teams later; now one player and the bots. */
const SALTERN_PRACTICE_MAP: PracticeMapDefinition = {
  id: 'saltern',
  world: 'saltern',
  label: 'Saltern',
  description: 'An old salt works by the sea, with bots on all of it.',
  supportsStressMode: false,
  land: SALTERN_LAND,
  worldBounds: SALTERN_LAND,
  playerBounds: SALTERN_BOUNDS,
  collisionRects: [],
  occluderVolumes: [],
  playerSpawn: {
    position: [SALTERN_SPAWNS[0].x, SALTERN_SPAWNS[0].y, SALTERN_SPAWNS[0].z],
    // Straight ahead (the yaw of the spawn) stands the wall that hides the teams from each other. This
    // way he sees the plan with his place on it, and W takes him out to the pans.
    yaw: -Math.PI / 6,
    pitch: -0.02,
  },
  // The range's rest meanwhile, all but its bots: they walk here.
  targets: createSalternTargets(RANGE_PRACTICE_MAP.targets),
  walkableSurfaces: salternFloors(SALTERN_LAND),
  blockingVolumes: SALTERN_VOLUMES,
  frames: SALTERN_FRAMES,
};

// ── Movement maps ──────────────────────────────────────────
// Against the clock and with empty hands: sim/maps/moves/ has all of them, scene/moves/ is their side of the game.

function movesMap(id: MovementMapId): PracticeMapDefinition {
  const map = getMovementMap(id);
  const { x, y, z, yaw } = map.gates[0].back;
  return {
    id,
    world: 'moves',
    label: map.name,
    description: map.idea,
    supportsStressMode: false,
    worldBounds: map.hall,
    playerBounds: map.hall,
    collisionRects: [],
    occluderVolumes: [],
    playerSpawn: { position: [x, y, z], yaw: (yaw * Math.PI) / 180, pitch: -0.05 },
    targets: [],
    walkableSurfaces: movesSurfaces(map),
    blockingVolumes: movesVolumes(map),
    circles: map.pipes,
    cameraVolumes: pipeBoxes(map),
    frames: [],
  };
}

// ── Playground areas ───────────────────────────────────────
// The bot arena and the drone field are parts of the range map
// (scene/playground/layout.ts); each also has its own map id that is the same
// map with the spawn in that area, so the menu can launch straight into it.

function playgroundAreaMap(id: 'bots' | 'drones'): PracticeMapDefinition {
  const area = getPlaygroundArea(id);
  return {
    ...RANGE_PRACTICE_MAP,
    id,
    label: area.name,
    description: area.description,
    playerSpawn: areaSpawn(id),
  };
}

export const PRACTICE_MAPS: Record<MapId, PracticeMapDefinition> = {
  range: RANGE_PRACTICE_MAP,
  bots: playgroundAreaMap('bots'),
  drones: playgroundAreaMap('drones'),
  // While the movement map is not open (internal.ts), a saved pick of it
  // starts at the range spawn instead.
  lab: MOVEMENT_MAP_OPEN ? MOVEMENT_PRACTICE_MAP : { ...RANGE_PRACTICE_MAP, id: 'lab' },
  inlet: movesMap('inlet'),
  standpipe: movesMap('standpipe'),
  saltern: SALTERN_OPEN ? SALTERN_PRACTICE_MAP : { ...RANGE_PRACTICE_MAP, id: 'saltern' },
};

const LISTED_MAP_IDS: readonly MapId[] = [
  'range', 'bots', 'drones',
  ...(MOVEMENT_MAP_OPEN ? ['lab' as const] : []),
  ...(SALTERN_OPEN ? ['saltern' as const] : []),
];

export const PRACTICE_MAP_OPTIONS = LISTED_MAP_IDS.map((id) => ({
  id,
  label: PRACTICE_MAPS[id].label,
  description: PRACTICE_MAPS[id].description,
}));

export { PLAYGROUND_AREAS, type PlaygroundArea } from './playground/layout';

export function getPracticeMapById(mapId: MapId) {
  return PRACTICE_MAPS[mapId];
}
