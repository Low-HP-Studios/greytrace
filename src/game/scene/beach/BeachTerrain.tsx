import { useEffect, useMemo } from "react";
import type * as THREE from "three";
import type { Land } from "./land";
import { buildBeachTerrain } from "./terrain-geometry";

/** Shelf, dunes, sea floor and islets in sand (one mesh, see terrain-geometry.ts). */
export function BeachTerrain({
  land,
  material,
  shadows,
}: {
  land: Land;
  material: THREE.Material;
  shadows: boolean;
}) {
  const geometry = useMemo(() => buildBeachTerrain(land), [land]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh
      name="beach-terrain"
      geometry={geometry}
      material={material}
      receiveShadow={shadows}
      userData={{ skipCollision: true, bulletHittable: false }}
    />
  );
}
