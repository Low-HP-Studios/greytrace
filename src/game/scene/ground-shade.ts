import * as THREE from "three";
import type { BlockingVolume, WalkableRamp } from "../map-layout";
import type { Land } from "./beach/land";
import type { GreyboxPropBox } from "./greybox-geometry";
import { SUN_DIRECTION } from "./runtime/sun-shadow";

/**
 * Where the map's blocks meet the sand: one small texture over the land (land.ts),
 * worked out from the block boxes once per map. Red is how open the ground is
 * to the sky (darker in a soft rim round every block), green is the sun: 0 in
 * the shadow a block throws. The sand uses the green channel only where the
 * real shadow map does not reach, so blocks stand firmly on the ground on Low,
 * which has no shadow map, and far shadows do not end in mid-air on the others.
 */

const SIZE = 1024;
/** Half the width of a baked shadow's soft edge, metres. */
const SHADOW_SOFTNESS = 0.13;
const RIM_DARKNESS = 0.42;
/** Blocks with their base above this throw a shadow but have no rim. */
const RIM_MAX_BASE_Y = 0.2;

export type GroundShade = {
  texture: THREE.DataTexture;
  /** Texture coordinate = (world xz - middle) * scale + 0.5. */
  middle: readonly [x: number, z: number];
  scale: number;
};

type Point = readonly [number, number];

/** Convex hull, counter-clockwise (monotone chain). */
function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const chain = (list: Point[]) => {
    const hull: Point[] = [];
    for (const p of list) {
      while (hull.length > 1) {
        const [ax, ay] = hull[hull.length - 2];
        const [bx, by] = hull[hull.length - 1];
        if ((bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax) > 1e-9) break;
        hull.pop();
      }
      hull.push(p);
    }
    hull.pop();
    return hull;
  };
  return [...chain(sorted), ...chain(sorted.reverse())];
}

/** Calls `write` for every texel within `margin` of the hull with its distance to it (negative inside). */
function eachTexelNear(area: Land["shade"], hull: Point[], margin: number, write: (index: number, distance: number) => void) {
  const size = (area.half * 2) / SIZE;
  const minX = area.x - area.half;
  const minZ = area.z - area.half;
  const texel = (metres: number, from: number) => (metres - from) / size - 0.5;
  const clamp = (value: number) => Math.min(SIZE - 1, Math.max(0, value));
  const xs = hull.map((p) => p[0]);
  const zs = hull.map((p) => p[1]);
  const x0 = clamp(Math.floor(texel(Math.min(...xs) - margin, minX)));
  const x1 = clamp(Math.ceil(texel(Math.max(...xs) + margin, minX)));
  const z0 = clamp(Math.floor(texel(Math.min(...zs) - margin, minZ)));
  const z1 = clamp(Math.ceil(texel(Math.max(...zs) + margin, minZ)));
  for (let row = z0; row <= z1; row++) {
    const z = (row + 0.5) * size + minZ;
    for (let column = x0; column <= x1; column++) {
      const x = (column + 0.5) * size + minX;
      let inside = true;
      let nearest = Infinity;
      for (let i = 0; i < hull.length; i++) {
        const [ax, az] = hull[i];
        const [bx, bz] = hull[(i + 1) % hull.length];
        const ex = bx - ax;
        const ez = bz - az;
        const px = x - ax;
        const pz = z - az;
        if (ex * pz - ez * px < 0) inside = false;
        const t = Math.min(1, Math.max(0, (px * ex + pz * ez) / (ex * ex + ez * ez)));
        nearest = Math.min(nearest, Math.hypot(px - ex * t, pz - ez * t));
      }
      if (inside || nearest <= margin) write(row * SIZE + column, inside ? -nearest : nearest);
    }
  }
}

/** Corners of a block standing at (x, z), turned by `yaw`; heights are above the floor. */
function boxCorners([cx, cy, cz]: readonly number[], [sx, sy, sz]: readonly number[], yaw = 0): THREE.Vector3[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const corners: THREE.Vector3[] = [];
  for (const ix of [-0.5, 0.5]) {
    for (const iy of [-0.5, 0.5]) {
      for (const iz of [-0.5, 0.5]) {
        const x = ix * sx;
        const z = iz * sz;
        corners.push(new THREE.Vector3(cx + x * c + z * s, Math.max(0, cy + iy * sy), cz - x * s + z * c));
      }
    }
  }
  return corners;
}

function rampCorners({ minX, maxX, minZ, maxZ, startY, endY, axis }: WalkableRamp): THREE.Vector3[] {
  const corners: THREE.Vector3[] = [];
  for (const x of [minX, maxX]) {
    for (const z of [minZ, maxZ]) {
      const far = axis === "z" ? z === maxZ : x === maxX;
      corners.push(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, far ? endY : startY, z));
    }
  }
  return corners;
}

/** A ramp hides the more sky the higher it is there: its rim is worked out piece by piece. */
const RAMP_PIECES = 8;
function rampPieces(ramp: WalkableRamp): THREE.Vector3[][] {
  const { minX, maxX, minZ, maxZ, startY, endY, axis } = ramp;
  const at = (from: number, to: number, piece: number) => from + ((to - from) * piece) / RAMP_PIECES;
  return Array.from({ length: RAMP_PIECES }, (_, i) => rampCorners({
    ...ramp,
    ...(axis === "z" ? { minZ: at(minZ, maxZ, i), maxZ: at(minZ, maxZ, i + 1) } : { minX: at(minX, maxX, i), maxX: at(minX, maxX, i + 1) }),
    startY: at(startY, endY, i), endY: at(startY, endY, i + 1),
  }));
}

export function buildGroundShade(
  volumes: readonly BlockingVolume[],
  ramps: readonly WalkableRamp[],
  props: readonly GreyboxPropBox[],
  area: Land["shade"],
): GroundShade {
  const data = new Uint8Array(SIZE * SIZE * 2).fill(255);
  const boxes = [
    ...volumes.map((volume) => boxCorners(volume.center, volume.size)),
    ...props.map((prop) => boxCorners(prop.center, prop.size, prop.yaw)),
  ];
  const slopeX = SUN_DIRECTION.x / SUN_DIRECTION.y;
  const slopeZ = SUN_DIRECTION.z / SUN_DIRECTION.y;
  for (const corners of [...boxes, ...ramps.flatMap(rampPieces)]) {
    const heights = corners.map((p) => p.y);
    if (Math.min(...heights) > RIM_MAX_BASE_Y) continue;
    // The higher the block, the further out it hides the sky.
    const reach = THREE.MathUtils.clamp(Math.max(...heights) * 0.3, 0.1, 0.6);
    eachTexelNear(area, convexHull(corners.map((p): Point => [p.x, p.z])), reach * 3, (index, distance) => {
      const open = 1 - RIM_DARKNESS * Math.exp(-Math.max(distance, 0) / reach);
      data[index * 2] = Math.min(data[index * 2], Math.round(open * 255));
    });
  }
  for (const corners of [...boxes, ...ramps.map(rampCorners)]) {
    const shadow = convexHull(corners.map((p): Point => [p.x - p.y * slopeX, p.z - p.y * slopeZ]));
    eachTexelNear(area, shadow, SHADOW_SOFTNESS, (index, distance) => {
      const sun = THREE.MathUtils.smoothstep(distance, -SHADOW_SOFTNESS, SHADOW_SOFTNESS);
      data[index * 2 + 1] = Math.min(data[index * 2 + 1], Math.round(sun * 255));
    });
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return { texture, middle: [area.x, area.z], scale: 1 / (area.half * 2) };
}
