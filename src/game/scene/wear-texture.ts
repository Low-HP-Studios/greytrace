import * as THREE from "three";

/** One tile of wear is this wide on a wall, metres. */
export const WEAR_TILE_M = 1.6;

const SIZE = 512;
let wear: THREE.DataTexture | null = null;

/**
 * What use leaves on paint and concrete, made once: a tile of thin scratches
 * (red) and of small chips with straight sides (green). Shared by the blocks of
 * all maps and the halls of the range.
 */
export function getWearTexture(): THREE.DataTexture {
  if (wear) return wear;
  const data = new Uint8Array(SIZE * SIZE * 2);
  let seed = 7411;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const mask = SIZE - 1;
  const put = (x: number, y: number, channel: number, value: number) => {
    const i = ((y & mask) * SIZE + (x & mask)) * 2 + channel;
    data[i] = Math.max(data[i], Math.min(255, Math.round(value * 255)));
  };
  // Scratches: most are short and faint, a few long; in bundles, because one thing slid along.
  for (let bundle = 0; bundle < 34; bundle += 1) {
    const turn = (random() - 0.5) * 1.3 + (random() < 0.3 ? Math.PI / 2 : 0);
    const [x0, y0] = [random() * SIZE, random() * SIZE];
    const lines = 1 + Math.floor(random() * 5);
    for (let line = 0; line < lines; line += 1) {
      const length = 14 + random() ** 4 * 170;
      const strength = 0.15 + random() ** 3 * 0.85;
      const bend = (random() - 0.5) * 0.004;
      let angle = turn + (random() - 0.5) * 0.12;
      let x = x0 + (random() - 0.5) * 40;
      let y = y0 + (random() - 0.5) * 26;
      for (let step = 0; step < length; step += 0.5) {
        const fade = Math.min(1, step / 8, (length - step) / 14);
        const [fx, fy] = [x - Math.floor(x), y - Math.floor(y)];
        const value = strength * Math.max(fade, 0);
        put(Math.floor(x), Math.floor(y), 0, value * (1 - fx) * (1 - fy));
        put(Math.floor(x) + 1, Math.floor(y), 0, value * fx * (1 - fy));
        put(Math.floor(x), Math.floor(y) + 1, 0, value * (1 - fx) * fy);
        put(Math.floor(x) + 1, Math.floor(y) + 1, 0, value * fx * fy);
        angle += bend;
        x += Math.cos(angle) * 0.5;
        y += Math.sin(angle) * 0.5;
      }
    }
  }
  // Chips: a distance to their edge, so a shader can let them grow toward a corner.
  for (let chip = 0; chip < 420; chip += 1) {
    const [x, y] = [random() * SIZE, random() * SIZE];
    const radius = 3 + random() ** 3 * 20;
    const sides = 5 + Math.floor(random() * 3);
    const cuts = Array.from({ length: sides }, (_, i) => ({ angle: ((i + random() * 0.7) / sides) * Math.PI * 2, far: 0.45 + random() * 0.55 }));
    for (let dy = -Math.ceil(radius); dy <= radius; dy += 1) {
      for (let dx = -Math.ceil(radius); dx <= radius; dx += 1) {
        let inside = 1;
        for (const { angle, far } of cuts) inside = Math.min(inside, 1 - (dx * Math.cos(angle) + dy * Math.sin(angle)) / (radius * far));
        if (inside > 0) put(Math.floor(x) + dx, Math.floor(y) + dy, 1, inside);
      }
    }
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  wear = texture;
  return texture;
}
