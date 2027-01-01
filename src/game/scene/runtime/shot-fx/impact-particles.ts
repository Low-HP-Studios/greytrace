import * as THREE from "three";
import { isPhone } from "../../../phone/phone-profile";
import type { TargetColor } from "../../../types";
import type { BulletSurface } from "./bullet-surface";
import { fxQuad, fxSeconds, fxTime, InstanceRing } from "./instance-ring";

/**
 * What flies off a hit, one small quick spray for every bullet: a short mist (dust,
 * or the light blue coolant of a target), solid bits (sand grains, concrete chips)
 * and streaks along their own flight (sparks, drops). Mist and drops have a least and a
 * largest size on the screen, so a hit is seen at 70 m and covers nothing at 1 m. Also
 * the soft puffs of water and smoke, the burst of light of a drone that breaks and the
 * puddle under a fallen target. All in one draw call; their whole flight is worked out
 * by the shader from the moment of the hit.
 */

/** The fastest gun at a body keeps about 120 alive; one shotgun shot starts about 70. */
const MAX_PARTICLES = isPhone ? 256 : 512;
/** A phone throws up this share of everything. */
const COUNT_SHARE = isPhone ? 0.5 : 1;

const PUFF = 0;
const BIT = 1;
const STREAK = 2;
const BURST = 3;
/** Mist: `glow` is how white its middle is. */
const MIST = 4;
/** Lies flat on the ground and grows. */
const PUDDLE = 5;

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
    // Half the height of the picture, in metres at this distance.
    float screenHalf = -view.z / projectionMatrix[1][1];
    if (fxShape.x > 4.5) {
      // Spreads quickly at first, on the ground and not towards the eye.
      size = mix(fxBody.x, fxBody.y, 1.0 - pow(1.0 - min(1.0, t * 1.6), 2.5));
      view = modelViewMatrix * vec4(at + vec3(position.x, 0.0, -position.y) * size, 1.0);
      gl_Position = projectionMatrix * view;
      vAt = position.xy;
      vColor = vec4(fxColor.rgb, fxColor.a * (1.0 - smoothstep(0.72, 1.0, t)) * smoothstep(0.0, 0.06, t));
      vShape = vec3(fxShape.x, fxShape.w, fxShape.z);
      return;
    }
    bool isMist = fxShape.x > 3.5;
    if (isMist) size = clamp(size, mix(0.0055, fxShape.w > 0.0 ? 0.0145 : 0.019, sqrt(t)) * screenHalf, mix(0.045, 0.12, sqrt(t)) * screenHalf);
    if (fxShape.x > 0.5 && fxShape.x < 1.5) {
      // A bit that flies past the eye stays a crumb: never more than this
      // share of the view, long ones no longer either.
      size = min(size, 0.014 * mix(0.4, 1.0, fract(fxShape.z * 7.3)) * screenHalf);
      longer = min(longer, 0.03 * screenHalf / size);
    }

    vec2 along;
    float len = size;
    if (fxShape.x > 1.5 && fxShape.x < 2.5) {
      vec3 flight = fxFlight.xyz * slowed - vec3(0.0, fxBody.z * age, 0.0);
      vec2 streak = (modelViewMatrix * vec4(flight, 0.0)).xy * fxShape.y * (1.0 - t);
      float reach = length(streak);
      along = reach > 1e-5 ? streak / reach : vec2(0.0, 1.0);
      // Fine near the eye, and never thinner than about a pixel far away.
      size = clamp(size, 0.0013 * screenHalf, 0.0052 * screenHalf);
      len = size + min(reach * 0.5, 0.042 * screenHalf);
    } else {
      bool isBit = fxShape.x > 0.5 && !isMist;
      float turn = fxShape.z * 6.2832 + (isBit ? (fxShape.z - 0.5) * 40.0 * age : 0.0);
      along = vec2(cos(turn), sin(turn));
      len = size * (isBit ? longer : 1.0);
    }
    view.xy += along * position.y * len + vec2(along.y, -along.x) * position.x * size;
    gl_Position = projectionMatrix * view;
    if (fxShape.x < 0.5 || isMist) {
      // Dust is a volume: nearer in depth by its size, so it does not end in a
      // straight line where it meets the wall it came from.
      vec4 nearer = projectionMatrix * vec4(view.xyz * (1.0 - min(0.5, size / max(0.1, length(view.xyz)))), 1.0);
      gl_Position.z = nearer.z / nearer.w * gl_Position.w;
    }

    float fade = fxShape.x < 0.5 ? (1.0 - t) * (1.0 - t) : 1.0 - t * t * t;
    if (fxShape.x > 2.5) fade = 1.0 - t;
    // A mist is there at once, whole, and gone soon.
    if (isMist) fade = 1.0 - smoothstep(0.15, 1.0, t);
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
  uniform float uDropCore;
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
    } else if (vShape.x > 4.5) {
      // A puddle: one body with a few arms, a dark rim and a light that lies on it.
      float turn = atan(vAt.y, vAt.x);
      float arms = noise(vec2(cos(turn), sin(turn)) * 1.7 + 4.0) * 0.6 + noise(vec2(cos(turn), sin(turn)) * 4.1 + 9.0) * 0.25;
      float rim = r / (0.45 + 0.55 * arms);
      float soft = min(fwidth(rim) * 1.5, 0.5);
      shape = 1.0 - smoothstep(1.0 - soft, 1.0, rim);
      color = mix(color, uDropEdge, 0.55 * smoothstep(0.62, 1.0, rim));
      color = mix(color, vec3(0.86, 0.97, 1.0), 0.6 * smoothstep(0.55, 0.75, noise(vAt * 2.6 + 11.0)) * (1.0 - rim));
    } else if (vShape.x > 3.5) {
      // Fine spray, not a ball: arms of different lengths, full of holes, thickest in its middle.
      float turn = atan(vAt.y, vAt.x);
      vec2 out1 = vec2(cos(turn), sin(turn));
      // Dust is rounder than coolant.
      float round1 = vShape.y > 0.0 ? 0.3 : 0.62;
      float reach = round1 + (1.0 - round1) * smoothstep(0.2, 0.8, noise(out1 * 2.6 + 4.0) * 0.65 + noise(out1 * 7.0 + 8.0) * 0.35);
      float rest = max(1.0 - r / reach, 0.0);
      float grain = noise(vAt * 7.0 + 9.0) * 0.5 + noise(vAt * 19.0) * 0.5;
      shape = smoothstep(0.0, 0.7, rest) * smoothstep(0.3, 0.66, grain + 0.5 * rest);
      color = mix(color, vec3(0.93, 0.985, 1.0), vShape.y * (1.0 - r));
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
      if (vShape.y < 0.5) color = mix(mix(color, vec3(0.93, 0.985, 1.0), uDropCore * (1.0 - smoothstep(0.15, 0.7, r))), uDropEdge, 0.8 * smoothstep(0.62, 1.0, r));
      else color = mix(color, vec3(1.0, 0.32, 0.03), smoothstep(0.2, 0.9, r));
    }
    float alpha = vColor.a * shape;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * (1.0 - (vShape.x > 3.5 ? 0.0 : 0.6 * vShape.y)));
  }
`;

/** What a target loses: light blue coolant, whatever the colour of the target. */
const COOLANT = "#4cc3fa";
const dropEdge = { value: new THREE.Color("#0b5ca8") };
/** How white the middle of a drop is: a blue target needs more. */
const dropCore = { value: 0 };
const material = new THREE.ShaderMaterial({
  uniforms: { uTime: fxTime, uDropEdge: dropEdge, uDropCore: dropCore },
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
    // A dark and a pale spray: on pale sand one alone would not be seen.
    spray(MIST, 2, "#94764a", { opacity: 0.8, size: [0.04, 0.14], length: 1, speed: 2.4, cone: 0.3, lift: 0.6, fall: 3, drag: 6, life: 0.26, glow: 0 }),
    spray(MIST, 2, "#f1e4c8", { opacity: 0.75, size: [0.04, 0.19], length: 1, speed: 3.4, cone: 0.3, lift: 0.7, fall: 3, drag: 5, life: 0.34, glow: 0 }),
    spray(BIT, 7, "#8f7248", { opacity: 1, size: [0.008, 0.005], length: 1.2, speed: 3, cone: 0.45, lift: 0.8, fall: 9, drag: 1, life: 0.42, glow: 0 }),
  ],
  water: [
    // A narrow white column, a low ring of spray, and drops that fall back.
    spray(PUFF, 4, "#f8fdfd", { opacity: 0.95, size: [0.03, 0.12], length: 1, speed: 3.2, cone: 0.12, lift: 0.8, fall: 8, drag: 2, life: 0.45, glow: 0 }),
    spray(PUFF, 2, "#e4f1f1", { opacity: 0.8, size: [0.04, 0.13], length: 1, speed: 0.9, cone: 0.9, lift: 0.1, fall: 2, drag: 3, life: 0.36, glow: 0 }),
    spray(BIT, 9, "#ffffff", { opacity: 1, size: [0.012, 0.007], length: 1.3, speed: 3.2, cone: 0.4, lift: 0.8, fall: 9, drag: 0.8, life: 0.5, glow: 0 }),
  ],
  concrete: [
    // Darker than the wall, or it is lost on it; a pale one for the dark walls.
    spray(MIST, 2, "#7d7a72", { opacity: 0.85, size: [0.04, 0.19], length: 1, speed: 2.8, cone: 0.35, lift: 0.1, fall: 1, drag: 7, life: 0.3, glow: 0 }),
    spray(MIST, 1, "#dedbd3", { opacity: 0.75, size: [0.04, 0.2], length: 1, speed: 4.2, cone: 0.3, lift: 0.1, fall: 1, drag: 6, life: 0.32, glow: 0 }),
    spray(BIT, 6, "#6f6d67", { opacity: 1, size: [0.009, 0.006], length: 1.3, speed: 3.2, cone: 0.8, lift: 0.4, fall: 9, drag: 1, life: 0.42, glow: 0 }),
  ],
  metal: [
    spray(STREAK, 7, "#fff0c0", { opacity: 1, size: [0.005, 0.003], length: 0.02, speed: 6, cone: 0.9, lift: 0.6, fall: 9, drag: 2.5, life: 0.22, glow: 1 }),
    spray(PUFF, 1, "#ffd9a0", { opacity: 0.9, size: [0.035, 0.05], length: 1, speed: 0.01, cone: 0, lift: 0, fall: 0, drag: 1, life: 0.05, glow: 1 }),
    spray(MIST, 1, "#6d7074", { opacity: 0.6, size: [0.03, 0.12], length: 1, speed: 2.2, cone: 0.3, lift: 0.1, fall: 0.5, drag: 7, life: 0.24, glow: 0 }),
  ],
};

/** What a shoe knocks off a wall: dust that rolls off it and hangs for a moment, and a few crumbs. */
const SHOE_SPRAY: readonly Spray[] = [
  spray(MIST, 3, "#8a867c", { opacity: 0.6, size: [0.07, 0.2], length: 1, speed: 1.1, cone: 1, lift: 0.5, fall: 0.3, drag: 4, life: 0.55, glow: 0 }),
  spray(MIST, 2, "#e6e2d8", { opacity: 0.55, size: [0.06, 0.24], length: 1, speed: 1.6, cone: 0.8, lift: 0.5, fall: 0.3, drag: 4, life: 0.6, glow: 0 }),
  spray(BIT, 5, "#6f6d67", { opacity: 1, size: [0.008, 0.005], length: 1.3, speed: 1.8, cone: 0.9, lift: 0.3, fall: 9, drag: 1, life: 0.45, glow: 0 }),
];

/** Mist and drops of coolant; the mist goes home into the hit, so one sees where that was. */
const coolant = (mists: number, drops: number, speed: number, larger: number): readonly Spray[] => [
  spray(MIST, mists, COOLANT, { opacity: 0.9, size: [0.022 * larger, 0.1 * larger], length: 1, speed: speed * 0.42, cone: 0.45, lift: 0.1, fall: 1.2, drag: 11, life: 0.24, glow: 0.6 }),
  spray(STREAK, drops, COOLANT, { opacity: 1, size: [0.0046, 0.003], length: 0.016, speed, cone: 0.85, lift: 0.8, fall: 9.8, drag: 1.5, life: 0.38, glow: 0 }),
];
const BODY_SPARKS = spray(STREAK, 3, "#fff0c0", { opacity: 1, size: [0.0026, 0.0018], length: 0.012, speed: 6, cone: 1, lift: 0.5, fall: 9, drag: 3, life: 0.11, glow: 1 });
/** A head: more of everything, and one white flash. */
const HEAD_FLASH = spray(PUFF, 1, "#d8f4ff", { opacity: 1, size: [0.05, 0.075], length: 1, speed: 0.01, cone: 0, lift: 0, fall: 0, drag: 1, life: 0.07, glow: 0.8 });

const BODY_SPRAYS: Record<"head" | "body" | "leg", readonly Spray[]> = {
  head: [...coolant(4, 16, 3.8, 1.25), BODY_SPARKS, HEAD_FLASH],
  body: [...coolant(3, 11, 3.1, 1), BODY_SPARKS],
  leg: [...coolant(2, 8, 2.7, 0.85), BODY_SPARKS],
};
/** The bullet that kills opens it up: this comes on top. */
const KILL_SPRAY = coolant(3, 14, 4.4, 1.7);
/** One moment of the leak after that. */
const LEAK_DROPS: readonly Spray[] = [
  spray(STREAK, 1, COOLANT, { opacity: 1, size: [0.005, 0.0036], length: 0.02, speed: 0.5, cone: 0.6, lift: 0.3, fall: 9.8, drag: 0.5, life: 0.5, glow: 0 }),
];
const PUDDLE_SPRAY = new THREE.Color("#3fb2ec");

/** A drone that breaks, at scale 1: light, sparks in all directions and a little smoke. */
const DRONE_BREAK: readonly Spray[] = [
  spray(PUFF, 4, "#6a6660", { opacity: 0.5, size: [0.16, 0.5], length: 1, speed: 1.6, cone: 1, lift: 0.8, fall: -0.6, drag: 3, life: 0.6, glow: 0 }),
  spray(BURST, 1, "#ffedc0", { opacity: 1, size: [1.0, 1.25], length: 1, speed: 0.01, cone: 0, lift: 0, fall: 0, drag: 1, life: 0.16, glow: 0.3 }),
  spray(STREAK, 9, "#fff0c0", { opacity: 1, size: [0.024, 0.01], length: 0.05, speed: 9, cone: 1.2, lift: 0.8, fall: 9, drag: 2.5, life: 0.36, glow: 1 }),
];
const DRONE_SPARKS_DOWN = DRONE_BREAK.slice(2);

/** Coolant is blue for every target; on a blue one its drops are nearly white. */
export function setBodyHitColor(color: TargetColor): void {
  dropCore.value = color === "blue" ? 1 : 0.45;
}
setBodyHitColor("red");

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
    const wanted = Math.max(1, Math.round(count * share * COUNT_SHARE));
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

export function sprayFromShoe(point: THREE.Vector3, normal: THREE.Vector3, nowMs: number): void {
  emit(SHOE_SPRAY, point, normal, 1, nowMs);
}

export function sprayFromBody(zone: "head" | "body" | "leg", point: THREE.Vector3, normal: THREE.Vector3, share: number, nowMs: number): void {
  emit(BODY_SPRAYS[zone], point, normal, share, nowMs);
}

/** What the last hit adds. */
export function sprayFromKill(point: THREE.Vector3, normal: THREE.Vector3, share: number, nowMs: number): void {
  emit(KILL_SPRAY, point, normal, share, nowMs);
}

const _down = new THREE.Vector3(0, -1, 0);

/** A drop from the place that was hit. */
export function dripFrom(point: THREE.Vector3, nowMs: number): void {
  emit(LEAK_DROPS, point, _down, 1, nowMs);
}

/** `radius` in metres when it has grown; it fades by itself at the end of `lastsMs`. */
export function layPuddle(x: number, floorY: number, z: number, radius: number, lastsMs: number, nowMs: number): void {
  const i = ring.claim(nowMs + lastsMs);
  const { array } = ring;
  array.fill(0, i, i + ring.stride);
  array[i] = x;
  array[i + 1] = floorY + 0.012;
  array[i + 2] = z;
  array[i + 3] = fxSeconds(nowMs);
  array[i + 7] = lastsMs / 1000;
  array[i + 8] = radius * 0.15;
  array[i + 9] = radius;
  array[i + 11] = 1;
  PUDDLE_SPRAY.toArray(array, i + 12);
  array[i + 15] = 0.88;
  array[i + 16] = PUDDLE;
  array[i + 18] = Math.random();
}

const _out = new THREE.Vector3();

/** `size`: the drone's own scale. Two halves, so the sparks fly to all sides. */
export function sprayFromDrone(center: THREE.Vector3, size: number, nowMs: number): void {
  emit(DRONE_BREAK, center, _out.set(0, 1, 0), 1, nowMs, size);
  emit(DRONE_SPARKS_DOWN, center, _out.set(0, -1, 0), 1, nowMs, size);
}
