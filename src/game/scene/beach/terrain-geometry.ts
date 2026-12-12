/** Geometry of the beach terrain and the range floor (UVs in metres). */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { beachHeight, ISLETS, RANGE_HALF } from "./beach-layout";

/** Grid spacing of the beach terrain (metres; the shelf edges fall on it). */
const CELL = 2;
/** Cells whose corners are all deeper than this are skipped (the sea is opaque there). */
const SKIP_BELOW_Y = -2.4;

type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

/** The area around the range the terrain covers: shelf, dunes, near islets. */
const MAIN_AREA: Rect = { minX: -128, maxX: 128, minZ: -112, maxZ: 168 };

function insideRange(x0: number, z0: number, x1: number, z1: number) {
  return x0 >= -RANGE_HALF && x1 <= RANGE_HALF && z0 >= -RANGE_HALF && z1 <= RANGE_HALF;
}

function buildGrid(area: Rect): THREE.BufferGeometry | null {
  const cols = Math.round((area.maxX - area.minX) / CELL);
  const rows = Math.round((area.maxZ - area.minZ) / CELL);
  const positions = new Float32Array((cols + 1) * (rows + 1) * 3);
  const uvs = new Float32Array((cols + 1) * (rows + 1) * 2);
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const i = r * (cols + 1) + c;
      const x = area.minX + c * CELL;
      const z = area.minZ + r * CELL;
      positions[i * 3] = x;
      positions[i * 3 + 1] = beachHeight(x, z);
      positions[i * 3 + 2] = z;
      uvs[i * 2] = x;
      uvs[i * 2 + 1] = z;
    }
  }
  const indices: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + 1;
      const d = a + cols + 1;
      const e = d + 1;
      const x0 = area.minX + c * CELL;
      const z0 = area.minZ + r * CELL;
      if (insideRange(x0, z0, x0 + CELL, z0 + CELL)) continue;
      const deepest = Math.max(
        positions[a * 3 + 1],
        positions[b * 3 + 1],
        positions[d * 3 + 1],
        positions[e * 3 + 1],
      );
      if (deepest < SKIP_BELOW_Y) continue;
      // Counter-clockwise seen from above.
      indices.push(a, d, b, b, d, e);
    }
  }
  if (indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Shelf, dunes and islets as one mesh (one draw call). */
export function buildBeachTerrain(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = buildGrid(MAIN_AREA);
  if (main) parts.push(main);
  for (const islet of ISLETS) {
    const inMain = islet.x - islet.radius >= MAIN_AREA.minX && islet.x + islet.radius <= MAIN_AREA.maxX &&
      islet.z - islet.radius >= MAIN_AREA.minZ && islet.z + islet.radius <= MAIN_AREA.maxZ;
    if (inMain) continue;
    const r = Math.ceil(islet.radius / CELL) * CELL;
    const cx = Math.round(islet.x / CELL) * CELL;
    const cz = Math.round(islet.z / CELL) * CELL;
    const grid = buildGrid({ minX: cx - r, maxX: cx + r, minZ: cz - r, maxZ: cz + r });
    if (grid) parts.push(grid);
  }
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (merged !== parts[0]) for (const part of parts) part.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** The range floor (160 x 160 m at y 0) with UVs in metres for the sand material. */
export function buildRangeFloorGeometry(
  centerX: number,
  centerZ: number,
  sizeX: number,
  sizeZ: number,
): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(sizeX, sizeZ, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(centerX, 0, centerZ);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i), position.getZ(i));
  }
  uv.needsUpdate = true;
  return geometry;
}
