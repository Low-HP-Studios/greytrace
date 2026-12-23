import type * as THREE from "three";

/**
 * Keeps thin lines painted across the range whole at any distance. Seen from
 * eye height a stripe far down the range is thinner than one rendered pixel;
 * drawn as plain geometry without antialiasing it breaks into dashes that slide
 * as the player turns. So a line's quad is only a carrier, padded past the
 * stripe by a few pixels, and the fragment shader works out how much of the
 * pixel the stripe covers. A stripe under MIN_LINE_PIXELS deep is drawn that
 * deep, growing away from the player: its near edge stays at the true distance.
 *
 * `linePaint` per vertex: the stripe's far and near z, and which edge the vertex
 * is on (-1 far, 1 near). 0 marks an ordinary marking, drawn as it is.
 */

const MIN_LINE_PIXELS = 1.3;
/** Padding is sized for a frame this many rows high; fewer rows need more of it. */
const PADDING_ROWS = 400;
/** Lines are cut into pieces this long, so padding for the far ends stays there. */
export const LINE_SEGMENT_M = 5;

export function patchLinePaint(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
attribute vec3 linePaint;
varying vec3 vLinePaint;`,
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
if (linePaint.z != 0.0) {
  // Depth of ground under one pixel here: distance squared over eye height and focal length.
  vec3 toEye = cameraPosition - transformed;
  float eyeHeight = max(abs(toEye.y), 0.3);
  float pixelDepth = dot(toEye, toEye) / (eyeHeight * projectionMatrix[1][1] * ${(PADDING_ROWS / 2).toFixed(1)});
  // The far side also has to hold the minimum depth.
  transformed.z += min(pixelDepth, 40.0) * (linePaint.z < 0.0 ? -2.0 : 1.0);
}
vLinePaint = vec3(linePaint.xy - transformed.z, linePaint.z == 0.0 ? 0.0 : 1.0);`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vLinePaint;")
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
{
  float pixelDepth = max(length(vec2(dFdx(vLinePaint.y), dFdy(vLinePaint.y))), 1e-5);
  float nearEdge = vLinePaint.y;
  float farEdge = min(vLinePaint.x, nearEdge - pixelDepth * ${MIN_LINE_PIXELS.toFixed(1)});
  float covered = clamp(nearEdge / pixelDepth + 0.5, 0.0, 1.0) - clamp(farEdge / pixelDepth + 0.5, 0.0, 1.0);
  diffuseColor.a *= mix(1.0, covered, vLinePaint.z);
}`,
    );
}
