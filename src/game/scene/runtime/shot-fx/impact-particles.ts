import * as THREE from "three";
import { isPhone } from "../../../phone/phone-profile";
import type { TargetColor } from "../../../types";
import type { BulletSurface } from "./bullet-surface";
import { fxQuad, fxSeconds, fxTime, InstanceRing } from "./instance-ring";

/**
 * What flies off a hit. Something hard: a short mist of dust, solid bits (sand grains,
 * concrete chips) and sparks. A target: coolant, and much of it. A splash stands on the
 * wound and opens at once, so that the middle is free again for the next shot; drops fly
 * out past the outline and fall; a mist comes out behind the body and stands round it
 * like a halo; the heavy drops land and leave spots on the floor. Everything of it has a
 * least and a largest size on the screen, and far away it all flies further (`spread`
 * in the shader), so a hit is seen at a glance at 60 m and covers nobody at 1 m. Also
 * the soft puffs of water and smoke, the burst of light of a drone that breaks and the
 * puddle under a fallen target. Two draw calls, what flies and what lies, of one
 * material; their whole flight is worked out by the shader from the moment of the hit.
 */

/** The fastest gun at a body keeps about 350 alive; one shotgun shot starts about 150. */
const MAX_PARTICLES = isPhone ? 320 : 768;
/** Spots and puddles lie for seconds: they have a buffer of their own, or a spray would take the drops in the air away. */
const MAX_SPOTS = isPhone ? 64 : 192;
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
/** The splash on a wound: opens from the middle and breaks up. */
const SPLASH = 6;
/** A drop of coolant: a streak with a round head. `glow` is the height of the floor it may not go under. */
const DROP = 7;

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
  varying float vAge; // 0 to 1
  void main() {
    float age = uTime - fxAt.w;
    if (age < 0.0 || age >= fxFlight.w) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float t = age / fxFlight.w;
    float slowed = exp(-fxBody.w * age);
    vAge = t;
    bool isSplash = fxShape.x > 5.5 && fxShape.x < 6.5;
    bool isDrop = fxShape.x > 6.5;
    bool isCoolant = isSplash || isDrop || (fxShape.x > 3.5 && fxShape.x < 4.5 && fxShape.w > 0.0);
    // Coolant flies further the smaller the target is in the picture: 1 up to about 9 m.
    float far = -(modelViewMatrix * vec4(fxAt.xyz, 1.0)).z / projectionMatrix[1][1];
    float spread = isCoolant ? pow(clamp(far / 4.2, 1.0, 6.5), 0.62) : 1.0;
    vec3 at = fxAt.xyz + (fxFlight.xyz * (1.0 - slowed) / fxBody.w - vec3(0.0, 0.5 * fxBody.z * age * age, 0.0)) * spread;
    // Nothing falls through the sand; the drops of the pans' water start below it.
    if (isDrop) {
      if (at.y < fxShape.w) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }
    } else at.y = max(fxAt.y < -0.02 ? fxAt.y : 0.01, at.y);
    vec4 view = modelViewMatrix * vec4(at, 1.0);
    float size = mix(fxBody.x, fxBody.y, sqrt(t));
    float longer = fxShape.y;
    // Half the height of the picture, in metres at this distance.
    float screenHalf = -view.z / projectionMatrix[1][1];
    if (fxShape.x > 4.5 && fxShape.x < 5.5) {
      // Spreads quickly at first, on the ground and not towards the eye.
      size = mix(fxBody.x, fxBody.y, 1.0 - pow(1.0 - min(1.0, t * (fxShape.w > 0.5 ? 20.0 : 1.6)), 2.5));
      if (fxShape.w > 0.5) size = max(size, min(0.005 * screenHalf, 3.0 * size));
      view = modelViewMatrix * vec4(at + vec3(position.x, 0.0, -position.y) * size, 1.0);
      gl_Position = projectionMatrix * view;
      // In front of the floor and its paint at every distance, without standing over it.
      vec4 over = projectionMatrix * vec4(view.xyz * (1.0 - 0.06 / max(0.3, length(view.xyz))), 1.0);
      gl_Position.z = over.z / over.w * gl_Position.w;
      vAt = position.xy;
      vColor = vec4(fxColor.rgb, fxColor.a * (1.0 - smoothstep(0.72, 1.0, t)) * smoothstep(0.0, fxShape.w > 0.5 ? 0.004 : 0.06, t));
      vShape = vec3(fxShape.x, fxShape.w, fxShape.z);
      return;
    }
    bool isMist = fxShape.x > 3.5 && fxShape.x < 4.5;
    if (isMist && isCoolant) size = clamp(size, mix(0.016, 0.044, sqrt(t)) * screenHalf, mix(0.07, 0.17, sqrt(t)) * screenHalf);
    else if (isMist) size = clamp(size, mix(0.0055, 0.019, sqrt(t)) * screenHalf, mix(0.045, 0.12, sqrt(t)) * screenHalf);
    // Wide open within two or three frames.
    if (isSplash) size = clamp(mix(fxBody.x, fxBody.y, 1.0 - pow(1.0 - t, 3.0)), mix(0.02, 0.047, sqrt(t)) * screenHalf, mix(0.1, 0.19, sqrt(t)) * screenHalf);
    if (fxShape.x > 0.5 && fxShape.x < 1.5) {
      // A bit that flies past the eye stays a crumb: never more than this
      // share of the view, long ones no longer either.
      size = min(size, 0.014 * mix(0.4, 1.0, fract(fxShape.z * 7.3)) * screenHalf);
      longer = min(longer, 0.03 * screenHalf / size);
    }

    vec2 along;
    float len = size;
    if (isDrop || (fxShape.x > 1.5 && fxShape.x < 2.5)) {
      vec3 flight = fxFlight.xyz * slowed - vec3(0.0, fxBody.z * age, 0.0);
      vec2 streak = (modelViewMatrix * vec4(flight, 0.0)).xy * fxShape.y * (isDrop ? spread : 1.0 - t);
      float reach = length(streak);
      along = reach > 1e-5 ? streak / reach : vec2(0.0, 1.0);
      // Fine near the eye, and never thinner than about a pixel far away.
      float fine = 0.7 + 0.6 * fxShape.z;
      size = isDrop ? clamp(size, 0.0039 * fine * screenHalf, 0.0095 * fine * screenHalf) : clamp(size, 0.0013 * screenHalf, 0.0052 * screenHalf);
      len = size + min(reach * 0.5, 0.042 * screenHalf);
    } else {
      bool isBit = fxShape.x > 0.5 && !isMist;
      float turn = fxShape.z * 6.2832 + (isBit ? (fxShape.z - 0.5) * 40.0 * age : 0.0);
      along = vec2(cos(turn), sin(turn));
      len = size * (isBit ? longer : 1.0);
    }
    view.xy += along * position.y * len + vec2(along.y, -along.x) * position.x * size;
    gl_Position = projectionMatrix * view;
    if (fxShape.x < 0.5 || isMist || isSplash) {
      // Dust is a volume: nearer in depth by its size, so it does not end in a
      // straight line where it meets the wall it came from. The mist of a hit
      // goes further back instead, or one who runs away from you runs into it and is hidden.
      vec4 nearer = projectionMatrix * vec4(view.xyz * (1.0 - min(0.5, min(size, isCoolant && isMist ? mix(-0.1, -1.3, t) : 0.3) / max(0.1, length(view.xyz)))), 1.0);
      gl_Position.z = nearer.z / nearer.w * gl_Position.w;
    }

    float fade = fxShape.x < 0.5 ? (1.0 - t) * (1.0 - t) : 1.0 - t * t * t;
    if (fxShape.x > 2.5) fade = 1.0 - t;
    if (isSplash) fade = 1.0 - smoothstep(0.55, 1.0, t);
    if (isDrop) fade = 1.0 - smoothstep(0.8, 1.0, t);
    // A mist is there at once, whole, and gone soon.
    if (isMist) fade = 1.0 - smoothstep(isCoolant ? 0.3 : 0.15, 1.0, t);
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
  varying float vAge;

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
    } else if (vShape.x > 6.5) {
      // A drop on its way: round at its head, drawn out behind it, with a light core
      // and a dark edge, to show on the body, on sand and on a white wall.
      float wide = mix(0.45, 1.0, smoothstep(-1.0, 0.6, vAt.y));
      float off = length(vec2(vAt.x / wide, vAt.y));
      float soft = min(fwidth(off), 0.6);
      shape = 1.0 - smoothstep(1.0 - soft, 1.0, off);
      color = mix(mix(color, vec3(0.93, 0.985, 1.0), uDropCore * (1.0 - smoothstep(0.1, 0.65, off))), uDropEdge, 0.7 * smoothstep(0.6, 1.0, off));
    } else if (vShape.x > 5.5) {
      // A splash: arms of different lengths, a hole that opens in the middle, and
      // what is left breaks up into drops.
      float turn = atan(vAt.y, vAt.x);
      vec2 out1 = vec2(cos(turn), sin(turn));
      float arms = noise(out1 * 3.1 + 4.0) * 0.4 + noise(out1 * 8.5 + 8.0) * 0.6;
      // Further out to one side than to the other.
      float reach = (0.2 + 0.8 * smoothstep(0.28, 0.74, arms)) * (0.5 + 0.5 * smoothstep(0.15, 0.7, noise(out1 * 0.9 + 17.0)));
      float hole = reach * smoothstep(0.08, 0.9, vAge) * 0.9;
      // Lumps drawn out along the arms, and fine ones.
      float lump = noise(out1 * 6.0 + vec2(r * 3.5 - vAge * 2.0, 2.0)) * 0.5 + noise(vAt * 13.0 + 9.0) * 0.5;
      float body = min((reach - r) / 0.16, (r - hole) / 0.14 + 1.0 - smoothstep(0.05, 0.18, vAge));
      body -= (0.35 + 2.1 * smoothstep(0.05, 0.9, vAge)) * (1.0 - lump) * smoothstep(0.08, 0.5, r);
      float soft = min(fwidth(body), 0.7);
      shape = smoothstep(0.0, soft + 0.05, body);
      // Thin it is deep blue, thick it is light, and the light lies on it in spots.
      color = mix(uDropEdge, color, smoothstep(0.0, 0.55, body) * (0.55 + 0.45 * smoothstep(0.3, 0.6, lump)));
      color = mix(color, vec3(0.93, 0.985, 1.0), smoothstep(0.35, 0.9, body) * max(max(uDropCore, 0.75) * smoothstep(0.58, 0.74, lump), 1.0 - smoothstep(0.0, 0.3, vAge)) * (1.0 - 0.5 * r));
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
      float reach = 0.62 + 0.38 * smoothstep(0.2, 0.8, noise(out1 * 2.6 + 4.0) * 0.65 + noise(out1 * 7.0 + 8.0) * 0.35);
      float rest = max(1.0 - r / reach, 0.0);
      float grain = noise(vAt * 7.0 + 9.0) * 0.5 + noise(vAt * 19.0) * 0.5;
      if (vShape.y > 0.0) {
        // Coolant: a cloud of fine drops that thins out from its edge, darker where it is thin.
        float cloud = noise(vAt * 1.7 + 21.0) * 0.45 + noise(vAt * 4.3 + 5.0) * 0.3 + noise(vAt * 10.0 + 2.0) * 0.25;
        rest = max(1.0 - r * (1.0 + 0.7 * (noise(out1 * 1.3 + 31.0) - 0.3)), 0.0);
        shape = smoothstep(0.0, 0.45, rest) * smoothstep(0.3 + 0.16 * vAge, 0.68 + 0.12 * vAge, cloud + 0.2 * rest);
        color = mix(color, vec3(0.93, 0.985, 1.0), vShape.y * shape);
      } else shape = smoothstep(0.0, 0.7, rest) * smoothstep(0.3, 0.66, grain + 0.5 * rest);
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
/** The mist is deeper than the drops, or it is lost before a white wall. */
const MIST_BLUE = "#1f9dea";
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

/** What lies on the floor: the spots of the heavy drops and the puddle under a fallen target. */
const spots = new InstanceRing(fxQuad, MAX_SPOTS, ["fxAt", "fxFlight", "fxBody", "fxColor", "fxShape"]);

export const impactSpots = { ring: spots, material };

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
  /** None flies nearer to the normal than this share of the cone: out to the sides, past the outline. */
  rim?: number;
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

/** A whole body falls into water: a column, a crown of drops round it, and mist over it. Larger and slower than a bullet's. */
const SPLASH_SPRAY: readonly Spray[] = [
  spray(PUFF, 9, "#eaf6f5", { opacity: 0.85, size: [0.16, 0.5], length: 1, speed: 5.2, cone: 0.16, lift: 0.9, fall: 9, drag: 1.2, life: 0.9, glow: 0 }),
  spray(PUFF, 12, "#d3e6e4", { opacity: 0.7, size: [0.12, 0.42], length: 1, speed: 3.4, cone: 0.95, rim: 0.7, lift: 1.1, fall: 9, drag: 1.4, life: 0.75, glow: 0 }),
  spray(BIT, 34, "#ffffff", { opacity: 1, size: [0.05, 0.022], length: 1.5, speed: 5.4, cone: 0.6, lift: 1.2, fall: 9, drag: 0.5, life: 1.1, glow: 0 }),
  spray(MIST, 4, "#c9dedc", { opacity: 0.35, size: [0.4, 1.3], length: 1, speed: 1.1, cone: 0.8, lift: 0.9, fall: 0.4, drag: 2, life: 1.3, glow: 0 }),
];

/** What a shoe knocks off a wall: dust that rolls off it and hangs for a moment, and a few crumbs. */
const SHOE_SPRAY: readonly Spray[] = [
  spray(MIST, 3, "#8a867c", { opacity: 0.75, size: [0.09, 0.3], length: 1, speed: 1.4, cone: 1, lift: 0.8, fall: 0.2, drag: 4, life: 0.75, glow: 0 }),
  spray(MIST, 2, "#e6e2d8", { opacity: 0.65, size: [0.08, 0.34], length: 1, speed: 2, cone: 0.9, lift: 0.8, fall: 0.2, drag: 4, life: 0.8, glow: 0 }),
  spray(BIT, 5, "#6f6d67", { opacity: 1, size: [0.008, 0.005], length: 1.3, speed: 1.8, cone: 0.9, lift: 0.3, fall: 9, drag: 1, life: 0.45, glow: 0 }),
];

/** The splash on the wound and the drops that fly out of it to all sides; nothing soft in front of the body, or a spray would hide it. */
const wound = (drops: number, speed: number, larger: number): readonly Spray[] => [
  spray(SPLASH, 1, COOLANT, { opacity: 1, size: [0.05 * larger, 0.27 * larger], length: 1, speed: 0.3, cone: 0, lift: 0, fall: 0, drag: 6, life: 0.2, glow: 0 }),
  spray(DROP, drops, COOLANT, { opacity: 1, size: [0.0105 * larger, 0.007 * larger], length: 0.02, speed, cone: 1.5, rim: 0.3, lift: 1.3, fall: 9.8, drag: 1.3, life: 0.5, glow: 0 }),
];
/** What the bullet drives out behind: a mist that stands round the body for a moment, and some drops. */
const exit = (mists: number, drops: number, speed: number, larger: number): readonly Spray[] => [
  spray(MIST, mists, MIST_BLUE, { opacity: 0.88, size: [0.14 * larger, 0.4 * larger], length: 1, speed: speed * 0.6, cone: 1.7, rim: 0.6, lift: 0.5, fall: 0.6, drag: 5, life: 0.4, glow: 0.2 }),
  spray(DROP, drops, COOLANT, { opacity: 1, size: [0.0105 * larger, 0.007 * larger], length: 0.02, speed, cone: 1.7, rim: 0.5, lift: 1.1, fall: 9.8, drag: 1.3, life: 0.5, glow: 0 }),
];
/** This far behind the wound the mist comes out. */
const EXIT_DEPTH = 0.26;
const BODY_SPARKS = spray(STREAK, 3, "#fff0c0", { opacity: 1, size: [0.0026, 0.0018], length: 0.012, speed: 6, cone: 1, lift: 0.5, fall: 9, drag: 3, life: 0.11, glow: 1 });
/** A head: more of everything, and one white flash. */
const HEAD_FLASH = spray(PUFF, 1, "#d8f4ff", { opacity: 1, size: [0.05, 0.075], length: 1, speed: 0.01, cone: 0, lift: 0, fall: 0, drag: 1, life: 0.07, glow: 0.8 });

/** `heavy`: drops that reach the floor and leave a spot there. */
type Bleeding = { wound: readonly Spray[]; exit: readonly Spray[]; heavy: number };
const BODY_SPRAYS: Record<"head" | "body" | "leg", Bleeding> = {
  head: { wound: [...wound(20, 4.4, 1.3), BODY_SPARKS, HEAD_FLASH], exit: exit(5, 8, 4, 1.15), heavy: 4 },
  body: { wound: [...wound(15, 3.8, 1.2), BODY_SPARKS], exit: exit(4, 6, 3.4, 1), heavy: 3 },
  leg: { wound: [...wound(10, 3, 0.85), BODY_SPARKS], exit: exit(2, 4, 3, 0.8), heavy: 2 },
};
/** The bullet that kills opens it up: this comes on top. */
const KILL_SPRAY: Bleeding = { wound: wound(24, 5.2, 1.55), exit: exit(6, 12, 4.6, 1.5), heavy: 9 };
/** One moment of the leak after that. */
const LEAK_DROPS: readonly Spray[] = [
  spray(DROP, 1, COOLANT, { opacity: 1, size: [0.008, 0.006], length: 0.02, speed: 0.5, cone: 0.6, lift: 0.3, fall: 9.8, drag: 0.5, life: 0.6, glow: 0 }),
];
const DROP_COLOR = new THREE.Color(COOLANT);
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

/** Two directions across `normal`, into `_across` and `_up`. */
function turnTo(normal: THREE.Vector3): void {
  if (Math.abs(normal.y) > 0.9) _across.set(1, 0, 0);
  else _across.set(0, 1, 0);
  _across.cross(normal).normalize();
  _up.crossVectors(normal, _across);
}

/** `floorY`: no drop goes under it. */
function emit(sprays: readonly Spray[], point: THREE.Vector3, normal: THREE.Vector3, share: number, nowMs: number, larger = 1, floorY = 0): void {
  turnTo(normal);
  const start = fxSeconds(nowMs);
  const { array } = ring;
  for (let s = 0; s < sprays.length; s += 1) {
    const { kind, count, color, opacity, size, length, speed, cone, rim = 0, lift, fall, drag, life, glow } = sprays[s];
    const wanted = Math.max(1, Math.round(count * share * COUNT_SHARE));
    for (let n = 0; n < wanted; n += 1) {
      const turn = Math.random() * Math.PI * 2;
      const lean = (rim + (1 - rim) * Math.sqrt(Math.random())) * cone;
      const pace = speed * (0.4 + Math.random() * 0.8);
      const a = Math.cos(turn) * lean * pace;
      // Drops that fly out to the sides do not go up to the lamps.
      const b = Math.sin(turn) * lean * pace * (rim > 0 ? 0.6 : 1);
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
      array[i + 19] = kind === DROP ? floorY : glow;
    }
  }
}

const HEAVY_DRAG = 0.4;
const GRAVITY = 9.8;
const SPOT_LASTS_MS: readonly [number, number] = [2200, 3200];
const SPOT_RADIUS: readonly [number, number] = [0.028, 0.065];

/** Heavy drops: each falls until it is on the floor, and from then on a spot lies there. */
function letFall(count: number, point: THREE.Vector3, normal: THREE.Vector3, floorY: number, nowMs: number): void {
  const high = point.y - floorY;
  if (high < 0.05) return;
  turnTo(normal);
  const { array } = ring;
  for (let n = 0; n < count; n += 1) {
    const aside = (Math.random() - 0.5) * 3.6;
    const ahead = 0.3 + Math.random() * 1.5;
    const vx = normal.x * ahead + _across.x * aside;
    const vz = normal.z * ahead + _across.z * aside;
    const vy = 0.3 + Math.random() * 1.9;
    // When it lands: the height is a smooth curve, so a few steps of Newton find it.
    let seconds = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * high)) / GRAVITY;
    for (let step = 0; step < 3; step += 1) {
      const slowed = Math.exp(-HEAVY_DRAG * seconds);
      const y = high + vy * (1 - slowed) / HEAVY_DRAG - 0.5 * GRAVITY * seconds * seconds;
      seconds -= y / (vy * slowed - GRAVITY * seconds);
    }
    const way = (1 - Math.exp(-HEAVY_DRAG * seconds)) / HEAVY_DRAG;
    const size = 0.8 + Math.random() * 0.5;
    const i = ring.claim(nowMs + seconds * 1250);
    point.toArray(array, i);
    array[i + 3] = fxSeconds(nowMs);
    array[i + 4] = vx;
    array[i + 5] = vy;
    array[i + 6] = vz;
    // The floor ends it, before it would fade.
    array[i + 7] = seconds * 1.25;
    array[i + 8] = 0.011 * size;
    array[i + 9] = 0.009 * size;
    array[i + 10] = GRAVITY;
    array[i + 11] = HEAVY_DRAG;
    DROP_COLOR.toArray(array, i + 12);
    array[i + 15] = 1;
    array[i + 16] = DROP;
    array[i + 17] = 0.018;
    array[i + 18] = Math.random();
    array[i + 19] = floorY;
    const lasts = SPOT_LASTS_MS[0] + Math.random() * (SPOT_LASTS_MS[1] - SPOT_LASTS_MS[0]);
    const radius = SPOT_RADIUS[0] + Math.random() * (SPOT_RADIUS[1] - SPOT_RADIUS[0]);
    layOnFloor(point.x + vx * way, floorY + 0.008, point.z + vz * way, radius, lasts, nowMs + seconds * 1000, 1);
  }
}

/** `share` below 1 thins it out: one of many pellets. */
export function sprayFromSurface(surface: BulletSurface, point: THREE.Vector3, normal: THREE.Vector3, share: number, nowMs: number): void {
  emit(SURFACE_SPRAYS[surface], point, normal, share, nowMs);
}

export function sprayFromSplash(point: THREE.Vector3, normal: THREE.Vector3, nowMs: number): void {
  emit(SPLASH_SPRAY, point, normal, 1, nowMs);
}

export function sprayFromShoe(point: THREE.Vector3, normal: THREE.Vector3, nowMs: number): void {
  emit(SHOE_SPRAY, point, normal, 1, nowMs);
}

const _behind = new THREE.Vector3();

/** `way`: where the bullet flew, null: a hand, and nothing comes out behind. */
function bleed({ wound: front, exit: back, heavy }: Bleeding, point: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3 | null, floorY: number, share: number, nowMs: number): void {
  // Pellets land together: many small ones.
  const larger = share < 1 ? 0.7 : 1;
  emit(front, point, normal, share, nowMs, larger, floorY);
  if (way) emit(back, _behind.copy(point).addScaledVector(way, EXIT_DEPTH), way, share, nowMs, larger, floorY);
  letFall(Math.floor(heavy * share * COUNT_SHARE + Math.random()), point, normal, floorY, nowMs);
}

/** `floorY`: what the target stands on. */
export function sprayFromBody(zone: "head" | "body" | "leg", point: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3 | null, floorY: number, share: number, nowMs: number): void {
  bleed(BODY_SPRAYS[zone], point, normal, way, floorY, share, nowMs);
}

/** What the last hit adds. */
export function sprayFromKill(point: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3 | null, floorY: number, share: number, nowMs: number): void {
  bleed(KILL_SPRAY, point, normal, way, floorY, share, nowMs);
}

const _down = new THREE.Vector3(0, -1, 0);

/** A drop from the place that was hit. */
export function dripFrom(point: THREE.Vector3, floorY: number, nowMs: number): void {
  emit(LEAK_DROPS, point, _down, 1, nowMs, 1, floorY);
}

/** `radius` in metres when it has grown; it fades by itself at the end of `lastsMs`. */
export function layPuddle(x: number, floorY: number, z: number, radius: number, lastsMs: number, nowMs: number): void {
  layOnFloor(x, floorY + 0.012, z, radius, lastsMs, nowMs, 0);
}

/** `spot` 1: a small one, which is there at once and never under a pixel far away. */
function layOnFloor(x: number, y: number, z: number, radius: number, lastsMs: number, nowMs: number, spot: number): void {
  const i = spots.claim(nowMs + lastsMs);
  const { array } = spots;
  array.fill(0, i, i + spots.stride);
  array[i] = x;
  array[i + 1] = y;
  array[i + 2] = z;
  array[i + 3] = fxSeconds(nowMs);
  array[i + 7] = lastsMs / 1000;
  array[i + 8] = radius * (spot ? 0.6 : 0.15);
  array[i + 9] = radius;
  array[i + 11] = 1;
  PUDDLE_SPRAY.toArray(array, i + 12);
  array[i + 15] = 0.88;
  array[i + 16] = PUDDLE;
  array[i + 18] = Math.random();
  array[i + 19] = spot;
}

const _out = new THREE.Vector3();

/** `size`: the drone's own scale. Two halves, so the sparks fly to all sides. */
export function sprayFromDrone(center: THREE.Vector3, size: number, nowMs: number): void {
  emit(DRONE_BREAK, center, _out.set(0, 1, 0), 1, nowMs, size);
  emit(DRONE_SPARKS_DOWN, center, _out.set(0, -1, 0), 1, nowMs, size);
}
