import * as THREE from "three";
import { fxQuad, fxSeconds, fxTime, InstanceRing } from "./instance-ring";
import type { BulletSurface } from "./bullet-surface";

/**
 * Bullet marks, drawn by the shader per surface: a chipped hole in concrete,
 * a small crater in sand, a bright-rimmed dent in metal. Each one fades by
 * itself at the end of its life.
 *
 * A mark lies exactly on the surface (no gap to see from the side). Only its
 * depth is pulled towards the camera, by a little more than the depth buffer
 * can tell apart at that distance, so it never flickers. It is cut off at the
 * edges of the face it is on, also at the sloped one of a ramp's side, so nothing
 * hangs over a corner. A mesh with raised
 * parts on its face (the switch plates) says how high they stand in
 * `userData.bulletMarkLift`, in metres, and its marks are drawn over them.
 */

/** Enough for the fastest gun: about 145 shots in one mark's life. */
const MAX_MARKS = 192;
const FADE_S = 1.6;
/** No cut: the sand is one endless floor. */
const NO_EDGE = 1e3;

type MarkStyle = { kind: number; radius: number; life: number };
const STYLES: Record<Exclude<BulletSurface, "water">, MarkStyle> = {
  concrete: { kind: 0, radius: 0.085, life: 8 },
  // Loose sand slides back in.
  sand: { kind: 1, radius: 0.11, life: 5 },
  metal: { kind: 2, radius: 0.042, life: 8 },
};

const vertexShader = /* glsl */ `
  attribute vec4 fxAt;     // xyz, start time
  attribute vec4 fxNormal; // xyz, shape seed
  attribute vec4 fxEdge;   // the face around the mark: min and max across, min and max up
  attribute vec4 fxMark;   // kind, radius, life, height of raised parts on the face
  attribute vec4 fxSlope;  // a sloped edge: the way out of it across and up, how far it is
  uniform float uTime;
  varying vec2 vAt;
  varying float vFade;
  varying float vKind;
  varying float vSeed;
  varying float vInside;
  void main() {
    float age = uTime - fxAt.w;
    if (age < 0.0 || age >= fxMark.z) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    // The same axes as faceEdges() below.
    vec3 n = fxNormal.xyz;
    vec3 across = normalize(abs(n.y) > 0.9 ? vec3(1.0, 0.0, 0.0) - n * n.x : cross(vec3(0.0, 1.0, 0.0), n));
    vec3 up = cross(n, across);
    vec2 at = clamp(position.xy * fxMark.y, fxEdge.xz, fxEdge.yw);
    vAt = at / fxMark.y;
    vInside = fxSlope.z - dot(at, fxSlope.xy);
    vKind = fxMark.x;
    vSeed = fxNormal.w;
    vFade = 1.0 - smoothstep(fxMark.z - ${FADE_S.toFixed(1)}, fxMark.z, age);
    vec4 view = modelViewMatrix * vec4(fxAt.xyz + across * at.x + up * at.y, 1.0);
    gl_Position = projectionMatrix * view;
    // Depth only: a few steps of a 24-bit depth buffer nearer.
    float near = projectionMatrix[3][2] / (projectionMatrix[2][2] - 1.0);
    float lift = 0.002 + 4.0 * view.z * view.z / (near * 16777216.0);
    // Along the line of sight a raised part is further off the face the flatter one looks at it.
    lift += fxMark.w / max(0.08, abs(dot(normalize(view.xyz), normalize((viewMatrix * vec4(n, 0.0)).xyz))));
    vec4 lifted = projectionMatrix * vec4(view.xyz * (1.0 - lift / length(view.xyz)), 1.0);
    gl_Position.z = lifted.z / lifted.w * gl_Position.w;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec2 vAt;
  varying float vFade;
  varying float vKind;
  varying float vSeed;
  varying float vInside; // metres to the sloped edge

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + vSeed * 57.3) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
  }

  void main() {
    if (vInside < 0.0) discard;
    vec2 p = vAt;
    float r = length(p);
    // Ragged outlines: the radius wanders around the circle.
    vec2 around = p / max(r, 1e-3);
    float ragged = noise(around * 2.2 + 5.0) - 0.5 + 0.5 * (noise(around * 6.0 + 9.0) - 0.5);
    float dark;  // hole and soot
    float light; // freshly broken surface
    vec3 lightColor;
    vec3 darkColor = vec3(0.012, 0.011, 0.01);
    // Size of a pixel on the mark (1 is its radius).
    float pixel = max(length(dFdx(vAt)), length(dFdy(vAt)));
    if (vKind < 0.5) {
      float chip = 1.0 - smoothstep(0.5, 0.62, r + ragged * 0.45);
      float hole = 1.0 - smoothstep(0.2, 0.32, r + ragged * 0.16);
      float soot = 0.3 * exp(-r * r * 5.0);
      // The lower lip of the chip is in shade.
      float shade = 0.4 * chip * smoothstep(0.1, -0.45, -p.y);
      dark = max(max(hole * 0.92, soot), shade);
      light = chip * (1.0 - hole) * 0.6;
      lightColor = vec3(0.72, 0.7, 0.66);
    } else if (vKind < 1.5) {
      float rim = exp(-pow((r + ragged * 0.2 - 0.58) * 6.0, 2.0));
      float pit = 1.0 - smoothstep(0.12, 0.56, r + ragged * 0.2);
      dark = pit * 0.72;
      darkColor = vec3(0.1, 0.066, 0.034);
      light = rim * 0.75;
      lightColor = vec3(0.86, 0.76, 0.58);
    } else {
      float hole = 1.0 - smoothstep(0.22, 0.36, r);
      float ring = (1.0 - smoothstep(0.42, 0.62, r + ragged * 0.1)) * (1.0 - hole);
      dark = hole * 0.9;
      light = ring * 0.5;
      lightColor = vec3(0.45, 0.46, 0.48);
    }
    // Too far off for its details to land on whole pixels: a soft grey spot,
    // or the hole would sparkle with every step.
    float away = smoothstep(0.12, 0.5, pixel);
    dark = mix(dark, 0.5 * exp(-r * r * 3.5), away);
    light *= 1.0 - away;
    float alpha = max(dark, light);
    if (alpha < 0.004) discard;
    vec3 color = mix(lightColor, darkColor, clamp(dark / max(dark + light, 1e-3), 0.0, 1.0));
    gl_FragColor = vec4(color, alpha * vFade * (1.0 - smoothstep(0.85, 1.0, r)));
    #include <colorspace_fragment>
  }
`;

const material = new THREE.ShaderMaterial({
  uniforms: { uTime: fxTime },
  vertexShader,
  fragmentShader,
  transparent: true,
  depthWrite: false,
  fog: false,
  toneMapped: false,
});

const ring = new InstanceRing(fxQuad, MAX_MARKS, ["fxAt", "fxNormal", "fxEdge", "fxMark", "fxSlope"]);

export const bulletMarks = { ring, material };

const _across = new THREE.Vector3();
const _up = new THREE.Vector3();
const _corner = new THREE.Vector3();
const _edges = [0, 0, 0, 0];
/** Which way is out of the sloped edge, across and up, and how far it is. */
const _slope = [0, 0, NO_EDGE];
/** The triangle that was hit and up to two beside it: across, up and off the face for each corner. */
const _corners = new Float32Array(3 * 3 * 3);
const TOUCH = 1e-3;

function readTriangle(slot: number, a: number, b: number, c: number, point: THREE.Vector3, normal: THREE.Vector3, object: THREE.Mesh): void {
  const position = object.geometry.getAttribute("position");
  for (let i = 0; i < 3; i += 1) {
    _corner.fromBufferAttribute(position, i === 0 ? a : i === 1 ? b : c).applyMatrix4(object.matrixWorld).sub(point);
    const at = (slot * 3 + i) * 3;
    _corners[at] = _corner.dot(_across);
    _corners[at + 1] = _corner.dot(_up);
    _corners[at + 2] = _corner.dot(normal);
  }
}

/** Corner `corner` (0 to 8) is one of the triangle in `slot`. */
function isCornerOf(corner: number, slot: number): boolean {
  for (let i = slot * 3; i < slot * 3 + 3; i += 1) {
    let gap = 0;
    for (let k = 0; k < 3; k += 1) gap = Math.max(gap, Math.abs(_corners[corner * 3 + k] - _corners[i * 3 + k]));
    if (gap < TOUCH) return true;
  }
  return false;
}

/** The triangle in `slot` goes on where the one that was hit ends, on the same face. */
function goesOn(slot: number): boolean {
  let shared = 0;
  for (let i = slot * 3; i < slot * 3 + 3; i += 1) {
    if (Math.abs(_corners[i * 3 + 2]) > TOUCH) return false;
    if (isCornerOf(i, 0)) shared += 1;
  }
  return shared === 2;
}

/**
 * How far the face reaches from `point`, across and up, and where its sloped
 * edge is, if it has one. The faces a bullet can meet are one triangle or two:
 * rectangles, and the upright sides of ramps.
 */
function faceEdges(point: THREE.Vector3, normal: THREE.Vector3, face: THREE.Face, object: THREE.Mesh): void {
  if (Math.abs(normal.y) > 0.9) _across.set(1, 0, 0).addScaledVector(normal, -normal.x).normalize();
  else _across.set(0, 1, 0).cross(normal).normalize();
  _up.crossVectors(normal, _across);
  readTriangle(0, face.a, face.b, face.c, point, normal, object);
  let count = 1;
  // The other half of the face is written next to this one.
  if (!object.geometry.index) {
    const { count: corners } = object.geometry.getAttribute("position");
    for (const start of [face.a - 3, face.a + 3]) {
      if (start < 0 || start + 2 >= corners) continue;
      readTriangle(count, start, start + 1, start + 2, point, normal, object);
      if (goesOn(count)) count += 1;
    }
  }
  _edges[0] = _edges[2] = Infinity;
  _edges[1] = _edges[3] = -Infinity;
  _slope[0] = _slope[1] = 0;
  _slope[2] = NO_EDGE;
  for (let i = 0; i < count * 3; i += 1) {
    const across = _corners[i * 3];
    const up = _corners[i * 3 + 1];
    _edges[0] = Math.min(_edges[0], across);
    _edges[1] = Math.max(_edges[1], across);
    _edges[2] = Math.min(_edges[2], up);
    _edges[3] = Math.max(_edges[3], up);
    // The edge from this corner to the next: sloped, and nothing of the face behind it.
    const slot = Math.floor(i / 3);
    const next = slot * 3 + ((i + 1) % 3);
    const wayAcross = _corners[next * 3] - across;
    const wayUp = _corners[next * 3 + 1] - up;
    if (Math.abs(wayAcross) < TOUCH || Math.abs(wayUp) < TOUCH) continue;
    let inside = false;
    for (let other = 0; other < count && !inside; other += 1) inside = other !== slot && isCornerOf(i, other) && isCornerOf(next, other);
    // Of an indexed mesh only the one triangle is known: its diagonal may be the middle of a rectangle.
    if (inside || object.geometry.index) continue;
    const length = Math.hypot(wayAcross, wayUp);
    const third = slot * 3 + ((i + 2) % 3);
    let outAcross = wayUp / length;
    let outUp = -wayAcross / length;
    if ((_corners[third * 3] - across) * outAcross + (_corners[third * 3 + 1] - up) * outUp > 0) {
      outAcross = -outAcross;
      outUp = -outUp;
    }
    _slope[0] = outAcross;
    _slope[1] = outUp;
    _slope[2] = across * outAcross + up * outUp;
  }
}

export function spawnBulletMark(
  surface: Exclude<BulletSurface, "water">,
  point: THREE.Vector3,
  normal: THREE.Vector3,
  face: THREE.Face | null | undefined,
  object: THREE.Object3D | undefined,
  nowMs: number,
): void {
  const style = STYLES[surface];
  const i = ring.claim(nowMs + style.life * 1000);
  const { array } = ring;
  point.toArray(array, i);
  array[i + 3] = fxSeconds(nowMs);
  normal.toArray(array, i + 4);
  array[i + 7] = Math.random();
  if (surface !== "sand" && face && (object as THREE.Mesh | undefined)?.isMesh) {
    faceEdges(point, normal, face, object as THREE.Mesh);
    array[i + 8] = _edges[0];
    array[i + 9] = _edges[1];
    array[i + 10] = _edges[2];
    array[i + 11] = _edges[3];
    array[i + 16] = _slope[0];
    array[i + 17] = _slope[1];
    array[i + 18] = _slope[2];
  } else {
    array[i + 8] = array[i + 10] = -NO_EDGE;
    array[i + 9] = array[i + 11] = NO_EDGE;
    array[i + 16] = array[i + 17] = 0;
    array[i + 18] = NO_EDGE;
  }
  array[i + 12] = style.kind;
  array[i + 13] = style.radius * (0.85 + Math.random() * 0.3);
  array[i + 14] = style.life;
  array[i + 15] = (object?.userData.bulletMarkLift as number | undefined) ?? 0;
}
