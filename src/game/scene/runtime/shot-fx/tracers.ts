import * as THREE from "three";
import { getWeapon, type WeaponId } from "../../../weapons/catalog";
import { BULLET_INSTANT_METRES, MISS_RING_MS } from "../../scene-constants";
import { toViewModelPoint } from "../view-model";
import { fxAim, fxQuad, fxSeconds, fxTime, InstanceRing } from "./instance-ring";

/**
 * Trails: what one sees of a flying bullet (runtime/bullets.ts). The shader
 * works out the front with the bullet's own formula and clock, so the front is
 * where the bullet is, and it reaches the end in the frame in which it hits.
 *
 * - The streak shoots out of the drawn muzzle and slides over onto the bullet's
 *   line. It is bright at its front and dies away behind it, and it lets go of
 *   the muzzle after a moment, so there is never a solid line across the view
 *   and the gun can turn freely under it. Until then its tail goes along with
 *   the muzzle (`followMuzzle`): only the tail, the bullet's line, its front
 *   and its end stay where they are. In daylight a faint glow drowns in
 *   the bright sky and pale sand, so the streak carries its own contrast: a
 *   hot, nearly white core in a deep orange edge. The quad is a ribbon that
 *   faces the camera and never gets thinner than a few pixels. While aiming it
 *   fades out in the middle of the view, where the target is.
 * - The front, the last piece of the flight, is drawn once more as a round-ended
 *   piece a few pixels thick that never fades: it shows an aimed shot going past.
 * - The miss ring stands still where a bullet went past somebody, so one sees
 *   how far beside him that was. It is the same size on the screen at any distance.
 */

const MAX_TRACERS = 72;
/** Shorter flights are over before they can be seen. */
const MIN_DISTANCE = 4;
/** The tail stays on the muzzle this long after the click: about two drawn frames at 60 fps. */
const HOLD_S = 0.034;
/** Behind its front the streak loses most of its light over this many metres. */
const GLOW_LENGTH = 14;
/** Past this the eye has lost the streak, and past the second one its front (a shot into the sky never lands). */
const STREAK_FLIGHT = 130;
const FRONT_FLIGHT = 170;
/** The trail is on the bullet's line after this many metres, or before the first thing on the line. */
const JOIN_METRES = 12;
const JOIN_SHARE = 0.8;
/** Length of the front; its half width and the ring are in pixels of a picture 1080 high. */
const FRONT_LENGTH = 1.5;
const FRONT_HALF_PX = 3;
const RING_FROM_PX = 8;
const RING_TO_PX = 13;

const TRAIL = 0;
const RING = 1;

const f = (value: number) => value.toFixed(3);

const vertexShader = /* glsl */ `
  attribute vec4 fxFrom; // the drawn muzzle, start time
  attribute vec4 fxPath; // the bullet's line beside the muzzle (ring: its middle), brightness
  attribute vec4 fxWay;  // direction of the line, metres to the end
  attribute vec4 fxFly;  // metres a second, metres until the trail is on the line, kind
  attribute vec4 fxHeld; // the tail while it is on the muzzle: where that is drawn now
  uniform float uTime;
  uniform float uStep;
  varying float vPart;   // 0 streak, 1 front, 2 ring
  varying float vBehind; // ring: its age, 0 to 1
  varying float vMetres;
  varying float vAcross;
  varying float vBright;
  varying vec2 vScreen;
  varying vec2 vAt;
  varying vec2 vTail;
  varying vec2 vHead;

  vec3 trailAt(float metres) {
    return fxPath.xyz + fxWay.xyz * metres + (fxFrom.xyz - fxPath.xyz) * (1.0 - smoothstep(0.0, fxFly.y, metres));
  }
  void nothing() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
  // A piece of the picture at a place in the world, drawn a little nearer so
  // that the surface it is on does not cut it.
  vec4 onScreen(vec2 px, vec4 view, vec2 toPx) {
    vec4 nearer = projectionMatrix * vec4(view.xy, min(view.z + 0.3, -0.12), 1.0);
    return vec4(px / toPx * nearer.w, nearer.z, nearer.w);
  }

  void main() {
    vPart = 0.0;
    vBehind = 0.0;
    vMetres = 0.0;
    vAcross = position.x;
    vBright = fxPath.w;
    vScreen = vec2(0.0);
    vAt = vec2(0.0);
    vTail = vec2(0.0);
    vHead = vec2(0.0);
    float age = uTime - fxFrom.w;
    float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
    vec2 toPx = vec2(aspect, 1.0) * 540.0;
    bool frontQuad = position.z > 0.5;

    if (fxFly.z > 0.5) {
      vPart = 2.0;
      vBehind = age / ${f(MISS_RING_MS / 1000)};
      vec4 view = viewMatrix * vec4(fxPath.xyz, 1.0);
      if (!frontQuad || age < 0.0 || vBehind >= 1.0 || view.z > -0.3) {
        nothing();
        return;
      }
      vec4 clip = projectionMatrix * view;
      vAt = position.xy * ${f(RING_TO_PX + 7)};
      gl_Position = onScreen(clip.xy / clip.w * toPx + vAt, view, toPx);
      return;
    }

    float end = fxWay.w;
    float speed = fxFly.x;
    float front = ${f(BULLET_INSTANT_METRES)} + age * speed;
    float head = min(front, end);

    if (frontQuad) {
      vPart = 1.0;
      // Also in the frame in which it arrives, and in none after it.
      if (age < 0.0 || front - speed * uStep >= end || head >= ${f(FRONT_FLIGHT)}) {
        nothing();
        return;
      }
      vBright = min(fxPath.w, 1.0) * (1.0 - smoothstep(100.0, ${f(FRONT_FLIGHT)}, head));
      vec4 tailView = viewMatrix * vec4(trailAt(max(head - ${f(FRONT_LENGTH)}, 0.0)), 1.0);
      vec4 headView = viewMatrix * vec4(trailAt(head), 1.0);
      if (tailView.z > -0.2 || headView.z > -0.2) {
        nothing();
        return;
      }
      vec4 tailClip = projectionMatrix * tailView;
      vec4 headClip = projectionMatrix * headView;
      vTail = tailClip.xy / tailClip.w * toPx;
      vHead = headClip.xy / headClip.w * toPx;
      vec2 axis = vHead - vTail;
      float size = length(axis);
      axis = size > 1e-3 ? axis / size : vec2(0.0, 1.0);
      vec2 room = ${f(FRONT_HALF_PX + 1.5)} * vec2(position.x, position.y);
      vAt = mix(vTail, vHead, position.y * 0.5 + 0.5) + vec2(-axis.y, axis.x) * room.x + axis * room.y;
      gl_Position = onScreen(vAt, headView, toPx);
      return;
    }

    float tail = max(age - ${f(HOLD_S)}, 0.0) * speed;
    if (age < 0.0 || tail >= min(end, ${f(STREAK_FLIGHT)})) {
      nothing();
      return;
    }
    vMetres = mix(tail, head, position.y * 0.5 + 0.5);
    vBehind = front - vMetres;
    vBright *= 1.0 - smoothstep(70.0, ${f(STREAK_FLIGHT)}, tail);
    vec3 from = tail > 0.0 ? trailAt(tail) : fxHeld.xyz;
    vec3 to = trailAt(head);
    vec4 center = viewMatrix * vec4(mix(from, to, position.y * 0.5 + 0.5), 1.0);
    vec3 axis = normalize((viewMatrix * vec4(to - from, 0.0)).xyz);
    vec3 across = cross(axis, center.xyz);
    float size = length(across);
    across = size > 1e-6 ? across / size : vec3(1.0, 0.0, 0.0);
    // At least about 1.7 px to each side on a 1080-line screen.
    float halfWidth = max(0.005, -center.z * 0.0031 / projectionMatrix[1][1]);
    gl_Position = projectionMatrix * vec4(center.xyz + across * position.x * halfWidth, 1.0);
    vScreen = gl_Position.xy / gl_Position.w * vec2(aspect, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  varying float vPart;
  varying float vBehind;
  varying float vMetres;
  varying float vAcross;
  varying float vBright;
  varying vec2 vScreen;
  varying vec2 vAt;
  varying vec2 vTail;
  varying vec2 vHead;
  uniform float uAim;
  void main() {
    vec3 color;
    float alpha;
    // One pixel of the real screen, for the ring on small windows.
    float px = max(1.0, fwidth(vAt.x));
    if (vPart > 1.5) {
      float grown = 1.0 - (1.0 - vBehind) * (1.0 - vBehind);
      float off = abs(length(vAt) - mix(${f(RING_FROM_PX)}, ${f(RING_TO_PX)}, grown));
      float core = 1.0 - smoothstep(0.6 * px, 1.4 * px, off);
      float edge = 1.0 - smoothstep(1.4 * px, 3.0 * px, off);
      color = mix(vec3(0.02), vec3(1.0), core);
      alpha = max(core, edge * 0.6) * (1.0 - vBehind * vBehind);
    } else if (vPart > 0.5) {
      vec2 way = vHead - vTail;
      float along = clamp(dot(vAt - vTail, way) / max(dot(way, way), 1e-6), 0.0, 1.0);
      float off = length(vAt - vTail - way * along);
      color = mix(vec3(1.0, 0.95, 0.75), vec3(0.87, 0.16, 0.004),
        smoothstep(${f(FRONT_HALF_PX * 0.45)}, ${f(FRONT_HALF_PX * 0.75)}, off));
      alpha = (1.0 - smoothstep(${f(FRONT_HALF_PX - 0.5)}, ${f(FRONT_HALF_PX + 1)}, off)) * mix(0.35, 1.0, along) * vBright;
    } else {
      float across = abs(vAcross);
      color = mix(vec3(1.0, 0.9, 0.62), vec3(0.87, 0.16, 0.004), smoothstep(0.2, 0.6, across));
      alpha = (1.0 - smoothstep(0.65, 1.0, across))
        * smoothstep(0.0, 0.5, vMetres)
        * exp(-vBehind / ${f(GLOW_LENGTH)})
        * vBright
        // While aiming the target is in the middle, and the streak ends there.
        * mix(1.0, 0.8 * smoothstep(0.05, 0.32, length(vScreen)), uAim);
      alpha = min(alpha, 0.95);
    }
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

/** Seconds since the frame before: the front is still drawn in the frame in which it arrives. */
const uStep = { value: 0 };

const material = new THREE.ShaderMaterial({
  uniforms: { uTime: fxTime, uAim: fxAim, uStep },
  vertexShader,
  fragmentShader,
  transparent: true,
  depthWrite: false,
  fog: false,
  toneMapped: false,
  side: THREE.DoubleSide,
});

/** The streak and, with z at 1, its front or the ring: one draw call for all. */
function twoQuads(): THREE.BufferGeometry {
  const corners = fxQuad.getAttribute("position");
  const index = fxQuad.getIndex()!;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let quad = 0; quad < 2; quad += 1) {
    for (let i = 0; i < corners.count; i += 1) positions.push(corners.getX(i), corners.getY(i), quad);
    for (let i = 0; i < index.count; i += 1) indices.push(index.getX(i) + quad * corners.count);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

const ring = new InstanceRing(twoQuads(), MAX_TRACERS, ["fxFrom", "fxPath", "fxWay", "fxFly", "fxHeld"]);
const END = 11;
const JOIN = 13;
const HELD = 16;

export const tracers = { ring, material };

let lastMs = 0;

/** Once per drawn frame, with the frame's own time. */
export function stepTracers(nowMs: number): void {
  uStep.value = Math.max(0, nowMs - lastMs) / 1000;
  lastMs = nowMs;
}

function joinWithin(metres: number): number {
  return Math.max(0.1, Math.min(JOIN_METRES, JOIN_SHARE * metres));
}

export type Trail = {
  id: WeaponId;
  /** The muzzle as it is drawn. */
  from: THREE.Vector3;
  /** From the gun's muzzle to where the trail starts (world), or null: it hangs on no gun. */
  lead: THREE.Vector3 | null;
  /** The bullet's line: where it is at the muzzle, its direction and its metres from there to the end. */
  path: THREE.Vector3;
  way: THREE.Vector3;
  end: number;
  /** Metres to the first thing on the line. */
  clear: number;
  speed: number;
  firedAtMs: number;
};

/** Its place in the pool, or -1 for a flight too short to see. */
export function spawnTracer(trail: Trail): number {
  const { end, speed, firedAtMs, id } = trail;
  if (end < MIN_DISTANCE) return -1;
  const i = ring.claim(firedAtMs + (Math.min(end, FRONT_FLIGHT) / speed + HOLD_S) * 1000);
  const { array } = ring;
  trail.from.toArray(array, i);
  array[i + 3] = fxSeconds(firedAtMs);
  trail.path.toArray(array, i + 4);
  // Eight pellets together must not turn into a bright fan.
  array[i + 7] = getWeapon(id).pellets ? 0.7 : id === "hush" ? 0.8 : 1.5;
  trail.way.toArray(array, i + 8);
  array[i + END] = end;
  array[i + 12] = speed;
  array[i + JOIN] = joinWithin(trail.clear);
  array[i + 14] = TRAIL;
  array[i + 15] = 0;
  trail.from.toArray(array, i + HELD);
  array[i + HELD + 3] = 0;
  if (trail.lead) {
    const one = held[nextHeld];
    nextHeld = (nextHeld + 1) % MAX_HELD;
    one.place = i;
    one.firedAtMs = firedAtMs;
    one.lead.copy(trail.lead);
  }
  return i;
}

/** The trails that still hang on the muzzle: two or three frames of one shot, eight pellets at most. */
const MAX_HELD = 16;
const held = Array.from({ length: MAX_HELD }, () => ({ place: -1, firedAtMs: 0, lead: new THREE.Vector3() }));
let nextHeld = 0;

/** Whether a trail hangs on the muzzle in this frame. */
export function holdsMuzzle(nowMs: number): boolean {
  let holds = false;
  for (const one of held) {
    if (one.place < 0) continue;
    // (The shader's own time is a rounded float: a hair more than its limit.)
    if (nowMs - one.firedAtMs > HOLD_S * 1000 + 0.5) one.place = -1;
    else holds = true;
  }
  return holds;
}

/** Puts the tails that hang on it where the muzzle is now, as the zoomed view draws it. After `holdsMuzzle`. */
export function followMuzzle(muzzle: THREE.Vector3, camera: THREE.Camera, nowMs: number): void {
  for (const one of held) {
    const { place, firedAtMs, lead } = one;
    if (place < 0 || firedAtMs >= nowMs || !ring.holds(place, fxSeconds(firedAtMs))) continue;
    toViewModelPoint(_tail.addVectors(muzzle, lead), camera);
    ring.setPoint(place, HELD, _tail);
  }
}
const _tail = new THREE.Vector3();

/** The bullet hit somebody after this many metres: its trail ends there. */
export function endTracer(place: number, firedAtMs: number, metres: number): void {
  if (place < 0 || !ring.holds(place, fxSeconds(firedAtMs))) return;
  if (metres < MIN_DISTANCE) {
    ring.end(place);
    return;
  }
  ring.set(place, END, metres);
  ring.set(place, JOIN, Math.min(ring.array[place + JOIN], joinWithin(metres)));
}

let missRing = -1;
let missRingMs = 0;

/** There is one miss ring: a new one takes the place of the old, or moves it (`restart` false). */
export function showMissRing(at: THREE.Vector3, restart: boolean, nowMs: number): void {
  if (restart) {
    hideMissRing();
    missRing = ring.claim(nowMs + MISS_RING_MS);
    missRingMs = nowMs;
    ring.array[missRing + 3] = fxSeconds(nowMs);
    ring.array[missRing + 14] = RING;
  } else if (missRing < 0 || !ring.holds(missRing, fxSeconds(missRingMs))) {
    return;
  }
  ring.set(missRing, 4, at.x);
  ring.set(missRing, 5, at.y);
  ring.set(missRing, 6, at.z);
}

export function hideMissRing(): void {
  if (missRing >= 0 && ring.holds(missRing, fxSeconds(missRingMs)) && ring.array[missRing + 14] === RING) {
    ring.end(missRing);
  }
  missRing = -1;
}
