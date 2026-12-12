import {
  beachHeight,
  islandDistance,
  ISLETS,
  LAND_MAX_Z,
  RANGE_HALF,
} from "./beach-layout";

/**
 * Where the palms, rocks, buoys and small props go. Everything is outside the
 * area the player can reach (the range, the wadeable shelf) and away from the
 * down-range sea (the -Z view the targets are in), so nothing sits in a
 * shooting lane or needs collision. Seeded, so the beach is the same every
 * load.
 */

export function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type PalmPlacement = {
  x: number;
  y: number;
  z: number;
  /** Turn about Y (radians): the trunk leans toward local +X. */
  yaw: number;
  scale: number;
};

export type RockPlacement = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: [number, number, number];
  shade: number;
};

/** Keep props this far outside the range edge (the shelf is 6 m wide). */
const REACH_MARGIN = 8;

function farFromAll(list: readonly { x: number; z: number }[], x: number, z: number, spacing: number) {
  return list.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 >= spacing * spacing);
}

/** Palm grove on the dunes behind the playground, plus a few on each islet. */
function placePalms(): PalmPlacement[] {
  const random = seededRandom(5113);
  const palms: PalmPlacement[] = [];
  // Clusters along the dunes (z 86..126).
  for (let cluster = 0; cluster < 9; cluster++) {
    const cx = -70 + cluster * 17.5 + (random() - 0.5) * 8;
    const cz = RANGE_HALF + 10 + random() * 30;
    const count = 2 + Math.floor(random() * 3);
    for (let i = 0, tries = 0; i < count && tries < 30; tries++) {
      const x = cx + (random() - 0.5) * 12;
      const z = cz + (random() - 0.5) * 12;
      if (z < RANGE_HALF + 6 || z > LAND_MAX_Z - 3 || Math.abs(x) > RANGE_HALF - 3) continue;
      if (!farFromAll(palms, x, z, 4)) continue;
      palms.push({ x, y: beachHeight(x, z) - 0.1, z, yaw: random() * Math.PI * 2, scale: 0.8 + random() * 0.45 });
      i++;
    }
  }
  // Islets: two to four palms on the dry top, leaning outward.
  for (const islet of ISLETS) {
    const count = Math.max(2, Math.min(4, Math.round(islet.radius / 5)));
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + random();
      const r = islet.radius * (0.12 + random() * 0.35);
      const x = islet.x + Math.cos(angle) * r;
      const z = islet.z + Math.sin(angle) * r;
      // Lean away from the islet centre (geometry leans toward local +X).
      const yaw = -angle + (random() - 0.5) * 0.6;
      palms.push({ x, y: beachHeight(x, z) - 0.1, z, yaw, scale: 0.75 + random() * 0.4 });
    }
  }
  return palms;
}

function rock(random: () => number, x: number, z: number, size: number): RockPlacement {
  return {
    x,
    y: beachHeight(x, z) - size * 0.25,
    z,
    yaw: random() * Math.PI * 2,
    scale: [size * (0.8 + random() * 0.6), size * (0.45 + random() * 0.4), size * (0.8 + random() * 0.6)],
    shade: random(),
  };
}

/** Rocks off the side shores, around the islets and on the beach past the dunes. */
function placeRocks(): RockPlacement[] {
  const random = seededRandom(7741);
  const rocks: RockPlacement[] = [];
  // Off the +X and -X shores, beyond the wading shelf.
  for (const side of [1, -1]) {
    for (let i = 0; i < 7; i++) {
      const z = -70 + i * 22 + (random() - 0.5) * 10;
      const x = side * (RANGE_HALF + REACH_MARGIN + 2 + random() * 12);
      rocks.push(rock(random, x, z, 0.9 + random() * 1.6));
    }
  }
  // Around each islet's waterline.
  for (const islet of ISLETS) {
    const count = 3 + Math.floor(islet.radius / 6);
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const r = islet.radius * (0.72 + random() * 0.2);
      rocks.push(rock(random, islet.x + Math.cos(angle) * r, islet.z + Math.sin(angle) * r, 0.6 + random() * 1.2));
    }
  }
  // Along the dune beach.
  for (let i = 0; i < 8; i++) {
    const x = -70 + i * 20 + (random() - 0.5) * 8;
    const z = LAND_MAX_Z - 2 + random() * 5;
    rocks.push(rock(random, x, z, 0.5 + random() * 1.1));
  }
  return rocks.filter((r) => islandDistance(r.x, r.z) > REACH_MARGIN || r.z > RANGE_HALF + 4);
}

/** A swim line of buoys off each side shore. */
function placeBuoys(): Array<[number, number]> {
  const buoys: Array<[number, number]> = [];
  for (const side of [1, -1]) {
    for (let z = -72; z <= 72; z += 16) {
      buoys.push([side * (RANGE_HALF + 34), z]);
    }
  }
  return buoys;
}

export const PALM_PLACEMENTS: readonly PalmPlacement[] = placePalms();
export const ROCK_PLACEMENTS: readonly RockPlacement[] = placeRocks();
export const BUOY_PLACEMENTS: readonly (readonly [number, number])[] = placeBuoys();
