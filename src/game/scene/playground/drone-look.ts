import * as THREE from "three";
import { TARGET_PALETTES } from "../../settings/target-colors";
import type { TargetColor } from "../../types";
import { DRONE_BALL, DRONE_FAN } from "./drone-shape";

/**
 * How a drone is painted: one shader for the whole of it, the paint of each part
 * by its number (`DRONE_PART`). Another target colour only sets uniforms. The
 * dark ring round the bright ball and the dark ribs between the plates keep it
 * readable before a pale wall as well as before the sky.
 */

type Paint = { color: string; rough: number; metal: number };

const RUBBER = "#0d0f12";
const FRAME: Paint = { color: "#23272d", rough: 0.52, metal: 0.55 };
const STEEL: Paint = { color: "#8d949b", rough: 0.34, metal: 0.9 };
/** What a worn edge shows. */
const WORN = new THREE.Color("#aab0b5");

const mix = (from: string, to: string, share: number) => `#${new THREE.Color(from).lerp(new THREE.Color(to), share).getHexString()}`;

/** In the order of `DRONE_PART`: shell, side, frame, metal, ball, rubber, blade. */
function paintsOf(color: TargetColor): Paint[] {
  const { top, bottom, flash } = TARGET_PALETTES[color];
  return [
    { color: mix(top, flash, 0.1), rough: 0.42, metal: 0.12 },
    { color: mix(top, bottom, 0.35), rough: 0.46, metal: 0.12 },
    FRAME,
    STEEL,
    { color: mix(flash, "#ffffff", 0.2), rough: 0.18, metal: 0 },
    { color: RUBBER, rough: 0.8, metal: 0 },
    { color: "#3a3f46", rough: 0.45, metal: 0.4 },
  ];
}

const PARTS = 7;
/** Radians a second. Five blades look alike after 72 degrees: faster, they stand still or run backward at 60 pictures a second. */
const FAN_SPEED = 21;

export type DroneLook = {
  material: THREE.MeshStandardMaterial;
  setColor: (color: TargetColor) => void;
  /** Turns the fans; seconds of the game. */
  turnFans: (seconds: number) => void;
  dispose: () => void;
};

export function createDroneLook(): DroneLook {
  const uniforms = {
    droneColor: { value: Array.from({ length: PARTS }, () => new THREE.Color()) },
    /** Roughness and metal. */
    droneFinish: { value: Array.from({ length: PARTS }, () => new THREE.Vector2()) },
    droneBright: { value: new THREE.Color() },
    droneRim: { value: new THREE.Color() },
    droneFan: { value: 0 },
  };
  const material = new THREE.MeshStandardMaterial({ color: "#ffffff" });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const [fanX, fanY, fanZ] = [DRONE_FAN.x, DRONE_FAN.y, DRONE_FAN.z].map((value) => value.toFixed(4));
    // The axis of the fan on the right: up, leaned as in drone-shape.ts.
    const axis = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(-DRONE_FAN.ahead, 0, DRONE_FAN.out, "ZXY"));
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
attribute float hitGlow;
attribute float dronePart;
attribute float droneWear;
attribute float droneShade;
uniform float droneFan;
flat varying int vPart;
varying float vHitGlow;
varying float vWear;
varying float vShade;
varying vec3 vRest;
vec3 turnBlade(vec3 v, float side) {
  vec3 axis = normalize(vec3(side * ${axis.x.toFixed(5)}, ${axis.y.toFixed(5)}, ${axis.z.toFixed(5)}));
  float s = sin(droneFan * side);
  float c = cos(droneFan * side);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
if (dronePart > 5.5) objectNormal = turnBlade(objectNormal, sign(position.x));`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
vHitGlow = hitGlow;
vPart = int(dronePart + 0.5);
vWear = droneWear;
vShade = droneShade;
vRest = position;
if (dronePart > 5.5) {
  float side = sign(position.x);
  vec3 middle = vec3(side * ${fanX}, ${fanY}, ${fanZ});
  transformed = middle + turnBlade(position - middle, side);
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
uniform vec3 droneColor[${PARTS}];
uniform vec2 droneFinish[${PARTS}];
uniform vec3 droneBright;
uniform vec3 droneRim;
flat varying int vPart;
varying float vHitGlow;
varying float vWear;
varying float vShade;
varying vec3 vRest;
float droneHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1130, 0.1370));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float droneNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(droneHash(i), droneHash(i + vec3(1, 0, 0)), f.x), mix(droneHash(i + vec3(0, 1, 0)), droneHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(droneHash(i + vec3(0, 0, 1)), droneHash(i + vec3(1, 0, 1)), f.x), mix(droneHash(i + vec3(0, 1, 1)), droneHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
float worn = vWear * smoothstep(0.34, 0.62, droneNoise(vRest * 46.0));
float dust = droneNoise(vRest * 23.0);
diffuseColor.rgb = mix(droneColor[vPart] * (0.93 + 0.14 * dust), vec3(${WORN.r.toFixed(4)}, ${WORN.g.toFixed(4)}, ${WORN.b.toFixed(4)}), worn * 0.62);
diffuseColor.rgb *= mix(0.3, 1.0, vShade);`)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = mix(droneFinish[vPart].x + 0.16 * (dust - 0.5), 0.36, worn);`)
      .replace("#include <metalnessmap_fragment>", `float metalnessFactor = mix(droneFinish[vPart].y, 0.85, worn);`)
      .replace("#include <emissivemap_fragment>", `
if (vPart == 4) {
  // A lamp behind glass: near white in the middle, the target's own colour at the rim.
  float edge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
  float iris = length(vRest.xy) / ${DRONE_BALL.radius.toFixed(4)};
  float line = smoothstep(0.03, 0.0, abs(iris - 0.52)) * step(vRest.z, ${DRONE_BALL.z.toFixed(4)});
  totalEmissiveRadiance = mix(droneBright, droneRim, smoothstep(0.02, 0.55, edge)) * (1.0 - 0.45 * line);
  diffuseColor.rgb *= 0.35;
}
totalEmissiveRadiance += (vPart == 4 ? vec3(0.5) : mix(droneRim, vec3(1.0), 0.15) * (vPart < 2 ? 0.75 : 0.16)) * vHitGlow;`)
      // The corners get less of the sky's light and of its mirror image too.
      .replace("#include <aomap_fragment>", `reflectedLight.indirectDiffuse *= vShade;
reflectedLight.indirectSpecular *= vShade * vShade;`);
  };
  material.customProgramCacheKey = () => "playground-drone";
  return {
    material,
    setColor(color) {
      paintsOf(color).forEach(({ color: paint, rough, metal }, i) => {
        uniforms.droneColor.value[i].set(paint);
        uniforms.droneFinish.value[i].set(rough, metal);
      });
      const { flash } = TARGET_PALETTES[color];
      uniforms.droneRim.value.set(flash);
      uniforms.droneBright.value.set(flash).lerp(new THREE.Color("#ffffff"), 0.8);
    },
    turnFans(seconds) {
      uniforms.droneFan.value = (seconds * FAN_SPEED) % (Math.PI * 2);
    },
    dispose: () => material.dispose(),
  };
}
