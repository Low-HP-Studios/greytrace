import * as THREE from "three";
import { getWeapon, type WeaponId } from "../../../weapons/catalog";
import { fxAim, fxQuad, fxSeconds, fxTime, InstanceRing } from "./instance-ring";

/**
 * Tracers: a streak that shoots out of the drawn muzzle and flies to the impact.
 * It is bright at its front and dies away behind it, and it lets go of the
 * muzzle after a moment, so there is never a solid line across the view and
 * the gun can turn freely under it. In daylight a faint glow
 * drowns in the bright sky and pale sand, so the streak carries its own
 * contrast: a hot, nearly white core in a deep orange edge. The quad is a
 * ribbon that faces the camera and never gets thinner than a few pixels.
 */

const MAX_TRACERS = 48;
/** Shorter flights are over before they can be seen. */
const MIN_DISTANCE = 4;
/** The streak drawn in the frame of the shot, metres from the muzzle. */
const FIRST_REACH = 11;
const SPEED = 420;
/** The tail stays on the muzzle this long: about two frames at 60 fps. */
const HOLD_S = 0.026;
/** Behind its front the streak loses most of its light over this many metres. */
const GLOW_LENGTH = 14;
/** Past this the eye has lost it (a shot into the sky never lands). */
const MAX_FLIGHT = 130;

const vertexShader = /* glsl */ `
  attribute vec4 fxFrom; // xyz, start time
  attribute vec4 fxTo;   // xyz, brightness
  uniform float uTime;
  varying float vBehind;
  varying float vMetres;
  varying float vAcross;
  varying float vBright;
  varying vec2 vScreen;
  void main() {
    vec3 way = fxTo.xyz - fxFrom.xyz;
    float distance = length(way);
    float age = uTime - fxFrom.w;
    float front = ${FIRST_REACH.toFixed(1)} + age * ${SPEED.toFixed(1)};
    float head = min(front, distance);
    float tail = max(age - ${HOLD_S}, 0.0) * ${SPEED.toFixed(1)};
    if (age < 0.0 || tail >= min(distance, ${MAX_FLIGHT.toFixed(1)})) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vMetres = mix(tail, head, position.y * 0.5 + 0.5);
    vBehind = front - vMetres;
    vAcross = position.x;
    vBright = fxTo.w * (1.0 - smoothstep(70.0, ${MAX_FLIGHT.toFixed(1)}, tail));
    vec4 center = modelViewMatrix * vec4(fxFrom.xyz + way / distance * vMetres, 1.0);
    vec3 axis = normalize((modelViewMatrix * vec4(way, 0.0)).xyz);
    vec3 across = cross(axis, center.xyz);
    float size = length(across);
    across = size > 1e-6 ? across / size : vec3(1.0, 0.0, 0.0);
    // At least about 1.7 px to each side on a 1080-line screen.
    float halfWidth = max(0.005, -center.z * 0.0031 / projectionMatrix[1][1]);
    gl_Position = projectionMatrix * vec4(center.xyz + across * position.x * halfWidth, 1.0);
    vScreen = gl_Position.xy / gl_Position.w * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  varying float vBehind;
  varying float vMetres;
  varying float vAcross;
  varying float vBright;
  varying vec2 vScreen;
  uniform float uAim;
  void main() {
    float across = abs(vAcross);
    vec3 color = mix(vec3(1.0, 0.9, 0.62), vec3(0.87, 0.16, 0.004), smoothstep(0.2, 0.6, across));
    float alpha = (1.0 - smoothstep(0.65, 1.0, across))
      * smoothstep(0.0, 0.5, vMetres)
      * exp(-vBehind / ${GLOW_LENGTH.toFixed(1)})
      * vBright
      // While aiming the target is in the middle, and the streak ends there.
      * mix(1.0, 0.8 * smoothstep(0.05, 0.32, length(vScreen)), uAim);
    alpha = min(alpha, 0.95);
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

const material = new THREE.ShaderMaterial({
  uniforms: { uTime: fxTime, uAim: fxAim },
  vertexShader,
  fragmentShader,
  transparent: true,
  depthWrite: false,
  fog: false,
  toneMapped: false,
  side: THREE.DoubleSide,
});

const ring = new InstanceRing(fxQuad, MAX_TRACERS, ["fxFrom", "fxTo"]);

export const tracers = { ring, material };

export function spawnTracer(id: WeaponId, from: THREE.Vector3, to: THREE.Vector3, nowMs: number): void {
  const distance = from.distanceTo(to);
  if (distance < MIN_DISTANCE) return;
  const flightMs = (Math.min(distance, MAX_FLIGHT) / SPEED + HOLD_S) * 1000;
  const i = ring.claim(nowMs + flightMs);
  const { array } = ring;
  from.toArray(array, i);
  array[i + 3] = fxSeconds(nowMs);
  to.toArray(array, i + 4);
  // Eight pellets together must not turn into a bright fan.
  array[i + 7] = getWeapon(id).pellets ? 0.7 : id === "hush" ? 0.8 : 1.5;
}
