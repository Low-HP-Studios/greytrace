import type * as THREE from "three";
import { GLOVE_GLSL, type GloveUniforms } from "./gloves";
import { SUIT_GLSL, SUIT_PARTS, SUIT_VERTEX, SUIT_VERTEX_NORMAL, SUIT_VERTEX_PARS, suitPartsGlsl, suitProgramOf, type SuitUniforms } from "../../suits/suit-shader";

/**
 * Cloth painted in code over the player's own body: the range suit
 * (suits/suit-shader.ts) and over it the gloves (gloves.ts). Both are worked
 * out in the rest pose, so they sit still on the moving body. This is the one
 * place that patches the fragment shader of a body material.
 */

/** Edges and lines take their softness from `gtPixel`, the size of a pixel on the body in metres. */
const PARS = /* glsl */ `
varying vec3 vGtRest;
varying vec3 vGtRestNormal;
/** What the cloth does to the surface: how much of it is cloth, its roughness, its relief in metres. */
float gtPaintOn, gtPaintRough, gtPaintHeight, gtPixel;

float gtEdge(float d) { return clamp(0.5 - d / max(fwidth(d), 1e-6), 0.0, 1.0); }
// A line of half this width (metres) where d is 0; it fades instead of flickering when it gets finer than a pixel.
float gtLine(float d, float halfWidth) {
  float pixel = max(fwidth(d), 1e-6);
  return clamp(0.5 - (abs(d) - halfWidth) / pixel, 0.0, 1.0) * min(1.0, 2.0 * halfWidth / pixel);
}
// Distance to a box with round corners; inside negative.
float gtBox(vec2 p, vec2 size, float r) {
  vec2 q = abs(p) - size + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// Where two shapes overlap, the corner between them rounded by r.
float gtBoth(float a, float b, float r) {
  float h = max(r - abs(a - b), 0.0);
  return max(a, b) + h * h * 0.25 / r;
}
vec3 gtPaintNormal(vec3 at, vec3 n, float facing) {
  vec3 dx = dFdx(at), dy = dFdy(at);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1) * facing;
  vec3 slope = sign(det) * (dFdx(gtPaintHeight) * r1 + dFdy(gtPaintHeight) * r2);
  return normalize(abs(det) * n - slope);
}`;

/** The key of the compiled program: it differs by the parts of the suit it holds, and the gloves are only on the arms. */
export function clothProgramKey(suit: SuitUniforms, gloves: GloveUniforms | null): string {
  return `cloth-${suitProgramOf(suit.gtSuitPart.value)}${gloves ? "-gloves" : ""}`;
}

/** Adds the suit, and on the arms the gloves, to a body material's shader. */
export function paintCloth(
  shader: THREE.WebGLProgramParametersWithUniforms,
  suit: SuitUniforms,
  gloves: GloveUniforms | null,
): void {
  const parts = suitPartsGlsl(suitProgramOf(suit.gtSuitPart.value));
  Object.assign(shader.uniforms, suit, gloves);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${parts}\nvarying vec3 vGtRest;\nvarying vec3 vGtRestNormal;${SUIT_VERTEX_PARS}`)
    .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>${SUIT_VERTEX_NORMAL}\nvGtRestNormal = objectNormal;`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>${SUIT_VERTEX}\nvGtRest = transformed;`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${parts}\n${PARS}\n${SUIT_GLSL}\n${gloves ? GLOVE_GLSL : ""}`)
    .replace("#include <map_fragment>", `#include <map_fragment>
gtPaintOn = 0.0;
gtPaintRough = 0.9;
gtPaintHeight = 0.0;
gtPixel = max(max(length(dFdx(vGtRest)), length(dFdy(vGtRest))), 1e-6);
diffuseColor.rgb = gtSuit(diffuseColor.rgb);
${gloves ? "diffuseColor.rgb = gtGlove(diffuseColor.rgb);" : ""}`)
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, gtPaintRough, gtPaintOn);")
    // Cloth hides the skin's own relief; the folds of a shirt, of shorts and of an outfit are the cloth's.
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
#ifndef GT_FOLDS
normal = normalize(mix(normal, nonPerturbedNormal, gtPaintOn));
#endif
// Between the toes the shoe's surface lies in folds: some of its triangles show their back.
float gtFacing = gtSuitPattern >= 0 && gsIs(${SUIT_PARTS.shoes}) ? faceDirection : 1.0;
normal = gtPaintNormal(-vViewPosition, normal * gtFacing, faceDirection * gtFacing);`);
}
