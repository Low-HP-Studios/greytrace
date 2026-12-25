/** Geometry of the beach terrain and the floor of the land (UVs in metres). */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { beachHeight, ISLETS } from "./beach-layout";
import { type Land, PAN_Y } from "./land";
import { buildPanFloor } from "./pan-floor";

/** Grid spacing of the beach terrain (metres; the shelf edges fall on it). */
const CELL = 2;
/** Cells whose corners are all deeper than this are skipped (the sea is opaque there). */
const SKIP_BELOW_Y = -2.4;

type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

/** The area around the land the terrain covers: shelf, dunes, near islets. */
const mainArea = ({ minX, maxX, minZ, duneZ }: Land): Rect =>
  ({ minX: minX - 48, maxX: maxX + 48, minZ: minZ - 32, maxZ: duneZ + 38 });

/** `hole`: what is drawn already, the floor of the land or the main area. */
function buildGrid(land: Land, area: Rect, hole: Rect): THREE.BufferGeometry | null {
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
      positions[i * 3 + 1] = beachHeight(land, x, z);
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
      if (x0 >= hole.minX && x0 + CELL <= hole.maxX && z0 >= hole.minZ && z0 + CELL <= hole.maxZ) continue;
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
export function buildBeachTerrain(land: Land): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const mainRect = mainArea(land);
  const main = buildGrid(land, mainRect, land);
  if (main) parts.push(main);
  for (const islet of ISLETS) {
    const inMain = islet.x - islet.radius >= mainRect.minX && islet.x + islet.radius <= mainRect.maxX &&
      islet.z - islet.radius >= mainRect.minZ && islet.z + islet.radius <= mainRect.maxZ;
    if (inMain) continue;
    const r = Math.ceil(islet.radius / CELL) * CELL;
    const cx = Math.round(islet.x / CELL) * CELL;
    const cz = Math.round(islet.z / CELL) * CELL;
    const grid = buildGrid(land, { minX: cx - r, maxX: cx + r, minZ: cz - r, maxZ: cz + r }, mainRect);
    if (grid) parts.push(grid);
  }
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (merged !== parts[0]) for (const part of parts) part.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** The floor of the land (flat at y 0) with UVs in metres for the sand material. */
export function buildFloorGeometry(land: Land): THREE.BufferGeometry {
  if (land.pans) return buildPanFloor(land, land.pans, PAN_Y);
  const { minX, maxX, minZ, maxZ } = land;
  const geometry = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i), position.getZ(i));
  }
  uv.needsUpdate = true;
  return geometry;
}
