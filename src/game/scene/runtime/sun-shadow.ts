import * as THREE from "three";
import type { ShadowQuality } from "../../types";

/**
 * Sun shadows that follow the player.
 *
 * The sun is a directional light with a fixed direction. Its orthographic
 * shadow camera covers a square box around a focus point just ahead of the
 * view camera, and the box is moved in whole shadow-map texels (in the light's
 * own right/up axes), so standing still or walking never makes the shadow
 * edges shimmer. Everything outside the box casts no real shadow and gets a
 * blob shadow instead (BlobShadows.tsx), faded in near the box edge.
 */

/**
 * Direction towards the sun: a high daylight sun (about 47 degrees up) behind
 * the left shoulder of a player looking down range (-Z), so the side of every
 * target the player sees is lit, on the range and in the bot arena (+X), and
 * shadows fall short and away. The sky (DaySky.tsx) draws its disc here and
 * the reflections (sky-environment.ts) brighten toward it.
 */
export const SUN_DIRECTION = new THREE.Vector3(-0.42, 0.8, 0.62).normalize();
/** Light distance from the focus point along SUN_DIRECTION. */
export const SUN_DISTANCE = 100;
/** Half the depth of the shadow box along the light, centred on the focus. */
const SHADOW_DEPTH_HALF = 60;
export const SHADOW_NEAR = SUN_DISTANCE - SHADOW_DEPTH_HALF;
export const SHADOW_FAR = SUN_DISTANCE + SHADOW_DEPTH_HALF;

export type SunShadowProfile = {
  mapSize: number;
  /** Side of the square shadow box, metres. */
  boxSize: number;
  /** Map pieces and characters receive too, and palms and props cast. */
  fullScene: boolean;
  bias: number;
  normalBias: number;
  /** PCF filter radius in texels. */
  radius: number;
};

/**
 * High: 2048 map over 80 m (3.9 cm texels), every object casts and receives.
 * Low (the Medium preset): 1024 map over 64 m (6.3 cm texels), characters and
 * map blocks cast and only the floor receives, which is cheap and avoids
 * blotchy self-shadowing at that resolution.
 */
export const SUN_SHADOW_PROFILES: Record<ShadowQuality, SunShadowProfile> = {
  high: {
    mapSize: 2048,
    boxSize: 80,
    fullScene: true,
    bias: -0.0004,
    normalBias: 0.03,
    radius: 2,
  },
  low: {
    mapSize: 1024,
    boxSize: 64,
    fullScene: false,
    bias: -0.0006,
    normalBias: 0.045,
    radius: 1.5,
  },
};

/** Light-space axes of the shadow camera (it looks down -SUN_DIRECTION, up = +Y). */
const SUN_RIGHT = new THREE.Vector3();
const SUN_UP = new THREE.Vector3();
{
  const basis = new THREE.Matrix4().lookAt(
    SUN_DIRECTION,
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 1, 0),
  );
  basis.extractBasis(SUN_RIGHT, SUN_UP, new THREE.Vector3());
}

/** The light that casts on the map being played: the sun, or the lamps of the range (hall/hall-environment.ts). */
export const keyLight = { direction: SUN_DIRECTION.clone(), right: SUN_RIGHT.clone(), up: SUN_UP.clone() };

export function setKeyDirection(direction: THREE.Vector3) {
  keyLight.direction.copy(direction);
  new THREE.Matrix4().lookAt(direction, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))
    .extractBasis(keyLight.right, keyLight.up, new THREE.Vector3());
}

/** Where the shadow box is this frame; read by the blob shadows. */
export const sunShadowState = {
  /** Real sun shadows are drawn this frame. */
  active: false,
  /** Snapped box centre, projected on the light's right/up axes. */
  centerRight: 0,
  centerUp: 0,
  halfSize: 40,
};

/**
 * Snaps `focus` (in place) so the shadow box moves in whole texels, and
 * records the box in sunShadowState.
 */
export function snapShadowFocus(
  focus: THREE.Vector3,
  profile: SunShadowProfile,
): THREE.Vector3 {
  const texel = profile.boxSize / profile.mapSize;
  const right = focus.dot(keyLight.right);
  const up = focus.dot(keyLight.up);
  const snappedRight = Math.round(right / texel) * texel;
  const snappedUp = Math.round(up / texel) * texel;
  focus
    .addScaledVector(keyLight.right, snappedRight - right)
    .addScaledVector(keyLight.up, snappedUp - up);
  sunShadowState.centerRight = snappedRight;
  sunShadowState.centerUp = snappedUp;
  sunShadowState.halfSize = profile.boxSize / 2;
  return focus;
}

/**
 * 0 well inside the shadow box, 1 at its edge and outside: how much a blob
 * shadow should stand in for the real one at this point.
 */
export function outsideShadowBox(x: number, y: number, z: number): number {
  if (!sunShadowState.active) return 1;
  const right = x * keyLight.right.x + y * keyLight.right.y + z * keyLight.right.z;
  const up = x * keyLight.up.x + y * keyLight.up.y + z * keyLight.up.z;
  const reach = Math.max(
    Math.abs(right - sunShadowState.centerRight),
    Math.abs(up - sunShadowState.centerUp),
  ) / sunShadowState.halfSize;
  return THREE.MathUtils.smoothstep(reach, 0.82, 0.97);
}
