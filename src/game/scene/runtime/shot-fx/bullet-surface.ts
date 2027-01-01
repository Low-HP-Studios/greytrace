import type * as THREE from "three";
import { WATER_LEVEL } from "../../beach/beach-layout";
import { GREYBOX_SURFACE } from "../../greybox-geometry";
import type { WorldRaycastHit } from "../../scene-constants";

/** What a bullet stopped on: picks the dust, the bits and the mark. */
export type BulletSurface = "sand" | "concrete" | "metal" | "water";

/** What stopped it lies this far under the water at least: the swell moves by about as much. */
const UNDER_WATER = 0.02;
/** A splash starts this far over the still water, or the floor of the pan cuts its foot off. */
const SPLASH_LIFT = 0.03;

/**
 * A mesh can say what it is made of (`userData.bulletSurface`); the merged map
 * boxes carry it per corner, the same attribute that picks their look: cast
 * concrete, or painted panels, which are sheet metal under the paint. Whatever
 * lies under the water of a pan is water: the bullet met that first. A map with
 * its water somewhere else says so (`userData.waterY`).
 */
export function bulletSurfaceOf(hit: WorldRaycastHit): BulletSurface {
  const object = hit.object as THREE.Mesh | undefined;
  if (hit.point.y < ((object?.userData.waterY as number | undefined) ?? WATER_LEVEL) - UNDER_WATER) return "water";
  const named = object?.userData.bulletSurface as BulletSurface | undefined;
  if (named) return named;
  const surface = object?.geometry?.getAttribute("surface");
  if (surface && hit.face) {
    return surface.getX(hit.face.a) === GREYBOX_SURFACE.painted ? "metal" : "concrete";
  }
  return "concrete";
}

/** Where a bullet flying along `way` went through the water before it stopped at `end`. */
export function waterEntry(end: THREE.Vector3, way: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  // From above it always comes down; the limit only keeps a shot along the water near its end.
  return out.copy(end).addScaledVector(way, (WATER_LEVEL + SPLASH_LIFT - end.y) / Math.min(-0.02, way.y));
}
