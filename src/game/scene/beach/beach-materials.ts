import * as THREE from "three";
import type { EnvironmentQuality } from "../../settings/graphics-presets";
import { WATER_LEVEL } from "./beach-layout";
import { getNoiseTexture } from "./beach-shaders";

/**
 * Materials of the beach range: sand (range floor, dunes, sea floor) and the
 * textured walls and cover (the merged map blocks). Both are
 * MeshStandardMaterial with a few shader chunks swapped, so they keep the
 * scene's lights, shadows and fog.
 *
 * Geometry UVs are in metres (world XZ for the ground, world planar for the
 * blocks); the shader picks each texture's tile size. Textures are CC0 from
 * Poly Haven (public/assets/ATTRIBUTION.md). Low loads 512 px colour maps and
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

/**
 * Sand: two samples of the detail texture at unrelated scales and angles,
 * blended by a noise mask, recoloured to one pale sand colour and broken up
 * by large noise patches, so no tile repeat shows. The grain is kept faint on
 * purpose: the floor is the background of targets, shadows and floor marks. Darker and glossier where wet
 * (just above the waterline and under water). Medium and High add the detail
 * normal map and large wind ripples.
 */
export function createSandMaterial(quality: EnvironmentQuality): THREE.MeshStandardMaterial {
  const anisotropy = anisotropyFor(quality);
  const low = quality === "low";
  const material = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.94,
    metalness: 0,
    map: loadTexture(low ? "sand_01_diff_512.jpg" : "sand_01_diff_1k.jpg", true, anisotropy),
    normalMap: low ? null : loadTexture("sand_01_nor_gl_1k.jpg", false, anisotropy),
    normalScale: new THREE.Vector2(0.4, 0.4),
  });
  const ripple = low ? null : loadTexture("aerial_beach_01_nor_gl_1k.jpg", false, anisotropy);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: getNoiseTexture() };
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
        uniform sampler2D uRipple;
        uniform vec3 uSandColor;`,
      )
      .replace(
        "#include <map_fragment>",
        `
        vec2 sp = vMetreUv;
        float beachWet = 1.0 - smoothstep(${(WATER_LEVEL).toFixed(3)}, ${(WATER_LEVEL + 0.06).toFixed(3)}, vBeachY);
        #ifdef USE_MAP
          vec3 d1 = texture2D(map, sp * 0.3226).rgb;
          vec2 rp = mat2(0.8, -0.6, 0.6, 0.8) * sp;
          vec3 d2 = texture2D(map, rp * 0.1299 + 0.37).rgb;
          vec4 macro = texture2D(uNoise, sp * 0.0111);
          float pick = smoothstep(0.3, 0.7, texture2D(uNoise, sp * 0.0435 + 0.5).g);
          vec3 detail = mix(d1, d2, pick);
          float lum = dot(detail, vec3(0.2126, 0.7152, 0.0722));
          vec3 sand = uSandColor * mix(1.0, lum / 0.3, 0.26);
          sand *= mix(0.95, 1.04, macro.r);
          sand = mix(sand, sand * vec3(1.02, 0.98, 0.93), macro.g * 0.7);
          sand *= mix(1.0, 0.52, beachWet);
          diffuseColor.rgb *= sand;
        #endif
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = mix(roughness, 0.42, beachWet);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 n1 = texture2D(normalMap, sp * 0.3226).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uRipple, sp * 0.09).xyz * 2.0 - 1.0;
          vec3 mapN = normalize(vec3(n1.xy + n2.xy * 0.28, n1.z * n2.z));
          mapN.xy *= normalScale * (1.0 - beachWet * 0.6);
          normal = normalize(tbn * mapN);
        #endif
        `,
      );
  };
  material.customProgramCacheKey = () => `beach-sand-${quality}`;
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
