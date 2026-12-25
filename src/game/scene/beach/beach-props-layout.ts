import {
  beachHeight,
  islandDistance,
  ISLETS,
} from "./beach-layout";
import type { Land } from "./land";

/**
 * Where the palms, rocks, buoys and small props go. Everything is outside the
 * area the player can reach (the land, the wadeable shelf) and away from the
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

/** Keep props this far outside the land (the shelf is 6 m wide). */
const REACH_MARGIN = 8;

function farFromAll(list: readonly { x: number; z: number }[], x: number, z: number, spacing: number) {
  return list.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 >= spacing * spacing);
}

/** Palm grove on the dunes behind the land, plus a few on each islet. */
export function placePalms(land: Land): PalmPlacement[] {
  const random = seededRandom(5113);
  const palms: PalmPlacement[] = [];
  // Clusters along the dunes.
  for (let cluster = 0; cluster < 9; cluster++) {
    const cx = land.minX + 10 + cluster * 17.5 + (random() - 0.5) * 8;
    const cz = land.maxZ + 10 + random() * 30;
    const count = 2 + Math.floor(random() * 3);
    for (let i = 0, tries = 0; i < count && tries < 30; tries++) {
      const x = cx + (random() - 0.5) * 12;
      const z = cz + (random() - 0.5) * 12;
      if (z < land.maxZ + 6 || z > land.duneZ - 3 || x < land.minX + 3 || x > land.maxX - 3) continue;
      if (!farFromAll(palms, x, z, 4)) continue;
      palms.push({ x, y: beachHeight(land, x, z) - 0.1, z, yaw: random() * Math.PI * 2, scale: 0.8 + random() * 0.45 });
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
      palms.push({ x, y: beachHeight(land, x, z) - 0.1, z, yaw, scale: 0.75 + random() * 0.4 });
    }
  }
  return palms;
}

function rock(land: Land, random: () => number, x: number, z: number, size: number): RockPlacement {
  return {
    x,
    y: beachHeight(land, x, z) - size * 0.25,
    z,
    yaw: random() * Math.PI * 2,
    scale: [size * (0.8 + random() * 0.6), size * (0.45 + random() * 0.4), size * (0.8 + random() * 0.6)],
    shade: random(),
  };
}

/** Rocks off the side shores, around the islets and on the beach past the dunes. */
export function placeRocks(land: Land): RockPlacement[] {
  const random = seededRandom(7741);
  const rocks: RockPlacement[] = [];
  // Off the +X and -X shores, beyond the wading shelf.
  for (const side of [1, -1]) {
    for (let i = 0; i < 7; i++) {
      const z = land.minZ + 10 + i * 22 + (random() - 0.5) * 10;
      const x = (side > 0 ? land.maxX : land.minX) + side * (REACH_MARGIN + 2 + random() * 12);
      rocks.push(rock(land, random, x, z, 0.9 + random() * 1.6));
    }
  }
  // Around each islet's waterline.
  for (const islet of ISLETS) {
    const count = 3 + Math.floor(islet.radius / 6);
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const r = islet.radius * (0.72 + random() * 0.2);
      rocks.push(rock(land, random, islet.x + Math.cos(angle) * r, islet.z + Math.sin(angle) * r, 0.6 + random() * 1.2));
    }
  }
  // Along the dune beach.
  for (let i = 0; i < 8; i++) {
    const x = land.minX + 10 + i * 20 + (random() - 0.5) * 8;
    const z = land.duneZ - 2 + random() * 5;
    rocks.push(rock(land, random, x, z, 0.5 + random() * 1.1));
  }
  return rocks.filter((r) => islandDistance(land, r.x, r.z) > REACH_MARGIN || r.z > land.maxZ + 4);
}

/** A swim line of buoys off each side shore. */
export function placeBuoys(land: Land): Array<[number, number]> {
  const buoys: Array<[number, number]> = [];
  for (const x of [land.maxX + 34, land.minX - 34]) {
    for (let i = 0, z = land.minZ + 8; i < 10 && z < land.duneZ; i++, z += 16) buoys.push([x, z]);
  }
  return buoys;
}
