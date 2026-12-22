import * as THREE from "three";
import type { EnvironmentQuality } from "../../settings/graphics-presets";
import { WATER_LEVEL } from "./beach-layout";
import { seededRandom } from "./beach-props-layout";
import { getNoiseTexture } from "./beach-shaders";

/**
 * Materials of the beach range: sand (range floor, dunes, sea floor) and the
 * textured walls and cover (the merged map blocks). Both are
 * MeshStandardMaterial with a few shader chunks swapped, so they keep the
 * scene's lights, shadows and fog.
 *
 * Geometry UVs are in metres (world XZ for the ground, world planar for the
 * blocks); the shader picks each texture's tile size. The sand grain is made in
 * code; the image textures are CC0 from Poly Haven
 * (public/assets/ATTRIBUTION.md). Low loads 512 px colour maps and
 * no normal maps; Medium and High load the 1K colour and normal maps.
 */

const TEXTURE_DIR = "/assets/textures/beach/";

const textureCache = new Map<string, THREE.Texture>();
const loader = new THREE.TextureLoader();

function loadTexture(file: string, color: boolean, anisotropy: number): THREE.Texture {
  const key = `${file}|${anisotropy}`;
  const cached = textureCache.get(key);
  if (cached) return cached;
  const texture = loader.load(TEXTURE_DIR + file);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = anisotropy;
  textureCache.set(key, texture);
  return texture;
}

function anisotropyFor(quality: EnvironmentQuality) {
  return quality === "high" ? 8 : quality === "medium" ? 4 : 1;
}

const UV_VERTEX_PARS = /* glsl */ `
  varying vec2 vMetreUv;
  varying float vBeachY;
`;

// ── Sand ──────────────────────────────────────────────────────

let sandGrainTexture: THREE.DataTexture | null = null;

/**
 * Sand grain, made once: a 256 x 256 tile covering SAND_GRAIN_M metres. Red
 * is the brightness of the grains, blue and alpha their slope (x, y). Beyond
 * a few metres its mipmaps average out to plain sand, so the floor has detail
 * under the player's feet and none behind the targets.
 */
function getSandGrainTexture(): THREE.DataTexture {
  if (sandGrainTexture) return sandGrainTexture;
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
  sandGrainTexture = texture;
  return texture;
}

const SAND_GRAIN_M = 0.9;
const SAND_RIPPLE_M = 4.6;

/**
 * Sand: one pale colour with fine grain up close, broad soft patches a little
 * lighter or darker, and (Medium and High) wind ripples that come and go in
 * patches. It is the background of targets, shadows and floor marks, so every
 * detail fades with distance; the ripples are bent and masked by noise at
 * unrelated sizes, so no tile repeat shows. Darker and glossy where wet (just
 * above the waterline and under water).
 */
export function createSandMaterial(quality: EnvironmentQuality): THREE.MeshStandardMaterial {
  const low = quality === "low";
  const material = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.94, metalness: 0 });
  const ripple = low ? null : loadTexture("aerial_beach_01_nor_gl_1k.jpg", false, anisotropyFor(quality));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: getNoiseTexture() };
    shader.uniforms.uGrain = { value: getSandGrainTexture() };
    shader.uniforms.uRipple = { value: ripple };
    shader.uniforms.uSandColor = { value: new THREE.Color("#d3c8b2") };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${UV_VERTEX_PARS}`)
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vMetreUv = uv;
        vBeachY = (modelMatrix * vec4(transformed, 1.0)).y;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${UV_VERTEX_PARS}
        uniform sampler2D uNoise;
        uniform sampler2D uGrain;
        uniform sampler2D uRipple;
        uniform vec3 uSandColor;`,
      )
      .replace(
        "#include <map_fragment>",
        `
        vec2 sp = vMetreUv;
        float beachWet = 1.0 - smoothstep(${(WATER_LEVEL).toFixed(3)}, ${(WATER_LEVEL + 0.06).toFixed(3)}, vBeachY);
        vec4 grain = texture2D(uGrain, sp * ${(1 / SAND_GRAIN_M).toFixed(4)}) * 2.0 - 1.0;
        // Broad patches: 90 m and 23 m noise tiles, turned against each other.
        vec4 macro = texture2D(uNoise, sp * 0.0111);
        vec4 patches = texture2D(uNoise, mat2(0.8, -0.6, 0.6, 0.8) * sp * 0.0435);
        vec3 sand = uSandColor * (1.0 + grain.r * 0.1 + grain.g * 0.04);
        sand *= 0.955 + 0.06 * macro.r + 0.03 * patches.g;
        sand *= mix(vec3(1.0), vec3(1.015, 0.985, 0.945), macro.g * 0.7);
        sand *= mix(1.0, 0.52, beachWet);
        diffuseColor.rgb *= sand;
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = mix(roughness, 0.36, beachWet);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        low ? "" : `
        {
          // The ground is flat enough that its slope can be added in world XZ.
          float viewDist = length(vViewPosition);
          vec2 slope = grain.ba * 0.32 * (1.0 - smoothstep(4.0, 14.0, viewDist));
          float ripples = smoothstep(0.42, 0.7, patches.r * 0.6 + macro.b * 0.4)
            * mix(1.0, 0.25, smoothstep(5.0, 40.0, viewDist));
          vec2 bend = (macro.rg - 0.5) * 0.55;
          slope += (texture2D(uRipple, sp * ${(1 / SAND_RIPPLE_M).toFixed(4)} + bend).xy * 2.0 - 1.0) * ripples * 0.42;
          slope *= 1.0 - beachWet * 0.7;
          normal = normalize(normal + mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y));
        }
        `,
      );
  };
  material.customProgramCacheKey = () => `beach-sand-${low ? "low" : "full"}`;
  return material;
}

// ── Walls and cover ───────────────────────────────────────────

/**
 * Draws the blocks into the sun's shadow map. The blocks use both face sides
 * there (`shadowSide` below): with three.js's default, back faces only, the
 * shadow bias leaves a sunlit line on the ground along the shaded foot of
 * every wall. The sunlit faces then need the slope-scaled offset, or the High
 * preset, where blocks also receive, shows shadow stripes on them. Factor 2
 * covers the filter radius; it is per block mesh, so character contact
 * shadows keep the light's own small bias.
 */
export function createGreyboxShadowMaterial(): THREE.MeshDepthMaterial {
  return new THREE.MeshDepthMaterial({
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 1,
  });
}

/**
 * Light painted concrete (faintly weathered) for walls, ramps and pylons, sun-bleached
 * planks for cover boxes (the geometry's `surface` attribute, GREYBOX_SURFACE
 * in greybox-geometry.ts). The per-volume colour still tints them, at reduced
 * strength, so accent walls stay recognisable.
 */
export function createGreyboxMaterial(quality: EnvironmentQuality): THREE.MeshStandardMaterial {
  const anisotropy = anisotropyFor(quality);
  const low = quality === "low";
  const material = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.88,
    metalness: 0,
    // Goes with createGreyboxShadowMaterial.
    shadowSide: THREE.DoubleSide,
    vertexColors: true,
    map: loadTexture(low ? "concrete_wall_008_diff_512.jpg" : "concrete_wall_008_diff_1k.jpg", true, anisotropy),
    normalMap: low ? null : loadTexture("concrete_wall_008_nor_gl_1k.jpg", false, anisotropy),
    normalScale: new THREE.Vector2(0.35, 0.35),
  });
  const woodMap = loadTexture(low ? "weathered_planks_diff_512.jpg" : "weathered_planks_diff_1k.jpg", true, anisotropy);
  const woodNormal = low ? null : loadTexture("weathered_planks_nor_gl_1k.jpg", false, anisotropy);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWoodMap = { value: woodMap };
    shader.uniforms.uWoodNormal = { value: woodNormal };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float surface;
        varying float vSurface;
        varying vec2 vMetreUv;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vSurface = surface;
        vMetreUv = uv;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vSurface;
        varying vec2 vMetreUv;
        uniform sampler2D uWoodMap;
        uniform sampler2D uWoodNormal;`,
      )
      .replace(
        "#include <map_fragment>",
        `
        #ifdef USE_MAP
          // Light painted concrete: the texture only gives a faint weathering.
          vec3 concTex = texture2D(map, vMetreUv * 0.37).rgb;
          float concLum = dot(concTex, vec3(0.2126, 0.7152, 0.0722));
          vec3 conc = vec3(0.74, 0.742, 0.73) * mix(1.0, concLum / 0.235, 0.22);
          vec3 woodTex = texture2D(uWoodMap, vMetreUv * 0.5).rgb;
          float woodLum = dot(woodTex, vec3(0.2126, 0.7152, 0.0722));
          vec3 wood = mix(woodTex, vec3(woodLum), 0.45) * vec3(2.9, 2.75, 2.55);
          diffuseColor.rgb *= mix(conc, wood, vSurface);
        #endif
        `,
      )
      .replace(
        "#include <color_fragment>",
        `
        #ifdef USE_COLOR
          float tintLum = max(dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
          diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb / tintLum, 0.45) * mix(1.0, tintLum / 0.33, 0.3);
        #endif
        `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 mapN = mix(
            texture2D(normalMap, vMetreUv * 0.37).xyz,
            texture2D(uWoodNormal, vMetreUv * 0.5).xyz,
            vSurface
          ) * 2.0 - 1.0;
          mapN.xy *= normalScale;
          normal = normalize(tbn * mapN);
        #endif
        `,
      );
  };
  material.customProgramCacheKey = () => `beach-greybox-${quality}`;
  return material;
}
