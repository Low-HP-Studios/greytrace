import * as THREE from "three";
import { seededRandom } from "./beach-props-layout";

/** Size of one tile on the sand, metres. */
export const GRAIN_TILE_M = 0.9;

let grainTexture: THREE.DataTexture | null = null;

/**
 * Fine grain for sand and concrete, made once: a 256 x 256 tile. Red is the
 * brightness of the grains, green of small clumps of them, blue and alpha the
 * slope of the grains (x, y); 0.5 is neutral in all four. Beyond a few metres
 * the mipmaps average it out, so surfaces have detail next to the player and
 * none behind the targets.
 */
export function getGrainTexture(): THREE.DataTexture {
  if (grainTexture) return grainTexture;
  const size = 256;
  const mask = size - 1;
  const random = seededRandom(4177);
  const grains = Float32Array.from({ length: size * size }, () => random());
  // A wrapped 3 x 3 filter at rising widths: single grains, then small clumps.
  const blur = (source: Float32Array, step: number) => {
    const out = new Float32Array(source.length);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const at = (dx: number, dy: number) => source[((y + dy) & mask) * size + ((x + dx) & mask)];
        const sides = at(step, 0) + at(-step, 0) + at(0, step) + at(0, -step);
        const corners = at(step, step) + at(-step, step) + at(step, -step) + at(-step, -step);
        out[y * size + x] = (at(0, 0) * 4 + sides * 2 + corners) / 16;
      }
    }
    return out;
  };
  const fine = blur(grains, 1);
  const clumps = blur(blur(blur(fine, 2), 3), 5);
  const height = fine.map((value, i) => (value - 0.5) * 0.9 + (clumps[i] - 0.5) * 2.2);
  const data = new Uint8Array(size * size * 4);
  const byte = (value: number) => Math.round(THREE.MathUtils.clamp(value * 0.5 + 0.5, 0, 1) * 255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const right = height[y * size + ((x + 1) & mask)];
      const down = height[((y + 1) & mask) * size + x];
      data[i * 4] = byte(height[i] * 1.6);
      data[i * 4 + 1] = byte((clumps[i] - 0.5) * 6);
      data[i * 4 + 2] = byte((height[i] - right) * 1.8);
      data[i * 4 + 3] = byte((height[i] - down) * 1.8);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  grainTexture = texture;
  return texture;
}
