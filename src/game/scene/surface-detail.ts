import type * as THREE from "three";
import { getWearTexture, WEAR_TILE_M } from "./wear-texture";

/**
 * What work and years leave on a surface, for the blocks of all maps
 * (block-material.ts) and the halls of the range (hall/hall-shader.ts): lines
 * that are never thinner than a pixel, screw heads, old bullet marks, scratches
 * and chips. All of it goes by metres on the face and fades with distance
 * instead of flickering.
 */
export const DETAIL_GLSL = /* glsl */ `
  uniform sampler2D uWear;

  // How much of a pixel a line of half width w covers, d metres from its middle.
  float detailLine(float d, float w, float pixel) {
    float drawn = max(w, pixel * 0.6);
    return (1.0 - smoothstep(drawn - pixel * 0.5, drawn + pixel * 0.5, d)) * w / drawn;
  }
  vec4 detailHash(vec2 p) {
    vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099) + 0.37);
    q += dot(q, q.wzxy + 33.33);
    return fract((q.xxyz + q.yzzw) * q.zywx);
  }
  // A screw head "from" its middle: x darkens (its rim and slot), y lifts (its top).
  vec2 detailScrew(vec2 from, float radius, float pixel) {
    float d = length(from);
    float near = min(1.0, radius * 1.4 / pixel);
    float turn = 0.7071 * abs(from.x + from.y);
    float slot = (1.0 - smoothstep(radius * 0.1, radius * 0.24, turn)) * step(d, radius * 0.72);
    float rim = detailLine(abs(d - radius), radius * 0.2, pixel);
    float top = 1.0 - smoothstep(radius - pixel, radius + pixel * 0.3, d);
    return vec2(max(rim * 0.75, slot * 0.7), top) * near;
  }
  // An old bullet mark: x is the pit, y the bright metal or bare stone round it. "share": of the squares of 36 cm that have one.
  vec2 detailScar(vec2 metres, float share, float pixel) { // of all sizes from 7 to 15 mm
    vec2 cell = floor(metres / 0.36);
    vec4 h = detailHash(cell);
    if (h.z > share) return vec2(0.0);
    vec2 from = metres - (cell + 0.2 + 0.6 * h.xy) * 0.36;
    float radius = mix(0.007, 0.015, h.w * h.w);
    float d = length(from) * (1.0 + 0.16 * sin(atan(from.y, from.x) * 5.0 + h.w * 40.0));
    float near = min(1.0, radius * 2.0 / pixel);
    float pit = 1.0 - smoothstep(radius * 0.55, radius, d);
    float rim = smoothstep(radius * 0.7, radius, d) * (1.0 - smoothstep(radius * 1.1, radius * 2.1, d));
    return vec2(pit, rim) * near;
  }
  // Chips lie where things knock against: along edges, and here and there in heaps. "chips" from detailWear, "where" 0 to 1.
  float detailChips(float chips, float where) {
    return smoothstep(0.44, 0.52, chips * (0.12 + 0.88 * where));
  }
  // x: scratches, y: chips, both 0 to 1.
  vec2 detailWear(vec2 metres) {
    return texture2D(uWear, metres * ${(1 / WEAR_TILE_M).toFixed(4)}).rg;
  }
`;

export function addDetailUniforms(uniforms: Record<string, THREE.IUniform>) {
  uniforms.uWear = { value: getWearTexture() };
}
