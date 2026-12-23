import type { BlockingVolume, JumpPad, WalkableSurface } from '../map-layout';
import type { CollisionRect, MapId, TargetState, WorldBounds } from '../types';
import { createDefaultTargets } from '../target-logic';
import { INTERNAL_CONTENT } from '../internal';
import { BEACH_PLAYER_BOUNDS, SHORE_SURFACES } from './beach/beach-layout';
import {
  createPlaygroundTargets,
  getPlaygroundArea,
  type PlaygroundAreaId,
  PLAYGROUND_BLOCKING_VOLUMES,
  PLAYGROUND_WALKABLE_SURFACES,
} from './playground/layout';

export type OccluderVolume = {
  center: [number, number, number];
  size: [number, number, number];
};

export type PracticeMapEnvironment = { kind: 'range-procedural' };

export type PracticeMapDefinition = {
  id: MapId;
  label: string;
  description: string;
  supportsStressMode: boolean;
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
  jumpPads?: readonly JumpPad[];
  environment: PracticeMapEnvironment;
};

function areaSpawn(id: PlaygroundAreaId): PracticeMapDefinition['playerSpawn'] {
  const { position, yaw, pitch } = getPlaygroundArea(id).spawn;
  return { position: [...position], yaw, pitch };
}

// ── Practice Range ─────────────────────────────────────────

const RANGE_WORLD_BOUNDS: WorldBounds = {
  minX: -80,
  maxX: 80,
  minZ: -80,
  maxZ: 80,
};

// The range has no invisible colliders: the two old 4 x 4 m blocks (one in
// the bot arena at x 53..57, z 38..42, one at x -62..-58, z -42..-38) had no
// mesh and only blocked the player. Everything solid is a blocking volume.
const RANGE_COLLIDERS: readonly CollisionRect[] = [];

/** The floor: with any walkable surface present, ground must be a surface too. */
const RANGE_FLOOR: WalkableSurface = { kind: 'slab', ...RANGE_WORLD_BOUNDS, y: 0, thickness: 0 };

// ── Map definitions ────────────────────────────────────────

export const RANGE_PRACTICE_MAP: PracticeMapDefinition = {
  id: 'range',
  label: 'Range',
  description:
    'Practice range with the playground: bot arena and drone field.',
  supportsStressMode: true,
  worldBounds: RANGE_WORLD_BOUNDS,
  // The player can also wade out onto the shelf on the three sea sides.
  playerBounds: BEACH_PLAYER_BOUNDS,
  collisionRects: RANGE_COLLIDERS,
  occluderVolumes: [],
  playerSpawn: areaSpawn('range'),
  // Range dummies, then the playground's bots and drones (scene/playground).
  targets: [...createDefaultTargets(), ...createPlaygroundTargets()],
  walkableSurfaces: [
    RANGE_FLOOR,
    ...PLAYGROUND_WALKABLE_SURFACES,
    // The wadeable beach shelf outside the range edge (beach/beach-layout.ts).
    ...SHORE_SURFACES,
  ],
  blockingVolumes: PLAYGROUND_BLOCKING_VOLUMES,
  environment: { kind: 'range-procedural' },
};

// ── Playground areas ───────────────────────────────────────
// The bot arena, drone field and movement lab are parts of the range map
// (scene/playground/layout.ts); each also has its own map id that is the same
// map with the spawn in that area, so the menu can launch straight into it.

function playgroundAreaMap(id: Exclude<MapId, 'range'>): PracticeMapDefinition {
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
  // Without internal content there is no lab: a saved 'lab' pick starts at
  // the range spawn instead.
  lab: INTERNAL_CONTENT ? playgroundAreaMap('lab') : { ...RANGE_PRACTICE_MAP, id: 'lab' },
};

const LISTED_MAP_IDS: readonly MapId[] = INTERNAL_CONTENT
  ? ['range', 'bots', 'drones', 'lab']
  : ['range', 'bots', 'drones'];

export const PRACTICE_MAP_OPTIONS = LISTED_MAP_IDS.map((id) => ({
  id,
  label: PRACTICE_MAPS[id].label,
  description: PRACTICE_MAPS[id].description,
}));

export { PLAYGROUND_AREAS, type PlaygroundArea } from './playground/layout';

export function getPracticeMapById(mapId: MapId) {
  return PRACTICE_MAPS[mapId];
}
