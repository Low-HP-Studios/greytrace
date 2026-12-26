import * as THREE from "three";
import { TARGET_PALETTES } from "../../../settings/target-colors";
import type { TargetColor } from "../../../types";
import type { BulletSurface } from "./bullet-surface";
import { fxQuad, fxSeconds, fxTime, InstanceRing } from "./instance-ring";

/**
 * What flies off a hit: soft puffs (dust), solid bits (sand grains, concrete
 * chips) and streaks along their own flight (sparks, and the drops in the
 * suit's bright colour when a body is hit), and the burst of light of a drone
 * that breaks. All in one draw call; their whole flight is worked out by the
 * shader from the moment of the hit.
 */

/** The fastest gun at a wall keeps about 130 alive; one shotgun shot starts 72. */
const MAX_PARTICLES = 512;

const PUFF = 0;
const BIT = 1;
const STREAK = 2;
const BURST = 3;

const vertexShader = /* glsl */ `
  attribute vec4 fxAt;     // xyz, start time
  attribute vec4 fxFlight; // velocity xyz, life
  attribute vec4 fxBody;   // size at the start, size at the end, fall, air drag
  attribute vec4 fxColor;  // rgb, opacity
  attribute vec4 fxShape;  // kind, length (bits: times the width, streaks: seconds of flight), seed, glow
  uniform float uTime;
  varying vec2 vAt;
  varying vec4 vColor;
  varying vec3 vShape;
  void main() {
    float age = uTime - fxAt.w;
    if (age < 0.0 || age >= fxFlight.w) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = age / fxFlight.w;
    float slowed = exp(-fxBody.w * age);
    vec3 at = fxAt.xyz + fxFlight.xyz * (1.0 - slowed) / fxBody.w;
    // Nothing falls through the sand; the drops of the pans' water start below it.
    at.y = max(fxAt.y < -0.02 ? fxAt.y : 0.01, at.y - 0.5 * fxBody.z * age * age);
    vec4 view = modelViewMatrix * vec4(at, 1.0);
    float size = mix(fxBody.x, fxBody.y, sqrt(t));
    float longer = fxShape.y;
    if (fxShape.x > 0.5 && fxShape.x < 1.5) {
      // A bit that flies past the eye stays a crumb: never more than this
      // share of the view, long ones no longer either.
      float screen = -view.z / projectionMatrix[1][1];
      size = min(size, 0.022 * mix(0.4, 1.0, fract(fxShape.z * 7.3)) * screen);
      longer = min(longer, 0.04 * screen / size);
    }

    vec2 along;
    float len = size;
    if (fxShape.x > 1.5 && fxShape.x < 2.5) {
      vec3 flight = fxFlight.xyz * slowed - vec3(0.0, fxBody.z * age, 0.0);
      vec2 streak = (modelViewMatrix * vec4(flight, 0.0)).xy * fxShape.y * (1.0 - t);
      float reach = length(streak);
      along = reach > 1e-5 ? streak / reach : vec2(0.0, 1.0);
      len += reach * 0.5;
    } else {
      float turn = fxShape.z * 6.2832 + (fxShape.x > 0.5 ? (fxShape.z - 0.5) * 40.0 * age : 0.0);
      along = vec2(cos(turn), sin(turn));
      len *= fxShape.x > 0.5 ? longer : 1.0;
    }
    view.xy += along * position.y * len + vec2(along.y, -along.x) * position.x * size;
    gl_Position = projectionMatrix * view;
    if (fxShape.x < 0.5) {
      // Dust is a volume: nearer in depth by its size, so it does not end in a
      // straight line where it meets the wall it came from.
      vec4 nearer = projectionMatrix * vec4(view.xyz * (1.0 - min(0.5, size / max(0.1, length(view.xyz)))), 1.0);
      gl_Position.z = nearer.z / nearer.w * gl_Position.w;
    }

    float fade = fxShape.x < 0.5 ? (1.0 - t) * (1.0 - t) : 1.0 - t * t * t;
    if (fxShape.x > 2.5) fade = 1.0 - t;
    // Dust right in front of the eye would fill the view.
    if (fxShape.x < 0.5) fade *= smoothstep(0.4, 1.4, -view.z);
    else if (fxShape.x < 1.5) fade *= smoothstep(0.25, 0.6, -view.z);
    vAt = position.xy;
    vColor = vec4(fxColor.rgb, fxColor.a * fade);
    vShape = vec3(fxShape.x, fxShape.w, fxShape.z);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uDropEdge;
  varying vec2 vAt;
  varying vec4 vColor;
  varying vec3 vShape; // kind, glow, seed

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + vShape.z * 57.3) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
  }

  void main() {
    float r = length(vAt);
    vec3 color = vColor.rgb;
    float shape;
    if (vShape.x < 0.5) {
      shape = max(1.0 - r, 0.0);
      shape *= shape * (3.0 - 2.0 * shape);
      shape *= 0.45 + 1.1 * noise(vAt * 2.3 + 3.0);
    } else if (vShape.x < 1.5) {
      // A broken crumb: five straight sides, each at its own angle and distance.
      float edge = 0.0;
      for (int k = 0; k < 5; k++) {
        float side = float(k);
        float turn = (side + 0.7 * hash(vec2(side, 1.0))) * 1.2566;
        edge = max(edge, dot(vAt, vec2(cos(turn), sin(turn))) / mix(0.4, 0.85, hash(vec2(side, 2.0))));
      }
      float soft = min(fwidth(edge), 0.6);
      shape = 1.0 - smoothstep(1.0 - soft, 1.0, edge);
      // Its own shade, and a light that falls off across it.
      color *= 0.7 + 0.5 * hash(vec2(7.0, 3.0)) + 0.25 * (noise(vAt * 1.6 + 5.0) - 0.5);
    } else if (vShape.x > 2.5) {
      // Hot in the middle, cooler towards an uneven edge. It cools much faster
      // than it fades: white for a frame, then orange fire that burns away from
      // the edge inwards instead of thinning out over the sky.
      float reach = 0.62 + 0.38 * noise(vAt / max(r, 1e-3) * 2.6 + 3.0);
      float body = pow(max(1.0 - r / reach, 0.0), 1.6);
      float left = vColor.a;
      float heat = body * left * left * left;
      color = mix(vec3(0.8, 0.13, 0.01), mix(vec3(1.0, 0.36, 0.04), color, smoothstep(0.35, 0.85, heat)), smoothstep(0.0, 0.22, heat));
      shape = smoothstep(0.0, 0.45, body - 0.55 * (1.0 - left));
    } else {
      float soft = fwidth(r);
      shape = 1.0 - smoothstep(1.0 - soft, 1.0, r);
      // Drops: a bright core and a dark edge, to show on the suit and on sand.
      if (vShape.y < 0.5) color = mix(color, uDropEdge, smoothstep(0.6, 1.0, r));
      else color = mix(color, vec3(1.0, 0.32, 0.03), smoothstep(0.2, 0.9, r));
    }
    float alpha = vColor.a * shape;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * (1.0 - 0.6 * vShape.y));
  }
`;

const dropEdge = { value: new THREE.Color() };
const material = new THREE.ShaderMaterial({
  uniforms: { uTime: fxTime, uDropEdge: dropEdge },
  vertexShader,
  fragmentShader,
  transparent: true,
  premultipliedAlpha: true,
  depthWrite: false,
  fog: false,
  toneMapped: false,
});

const ring = new InstanceRing(fxQuad, MAX_PARTICLES, ["fxAt", "fxFlight", "fxBody", "fxColor", "fxShape"]);

export const impactParticles = { ring, material };

/** One kind of thing that flies off; numbers in metres and seconds. */
type Spray = {
  kind: number;
  count: number;
  color: THREE.Color;
  opacity: number;
  /** Size at the start and at the end (half the width). */
  size: readonly [number, number];
  /** Bits: length over width. Streaks: seconds of flight they stretch over. */
  length: number;
  speed: number;
  /** How far the directions spread around the normal (0 a line, 1 a half dome). */
  cone: number;
  /** Extra speed straight up. */
  lift: number;
  fall: number;
  drag: number;
  life: number;
  glow: number;
};

function spray(kind: number, count: number, color: string, rest: Omit<Spray, "kind" | "count" | "color">): Spray {
  return { kind, count, color: new THREE.Color(color), ...rest };
}

const SURFACE_SPRAYS: Record<BulletSurface, readonly Spray[]> = {
  sand: [
    // A dark and a pale cloud: on pale sand one alone would not be seen.
    spray(PUFF, 2, "#a88a5c", { opacity: 0.7, size: [0.05, 0.17], length: 1, speed: 1.3, cone: 0.35, lift: 0.6, fall: 1.6, drag: 3, life: 0.42, glow: 0 }),
    spray(PUFF, 3, "#f1e4c8", { opacity: 0.7, size: [0.05, 0.27], length: 1, speed: 1.9, cone: 0.35, lift: 0.7, fall: 1, drag: 3, life: 0.6, glow: 0 }),
    spray(BIT, 7, "#8f7248", { opacity: 1, size: [0.01, 0.007], length: 1.2, speed: 2.8, cone: 0.45, lift: 0.8, fall: 9, drag: 1, life: 0.5, glow: 0 }),
  ],
  water: [
    // A narrow white column, a low ring of spray, and drops that fall back.
    spray(PUFF, 5, "#f8fdfd", { opacity: 0.95, size: [0.04, 0.16], length: 1, speed: 3.2, cone: 0.12, lift: 0.8, fall: 8, drag: 2, life: 0.5, glow: 0 }),
    spray(PUFF, 3, "#e4f1f1", { opacity: 0.8, size: [0.05, 0.17], length: 1, speed: 0.9, cone: 0.9, lift: 0.1, fall: 2, drag: 3, life: 0.4, glow: 0 }),
    spray(BIT, 10, "#ffffff", { opacity: 1, size: [0.016, 0.009], length: 1.3, speed: 3.2, cone: 0.4, lift: 0.8, fall: 9, drag: 0.8, life: 0.55, glow: 0 }),
  ],
  concrete: [
    spray(PUFF, 3, "#e4e2dc", { opacity: 0.72, size: [0.05, 0.24], length: 1, speed: 1.3, cone: 0.55, lift: 0.1, fall: 0.5, drag: 3.4, life: 0.6, glow: 0 }),
    spray(BIT, 6, "#77756f", { opacity: 1, size: [0.015, 0.011], length: 1.3, speed: 2.8, cone: 0.8, lift: 0.4, fall: 9, drag: 1, life: 0.5, glow: 0 }),
  ],
  metal: [
    spray(STREAK, 8, "#fff0c0", { opacity: 1, size: [0.007, 0.004], length: 0.022, speed: 6, cone: 0.9, lift: 0.6, fall: 9, drag: 2.5, life: 0.26, glow: 1 }),
    spray(PUFF, 1, "#ffd9a0", { opacity: 0.9, size: [0.05, 0.07], length: 1, speed: 0.01, cone: 0, lift: 0, fall: 0, drag: 1, life: 0.06, glow: 1 }),
  ],
};

/** A small burst of the suit's colour and a few drops; white is replaced by the suit colour. */
const bodyHit = (drops: number, speed: number, cone: number, size: number, life: number): readonly Spray[] => [
  spray(PUFF, 2, "#ffffff", { opacity: 0.6, size: [size * 3, size * 10], length: 1, speed: speed * 0.45, cone, lift: 0.2, fall: 1, drag: 4, life: life * 0.6, glow: 0 }),
  spray(STREAK, drops, "#ffffff", { opacity: 0.95, size: [size, size * 0.4], length: 0.035, speed, cone, lift: 0.8, fall: 6, drag: 1.8, life, glow: 0 }),
];

const BODY_SPRAYS: Record<"head" | "body" | "leg", readonly Spray[]> = {
  head: bodyHit(11, 3.2, 0.8, 0.013, 0.45),
  body: bodyHit(8, 2.6, 0.7, 0.011, 0.4),
  leg: bodyHit(6, 2.2, 0.6, 0.01, 0.36),
};

/** A drone that breaks, at scale 1: light, sparks in all directions and a little smoke. */
const DRONE_BREAK: readonly Spray[] = [
  spray(PUFF, 4, "#6a6660", { opacity: 0.5, size: [0.16, 0.5], length: 1, speed: 1.6, cone: 1, lift: 0.8, fall: -0.6, drag: 3, life: 0.6, glow: 0 }),
  spray(BURST, 1, "#ffedc0", { opacity: 1, size: [1.0, 1.25], length: 1, speed: 0.01, cone: 0, lift: 0, fall: 0, drag: 1, life: 0.16, glow: 0.3 }),
  spray(STREAK, 9, "#fff0c0", { opacity: 1, size: [0.024, 0.01], length: 0.05, speed: 9, cone: 1.2, lift: 0.8, fall: 9, drag: 2.5, life: 0.36, glow: 1 }),
];
const DRONE_SPARKS_DOWN = DRONE_BREAK.slice(2);

/** The drops wear the colour of the suit they come from (settings). */
export function setBodyHitColor(color: TargetColor): void {
  const palette = TARGET_PALETTES[color];
  for (const sprays of Object.values(BODY_SPRAYS)) {
    for (const entry of sprays) entry.color.set(palette.flash);
  }
  dropEdge.value.set(palette.bottom);
}

const _across = new THREE.Vector3();
const _up = new THREE.Vector3();

function emit(sprays: readonly Spray[], point: THREE.Vector3, normal: THREE.Vector3, share: number, nowMs: number, larger = 1): void {
  if (Math.abs(normal.y) > 0.9) _across.set(1, 0, 0);
  else _across.set(0, 1, 0);
  _across.cross(normal).normalize();
  _up.crossVectors(normal, _across);
  const start = fxSeconds(nowMs);
  const { array } = ring;
  for (let s = 0; s < sprays.length; s += 1) {
    const { kind, count, color, opacity, size, length, speed, cone, lift, fall, drag, life, glow } = sprays[s];
    const wanted = Math.max(1, Math.round(count * share));
    for (let n = 0; n < wanted; n += 1) {
      const turn = Math.random() * Math.PI * 2;
      const lean = Math.sqrt(Math.random()) * cone;
      const pace = speed * (0.4 + Math.random() * 0.8);
      const a = Math.cos(turn) * lean * pace;
      const b = Math.sin(turn) * lean * pace;
      const lasts = life * (0.7 + Math.random() * 0.5);
      const scale = (0.7 + Math.random() * 0.6) * larger;
      const i = ring.claim(nowMs + lasts * 1000);
      point.toArray(array, i);
      array[i + 3] = start;
      array[i + 4] = normal.x * pace + _across.x * a + _up.x * b;
      array[i + 5] = normal.y * pace + _across.y * a + _up.y * b + Math.random() * lift;
      array[i + 6] = normal.z * pace + _across.z * a + _up.z * b;
      array[i + 7] = lasts;
      array[i + 8] = size[0] * scale;
      array[i + 9] = size[1] * scale;
      array[i + 10] = fall;
      array[i + 11] = drag;
      color.toArray(array, i + 12);
      array[i + 15] = opacity;
      array[i + 16] = kind;
      array[i + 17] = length;
      array[i + 18] = Math.random();
      array[i + 19] = glow;
    }
  }
}

/** `share` below 1 thins it out: one of many pellets. */
export function sprayFromSurface(surface: BulletSurface, point: THREE.Vector3, normal: THREE.Vector3, share: number, nowMs: number): void {
  emit(SURFACE_SPRAYS[surface], point, normal, share, nowMs);
}

export function sprayFromBody(zone: "head" | "body" | "leg", point: THREE.Vector3, normal: THREE.Vector3, share: number, nowMs: number): void {
  emit(BODY_SPRAYS[zone], point, normal, share, nowMs);
}

const _out = new THREE.Vector3();

/** `size`: the drone's own scale. Two halves, so the sparks fly to all sides. */
export function sprayFromDrone(center: THREE.Vector3, size: number, nowMs: number): void {
  emit(DRONE_BREAK, center, _out.set(0, 1, 0), 1, nowMs, size);
  emit(DRONE_SPARKS_DOWN, center, _out.set(0, -1, 0), 1, nowMs, size);
}
