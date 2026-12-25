import * as THREE from "three";
import { SUN_DIRECTION } from "../runtime/sun-shadow";
import {
  ISLETS,
  SHELF_DEPTH_Y,
  SHELF_WIDTH,
} from "./beach-layout";
import { type Land, MAX_PANS, PAN_Y } from "./land";

/**
 * GLSL shared by the daylight sky (DaySky.tsx), its reflections
 * (sky-environment.ts) and the sea (Sea.tsx): the sky gradient (so the sea
 * reflects and fades into exactly the sky the player sees), a tiling noise
 * texture for clouds, waves and sand variation, and the sea floor height
 * (water depth, mirrors beach-layout.ts).
 */

/** Daylight colours (sRGB hex), a clear late-morning sky over the sea. */
export const SKY_COLORS = {
  zenith: "#2f6fb8",
  mid: "#7fb0dc",
  horizon: "#cfe0ea",
  /** Horizon under the sun: the haze there is a little warmer and brighter. */
  horizonSun: "#e3e8e6",
  halo: "#fff0d2",
  sun: "#fffaf0",
  cloudLit: "#fbfcfd",
  cloudShade: "#b4c6d8",
} as const;

/** Uniform objects shared by every material that uses the sky gradient. */
export const SKY_UNIFORMS = {
  uSunDir: { value: SUN_DIRECTION.clone() },
  uZenith: { value: new THREE.Color(SKY_COLORS.zenith) },
  uMid: { value: new THREE.Color(SKY_COLORS.mid) },
  uHorizon: { value: new THREE.Color(SKY_COLORS.horizon) },
  uHorizonSun: { value: new THREE.Color(SKY_COLORS.horizonSun) },
  uHalo: { value: new THREE.Color(SKY_COLORS.halo) },
};

export const SKY_GRADIENT_GLSL = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uHorizonSun;
  uniform vec3 uHalo;

  // Sky colour without the sun disc and clouds; dir must be normalised.
  vec3 skyGradient(vec3 dir) {
    float y = max(dir.y, 0.0);
    // 1 looking toward the sun's bearing, 0 away from it.
    vec2 flatDir = dir.xz / max(length(dir.xz), 1e-4);
    float bearing = dot(flatDir, normalize(uSunDir.xz)) * 0.5 + 0.5;
    vec3 horizon = mix(uHorizon, uHorizonSun, bearing * bearing);
    // Haze thins quickly above the horizon, then the blue deepens slowly.
    vec3 color = mix(uMid, horizon, exp(-y * 7.0));
    color = mix(color, uZenith, smoothstep(0.08, 0.95, y));
    float mu = max(dot(dir, uSunDir), 0.0);
    color += uHalo * (pow(mu, 8.0) * 0.1 + pow(mu, 64.0) * 0.22);
    return color;
  }

  // What the sea at the horizon looks like in this direction (sky below the
  // horizon uses it too, so the sea meets the sky without a seam).
  vec3 seaHorizon(vec3 dir) {
    return skyGradient(normalize(vec3(dir.x, 0.0, dir.z) + vec3(0.0, 0.002, 0.0)))
      * vec3(0.74, 0.83, 0.89);
  }
`;

export const SEABED_GLSL = /* glsl */ `
  const int ISLET_COUNT = ${ISLETS.length};
  uniform vec4 uIslets[ISLET_COUNT];
  // The land of the map: min x, max x, min z, end of the dunes.
  uniform vec4 uLand;
  uniform vec4 uPans[${MAX_PANS}];

  float shoreProfile(float d) {
    if (d <= ${SHELF_WIDTH.toFixed(1)}) return ${SHELF_DEPTH_Y.toFixed(3)} * max(d, 0.0) / ${SHELF_WIDTH.toFixed(1)};
    if (d <= 30.0) return ${SHELF_DEPTH_Y.toFixed(3)} - (d - ${SHELF_WIDTH.toFixed(1)}) / 24.0 * 3.0;
    return max(-8.0, ${(SHELF_DEPTH_Y - 3).toFixed(3)} - (d - 30.0) * 0.15);
  }

  // Sea floor height at world (x, z) = p (land returns a positive height).
  float seabed(vec2 p) {
    float d = max(max(uLand.x - p.x, p.x - uLand.y), max(uLand.z - p.y, p.y - uLand.w));
    float h = d > 0.0 ? shoreProfile(d) : 0.5;
    for (int i = 0; i < ISLET_COUNT; i++) {
      vec4 islet = uIslets[i];
      vec2 q = (p - islet.xy) / islet.z;
      float s2 = dot(q, q);
      h = max(h, islet.w - (islet.w + 4.0) * s2 * s2);
    }
    for (int i = 0; i < ${MAX_PANS}; i++) {
      vec4 pan = uPans[i];
      if (p.x > pan.x && p.x < pan.y && p.y > pan.z && p.y < pan.w) h = ${PAN_Y.toFixed(3)};
    }
    return h;
  }
`;

export function createIsletUniform() {
  return { value: ISLETS.map((islet) => new THREE.Vector4(islet.x, islet.z, islet.radius, islet.top)) };
}

/** The pans of a map (land.ts) for a shader; one that is not there lies far out. */
export function createPansUniform() {
  const value = Array.from({ length: MAX_PANS }, () => new THREE.Vector4());
  const set = ({ pans = [] }: Land) => value.forEach((it, i) => {
    const pan = pans[i];
    if (pan) it.set(pan.minX, pan.maxX, pan.minZ, pan.maxZ);
    else it.setScalar(1e4);
  });
  return { uniform: { value }, set };
}

// ── Noise texture ─────────────────────────────────────────────

let noiseTexture: THREE.DataTexture | null = null;

/**
 * A 256 x 256 tiling smooth value-noise texture, one octave per channel
 * (lattice 8, 16, 32 and 64 cells). Made once and shared.
 */
export function getNoiseTexture(): THREE.DataTexture {
  if (noiseTexture) return noiseTexture;
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let seed = 9137;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const lattices = [8, 16, 32, 64];
  lattices.forEach((cells, channel) => {
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = random();
    const step = size / cells;
    for (let y = 0; y < size; y++) {
      const gy = y / step;
      const iy = Math.floor(gy);
      const fy = gy - iy;
      const uy = fy * fy * (3 - 2 * fy);
      const y0 = iy % cells;
      const y1 = (iy + 1) % cells;
      for (let x = 0; x < size; x++) {
        const gx = x / step;
        const ix = Math.floor(gx);
        const fx = gx - ix;
        const ux = fx * fx * (3 - 2 * fx);
        const x0 = ix % cells;
        const x1 = (ix + 1) % cells;
        const a = grid[y0 * cells + x0];
        const b = grid[y0 * cells + x1];
        const c = grid[y1 * cells + x0];
        const d = grid[y1 * cells + x1];
        const v = a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
        data[(y * size + x) * 4 + channel] = Math.round(v * 255);
      }
    }
  });
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  noiseTexture = texture;
  return texture;
}
