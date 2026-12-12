import { useEffect, useMemo } from "react";
import type * as THREE from "three";
import { buildBeachTerrain } from "./terrain-geometry";

/** Shelf, dunes, sea floor and islets in sand (one mesh, see terrain-geometry.ts). */
export function BeachTerrain({
  material,
  shadows,
}: {
  material: THREE.Material;
  shadows: boolean;
}) {
  const geometry = useMemo(() => buildBeachTerrain(), []);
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
