import * as THREE from "three";
import type { MoveWorld } from "../../../../sim/movement/world";
import { isPhone } from "../../../phone/phone-profile";
import type { WeaponId } from "../../../weapons/catalog";
import { SUN_DIRECTION } from "../sun-shadow";
import { VIEW_MODEL_DEPTH_VERTEX, viewModelDepth } from "../view-model";
import { type CaseSurface, createCaseFlight, planCaseFlight } from "./casing-flight";
import { fxAim, fxGlass, fxSeconds, fxTime, InstanceRing } from "./instance-ring";

/**
 * Empty cases, shells and belt links: thrown out of the gun, they turn over, bounce, lie for two
 * seconds and fade. One shape for all, a turned piece whose steps the shader moves by its kind;
 * the way of each is worked out once (casing-flight.ts), the shader does the rest. The first touch
 * of each is kept here until its time, because that is when it is heard.
 */

/** A gun that empties its magazine in one go has nearly all of them lying. */
const MOST = isPhone ? 32 : 96;
const LIES_S = 2;
const FADES_S = 0.5;

export type CaseKind = "straight" | "bottleneck" | "shell" | "link";
const KINDS: Record<CaseKind, number> = { straight: 0, bottleneck: 1, shell: 2, link: 3 };

/** A little larger than they are, or on the ground nobody sees them. */
const DRAWN_LARGER = 1.25;

/** Points round. */
const SIDES = 10;
/** Steps along it, from the middle of the base to the bottom inside the mouth: see `stepAt` in the shader. */
const STEPS = 13;

function makeShape(): THREE.BufferGeometry {
  const points: number[] = [];
  const index: number[] = [];
  for (let step = 0; step < STEPS; step += 1) {
    for (let side = 0; side <= SIDES; side += 1) {
      const turn = (side / SIDES) * Math.PI * 2;
      points.push(Math.cos(turn), Math.sin(turn), step);
      if (step === STEPS - 1 || side === SIDES) continue;
      const at = step * (SIDES + 1) + side;
      const next = at + SIDES + 1;
      index.push(at, next, at + 1, at + 1, next, next + 1);
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  shape.setIndex(index);
  return shape;
}

const ring = new InstanceRing(makeShape(), MOST, ["fxFrom", "fxLegA", "fxLegB", "fxLegC", "fxTurn", "fxKind"]);

const vertexShader = /* glsl */ `
  attribute vec4 fxFrom;
  attribute vec4 fxLegA;
  attribute vec4 fxLegB;
  attribute vec4 fxLegC;
  // How it lies in the gun (turn about the vertical, tilt), how fast it turns about the vertical, how far it tumbles.
  attribute vec4 fxTurn;
  // Kind, radius, length, seconds until it is gone.
  attribute vec4 fxKind;
  uniform float uTime;
  uniform float gtViewModelDepth;
  varying vec3 vNormal;
  varying vec3 vWay;
  varying vec3 vPaint;
  varying float vFade;
  varying vec3 vScreen;

  vec3 fly(vec3 at, vec4 leg, float t) {
    return at + leg.xyz * t - vec3(0.0, 4.905 * t * t, 0.0);
  }

  // Along (0 to 1), radius (1 the widest) and how far the side faces along; w: 1 inside.
  vec4 stepAt(float i, float neck, float shoulder) {
    if (i < 0.5) return vec4(0.0, 0.0, -1.0, 0.0);
    if (i < 1.5) return vec4(0.0, 1.0, -1.0, 0.0);
    if (i < 2.5) return vec4(0.0, 1.0, 0.0, 0.0);
    if (i < 3.5) return vec4(0.045, 1.0, 0.0, 0.0);
    if (i < 4.5) return vec4(0.055, 0.84, 0.0, 0.0);
    if (i < 5.5) return vec4(0.09, 0.84, 0.0, 0.0);
    if (i < 6.5) return vec4(0.11, 0.97, 0.0, 0.0);
    if (i < 7.5) return vec4(shoulder, 0.95, 0.0, 0.0);
    if (i < 8.5) return vec4(shoulder + (neck < 0.9 ? 0.12 : 0.0), neck, neck < 0.9 ? 0.5 : 0.0, 0.0);
    if (i < 9.5) return vec4(1.0, neck, 0.0, 0.0);
    if (i < 10.5) return vec4(1.0, neck, 1.0, 0.0);
    if (i < 11.5) return vec4(1.0, neck * 0.82, 1.0, 1.0);
    return vec4(0.8, 0.0, 1.0, 1.0);
  }

  void main() {
    float age = uTime - fxFrom.w;
    if (age < 0.0 || age >= fxKind.w) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float a = min(age, fxLegA.w);
    float b = clamp(age - fxLegA.w, 0.0, fxLegB.w);
    float c = clamp(age - fxLegA.w - fxLegB.w, 0.0, fxLegC.w);
    vec3 at = fly(fly(fly(fxFrom.xyz, fxLegA, a), fxLegB, b), fxLegC, c);
    // Every touch takes some of the turning; it ends flat on the ground.
    float turned = (a + 0.8 * b + 0.5 * c) / max(1e-3, fxLegA.w + 0.8 * fxLegB.w + 0.5 * fxLegC.w);
    float tilt = fxTurn.y + fxTurn.w * turned;
    float yaw = fxTurn.x + fxTurn.z * (a + 0.6 * b + 0.3 * c);
    vec3 level = vec3(cos(yaw), 0.0, sin(yaw));
    vec3 along = level * cos(tilt) + vec3(0.0, sin(tilt), 0.0);
    vec3 over = vec3(0.0, cos(tilt), 0.0) - level * sin(tilt);
    vec3 aside = cross(along, over);

    bool isLink = fxKind.x > 2.5;
    float neck = isLink ? 0.95 : fxKind.x > 0.5 && fxKind.x < 1.5 ? 0.66 : 0.95;
    float shoulder = fxKind.x > 1.5 ? 0.3 : 0.72;
    vec4 place = stepAt(position.z, neck, shoulder);
    // A link is a flat clip.
    float flat1 = isLink ? 0.42 : 1.0;
    vec3 round1 = aside * position.x + over * position.y * flat1;
    vec3 shell = at + round1 * place.y * fxKind.y + along * (place.x - 0.5) * fxKind.z;
    vNormal = normalize(mix(normalize(aside * position.x + over * position.y / flat1), along * sign(place.z), abs(place.z)));

    vec3 brass = vec3(0.74, 0.42, 0.095);
    vPaint = isLink ? vec3(0.2, 0.205, 0.215) : brass;
    // The hull of a shell.
    if (fxKind.x > 1.5 && !isLink && position.z > 6.5) vPaint = vec3(0.03, 0.105, 0.075);
    if (place.w > 0.5) vPaint *= position.z > 11.5 ? 0.06 : 0.35;

    vec4 mvPosition = viewMatrix * vec4(shell, 1.0);
    vWay = shell - cameraPosition;
    vFade = 1.0 - smoothstep(fxKind.w - ${FADES_S.toFixed(2)}, fxKind.w, age);
    gl_Position = projectionMatrix * mvPosition;
    // It comes out of a gun that is drawn in front of the walls.
    float near = 1.0 - smoothstep(0.6, 0.9, -mvPosition.z);
    float inScene = gl_Position.z;
    ${VIEW_MODEL_DEPTH_VERTEX}
    gl_Position.z = mix(inScene, gl_Position.z, near);
    vScreen = vec3(gl_Position.xy / gl_Position.w * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0), near);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uSun;
  uniform float uAim;
  uniform float uLens;
  varying vec3 vNormal;
  varying vec3 vWay;
  varying vec3 vPaint;
  varying float vFade;
  varying vec3 vScreen;
  void main() {
    // Close to the eye it keeps out of a scope's glass, and off the sight line.
    float off = length(vScreen.xy);
    float alpha = vFade * mix(1.0, smoothstep(0.05, 0.16, off), vScreen.z * uAim);
    if (uLens > 0.0 && vScreen.z > 0.0 && off < uLens) discard;
    if (alpha < 0.02) discard;
    vec3 normal = normalize(gl_FrontFacing ? vNormal : -vNormal);
    vec3 way = normalize(vWay);
    vec3 back = reflect(way, normal);
    float sun = max(dot(normal, uSun), 0.0);
    // The sky over it, the pale sand under it.
    vec3 around = mix(vec3(0.3, 0.24, 0.16), vec3(0.42, 0.55, 0.75), smoothstep(-0.1, 0.2, back.y));
    around += vec3(0.5) * smoothstep(0.0, 0.08, back.y) * (1.0 - smoothstep(0.1, 0.4, back.y));
    // The dark of the land against the sky: without it brass looks like card.
    around *= 1.0 - 0.75 * smoothstep(-0.22, -0.02, back.y) * (1.0 - smoothstep(-0.02, 0.04, back.y));
    vec3 light = vec3(0.24, 0.26, 0.3) + vec3(1.15, 1.08, 0.95) * sun;
    float edge = pow(1.0 - max(dot(-way, normal), 0.0), 4.0);
    vec3 color = vPaint * light * 0.4 + (vPaint * 1.0 + edge * 0.2) * around;
    color += (vPaint + 0.25) * 2.2 * pow(max(dot(back, uSun), 0.0), 26.0);
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const material = new THREE.ShaderMaterial({
  name: "casings",
  uniforms: { uTime: fxTime, uAim: fxAim, uLens: fxGlass, uSun: { value: SUN_DIRECTION }, gtViewModelDepth: viewModelDepth },
  vertexShader,
  fragmentShader,
  side: THREE.DoubleSide,
  // For its fade alone; it hides what is behind it.
  transparent: true,
});

export const casings = { ring, material };

/** One that is still in the air, for its sound. */
type Touch = { atMs: number; isWaiting: boolean; id: WeaponId; kind: CaseKind; surface: CaseSurface; place: THREE.Vector3 };
const touches: Touch[] = Array.from({ length: MOST }, () => ({
  atMs: 0, isWaiting: false, id: "forge", kind: "straight", surface: "hard", place: new THREE.Vector3(),
}));
let nextTouch = 0;

/** Dev (tests, `?behaviour`): how many still have to touch something. */
export const waitingTouches = () => touches.reduce((sum, { isWaiting }) => sum + (isWaiting ? 1 : 0), 0);

export type Case = { kind: CaseKind; /** Metres. */ radius: number; length: number };

const flight = createCaseFlight();

/**
 * `along`: how it lies in the gun; `from`: the middle of the player. `chance` draws random numbers
 * for the picture alone.
 */
export function throwCase(
  id: WeaponId, item: Case, world: MoveWorld, from: THREE.Vector3, port: THREE.Vector3, along: THREE.Vector3, velocity: THREE.Vector3,
  nowMs: number, chance: () => number = Math.random,
): void {
  const radius = item.radius * DRAWN_LARGER;
  planCaseFlight(world, flight, from.x, from.z, port.x, port.y, port.z, velocity.x, velocity.y, velocity.z, item.kind === "link" ? radius * 0.42 : radius);
  const livesS = flight.sinks ? flight.restS : flight.restS + LIES_S + FADES_S;
  const i = ring.claim(nowMs + livesS * 1000);
  const { array } = ring;
  array[i] = flight.x;
  array[i + 1] = flight.y;
  array[i + 2] = flight.z;
  array[i + 3] = fxSeconds(nowMs);
  array.set(flight.legs, i + 4);
  const tilt = Math.asin(THREE.MathUtils.clamp(along.y, -1, 1));
  array[i + 16] = Math.atan2(along.z, along.x);
  array[i + 17] = tilt;
  array[i + 18] = (chance() - 0.5) * 14;
  // Whole half turns, so that it lies flat at the end.
  array[i + 19] = Math.PI * Math.round(flight.restS * (4 + chance() * 3)) * (chance() < 0.5 ? -1 : 1) - tilt;
  array[i + 20] = KINDS[item.kind];
  array[i + 21] = radius;
  array[i + 22] = item.length * DRAWN_LARGER;
  array[i + 23] = livesS;

  const touch = touches[nextTouch];
  nextTouch = (nextTouch + 1) % MOST;
  touch.atMs = nowMs + flight.touchS * 1000;
  touch.isWaiting = true;
  touch.id = id;
  touch.kind = item.kind;
  touch.surface = flight.surface;
  touch.place.set(flight.touchX, flight.touchY, flight.touchZ);
}

/** Calls `heard` for each that touches something for the first time in this frame. */
export function stepCasings(nowMs: number, heard: (id: WeaponId, kind: CaseKind, surface: CaseSurface, place: THREE.Vector3) => void): void {
  for (let i = 0; i < MOST; i += 1) {
    const touch = touches[i];
    if (!touch.isWaiting || touch.atMs > nowMs) continue;
    touch.isWaiting = false;
    heard(touch.id, touch.kind, touch.surface, touch.place);
  }
}

export function clearCasings(): void {
  ring.clear();
  for (const touch of touches) touch.isWaiting = false;
}
