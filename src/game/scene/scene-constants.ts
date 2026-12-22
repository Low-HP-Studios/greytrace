import * as THREE from 'three';
import type { WorldBounds } from '../types';
import { DAY_ENVIRONMENT } from './day-environment';

export const WORLD_BOUNDS: WorldBounds = {
  minX: -80,
  maxX: 80,
  minZ: -80,
  maxZ: 80,
};
export const WALKABLE_CENTER_X = (WORLD_BOUNDS.minX + WORLD_BOUNDS.maxX) / 2;
export const WALKABLE_CENTER_Z = (WORLD_BOUNDS.minZ + WORLD_BOUNDS.maxZ) / 2;
export const WALKABLE_SIZE_X = WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX;
export const WALKABLE_SIZE_Z = WORLD_BOUNDS.maxZ - WORLD_BOUNDS.minZ;
export const SHORE_SHELF_PADDING = 0;
export const SHORE_SHELF_Y = -0.42;
export const SHORE_FOAM_RING_PADDING = 0;
export const OCEAN_LEVEL_Y = -4;
export const OCEAN_SIZE = 1600;
export const CLIFF_HEIGHT = 18;
export const CLIFF_THICKNESS = 6;

export const BUILDING_CENTER = new THREE.Vector3(8, 0, -4);
export const BUILDING_WIDTH = 10;
export const BUILDING_DEPTH = 8;
export const BUILDING_HEIGHT = 3.2;
export const WALL_THICKNESS = 0.35;
export const DOOR_GAP_WIDTH = 2.2;
export const DOOR_HEIGHT = 2.2;

export const TRACER_DISTANCE = 260;
export const TRACER_CAMERA_START_OFFSET = 0.32;
export const TRACER_MUZZLE_FORWARD_OFFSET = 0.09;
export const MIN_TRACER_DISTANCE = 10;
export const TARGET_FLASH_MS = 130;

export const MAX_BULLET_IMPACT_MARKS = 160;
export const BULLET_IMPACT_LIFETIME_MS = 5000;
export const BULLET_IMPACT_CLEANUP_INTERVAL_MS = 250;
export const BULLET_IMPACT_MARK_RADIUS = 0.05;
export const BULLET_IMPACT_MARK_SURFACE_OFFSET = 0.01;

export const MAX_BLOOD_SPLAT_MARKS = 400;
export const BLOOD_SPLAT_LIFETIME_MS = 650;
export const BLOOD_SPLAT_SURFACE_OFFSET = 0.014;
export const BULLET_HIT_EPSILON = 0.0001;

export const CANVAS_CAMERA = {
  fov: 45,
  near: 0.1,
  far: 650,
  position: [0, 3.5, 12] as [number, number, number],
};
export const CANVAS_GL = {
  antialias: true,
  powerPreference: 'high-performance' as const,
  // Neutral keeps target and gun colours true; it only rolls off highlights.
  toneMapping: THREE.NeutralToneMapping,
  toneMappingExposure: DAY_ENVIRONMENT.lighting.exposure,
};
export const PLAYER_SPAWN_POSITION = new THREE.Vector3(0, 0, 6);
export const PLAYER_SPAWN_YAW = 0;
export const PLAYER_SPAWN_PITCH = -0.05;

export const Z_AXIS = new THREE.Vector3(0, 0, 1);

export const PATH_POINTS: [number, number][] = [
  [20, 60],
  [15, 45],
  [8, 30],
  [0, 15],
  [-5, 0],
  [-8, -15],
  [-3, -30],
  [5, -45],
  [12, -55],
  [18, -65],
];

export const CHARACTER_MODEL_URL =
  '/assets/models/character/base/gt_m_body_noedge.glb';
export const CHARACTER_TARGET_HEIGHT = 1.65;
export const PRACTICE_TARGET_HEIGHT = CHARACTER_TARGET_HEIGHT;
export const CHARACTER_YAW_OFFSET = Math.PI;
export const BASE_FOOTSTEP_INTERVAL_SECONDS = 0.566;
export const RIFLE_HOLD_WALK_SPEED_SCALE = 0.56;
export const RIFLE_HOLD_JOG_SPEED_SCALE = 0.82;
export const RIFLE_HOLD_FIRE_PREP_SPEED_SCALE = 0.38;

export const RIFLE_RUN_START_MS = 367;
export const RIFLE_RUN_STOP_MS = 367;

export type CharacterAnimState =
  | 'idle'
  | 'walk'
  | 'walkStart'
  | 'walkStop'
  | 'walkBack'
  | 'walkLeft'
  | 'walkRight'
  | 'walkForwardLeft'
  | 'walkForwardRight'
  | 'walkBackwardLeft'
  | 'walkBackwardRight'
  | 'crouchEnter'
  | 'crouchExit'
  | 'crouchIdle'
  | 'crouchForward'
  | 'crouchBack'
  | 'crouchLeft'
  | 'crouchRight'
  | 'rifleIdle'
  | 'rifleCrouchEnter'
  | 'rifleCrouchExit'
  | 'rifleCrouchIdle'
  | 'rifleCrouchWalk'
  | 'rifleWalk'
  | 'rifleWalkBack'
  | 'rifleWalkLeft'
  | 'rifleWalkRight'
  | 'rifleWalkForwardLeft'
  | 'rifleWalkForwardRight'
  | 'rifleWalkBackwardLeft'
  | 'rifleWalkBackwardRight'
  | 'rifleAimHold'
  | 'rifleAimWalk'
  | 'rifleAimWalkBack'
  | 'rifleAimWalkLeft'
  | 'rifleAimWalkRight'
  | 'rifleJog'
  | 'rifleJogBack'
  | 'rifleJogLeft'
  | 'rifleJogRight'
  | 'rifleJogForwardLeft'
  | 'rifleJogForwardRight'
  | 'rifleJogBackwardLeft'
  | 'rifleJogBackwardRight'
  | 'rifleRun'
  | 'rifleRunStart'
  | 'rifleRunStop'
  | 'rifleReload'
  | 'sprint';

export type BulletImpactMark = {
  id: number;
  expiresAt: number;
  position: [number, number, number];
  quaternion: [number, number, number, number];
};

export type BloodSplatMark = {
  id: number;
  expiresAt: number;
  createdAt: number;
  position: [number, number, number];
  velocity: [number, number, number];
  radius: number;
  opacity: number;
};

export type WorldRaycastHit = {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  /** The mesh hit (its `userData.onBulletHit`, if any, is told about the hit). */
  object?: THREE.Object3D;
  /** The triangle hit (bullet marks are cut off at its face, and it knows its surface). */
  face?: THREE.Face | null;
};
