import * as THREE from 'three';
import { DAY_ENVIRONMENT } from './day-environment';

export const TRACER_DISTANCE = 260;
export const TRACER_CAMERA_START_OFFSET = 0.32;
export const TRACER_MUZZLE_FORWARD_OFFSET = 0.09;
export const TARGET_FLASH_MS = 130;

export const BULLET_HIT_EPSILON = 0.0001;
/** The first metres from the muzzle take no time: a touching shot answers in its own frame. */
export const BULLET_INSTANT_METRES = 5;
export const MISS_RING_MS = 250;

export const CANVAS_CAMERA = {
  fov: 45,
  near: 0.1,
  far: 650,
  position: [0, 3.5, 12] as [number, number, number],
};
export const CANVAS_GL = {
  antialias: true,
  powerPreference: 'high-performance' as const,
  // The glass of a raised sight (runtime/sight-glass.ts).
  stencil: true,
  // Neutral keeps target and gun colours true; it only rolls off highlights.
  toneMapping: THREE.NeutralToneMapping,
  toneMappingExposure: DAY_ENVIRONMENT.lighting.exposure,
};
export const CHARACTER_MODEL_URL =
  '/assets/models/character/base/gt_m_body_noedge.glb';
export const CHARACTER_TARGET_HEIGHT = 1.65;
export const PRACTICE_TARGET_HEIGHT = CHARACTER_TARGET_HEIGHT;
export const CHARACTER_YAW_OFFSET = Math.PI;

export type WorldRaycastHit = {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  /** The mesh hit (its `userData.onBulletHit`, if any, is told about the hit). */
  object?: THREE.Object3D;
  /** The triangle hit (bullet marks are cut off at its face, and it knows its surface). */
  face?: THREE.Face | null;
};
