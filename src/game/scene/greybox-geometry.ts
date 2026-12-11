import * as THREE from "three";
import type { BlockingVolume, BlockingVolumeMaterial, WalkableRamp } from "../map-layout";

/**
 * Merged greybox geometry for map collision pieces: every box and ramp wedge
 * of a map in one mesh (vertex colours, world-space UVs for a grid texture),
 * and every accent trim in a second one. Two draw calls however many pieces
 * the map has.
 */

export const BLOCK_COLORS: Record<BlockingVolumeMaterial, string> = {
  cover: "#9aa3ad",
  wall: "#7d8792",
  railing: "#5f6873",
};
export const RAMP_COLOR = "#a7a08f";

/** Grid texture tile size in metres. */
const GRID_TILE_M = 2;
const TRIM_SIZE = 0.09;

class TriangleSink {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  colors: number[] = [];

  private readonly ab = new THREE.Vector3();
  private readonly ac = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color) {
    this.ab.subVectors(b, a);
    this.ac.subVectors(c, a);
    this.n.crossVectors(this.ab, this.ac).normalize();
    const ax = Math.abs(this.n.x);
    const ay = Math.abs(this.n.y);
    const az = Math.abs(this.n.z);
    for (const p of [a, b, c]) {
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(this.n.x, this.n.y, this.n.z);
      // World-space planar UVs on the face's dominant axis.
      if (ay >= ax && ay >= az) this.uvs.push(p.x / GRID_TILE_M, p.z / GRID_TILE_M);
      else if (ax >= az) this.uvs.push(p.z / GRID_TILE_M, p.y / GRID_TILE_M);
      else this.uvs.push(p.x / GRID_TILE_M, p.y / GRID_TILE_M);
      this.colors.push(color.r, color.g, color.b);
    }
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color) {
    this.triangle(a, b, c, color);
    this.triangle(a, c, d, color);
  }

  /** A box; `yaw` turns it about its vertical axis (drawn-only props). */
  box(center: readonly number[], size: readonly number[], color: THREE.Color, yaw = 0) {
    const [cx, cy, cz] = center;
    const hx = size[0] / 2;
    const hy = size[1] / 2;
    const hz = size[2] / 2;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const v = (sx: number, sy: number, sz: number) => {
      const lx = sx * hx;
      const lz = sz * hz;
      return new THREE.Vector3(cx + lx * c + lz * s, cy + sy * hy, cz - lx * s + lz * c);
    };
    // Counter-clockwise seen from outside.
    this.quad(v(-1, 1, -1), v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1), color); // top
    this.quad(v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1), color); // bottom
    this.quad(v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), v(1, -1, 1), color); // +x
    this.quad(v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1), v(-1, -1, -1), color); // -x
    this.quad(v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1), color); // +z
    this.quad(v(1, -1, -1), v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1), color); // -z
  }

  ramp(ramp: WalkableRamp, color: THREE.Color) {
    const { minX, maxX, minZ, maxZ, startY, endY } = ramp;
    const alongZ = ramp.axis === "z";
    // Corner heights: (minX,minZ) (maxX,minZ) (maxX,maxZ) (minX,maxZ)
    const h = alongZ ? [startY, startY, endY, endY] : [startY, endY, endY, startY];
    const corners: Array<[number, number]> = [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]];
    const top = corners.map(([x, z], i) => new THREE.Vector3(x, h[i], z));
    const bottom = corners.map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.quad(top[0], top[3], top[2], top[1], color);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      if (top[i].y < 1e-3 && top[j].y < 1e-3) continue;
      if (top[i].y < 1e-3) this.triangle(bottom[i], bottom[j], top[j], color);
      else if (top[j].y < 1e-3) this.triangle(bottom[i], bottom[j], top[i], color);
      else this.quad(bottom[i], bottom[j], top[j], top[i], color);
    }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

/** Extra drawn-only boxes (sign boards, posts) merged with the collision boxes. */
export type GreyboxPropBox = {
  center: [number, number, number];
  size: [number, number, number];
  color: string;
  /** Turn about the vertical axis (radians, three.js Y rotation). */
  yaw?: number;
};

/** One geometry for all boxes and ramp wedges (null when there are none). */
export function buildGreyboxGeometry(
  volumes: readonly BlockingVolume[],
  ramps: readonly WalkableRamp[],
  props: readonly GreyboxPropBox[] = [],
): THREE.BufferGeometry | null {
  if (volumes.length === 0 && ramps.length === 0 && props.length === 0) return null;
  const sink = new TriangleSink();
  const color = new THREE.Color();
  for (const volume of volumes) {
    color.set(volume.color ?? BLOCK_COLORS[volume.material ?? "cover"]);
    sink.box(volume.center, volume.size, color);
  }
  for (const ramp of ramps) {
    color.set(ramp.color ?? RAMP_COLOR);
    sink.ramp(ramp, color);
  }
  for (const prop of props) {
    color.set(prop.color);
    sink.box(prop.center, prop.size, color, prop.yaw ?? 0);
  }
  return sink.build();
}

/** Thin accent strips along the top edges of every volume with a `trim`. */
export function buildTrimGeometry(volumes: readonly BlockingVolume[]): THREE.BufferGeometry | null {
  const sink = new TriangleSink();
  const color = new THREE.Color();
  let any = false;
  for (const volume of volumes) {
    if (!volume.trim) continue;
    any = true;
    color.set(volume.trim);
    const [cx, cy, cz] = volume.center;
    const [sx, sy, sz] = volume.size;
    const top = cy + sy / 2 - TRIM_SIZE / 2 + 0.004;
    const t = TRIM_SIZE + 0.012;
    // Strips along X (front/back edges) and along Z (side edges), slightly proud of the faces.
    sink.box([cx, top, cz - sz / 2], [sx + 0.012, t, t], color);
    sink.box([cx, top, cz + sz / 2], [sx + 0.012, t, t], color);
    sink.box([cx - sx / 2, top, cz], [t, t, sz + 0.012], color);
    sink.box([cx + sx / 2, top, cz], [t, t, sz + 0.012], color);
  }
  return any ? sink.build() : null;
}

/** A light 2 m greybox grid (lines at the tile edge, a fainter one at 1 m). */
export function createGreyboxGridTexture(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#e9ecef";
  ctx.fillRect(size / 2 - 1, 0, 2, size);
  ctx.fillRect(0, size / 2 - 1, size, 2);
  ctx.fillStyle = "#cfd4da";
  ctx.fillRect(0, 0, 3, size);
  ctx.fillRect(0, 0, size, 3);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
