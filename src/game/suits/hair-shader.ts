import * as THREE from "three";
import { getHairColor, getHairStyle, HAIR_HEADS, HAIRLINE_TURNS, type HairColorId, type HairId } from "./hair-catalog";

/**
 * How hair looks: the locks (`paintHair`, a material of their own) and the
 * scalp under them (`paintScalp`, on the skin of the player's head). Between
 * two locks one sees painted hair, not skin, and the hairline is soft. A color
 * or a style only sets uniforms; with `none` the head is the bare one, to the pixel.
 */

/** The values of one body. The menu's body has its own, so the two can wear different colors at once. */
export type HairUniforms = {
  /** Linear colors, at the skin and at the tips. */
  gtHairRoot: { value: THREE.Color };
  gtHairMain: { value: THREE.Color };
  gtBrowColor: { value: THREE.Color };
  /** 0: no hair, nothing is painted. */
  gtScalpOn: { value: number };
  gtFade: { value: THREE.Vector2 };
  /**
   * With `w` over 0 the brows are drawn, for a head without any in its picture: `x` to `y` metres
   * out from the middle, at height `z`, rising by `w`. Under 0 those of the picture are tinted,
   * from height `x` to `y` and up to `z` metres out.
   */
  gtBrow: { value: THREE.Vector4 };
};

const BROWS = { m: [0.013, 0.054, 1.6915, 0.0085], f: [1.585, 1.612, 0.062, -1] } as const;

export function createHairUniforms(body: "m" | "f"): HairUniforms {
  return {
    gtHairRoot: { value: new THREE.Color() },
    gtHairMain: { value: new THREE.Color() },
    gtBrowColor: { value: new THREE.Color() },
    gtScalpOn: { value: 0 },
    gtFade: { value: new THREE.Vector2(0, -1) },
    gtBrow: { value: new THREE.Vector4(...BROWS[body]) },
  };
}

const _main = new THREE.Color();

export function setHair(uniforms: HairUniforms, hair: HairId, hairColor: HairColorId): void {
  uniforms.gtScalpOn.value = hair === "none" ? 0 : 1;
  uniforms.gtFade.value.set(...getHairStyle(hair).fade);
  const color = getHairColor(hairColor);
  uniforms.gtHairRoot.value.set(color.root);
  uniforms.gtHairMain.value.set(color.main);
  const brows = color.brows ? getHairColor(color.brows) : color;
  uniforms.gtBrowColor.value.set(brows.root).lerp(_main.set(brows.main), 0.35);
}

/** Where the points of a head lie: degrees over the hairline, and degrees over the middle of the head. */
export const SCALP_ATTRIBUTE = "gtScalp";

export function measureScalp(position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, body: "m" | "f"): THREE.BufferAttribute {
  const { middle, line } = HAIR_HEADS[body];
  const scalp = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i) - middle[0], position.getY(i) - middle[1], position.getZ(i) - middle[2]];
    const turn = THREE.MathUtils.radToDeg(Math.abs(Math.atan2(x, z)));
    const height = THREE.MathUtils.radToDeg(Math.asin(y / Math.hypot(x, y, z)));
    let k = 0;
    while (k < HAIRLINE_TURNS.length - 2 && turn > HAIRLINE_TURNS[k + 1]) k += 1;
    const edge = THREE.MathUtils.mapLinear(turn, HAIRLINE_TURNS[k], HAIRLINE_TURNS[k + 1], line[k], line[k + 1]);
    scalp.set([height - edge, height], i * 2);
  }
  return new THREE.BufferAttribute(scalp, 2);
}

const HAIR_GLSL = /* glsl */ `
uniform vec3 gtHairRoot, gtHairMain;
float hrHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float hrNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hrHash(i), hrHash(i + vec2(1, 0)), f.x), mix(hrHash(i + vec2(0, 1)), hrHash(i + vec2(1, 1)), f.x), f.y);
}`;

export const HAIR_MATERIAL = "hair";

export function createHairMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ metalness: 0 });
  material.name = HAIR_MATERIAL;
  material.side = THREE.DoubleSide;
  material.shadowSide = THREE.BackSide;
  return material;
}

/**
 * The locks. At each point: `gtHairUv` across the lock (units of 2 cm, plus seven times its random
 * number) and along it (units of 10 cm), `gtHairLock` the layer (0 inner to 0.5 outer, 1 for a band
 * that is not hair), the lock's random number, the way along it and the way across it from 0 to 1,
 * `gtHairFlow` the direction of the strand.
 */
export function paintHair(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: HairUniforms): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>
attribute vec2 gtHairUv;
attribute vec4 gtHairLock;
attribute vec3 gtHairFlow;
varying vec2 vHairUv;
varying vec4 vHairLock;
varying vec3 vHairFlow;`)
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHairUv = gtHairUv;\nvHairLock = gtHairLock;")
    .replace("#include <skinnormal_vertex>", `#include <skinnormal_vertex>
vec3 hrFlow = (bindMatrixInverse * vec4((skinMatrix * vec4(gtHairFlow, 0.0)).xyz, 0.0)).xyz;`)
    .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\nvHairFlow = normalMatrix * hrFlow;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>
varying vec2 vHairUv;
varying vec4 vHairLock;
varying vec3 vHairFlow;
${HAIR_GLSL}`)
    .replace("#include <map_fragment>", /* glsl */ `
// Strands of three sizes; the finer ones fade before two of them share a pixel, their relief earlier.
float hrPixel = fwidth(vHairUv.x);
float hrFine = mix(0.5, hrNoise(vec2(vHairUv.x * 36.0, vHairUv.y * 1.3 + vHairLock.y * 9.0)), 1.0 - smoothstep(0.6, 1.5, hrPixel * 36.0));
float hrMid = mix(0.5, hrNoise(vec2(vHairUv.x * 14.0 + 7.0, vHairUv.y * 0.8 + vHairLock.y * 5.0)), 1.0 - smoothstep(0.4, 1.2, hrPixel * 14.0));
float hrWide = hrNoise(vec2(vHairUv.x * 5.0 + 3.0, vHairUv.y * 0.5));
float hrStrand = (hrFine + hrMid) * 0.5;
float hrHeight = ((hrFine - 0.5) * (1.0 - smoothstep(0.2, 0.5, hrPixel * 36.0)) + (hrMid - 0.5) * (1.0 - smoothstep(0.3, 0.8, hrPixel * 14.0))) * 0.00025;
bool hrBand = vHairLock.x > 0.75;
float hrLayer = min(vHairLock.x * 2.0, 1.0);
float hrAlong = vHairLock.z;
diffuseColor.rgb = mix(gtHairRoot, gtHairMain, clamp(0.25 + 0.35 * hrLayer + 0.55 * smoothstep(0.0, 0.6, hrAlong), 0.0, 1.0));
diffuseColor.rgb *= 0.64 + 0.60 * hrStrand + 0.30 * (vHairLock.y - 0.5) + 0.12 * (hrWide - 0.5);
diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.2, 1.0, hrLayer * 0.75 + 0.35 * hrAlong));
// Little light reaches the edge of a lock, where the next one lies on it.
diffuseColor.rgb *= 1.0 - 0.38 * smoothstep(0.45, 1.0, abs(vHairLock.w * 2.0 - 1.0));
if (hrBand) {
  diffuseColor.rgb = vec3(0.018);
  hrHeight = 0.0;
}`)
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(0.72, 0.5, hrStrand);")
    .replace("#include <normal_fragment_maps>", /* glsl */ `#include <normal_fragment_maps>
{
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
  float det = dot(dx, r1) * faceDirection;
  normal = normalize(abs(det) * normal - sign(det) * (dFdx(hrHeight) * r1 + dFdy(hrHeight) * r2));
}`)
    // Two soft bands of light across the strands. They follow the strand, not the triangle, or every triangle shines by itself.
    .replace("#include <lights_fragment_end>", /* glsl */ `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{
  vec3 lit = reflectedLight.directDiffuse / max(material.diffuseColor, vec3(0.004));
  vec3 half_ = normalize(directionalLights[0].direction + normalize(vViewPosition));
  vec3 strand = normalize(normalize(vHairFlow) + normal * ((hrStrand - 0.5) * 0.5 + (vHairLock.y - 0.5) * 0.22));
  float across = dot(strand, half_), across2 = dot(normalize(strand + normal * 0.22), half_);
  float sharp = pow(max(1.0 - across * across, 0.0), 42.0), wide = pow(max(1.0 - across2 * across2, 0.0), 9.0);
  reflectedLight.directSpecular *= 0.25;
  if (!hrBand) {
    reflectedLight.directSpecular += lit * (sharp * 0.05 * (0.3 + 1.2 * hrStrand) + wide * 0.5 * material.diffuseColor) * (0.35 + 0.65 * hrLayer);
  }
}
#endif`);
}

/** Hair painted on the skin of the head, and the brows. Comes after `paintCloth`, whose noise, pixel size and relief it uses. */
export function paintScalp(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: HairUniforms): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\nattribute vec2 ${SCALP_ATTRIBUTE};\nvarying vec2 vScalp;`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>\nvScalp = ${SCALP_ATTRIBUTE};`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>
varying vec2 vScalp;
uniform vec3 gtBrowColor;
uniform float gtScalpOn;
uniform vec2 gtFade;
uniform vec4 gtBrow;
float gtScalpIs = 0.0;
${HAIR_GLSL}`)
    .replace("#include <roughnessmap_fragment>", /* glsl */ `
if (gtScalpOn > 0.0) {
  vec3 at = vec3(abs(vGtRest.x), vGtRest.yz);
  // Each stub by itself from near, an even tone from afar.
  float near = 1.0 - smoothstep(0.0006, 0.002, gtPixel);
  float stub = mix(0.5, clamp((finNoise(vGtRest * 1500.0) - 0.5) * 1.5 + 0.5, 0.0, 1.0), near);
  float patch_ = finNoise(vGtRest * 420.0 + 7.0);
  float on = smoothstep(-1.5, 3.0, vScalp.x + (stub - 0.5) * 4.0 + (patch_ - 0.5) * 3.0);
  float uncut = mix(0.3, 1.0, smoothstep(gtFade.y, gtFade.x, vScalp.y + (patch_ - 0.5) * 4.0));
  // Through dark hair less skin may show, or black turns brown.
  float dark = 1.0 - smoothstep(0.004, 0.05, dot(gtHairMain, vec3(0.2126, 0.7152, 0.0722)));
  gtScalpIs = on * uncut * mix(mix(0.94, 0.80 + 0.20 * smoothstep(0.25, 0.6, stub), near), 0.995, dark);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(gtHairRoot, gtHairMain, 0.45) * (0.62 + 0.60 * stub), gtScalpIs);
  gtPaintHeight += (stub - 0.5) * 0.0006 * gtScalpIs * near;

  if (gtBrow.w > 0.0 && vGtRest.z > 0.05) {
    // An arch from the nose outward.
    float along = (at.x - gtBrow.x) / (gtBrow.y - gtBrow.x);
    float middle = gtBrow.z + gtBrow.w * (sin(clamp(along, 0.0, 1.0) * 2.25) - 0.55 * along * along);
    float width = mix(0.0044, 0.0012, smoothstep(0.25, 1.05, along)) * smoothstep(-0.12, 0.12, along);
    float hairs = hrNoise(vec2(at.x * 900.0 + at.y * 1500.0, at.y * 500.0 - at.x * 900.0));
    float off = abs(at.y - middle) - width + (hairs - 0.5) * 0.0022 * near;
    diffuseColor.rgb = mix(diffuseColor.rgb, min(gtBrowColor * 0.7, diffuseColor.rgb * 0.5),
      clamp(0.5 - off / max(0.0012, gtPixel), 0.0, 1.0) * step(along, 1.12) * 0.8);
  } else if (gtBrow.w < 0.0) {
    // Her picture has stubble of its own: outside the hairline it goes back to skin. The two boxes end before the brows.
    if (vScalp.x < 9.0 && ((vScalp.x > -22.0 && (vGtRest.z < 0.07 || vScalp.y > 28.0)) || (vScalp.x > -42.0 && vGtRest.z < 0.045))) {
      float stubble = smoothstep(0.10, 0.62, 1.0 - diffuseColor.g / 0.40);
      vec3 skin = mix(vec3(0.55, 0.285, 0.175), mix(gtHairRoot, gtHairMain, 0.5), 0.12);
      diffuseColor.rgb = mix(diffuseColor.rgb, skin, stubble * (1.0 - on) * 0.9);
    }
    if (vGtRest.z > 0.05 && at.y > gtBrow.x && at.y < gtBrow.y && at.x < gtBrow.z) {
      diffuseColor.rgb = mix(diffuseColor.rgb, gtBrowColor, smoothstep(0.12, 0.55, 1.0 - diffuseColor.g / 0.36) * 0.5);
    }
  }
}
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.95, gtScalpIs);`);
}
