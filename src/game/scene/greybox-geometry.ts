import * as THREE from "three";
import type { BlockingVolume, BlockingVolumeMaterial, WalkableRamp } from "../map-layout";
import { MAP_COLORS } from "./map-palette";

/**
 * Merged geometry for map collision pieces: every box and ramp wedge of a map
 * in one mesh (the colour of its kind of object per vertex, world-planar UVs in
 * metres, a `surface` attribute that picks concrete or painted panels, and a
 * `face` attribute with the place on the face, see scene/block-material.ts),
 * and every accent trim in a second one. Two draw calls however many pieces
 * the map has.
 */

export const BLOCK_COLORS: Record<BlockingVolumeMaterial, string> = {
  cover: MAP_COLORS.cover,
  wall: MAP_COLORS.wall,
  fixture: MAP_COLORS.frame,
  timber: MAP_COLORS.timberWest,
  salt: MAP_COLORS.salt,
};

/** Block surface per vertex (`surface` attribute). */
export const GREYBOX_SURFACE = { concrete: 0, painted: 1, timber: 2, salt: 3, /** Only in the halls, as what a bullet meets. */ rubber: 4 } as const;
const SURFACE_OF: Record<BlockingVolumeMaterial, number> = {
  wall: GREYBOX_SURFACE.concrete,
  cover: GREYBOX_SURFACE.painted,
  fixture: GREYBOX_SURFACE.painted,
  timber: GREYBOX_SURFACE.timber,
  salt: GREYBOX_SURFACE.salt,
};

const TRIM_SIZE = 0.09;
/** Walls at least this high get a painted cap along the top. */
const CAP_MIN_WALL_HEIGHT = 1.5;
const CAP_HEIGHT = 0.17;
const CAP_OVERHANG = 0.035;
/** `face` extent of pieces that have no straight edges to draw. */
const NO_EDGE = 1000;

type FaceData = readonly [number, number, number, number];

export class TriangleSink {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  colors: number[] = [];
  surfaces: number[] = [];
  /** Per vertex: metres from the middle of its face (x, y), half the face's size (z, w). */
  faces: number[] = [];
  /** Surface written with the next triangles (GREYBOX_SURFACE). */
  surface: number = GREYBOX_SURFACE.concrete;

  private readonly ab = new THREE.Vector3();
  private readonly ac = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  triangle(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    color: THREE.Color,
    faces?: readonly [FaceData, FaceData, FaceData],
  ) {
    this.ab.subVectors(b, a);
    this.ac.subVectors(c, a);
    this.n.crossVectors(this.ab, this.ac).normalize();
    const ax = Math.abs(this.n.x);
    const ay = Math.abs(this.n.y);
    const az = Math.abs(this.n.z);
    [a, b, c].forEach((p, corner) => {
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(this.n.x, this.n.y, this.n.z);
      // World-space planar UVs (metres) on the face's dominant axis.
      if (ay >= ax && ay >= az) this.uvs.push(p.x, p.z);
      else if (ax >= az) this.uvs.push(p.z, p.y);
      else this.uvs.push(p.x, p.y);
      this.colors.push(color.r, color.g, color.b);
      this.surfaces.push(this.surface);
      if (faces) this.faces.push(...faces[corner]);
      else this.faces.push(...this.uvs.slice(-2), NO_EDGE, NO_EDGE);
    });
  }

  /** The first edge (a to b) is the face's x. */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color) {
    const w = a.distanceTo(b) / 2;
    const h = a.distanceTo(d) / 2;
    if (Math.abs(b.distanceTo(c) / 2 - h) > 1e-3) {
      // No rectangle to place edges and joints on.
      this.triangle(a, b, c, color);
      this.triangle(a, c, d, color);
      return;
    }
    const fa: FaceData = [-w, -h, w, h];
    const fb: FaceData = [w, -h, w, h];
    const fc: FaceData = [w, h, w, h];
    const fd: FaceData = [-w, h, w, h];
    this.triangle(a, b, c, color, [fa, fb, fc]);
    this.triangle(a, c, d, color, [fa, fc, fd]);
  }

  /** A box; `yaw` turns it about its vertical axis (sign boards and their posts). */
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
    // Counter-clockwise seen from outside; the sides start along their bottom edge.
    this.quad(v(-1, 1, -1), v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1), color); // top
    this.quad(v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1), color); // bottom
    this.quad(v(1, -1, 1), v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), color); // +x
    this.quad(v(-1, -1, -1), v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1), color); // -x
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
    // Seen from outside, the corners go round from right to left.
    for (let right = 0; right < 4; right++) this.rampSide(bottom, top, (right + 1) % 4, right, color);
  }

  /** One upright side; a painted one has its edge and groove along the slope, as a block has along its top. */
  private rampSide(bottom: readonly THREE.Vector3[], top: readonly THREE.Vector3[], left: number, right: number, color: THREE.Color) {
    const highLeft = top[left].y;
    const highRight = top[right].y;
    if (highLeft < 1e-3 && highRight < 1e-3) return;
    const half = bottom[left].distanceTo(bottom[right]) / 2;
    // Half the height at each end: in between, the way to the nearest edge comes out right.
    const facesOf = (side: number, high: number): readonly [FaceData, FaceData] =>
      [[side * half, -high / 2, half, high / 2], [side * half, high / 2, half, high / 2]];
    const [lowL, topL] = facesOf(-1, highLeft);
    const [lowR, topR] = facesOf(1, highRight);
    const painted = this.surface === GREYBOX_SURFACE.painted;
    // Joints of concrete divide a rectangle: on a slope they stand where they fall.
    if (highRight >= 1e-3) this.triangle(bottom[left], bottom[right], top[right], color, painted ? [lowL, lowR, topR] : undefined);
    if (highLeft >= 1e-3) this.triangle(bottom[left], top[right], top[left], color, painted ? [lowL, topR, topL] : undefined);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute("surface", new THREE.Float32BufferAttribute(this.surfaces, 1));
    geometry.setAttribute("face", new THREE.Float32BufferAttribute(this.faces, 4));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

/** Extra boxes the player walks through (sign boards, posts; bullets stop on them), merged with the collision boxes. */
export type GreyboxPropBox = {
  center: [number, number, number];
  size: [number, number, number];
  color: string;
  /** Turn about the vertical axis (radians, three.js Y rotation). */
  yaw?: number;
};

const capColor = new THREE.Color(MAP_COLORS.frame);

/** A painted metal cap: a clean dark edge between a pale wall and the sky. */
function addCap(sink: TriangleSink, { center, size }: BlockingVolume) {
  const top = center[1] + size[1] / 2 + 0.01;
  sink.surface = GREYBOX_SURFACE.painted;
  sink.box(
    [center[0], top - CAP_HEIGHT / 2, center[2]],
    [size[0] + CAP_OVERHANG * 2, CAP_HEIGHT, size[2] + CAP_OVERHANG * 2],
    capColor,
  );
}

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
    const wall = volume.material === "wall";
    color.set(volume.color ?? BLOCK_COLORS[volume.material ?? "cover"]);
    sink.surface = SURFACE_OF[volume.material ?? "cover"];
    const { center, size } = volume.shown ?? volume;
    sink.box(center, size, color);
    if (wall && !volume.trim && volume.size[1] >= CAP_MIN_WALL_HEIGHT) addCap(sink, volume);
  }
  for (const ramp of ramps) {
    const material = ramp.look ?? "wall";
    color.set(ramp.color ?? BLOCK_COLORS[material]);
    sink.surface = material === "wall" ? GREYBOX_SURFACE.concrete : GREYBOX_SURFACE.painted;
    sink.ramp(ramp, color);
  }
  for (const prop of props) {
    color.set(prop.color);
    sink.surface = GREYBOX_SURFACE.painted;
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
