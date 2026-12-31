import * as THREE from "three";
import { isPhone } from "../../../phone/phone-profile";
import { VIEW_MODEL_DEPTH_VERTEX, viewModelDepth } from "../view-model";
import { fxAim, fxGlass, fxQuad, fxSeconds, fxTime, InstanceRing } from "./instance-ring";

/**
 * Thin smoke from a gun that has fired for a while: a thread of small puffs let go one after the
 * other, which rise, curl and are gone in a second. It keeps out of the middle of the screen, and
 * further with the sight up; then it is weaker as well and goes off to the side (gun-leavings.ts).
 */

const MOST = isPhone ? 40 : 80;
const LIVES_S = 1.05;

const ring = new InstanceRing(fxQuad, MOST, ["fxAt", "fxDrift", "fxBody"]);

const vertexShader = /* glsl */ `
  attribute vec4 fxAt;
  // How it sets off, and its first size.
  attribute vec4 fxDrift;
  // Seed, opacity, last size, where in the thread's curl it was let go.
  attribute vec4 fxBody;
  uniform float uTime;
  uniform float uAim;
  uniform float uGlass;
  uniform float gtViewModelDepth;
  varying vec2 vAt;
  varying vec3 vPuff;
  void main() {
    float t = (uTime - fxAt.w) / ${LIVES_S.toFixed(2)};
    if (t < 0.0 || t >= 1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float age = uTime - fxAt.w;
    // The push is soon gone, the warm air goes on up.
    vec3 at = fxAt.xyz + fxDrift.xyz * (1.0 - exp(-3.0 * age)) / 3.0;
    at.y += 0.24 * age + 0.1 * age * age;
    float curl = fxBody.w * 5.0 + age * 2.6;
    at.xz += vec2(sin(curl), cos(curl * 0.83 + 1.0)) * 0.035 * smoothstep(0.1, 0.9, t);
    vec4 view = viewMatrix * vec4(at, 1.0);
    vec4 middle = projectionMatrix * view;
    float off = length(middle.xy / max(middle.w, 1e-4) * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0));
    // Nothing of it before what one looks at.
    float clear = smoothstep(mix(0.06, max(0.2, uGlass + 0.04), uAim), mix(0.2, max(0.42, uGlass + 0.25), uAim), off);
    float size = mix(fxDrift.w, fxBody.z, sqrt(t));
    float turn = fxBody.x * 6.2832 + age * (fxBody.x - 0.5) * 2.0;
    vec2 corner = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy;
    view.xy += corner * size;
    vAt = position.xy;
    // Close to the eye it would be a veil.
    vPuff = vec3(fxBody.x, fxBody.y * smoothstep(0.0, 0.08, t) * pow(1.0 - t, 1.4) * clear * smoothstep(0.12, 0.35, -view.z) * (1.0 - 0.45 * uAim), t);
    gl_Position = projectionMatrix * view;
    float inScene = gl_Position.z;
    ${VIEW_MODEL_DEPTH_VERTEX}
    gl_Position.z = mix(inScene, gl_Position.z, 1.0 - smoothstep(0.8, 1.2, -view.z));
  }
`;

const fragmentShader = /* glsl */ `
  varying vec2 vAt;
  varying vec3 vPuff;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + vPuff.x * 53.7) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = p - i;
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    float r = length(vAt);
    float shape = pow(max(1.0 - r, 0.0), 1.3) * (0.4 + 1.1 * noise(vAt * 2.2 + 3.0));
    float alpha = vPuff.y * shape;
    if (alpha < 0.004) discard;
    // Bluish grey: darker than the sky and the sand, so it shows on both.
    gl_FragColor = vec4(mix(vec3(0.3, 0.32, 0.35), vec3(0.5, 0.52, 0.55), vPuff.z), alpha);
    #include <colorspace_fragment>
  }
`;

const material = new THREE.ShaderMaterial({
  name: "gun-smoke",
  uniforms: { uTime: fxTime, uAim: fxAim, uGlass: fxGlass, gtViewModelDepth: viewModelDepth },
  vertexShader,
  fragmentShader,
  transparent: true,
  depthWrite: false,
});

export const gunSmoke = { ring, material };

/** One puff of the thread. `strength` 0 to 1. */
export function letSmokeOut(at: THREE.Vector3, drift: THREE.Vector3, strength: number, nowMs: number): void {
  const i = ring.claim(nowMs + LIVES_S * 1000);
  const { array } = ring;
  at.toArray(array, i);
  array[i + 3] = fxSeconds(nowMs);
  drift.toArray(array, i + 4);
  array[i + 7] = 0.006;
  array[i + 8] = Math.random();
  array[i + 9] = 0.42 * strength;
  array[i + 10] = 0.042 + 0.02 * Math.random();
  array[i + 11] = fxSeconds(nowMs);
}
