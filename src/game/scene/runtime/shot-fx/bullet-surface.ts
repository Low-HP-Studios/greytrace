import type * as THREE from "three";
import { GREYBOX_SURFACE } from "../../greybox-geometry";
import type { WorldRaycastHit } from "../../scene-constants";

/** What a bullet stopped on: picks the dust, the splinters and the mark. */
export type BulletSurface = "sand" | "concrete" | "wood" | "metal";

/**
 * A mesh can say what it is made of (`userData.bulletSurface`); the merged map
 * boxes carry it per corner, the same attribute that picks their look: cast
 * concrete, or painted panels, which are sheet metal under the paint.
 */
export function bulletSurfaceOf(hit: WorldRaycastHit): BulletSurface {
  const object = hit.object as THREE.Mesh | undefined;
  const named = object?.userData.bulletSurface as BulletSurface | undefined;
  if (named) return named;
  const surface = object?.geometry?.getAttribute("surface");
  if (surface && hit.face) {
    return surface.getX(hit.face.a) === GREYBOX_SURFACE.painted ? "metal" : "concrete";
  }
  return "concrete";
}
