import * as THREE from "three";
import { groundAround } from "../../../sim/maps/saltern";
import type { WorldBounds } from "../../types";

/** The flat floor of a land with basins sunk into it: the ground round them, their sides and bottoms. UVs are metres, as everywhere on the sand. */
export function buildPanFloor(area: WorldBounds, pans: readonly WorldBounds[], bottom: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  /** Corners counter-clockwise as seen from the side the normal looks to. */
  const quad = (corners: readonly (readonly [number, number, number])[], normal: readonly [number, number, number]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const [x, y, z] = corners[i];
      positions.push(x, y, z);
      normals.push(...normal);
      uvs.push(x, z);
    }
  };
  const flat = ({ minX, maxX, minZ, maxZ }: WorldBounds, y: number) =>
    quad([[minX, y, minZ], [minX, y, maxZ], [maxX, y, maxZ], [maxX, y, minZ]], [0, 1, 0]);
  for (const rect of groundAround(area, pans)) flat(rect, 0);
  for (const pan of pans) {
    const { minX, maxX, minZ, maxZ } = pan;
    flat(pan, bottom);
    quad([[minX, bottom, maxZ], [minX, bottom, minZ], [minX, 0, minZ], [minX, 0, maxZ]], [1, 0, 0]);
    quad([[maxX, bottom, minZ], [maxX, bottom, maxZ], [maxX, 0, maxZ], [maxX, 0, minZ]], [-1, 0, 0]);
    quad([[minX, bottom, minZ], [maxX, bottom, minZ], [maxX, 0, minZ], [minX, 0, minZ]], [0, 0, 1]);
    quad([[maxX, bottom, maxZ], [minX, bottom, maxZ], [minX, 0, maxZ], [maxX, 0, maxZ]], [0, 0, -1]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return geometry;
}
