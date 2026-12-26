import * as THREE from "three";
import { getNoiseTexture } from "./beach/beach-shaders";
import { getGrainTexture } from "./beach/grain-texture";
import { MAP_COLORS } from "./map-palette";

/**
 * Material of the map's blocks, sign frames and posts (greybox-geometry.ts):
 * cast concrete, or panels in satin paint that pick up the sky. Everything is
 * drawn from the block's own size, so it needs no image textures and no
 * preset leaves anything out: softly rounded edges that catch the light,
 * concrete joints that divide every wall into whole panels, and a foot that
 * darkens and gathers sand where it meets the floor. Joints and edges are
 * never thinner than a pixel; they fade with distance instead of flickering.
 * Boards and stacked salt (Saltern) are two more looks of the same shader.
 */

/**
 * Draws the blocks into the sun's shadow map. The blocks use both face sides
 * there (`shadowSide` below): with three.js's default, back faces only, the
 * shadow bias leaves a sunlit line on the ground along the shaded foot of
 * every wall. The sunlit faces then need the slope-scaled offset, or the High
 * preset, where blocks also receive, shows shadow stripes on them. Factor 2
 * covers the filter radius; it is per block mesh, so character contact
 * shadows keep the light's own small bias.
 */
export function createBlockShadowMaterial(): THREE.MeshDepthMaterial {
  return new THREE.MeshDepthMaterial({
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 1,
  });
}

const VERTEX_PARS = /* glsl */ `
  attribute float surface;
  attribute vec4 face;
  varying float vSurface;
  varying vec4 vFace;
  varying vec2 vMetreUv;
  varying float vHeight;
`;

const FRAGMENT_PARS = /* glsl */ `
  varying float vSurface;
  varying vec4 vFace;
  varying vec2 vMetreUv;
  varying float vHeight;
  uniform sampler2D uNoise;
  uniform sampler2D uGrain;
  uniform vec3 uSand;

  // How much of a pixel a line of half width w covers, d metres from its middle.
  float blockLine(float d, float w, float pixel) {
    float drawn = max(w, pixel * 0.6);
    return (1.0 - smoothstep(drawn - pixel * 0.5, drawn + pixel * 0.5, d)) * w / drawn;
  }
`;

const SURFACE_FRAGMENT = /* glsl */ `
  float blockRoughness;
  vec2 blockBevel;
  {
    float painted = step(0.5, vSurface) - step(1.5, vSurface);
    float timber = step(1.5, vSurface) - step(2.5, vSurface);
    float salt = step(2.5, vSurface);
    // Metres from the face's middle to its nearest edges, and one pixel.
    vec2 edge = vFace.zw - abs(vFace.xy);
    vec2 pixel = max(fwidth(vFace.xy), vec2(1e-4));
    float bevelWidth = mix(0.03, 0.018, painted);
    blockBevel = (1.0 - smoothstep(vec2(0.0), vec2(bevelWidth), edge))
      * min(vec2(1.0), bevelWidth / pixel) * sign(vFace.xy);
    // No rounded edge down where the block goes into the sand.
    blockBevel *= smoothstep(0.02, 0.09, vHeight);

    vec4 broad = texture2D(uNoise, vMetreUv * 0.071 + 0.21);
    vec4 grain = texture2D(uGrain, vMetreUv * 1.7) * 2.0 - 1.0;

    // Concrete: whole panels of about 2.5 x 2 m with a tie hole near each corner.
    vec2 size = vFace.zw * 2.0;
    vec2 panel = size / max(vec2(1.0), floor(size / vec2(2.5, 2.05) + 0.5));
    vec2 place = (vFace.xy + vFace.zw) / panel;
    vec2 fromMiddle = abs(fract(place) - 0.5) * panel;
    vec2 toJoint = panel * 0.5 - fromMiddle;
    vec2 inner = step(vec2(0.3), edge);
    float joint = max(blockLine(toJoint.x, 0.009, pixel.x) * inner.x, blockLine(toJoint.y, 0.009, pixel.y) * inner.y);
    float hole = blockLine(length(toJoint - min(vec2(0.42), panel * 0.25)), 0.017, max(pixel.x, pixel.y));
    vec2 id = floor(place) + floor(vFace.zw * 7.0);
    float tone = fract(sin(dot(id, vec2(12.99, 78.23))) * 4375.85) - 0.5;
    float streaks = texture2D(uNoise, vMetreUv * vec2(0.31, 0.04)).g - 0.5;
    float concrete = 1.0 + tone * 0.045 + (broad.r - 0.5) * 0.07 + streaks * 0.06
      + grain.r * 0.07 + grain.g * 0.035;
    concrete *= 1.0 - joint * 0.5 - hole * 0.45;

    // Painted panels: a groove round each face, a faint wear in the gloss.
    float groove = min(edge.x, edge.y) - 0.07;
    float hasGroove = step(0.199, min(vFace.z, vFace.w)); // not 0.2: a face 0.4 m high would flicker on it
    float paint = 1.0 + (broad.g - 0.5) * 0.04
      - blockLine(abs(groove), 0.005, max(pixel.x, pixel.y)) * 0.4 * hasGroove;

    // Boards: upright, 20 cm wide, each a little different, with a trim board round the face.
    float hasTrim = step(0.299, min(vFace.z, vFace.w)); // not 0.3: the ends of the sluice gates are 0.6 m wide
    vec2 trim = step(vec2(0.13), edge) * hasTrim;
    float inTrim = trim.x * trim.y;
    float board = (vFace.x + vFace.z) / 0.2;
    float boardId = floor(board) + floor(vFace.w * 13.0) * 3.0;
    float boardTone = fract(sin(boardId * 12.99) * 4375.85) - 0.5;
    float fibre = texture2D(uNoise, vec2(vMetreUv.x * 0.9 + boardId * 0.37, vMetreUv.y * 0.05)).a - 0.5;
    float seam = blockLine((0.5 - abs(fract(board) - 0.5)) * 0.2, 0.006, pixel.x);
    float toTrim = min(abs(edge.x - 0.13), abs(edge.y - 0.13));
    float wood = 1.0 + (boardTone * 0.15 + fibre * 0.2 - seam * 0.45) * inTrim
      - blockLine(toTrim, 0.006, max(pixel.x, pixel.y)) * 0.35 * hasTrim
      + (broad.r - 0.5) * 0.1 + grain.r * 0.05;

    // Salt: cut blocks in courses, each half a block on from the one below, worn round and sparkling.
    vec2 brick = vec2(0.62, 0.275);
    vec2 course = (vFace.xy + vFace.zw) / brick;
    course.x += 0.5 * mod(floor(course.y), 2.0);
    vec2 toEdge = (0.5 - abs(fract(course) - 0.5)) * brick;
    float brickTone = fract(sin(dot(floor(course), vec2(12.99, 78.23))) * 4375.85) - 0.5;
    float bed = blockLine(min(toEdge.x, toEdge.y), 0.011, max(pixel.x, pixel.y));
    float crystal = 1.0 + brickTone * 0.07 - bed * 0.24 + grain.r * 0.09 + (broad.a - 0.5) * 0.08;

    float shade = mix(concrete, paint, painted);
    shade = mix(mix(shade, wood, timber), crystal, salt);
    shade *= 1.0 + 0.1 * max(abs(blockBevel.x), abs(blockBevel.y));
    // The foot: less light reaches it, and sand gathers against it.
    float foot = exp(-max(vHeight, 0.0) * 3.2);
    shade *= 1.0 - 0.3 * foot;
    diffuseColor.rgb *= shade;
    float drift = 1.0 - smoothstep(0.0, 0.05 + 0.13 * broad.a, vHeight);
    diffuseColor.rgb = mix(diffuseColor.rgb, uSand * 0.86, drift * mix(0.55, 0.22, painted));
    blockRoughness = mix(0.88, 0.4 + broad.b * 0.12, painted) - 0.18 * salt;
    blockRoughness = mix(blockRoughness, 0.95, drift * 0.8);
  }
`;

const NORMAL_FRAGMENT = /* glsl */ `
  {
    // Directions of the face's x and y in view space.
    vec3 q0 = dFdx(-vViewPosition);
    vec3 q1 = dFdy(-vViewPosition);
    vec2 s0 = dFdx(vFace.xy);
    vec2 s1 = dFdy(vFace.xy);
    float turn = sign(s0.x * s1.y - s0.y * s1.x);
    vec3 alongX = (q0 * s1.y - q1 * s0.y) * turn;
    vec3 alongY = (q1 * s0.x - q0 * s1.x) * turn;
    alongX /= max(length(alongX), 1e-9);
    alongY /= max(length(alongY), 1e-9);
    normal = normalize(normal + (alongX * blockBevel.x + alongY * blockBevel.y) * 0.8);
  }
`;

const cacheKey = () => "map-block";

function patchBlockShader(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.uNoise = { value: getNoiseTexture() };
  shader.uniforms.uGrain = { value: getGrainTexture() };
  shader.uniforms.uSand = { value: new THREE.Color(MAP_COLORS.sand) };
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${VERTEX_PARS}`)
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vSurface = surface;
      vFace = face;
      vMetreUv = uv;
      vHeight = position.y;`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${FRAGMENT_PARS}`)
    .replace("#include <color_fragment>", `#include <color_fragment>\n${SURFACE_FRAGMENT}`)
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = blockRoughness;")
    .replace("#include <normal_fragment_maps>", NORMAL_FRAGMENT);
}

export function createBlockMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0,
    // Goes with createBlockShadowMaterial.
    shadowSide: THREE.DoubleSide,
  });
  material.onBeforeCompile = patchBlockShader;
  material.customProgramCacheKey = cacheKey;
  return material;
}
