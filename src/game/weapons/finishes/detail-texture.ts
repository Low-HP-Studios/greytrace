import * as THREE from "three";

/**
 * One small tiling texture shared by every finish on every gun, made in code
 * once (about 15 ms). It covers DETAIL_TILE_MM of gun surface:
 *   R  broad blotches (uneven paint, glaze pooling)
 *   G  fine grain
 *   B  streaks along U (brushed metal, wood fibre)
 *   A  distance to the nearest crack of a crackle net
 */
export const DETAIL_TILE_MM = 56;
const SIZE = 256;
const CRACKLE_CELLS = 8;

/** Repeatable random numbers in 0..1 (the look must not change between visits). */
function createRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Adds tiling value noise with `cu` x `cv` cells to `out`. */
function addNoise(out: Float32Array, random: () => number, cu: number, cv: number, amount: number) {
  const lattice = Float32Array.from({ length: cu * cv }, random);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < SIZE; y += 1) {
    const fy = (y / SIZE) * cv;
    const y0 = Math.floor(fy);
    const ty = smooth(fy - y0);
    const row0 = (y0 % cv) * cu;
    const row1 = ((y0 + 1) % cv) * cu;
    for (let x = 0; x < SIZE; x += 1) {
      const fx = (x / SIZE) * cu;
      const x0 = Math.floor(fx);
      const tx = smooth(fx - x0);
      const c0 = x0 % cu;
      const c1 = (x0 + 1) % cu;
      const a = lattice[row0 + c0] + (lattice[row0 + c1] - lattice[row0 + c0]) * tx;
      const b = lattice[row1 + c0] + (lattice[row1 + c1] - lattice[row1 + c0]) * tx;
      out[y * SIZE + x] += (a + (b - a) * ty) * amount;
    }
  }
}

/** Distance to the nearest border between random cells, in cell widths. */
function crackleNet(random: () => number) {
  const out = new Float32Array(SIZE * SIZE);
  const px = Float32Array.from({ length: CRACKLE_CELLS * CRACKLE_CELLS }, () => 0.1 + random() * 0.8);
  const py = Float32Array.from({ length: CRACKLE_CELLS * CRACKLE_CELLS }, () => 0.1 + random() * 0.8);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const u = (x / SIZE) * CRACKLE_CELLS;
      const v = (y / SIZE) * CRACKLE_CELLS;
      const cu = Math.floor(u);
      const cv = Math.floor(v);
      let near = Infinity;
      let next = Infinity;
      let ax = 0;
      let ay = 0;
      let bx = 0;
      let by = 0;
      for (let j = -2; j <= 2; j += 1) {
        for (let i = -2; i <= 2; i += 1) {
          const cell = ((cv + j + CRACKLE_CELLS) % CRACKLE_CELLS) * CRACKLE_CELLS +
            ((cu + i + CRACKLE_CELLS) % CRACKLE_CELLS);
          const dx = cu + i + px[cell] - u;
          const dy = cv + j + py[cell] - v;
          const d = dx * dx + dy * dy;
          if (d < near) {
            next = near;
            bx = ax;
            by = ay;
            near = d;
            ax = dx;
            ay = dy;
          } else if (d < next) {
            next = d;
            bx = dx;
            by = dy;
          }
        }
      }
      // Distance to the line half way between the two nearest points.
      const ex = bx - ax;
      const ey = by - ay;
      out[y * SIZE + x] = Math.abs((ax + bx) * ex + (ay + by) * ey) / (2 * Math.hypot(ex, ey) || 1);
    }
  }
  return out;
}

function toBytes(values: Float32Array, data: Uint8Array, channel: number, stretch: boolean, scale = 1) {
  let lo = 0;
  let span = 1 / scale;
  if (stretch) {
    lo = values.reduce((a, b) => Math.min(a, b), Infinity);
    span = values.reduce((a, b) => Math.max(a, b), -Infinity) - lo || 1;
  }
  for (let i = 0; i < values.length; i += 1) {
    data[i * 4 + channel] = Math.min(255, Math.max(0, Math.round(((values[i] - lo) / span) * 255)));
  }
}

let shared: THREE.DataTexture | null = null;

export function getFinishDetailTexture(): THREE.DataTexture {
  if (shared) return shared;
  const random = createRandom(0x6722);
  const blotch = new Float32Array(SIZE * SIZE);
  addNoise(blotch, random, 4, 4, 1);
  addNoise(blotch, random, 9, 9, 0.6);
  addNoise(blotch, random, 21, 21, 0.35);
  const grain = new Float32Array(SIZE * SIZE);
  addNoise(grain, random, 40, 40, 0.6);
  addNoise(grain, random, 90, 90, 0.8);
  addNoise(grain, random, 180, 180, 0.6);
  const streak = new Float32Array(SIZE * SIZE);
  addNoise(streak, random, 2, 48, 0.7);
  addNoise(streak, random, 5, 110, 1);
  addNoise(streak, random, 9, 200, 0.6);
  const data = new Uint8Array(SIZE * SIZE * 4);
  toBytes(blotch, data, 0, true);
  toBytes(grain, data, 1, true);
  toBytes(streak, data, 2, true);
  // Half a cell of distance fills the range.
  toBytes(crackleNet(random), data, 3, false, 2);

  shared = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  shared.name = "gt-finish-detail";
  shared.wrapS = THREE.RepeatWrapping;
  shared.wrapT = THREE.RepeatWrapping;
  shared.magFilter = THREE.LinearFilter;
  shared.minFilter = THREE.LinearMipmapLinearFilter;
  shared.generateMipmaps = true;
  shared.anisotropy = 4;
  shared.needsUpdate = true;
  return shared;
}
