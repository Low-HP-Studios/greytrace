import * as THREE from "three";
import { SUN_DIRECTION } from "../runtime/sun-shadow";
import {
  ISLETS,
  LAND_MAX_Z,
  RANGE_HALF,
  SHELF_DEPTH_Y,
  SHELF_WIDTH,
} from "./beach-layout";

/**
 * GLSL shared by the golden-hour sky (DaySky.tsx) and the sea (Sea.tsx): the
 * sky gradient (so the sea reflects and fades into exactly the sky the player
 * sees), a tiling noise texture for clouds, waves and sand variation, and the
 * sea floor height (water depth, mirrors beach-layout.ts).
 */

/** Golden hour colours (sRGB hex). */
export const SUNSET_COLORS = {
  zenith: "#24346f",
  midAway: "#6a6aa6",
  midSun: "#c98d9c",
  horizonAway: "#f0a49a",
  horizonSun: "#ffaa66",
  halo: "#ff8a3c",
  sun: "#fff1d2",
  cloudLit: "#ffcfa3",
  cloudSunLit: "#ffe0a8",
  cloudShade: "#7d6489",
} as const;

/** Uniform objects shared by every material that uses the sky gradient. */
export const SKY_UNIFORMS = {
  uSunDir: { value: SUN_DIRECTION.clone() },
  uZenith: { value: new THREE.Color(SUNSET_COLORS.zenith) },
  uMidAway: { value: new THREE.Color(SUNSET_COLORS.midAway) },
  uMidSun: { value: new THREE.Color(SUNSET_COLORS.midSun) },
  uHorizonAway: { value: new THREE.Color(SUNSET_COLORS.horizonAway) },
  uHorizonSun: { value: new THREE.Color(SUNSET_COLORS.horizonSun) },
  uHalo: { value: new THREE.Color(SUNSET_COLORS.halo) },
};

export const SKY_GRADIENT_GLSL = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uZenith;
  uniform vec3 uMidAway;
  uniform vec3 uMidSun;
  uniform vec3 uHorizonAway;
  uniform vec3 uHorizonSun;
  uniform vec3 uHalo;

  // 1 looking toward the sun's bearing, 0 away from it.
  float sunBearing(vec3 dir) {
    vec2 flatDir = dir.xz / max(length(dir.xz), 1e-4);
    vec2 sunFlat = normalize(uSunDir.xz);
    return dot(flatDir, sunFlat) * 0.5 + 0.5;
  }

  // Sky colour without the sun disc and clouds; dir must be normalised.
  vec3 skyGradient(vec3 dir) {
    float y = max(dir.y, 0.0);
    float bearing = sunBearing(dir);
    vec3 horizon = mix(uHorizonAway, uHorizonSun, bearing * bearing);
    vec3 mid = mix(uMidAway, uMidSun, bearing * bearing * bearing);
    vec3 color = mix(horizon, mid, smoothstep(0.0, 0.2, y));
    color = mix(color, uZenith, smoothstep(0.14, 0.8, y));
    float mu = max(dot(dir, uSunDir), 0.0);
    color += uHalo * (pow(mu, 6.0) * 0.28 + pow(mu, 48.0) * 0.55);
    return color;
  }

  // What the sea at the horizon looks like in this direction (sky below the
  // horizon uses it too, so the sea meets the sky without a seam).
  vec3 seaHorizon(vec3 dir) {
    return skyGradient(normalize(vec3(dir.x, 0.0, dir.z) + vec3(0.0, 0.002, 0.0))) * 0.84;
  }
`;

export const SEABED_GLSL = /* glsl */ `
  const int ISLET_COUNT = ${ISLETS.length};
  uniform vec4 uIslets[ISLET_COUNT];

  float shoreProfile(float d) {
    if (d <= ${SHELF_WIDTH.toFixed(1)}) return ${SHELF_DEPTH_Y.toFixed(3)} * max(d, 0.0) / ${SHELF_WIDTH.toFixed(1)};
    if (d <= 30.0) return ${SHELF_DEPTH_Y.toFixed(3)} - (d - ${SHELF_WIDTH.toFixed(1)}) / 24.0 * 3.0;
    return max(-8.0, ${(SHELF_DEPTH_Y - 3).toFixed(3)} - (d - 30.0) * 0.15);
  }

  // Sea floor height at world (x, z) = p (land returns a positive height).
  float seabed(vec2 p) {
    float d = max(max(abs(p.x) - ${RANGE_HALF.toFixed(1)}, -p.y - ${RANGE_HALF.toFixed(1)}), p.y - ${LAND_MAX_Z.toFixed(1)});
    float h = d > 0.0 ? shoreProfile(d) : 0.5;
    for (int i = 0; i < ISLET_COUNT; i++) {
      vec4 islet = uIslets[i];
      vec2 q = (p - islet.xy) / islet.z;
      float s2 = dot(q, q);
      h = max(h, islet.w - (islet.w + 4.0) * s2 * s2);
    }
    return h;
  }
`;

export function createIsletUniform() {
  return { value: ISLETS.map((islet) => new THREE.Vector4(islet.x, islet.z, islet.radius, islet.top)) };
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
