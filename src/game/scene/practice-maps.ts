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

// ── Movement test area ──────────────────────────────────────
// Behind the walkway (+Z, away from the target lanes): simple pieces to try the
// mantle, vault, wall jump and downhill slide on. Plain data: blocking volumes
// (boxes, drawn by MapEnvironment) and walkable surfaces (the floor and a
// ramp). A full movement course will replace this later.
// Internal testing content: only built in dev or with `?internal` (internal.ts).
//
// Every obstacle's near face is at z = MOVE_TEST_FACE_Z; walk toward -Z (the
// spawn's facing) from z ~ 34 to run into them.

export const MOVE_TEST_FACE_Z = 25;

function obstacle(
  x: number,
  height: number,
  depth: number,
  width = 2.4,
  material: BlockingVolume['material'] = 'cover',
): BlockingVolume {
  return {
    center: [x, height / 2, MOVE_TEST_FACE_Z - depth / 2],
    size: [width, height, depth],
    material,
  };
}

/** Ramp for downhill slides: rises toward +Z, 3.5 m over 14 m (14 degrees). */
const MOVE_TEST_RAMP = {
  minX: 14,
  maxX: 18,
  minZ: 16,
  maxZ: 30,
  height: 3.5,
} as const;

export const RANGE_MOVEMENT_TEST_VOLUMES: readonly BlockingVolume[] = [
  obstacle(-14, 1.0, 2.4),    // mantle: 1.0 m box
  obstacle(-10, 1.6, 2.4),    // mantle: 1.6 m box
  obstacle(-6, 2.0, 3.0),     // ledge: 2.0 m (jump, then climb from the air)
  obstacle(-2, 0.8, 0.45),    // vault: 0.8 m wall, thin
  obstacle(2, 0.5, 0.45),     // vault: 0.5 m kerb
  // Wall pair for wall jumps: 3.2 m apart, 4.5 m tall, 10 m long.
  { center: [6.8, 2.25, 20], size: [0.4, 4.5, 10], material: 'wall' },
  { center: [10.4, 2.25, 20], size: [0.4, 4.5, 10], material: 'wall' },
  // Ramp top platform and the chute walls along the ramp.
  {
    center: [(MOVE_TEST_RAMP.minX + MOVE_TEST_RAMP.maxX) / 2, MOVE_TEST_RAMP.height / 2, 32],
    size: [MOVE_TEST_RAMP.maxX - MOVE_TEST_RAMP.minX, MOVE_TEST_RAMP.height, 4],
    material: 'cover',
  },
  { center: [MOVE_TEST_RAMP.minX - 0.15, 2.25, 25], size: [0.3, 4.5, 18], material: 'wall' },
  { center: [MOVE_TEST_RAMP.maxX + 0.15, 2.25, 25], size: [0.3, 4.5, 18], material: 'wall' },
];

export const RANGE_MOVEMENT_TEST_SURFACES: readonly WalkableSurface[] = [
  // The floor: with any walkable surface present, ground must be a surface too.
  { kind: 'slab', minX: -80, maxX: 80, minZ: -80, maxZ: 80, y: 0, thickness: 0 },
  {
    kind: 'ramp',
    minX: MOVE_TEST_RAMP.minX,
    maxX: MOVE_TEST_RAMP.maxX,
    minZ: MOVE_TEST_RAMP.minZ,
    maxZ: MOVE_TEST_RAMP.maxZ,
    startY: 0,
    endY: MOVE_TEST_RAMP.height,
    axis: 'z',
  },
];

// ── Map definitions ────────────────────────────────────────

export const RANGE_PRACTICE_MAP: PracticeMapDefinition = {
  id: 'range',
  label: 'Range',
  description:
    'Practice range with the playground: bot arena, drone field and movement course.',
  supportsStressMode: true,
  worldBounds: RANGE_WORLD_BOUNDS,
  // The player can also wade out onto the shelf on the three sea sides.
  playerBounds: BEACH_PLAYER_BOUNDS,
  collisionRects: RANGE_COLLIDERS,
  occluderVolumes: [],
  playerSpawn: areaSpawn('range'),
  // Range dummies, then the playground's bots and drones (scene/playground).
  targets: [...createDefaultTargets(), ...createPlaygroundTargets()],
  // The floor slab always; the test ramp and boxes only with internal content.
  walkableSurfaces: [
    ...(INTERNAL_CONTENT ? RANGE_MOVEMENT_TEST_SURFACES : RANGE_MOVEMENT_TEST_SURFACES.slice(0, 1)),
    ...PLAYGROUND_WALKABLE_SURFACES,
    // The wadeable beach shelf outside the range edge (beach/beach-layout.ts).
    ...SHORE_SURFACES,
  ],
  blockingVolumes: [...(INTERNAL_CONTENT ? RANGE_MOVEMENT_TEST_VOLUMES : []), ...PLAYGROUND_BLOCKING_VOLUMES],
  environment: { kind: 'range-procedural' },
};

// ── Playground areas ───────────────────────────────────────
// The bot arena, drone field and movement course are parts of the range map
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
  // Without internal content there is no course: a saved 'course' pick
  // starts at the range spawn instead.
  course: INTERNAL_CONTENT ? playgroundAreaMap('course') : { ...RANGE_PRACTICE_MAP, id: 'course' },
};

const LISTED_MAP_IDS: readonly MapId[] = INTERNAL_CONTENT
  ? ['range', 'bots', 'drones', 'course']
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

export function clonePracticeMapTargets(
  targets: readonly TargetState[],
): TargetState[] {
  return targets.map((target) => ({
    ...target,
    position: [...target.position] as [number, number, number],
  }));
}
