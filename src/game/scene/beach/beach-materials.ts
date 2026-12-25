import * as THREE from "three";
import type { EnvironmentQuality } from "../../settings/graphics-presets";
import type { GroundShade } from "../ground-shade";
import { MAP_COLORS } from "../map-palette";
import { WATER_LEVEL } from "./beach-layout";
import { createPansUniform, getNoiseTexture } from "./beach-shaders";
import { getGrainTexture, GRAIN_TILE_M } from "./grain-texture";
import { type Land, MAX_PANS } from "./land";

/**
 * The sand of every map (floor, dunes, sea floor): a
 * MeshStandardMaterial with a few shader chunks swapped, so it keeps the
 * scene's lights, shadows and fog. Geometry UVs are world XZ in metres; the
 * shader picks each texture's tile size. The grain and noise are made in code;
 * the ripple normal map (Medium and High only) is CC0 from Poly Haven
 * (public/assets/ATTRIBUTION.md).
 */

const RIPPLE_TEXTURE = "/assets/textures/beach/aerial_beach_01_nor_gl_1k.jpg";
const RIPPLE_TILE_M = 4.6;

let rippleTexture: THREE.Texture | null = null;

function getRippleTexture(anisotropy: number): THREE.Texture {
  if (!rippleTexture) {
    rippleTexture = new THREE.TextureLoader().load(RIPPLE_TEXTURE);
    rippleTexture.wrapS = THREE.RepeatWrapping;
    rippleTexture.wrapT = THREE.RepeatWrapping;
    rippleTexture.colorSpace = THREE.NoColorSpace;
  }
  if (rippleTexture.anisotropy !== anisotropy) {
    rippleTexture.anisotropy = anisotropy;
    if (rippleTexture.image) rippleTexture.needsUpdate = true;
  }
  return rippleTexture;
}

const UV_VERTEX_PARS = /* glsl */ `
  varying vec2 vMetreUv;
  varying float vBeachY;
`;

/**
 * Sand: one pale colour with fine grain up close, broad soft patches a little
 * lighter or darker, and (Medium and High) wind ripples that come and go in
 * patches. It is the background of targets, shadows and floor marks, so every
 * detail fades with distance; the ripples are bent and masked by noise at
 * unrelated sizes, so no tile repeat shows. Darker and glossy where wet (just
 * above the waterline and under water). The ground shade darkens it round the
 * blocks and carries their shadows where the shadow map does not reach; the map
 * gives its own with `setShade`, so all maps share one material and its shader.
 * Round the salt pans (`setLand`) a white crust has dried on the ground.
 */
export function createSandMaterial(quality: EnvironmentQuality) {
  const low = quality === "low";
  const material = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.94, metalness: 0 });
  const ripple = low ? null : getRippleTexture(quality === "high" ? 8 : 4);
  const uShade: { value: THREE.Texture | null } = { value: null };
  /** Middle x and z of the shaded square, and its scale. */
  const uShadeAt = { value: new THREE.Vector3() };
  const pans = createPansUniform();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: getNoiseTexture() };
    shader.uniforms.uGrain = { value: getGrainTexture() };
    shader.uniforms.uRipple = { value: ripple };
    shader.uniforms.uShade = uShade;
    shader.uniforms.uShadeAt = uShadeAt;
    shader.uniforms.uPans = pans.uniform;
    shader.uniforms.uSalt = { value: new THREE.Color(MAP_COLORS.salt) };
    shader.uniforms.uSandColor = { value: new THREE.Color(MAP_COLORS.sand) };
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
        uniform sampler2D uShade;
        uniform vec3 uShadeAt;
        uniform vec4 uPans[${MAX_PANS}];
        uniform vec3 uSalt;
        uniform vec3 uSandColor;`,
      )
      .replace(
        "#include <map_fragment>",
        `
        vec2 sp = vMetreUv;
        float beachWet = 1.0 - smoothstep(${(WATER_LEVEL).toFixed(3)}, ${(WATER_LEVEL + 0.06).toFixed(3)}, vBeachY);
        vec4 grain = texture2D(uGrain, sp * ${(1 / GRAIN_TILE_M).toFixed(4)}) * 2.0 - 1.0;
        // Broad patches: 90 m and 23 m noise tiles, turned against each other.
        vec4 macro = texture2D(uNoise, sp * 0.0111);
        vec4 patches = texture2D(uNoise, mat2(0.8, -0.6, 0.6, 0.8) * sp * 0.0435);
        vec3 sand = uSandColor * (1.0 + grain.r * 0.1 + grain.g * 0.04);
        sand *= 0.955 + 0.06 * macro.r + 0.03 * patches.g;
        sand *= mix(vec3(1.0), vec3(1.015, 0.985, 0.945), macro.g * 0.7);
        // Metres to the nearest salt pan: on the edge a closed white crust, further out only flakes of it.
        float toPan = 100.0;
        for (int i = 0; i < ${MAX_PANS}; i++) {
          vec2 outside = max(max(uPans[i].xz - sp, sp - uPans[i].yw), 0.0);
          toPan = min(toPan, length(outside));
        }
        float inPan = step(toPan, 0.0);
        float crust = smoothstep(0.0, 0.22, 1.0 - toPan / 1.3 - patches.b * 0.55 - grain.g * 0.12) * step(toPan, 1.4);
        sand = mix(sand, uSalt * (0.93 + grain.r * 0.06), crust * 0.85);
        sand *= mix(1.0, mix(0.52, 0.8, inPan), beachWet);
        vec2 blockShade = texture2D(uShade, (sp - uShadeAt.xy) * uShadeAt.z + 0.5).rg;
        diffuseColor.rgb *= sand * blockShade.r;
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
          slope += (texture2D(uRipple, sp * ${(1 / RIPPLE_TILE_M).toFixed(4)} + bend).xy * 2.0 - 1.0) * ripples * 0.42;
          slope *= 1.0 - beachWet * 0.7;
          normal = normalize(normal + mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y));
        }
        `,
      );
    // The scene's one sun is the only light with a direction here.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_begin>",
      THREE.ShaderChunk.lights_fragment_begin.replace(
        "getDirectionalLightInfo( directionalLight, directLight );",
        `getDirectionalLightInfo( directionalLight, directLight );
        {
          float baked = 1.0;
          #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
            vec3 inBox = abs(vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w - 0.5) * 2.0;
            baked = receiveShadow ? smoothstep(0.93, 0.99, max(inBox.x, inBox.y)) : 1.0;
          #endif
          directLight.color *= mix(1.0, blockShade.g, baked);
        }`,
      ),
    );
  };
  material.customProgramCacheKey = () => `beach-sand-${low ? "low" : "full"}`;
  const setShade = ({ texture, middle, scale }: GroundShade) => {
    uShade.value = texture;
    uShadeAt.value.set(...middle, scale);
  };
  const setLand = (land: Land) => pans.set(land);
  return { material, setShade, setLand };
}
