import type { WalkableSurface } from "../../map-layout";
import type { WorldBounds } from "../../types";

/**
 * The beach around the range: plain data and height functions shared by the
 * terrain mesh, the sea shader (water depth), the shore collision and the
 * prop placement.
 *
 * The walkable range stays the 160 x 160 m square at y 0. Outside it:
 *   -Z, +X, -X  the sea. A 6 m shelf slopes from the range edge (y 0) into
 *               shallow water (y -0.45); the player can wade down it and is
 *               stopped at its outer edge (the player bounds). Past the shelf
 *               the sea floor drops away to deep water.
 *   +Z          dunes with the palm grove (z 80..130, not walkable: the player
 *               is still stopped at z 80, now marked by a rope fence), then
 *               a beach into the sea.
 * Small sand islets with palms sit off the +X and -X shores; the down-range
 * sea (-Z, the shooting direction) is left open.
 *
 * Distances outside the island are Chebyshev (max of the per-axis distances),
 * so the shelf corners match the collision exactly (see SHORE_SURFACES).
 */

/** Half size of the walkable range square (metres). */
export const RANGE_HALF = 80;
/** The dunes run from the range's +Z edge to this z, then the beach. */
export const LAND_MAX_Z = 130;
/** Still water height (the sea surface moves a few cm around it). */
export const WATER_LEVEL = -0.06;
/** Width of the wadeable shelf outside the range edge. */
export const SHELF_WIDTH = 6;
/** Sea floor height at the shelf's outer edge (about knee deep). */
export const SHELF_DEPTH_Y = -0.45;

/** Where the player may go: the range plus the wadeable shelf (not the dunes). */
export const BEACH_PLAYER_BOUNDS: WorldBounds = {
  minX: -RANGE_HALF - SHELF_WIDTH,
  maxX: RANGE_HALF + SHELF_WIDTH,
  minZ: -RANGE_HALF - SHELF_WIDTH,
  maxZ: RANGE_HALF,
};

/** An islet: a flat-topped sand mound (x, z, radius, top height). */
export type Islet = { x: number; z: number; radius: number; top: number };

export const ISLETS: readonly Islet[] = [
  { x: 106, z: -44, radius: 12, top: 0.9 },
  { x: 112, z: 34, radius: 10, top: 0.8 },
  { x: -110, z: -20, radius: 14, top: 1.0 },
  { x: -150, z: 70, radius: 20, top: 1.3 },
  { x: 190, z: -10, radius: 22, top: 1.4 },
];

/** Shelf and sea floor profile by distance outside the island (metres). */
export function shoreProfile(distance: number): number {
  if (distance <= SHELF_WIDTH) return (SHELF_DEPTH_Y * Math.max(distance, 0)) / SHELF_WIDTH;
  if (distance <= 30) return SHELF_DEPTH_Y - ((distance - SHELF_WIDTH) / 24) * 3;
  return Math.max(-8, SHELF_DEPTH_Y - 3 - (distance - 30) * 0.15);
}

/** Chebyshev distance outside the island (range + dunes); negative inside. */
export function islandDistance(x: number, z: number): number {
  return Math.max(Math.abs(x) - RANGE_HALF, -z - RANGE_HALF, z - LAND_MAX_Z);
}

/** Islet surface height at (x, z) (very low far from it). */
export function isletHeight(islet: Islet, x: number, z: number): number {
  const s = Math.hypot(x - islet.x, z - islet.z) / islet.radius;
  const s2 = s * s;
  return islet.top - (islet.top + 4) * s2 * s2;
}

function hash2(x: number, z: number): number {
  const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function smoothNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Ground height of the beach (dunes, shelf, sea floor, islets) at (x, z).
 * Inside the walkable square it is the range floor (0).
 */
export function beachHeight(x: number, z: number): number {
  const d = islandDistance(x, z);
  let h: number;
  if (d > 0) {
    h = shoreProfile(d);
  } else if (z > RANGE_HALF) {
    // Dunes: low rolling mounds, flat at the range edge and down to the beach.
    const n = smoothNoise(x * 0.045, z * 0.06) * 0.7 + smoothNoise(x * 0.11, z * 0.13) * 0.3;
    const rise = smoothstep(RANGE_HALF + 1, RANGE_HALF + 14, z) * smoothstep(0, 16, -d);
    h = (0.25 + n * 1.5) * rise;
  } else {
    h = 0;
  }
  for (const islet of ISLETS) {
    h = Math.max(h, isletHeight(islet, x, z));
  }
  return h;
}

// ── Shore collision ───────────────────────────────────────────

function shoreSlab(minX: number, maxX: number, minZ: number, maxZ: number, y: number): WalkableSurface {
  return { kind: "slab", minX, maxX, minZ, maxZ, y, thickness: 0 };
}

/** Corner pieces as 1 m L-shaped steps (7.5 cm each) that follow the Chebyshev shelf. */
function cornerSteps(signX: 1 | -1): WalkableSurface[] {
  const out: WalkableSurface[] = [];
  const steps = SHELF_WIDTH;
  const ex = signX * RANGE_HALF;
  const ez = -RANGE_HALF;
  const span = (a: number, b: number, sign: number, edge: number): [number, number] => {
    const p = edge + sign * a;
    const q = edge + sign * b;
    return [Math.min(p, q), Math.max(p, q)];
  };
  for (let k = 0; k < steps; k++) {
    const y = shoreProfile(k + 0.5);
    // Band k: max(dx, dz) in [k, k + 1].
    const [ax0, ax1] = span(k, k + 1, signX, ex);
    const [az0, az1] = span(0, k + 1, -1, ez);
    out.push(shoreSlab(ax0, ax1, az0, az1, y));
    if (k > 0) {
      const [bx0, bx1] = span(0, k, signX, ex);
      const [bz0, bz1] = span(k, k + 1, -1, ez);
      out.push(shoreSlab(bx0, bx1, bz0, bz1, y));
    }
  }
  return out;
}

/**
 * Walkable surfaces of the wadeable shelf: a ramp along each sea edge of the
 * range (+X, -X, -Z) from y 0 down to SHELF_DEPTH_Y, plus stepped corners.
 */
export const SHORE_SURFACES: readonly WalkableSurface[] = [
  {
    kind: "ramp",
    minX: RANGE_HALF, maxX: RANGE_HALF + SHELF_WIDTH,
    minZ: -RANGE_HALF, maxZ: RANGE_HALF,
    startY: 0, endY: SHELF_DEPTH_Y, axis: "x", thickness: 0,
  },
  {
    kind: "ramp",
    minX: -RANGE_HALF - SHELF_WIDTH, maxX: -RANGE_HALF,
    minZ: -RANGE_HALF, maxZ: RANGE_HALF,
    startY: SHELF_DEPTH_Y, endY: 0, axis: "x", thickness: 0,
  },
  {
    kind: "ramp",
    minX: -RANGE_HALF, maxX: RANGE_HALF,
    minZ: -RANGE_HALF - SHELF_WIDTH, maxZ: -RANGE_HALF,
    startY: SHELF_DEPTH_Y, endY: 0, axis: "z", thickness: 0,
  },
  ...cornerSteps(1),
  ...cornerSteps(-1),
];

// ── Footsteps ─────────────────────────────────────────────────

export type FootstepSurface = "default" | "sand" | "water";

/**
 * What the feet stand on: water below the sea surface, sand on the range
 * floor and the dry shelf, the default step on blocks and ramps.
 */
export function footstepSurfaceAt(feetY: number): FootstepSurface {
  if (feetY < WATER_LEVEL - 0.03) return "water";
  if (feetY < 0.02) return "sand";
  return "default";
}
