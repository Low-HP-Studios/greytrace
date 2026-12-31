import * as THREE from "three";
import { isPhone } from "../phone/phone-profile";
import { TARGET_PALETTES } from "../settings/target-colors";
import type { TargetColor } from "../types";

/**
 * How the robot looks that dummies and bots are: one mesh and one material, no pictures. Its file
 * (scripts/blender/make_robot.py) has a second list beside the points, `_look`: how open a place is to the sky, how
 * far its paint is worn, which part it is, and the dirt on it. Everything else is worked out here.
 */

type Part = {
  /** A colour of the palette, or its own. */
  color: "head" | "top" | "bottom" | string;
  roughness: number;
  metalness: number;
  /** How far its edges are worn down to the metal. */
  wear: number;
  /** Its own light; 0 for none. */
  light: number;
};

const paint = (color: "head" | "top" | "bottom", roughness: number): Part => ({ color, roughness, metalness: 0, wear: 1, light: 0 });

/** In the order of MATERIALS in scripts/blender/robot/kit.py. */
export const ROBOT_PARTS: readonly Part[] = [
  paint("head", 0.42),
  paint("top", 0.46),
  paint("bottom", 0.5),
  // Joint, metal, face, lamp, coolant, cable, liner, hose.
  { color: "#1b1b1f", roughness: 0.62, metalness: 0.25, wear: 0.3, light: 0 },
  { color: "#85868a", roughness: 0.36, metalness: 0.9, wear: 0, light: 0 },
  { color: "#07090c", roughness: 0.12, metalness: 0, wear: 0, light: 0 },
  { color: "#c4f0ff", roughness: 0.2, metalness: 0, wear: 0, light: 2.6 },
  { color: "#19b8f5", roughness: 0.25, metalness: 0, wear: 0, light: 1.5 },
  { color: "#17171a", roughness: 0.55, metalness: 0, wear: 0, light: 0 },
  { color: "#2b2c31", roughness: 0.52, metalness: 0.4, wear: 0.4, light: 0 },
  { color: "#0d4f6e", roughness: 0.3, metalness: 0, wear: 0, light: 0 },
];

/** Under the paint. */
const BARE_METAL = "#77736d";
/** Dust of the range, on feet and in corners. */
const DUST = "#a4937a";
/** Middle of the eye in the rest pose (metres), as in `head()` of robot/plate.py. */
const EYE = new THREE.Vector2(0, 1.6945);
/** Of the palette's own bright shade, at the moment of a hit. */
const FLASH_GLOW = 0.42;

/** Numbers of one robot, in the spare place at the end of its bone texture: all robots share the material. */
export const ROBOT_NUMBER = {
  /** Glow of the hit flash, 0 to 1. */
  flash: 0,
  /** How far the light of the eye and the coolant is out, 0 to 1. */
  dark: 1,
} as const;
/** A matrix; the 52 bones leave 12 of the texture's 64 free. */
const NUMBERS = 16;

/** Its bone texture, made ahead of the first drawing: three makes a longer list for it, and one written before would be lost. */
function readyNumbers(skeleton: THREE.Skeleton): void {
  if (!skeleton.boneTexture) skeleton.computeBoneTexture();
  if (skeleton.boneMatrices!.length < skeleton.bones.length * 16 + NUMBERS) throw new Error("no room for a robot's numbers");
}

/** Shows from the next frame on, also while its bones rest (runtime/target-anim-lod.ts). */
export function setRobotNumber(skeleton: THREE.Skeleton, number: keyof typeof ROBOT_NUMBER, value: number): void {
  readyNumbers(skeleton);
  const list = skeleton.boneMatrices!;
  const at = list.length - NUMBERS + ROBOT_NUMBER[number];
  if (list[at] === Math.fround(value)) return;
  list[at] = value;
  skeleton.boneTexture!.needsUpdate = true;
}

const replace = (chunk: string, from: string, to: string) => {
  if (!chunk.includes(from)) throw new Error(`three's shader has changed: no "${from}"`);
  return chunk.replace(from, to);
};

const NOISE = /* glsl */ `
float robotHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float robotNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(robotHash(i), robotHash(i + vec3(1, 0, 0)), f.x), mix(robotHash(i + vec3(0, 1, 0)), robotHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(robotHash(i + vec3(0, 0, 1)), robotHash(i + vec3(1, 0, 1)), f.x), mix(robotHash(i + vec3(0, 1, 1)), robotHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}`;

const VARYINGS = /* glsl */ `
varying vec3 vRest;
varying vec3 vRobot;
flat varying vec3 vPartColor;
flat varying vec4 vPartLook;
flat varying vec2 vNumbers;`;

export type RobotMaterial = THREE.MeshStandardMaterial & { setColor: (color: TargetColor) => void };

/** One for all robots of a model; a colour is changed in place. */
export function createRobotMaterial(): RobotMaterial {
  const material = new THREE.MeshStandardMaterial({ name: "robot" });
  const count = ROBOT_PARTS.length;
  const colors = ROBOT_PARTS.map(({ color }) => new THREE.Color(color.startsWith("#") ? color : "#000"));
  const flash = new THREE.Color();
  const uniforms = {
    robotColor: { value: colors },
    robotLook: { value: ROBOT_PARTS.map(({ roughness, metalness, wear, light }) => new THREE.Vector4(roughness, metalness, wear, light)) },
    robotMetal: { value: new THREE.Color(BARE_METAL) },
    robotDust: { value: new THREE.Color(DUST) },
    robotFlash: { value: flash },
    robotEye: { value: EYE },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = replace(replace(shader.vertexShader, "#include <common>", `#include <common>
attribute vec4 _look;
uniform vec3 robotColor[${count}];
uniform vec4 robotLook[${count}];${VARYINGS}`), "#include <begin_vertex>", `#include <begin_vertex>
{
  int part = int(_look.z * 15.0 + 0.5);
  vPartColor = robotColor[part];
  vPartLook = robotLook[part];
  vRest = position;
  vRobot = _look.xyw;
  vNumbers = vec2(0.0);
  #ifdef USE_SKINNING
    ivec2 last = textureSize(boneTexture, 0);
    vNumbers = texelFetch(boneTexture, last - ivec2(${NUMBERS / 4}, 1), 0).xy;
  #endif
}`);
    const swaps: Array<[string, string]> = [
      ["#include <common>", `#include <common>
uniform vec3 robotMetal;
uniform vec3 robotDust;
uniform vec3 robotFlash;
uniform vec2 robotEye;${VARYINGS}
${NOISE}`],
      ["#include <map_fragment>", `diffuseColor.rgb *= vPartColor;
// Metres to a pixel: what is finer than that fades to its mean, or it would crawl.
float robotPixel = length(fwidth(vRest));
float robotNear = 1.0 - smoothstep(0.0025, 0.007, robotPixel);
float robotGrain = 0.5;
float robotBlot = 0.5;
if (robotNear > 0.0) {
  robotGrain = mix(0.5, robotNoise(vRest * vec3(230.0, 150.0, 230.0))${isPhone ? "" : " * 0.65 + robotNoise(vRest * 520.0) * 0.35"}, robotNear);
  robotBlot = mix(0.5, robotNoise(vRest * 34.0 + 7.0), robotNear);
}
float robotWear = vRobot.y * vPartLook.z;
// A worn edge first gets lighter, then the metal shows where it was knocked.
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.012, robotWear * 0.55);
float robotBare = robotWear * smoothstep(0.50, 0.62, robotGrain * 0.62 + robotBlot * 0.42);
// Fine scratches on the flat faces, few and only from near by.
robotBare = max(robotBare, vPartLook.z * robotNear * 0.45 * smoothstep(0.83, 0.90, robotNoise(vRest * vec3(300.0, 38.0, 190.0) + 3.0)) * smoothstep(0.55, 0.75, robotBlot));
diffuseColor.rgb = mix(diffuseColor.rgb, robotMetal, robotBare);
// On the dark parts it would pass for rust.
float robotDirt = clamp(vRobot.z * (0.5 + robotBlot * 0.8), 0.0, 0.8) * step(vPartLook.w, 0.0) * (vPartLook.z > 0.9 ? 1.0 : 0.3);
diffuseColor.rgb = mix(diffuseColor.rgb, robotDust, robotDirt * 0.36);
// Old paint is not one even tone.
diffuseColor.rgb *= 0.93 + robotBlot * 0.14;
diffuseColor.rgb *= 0.55 + 0.45 * vRobot.x;`],
      ["#include <roughnessmap_fragment>", `float roughnessFactor = vPartLook.x + (robotBlot - 0.5) * 0.16;
roughnessFactor = clamp(mix(mix(roughnessFactor, 0.4, robotBare), 0.95, robotDirt * 0.7), 0.06, 1.0);`],
      ["#include <metalnessmap_fragment>", "float metalnessFactor = mix(mix(vPartLook.y, 0.75, robotBare), 0.0, robotDirt * 0.6);"],
      ["#include <emissivemap_fragment>", `if (vPartLook.w > 0.0) {
  float power = vPartLook.w * (1.0 - vNumbers.y);
  // The eye: a bright middle, a dark ring round it and a soft rim.
  float round = length(vRest.xy - robotEye) / 0.0176;
  if (vPartLook.w > 2.0) power *= mix(1.0, 0.18 + 0.16 * round, smoothstep(0.52, 0.60, round)) + 0.5 * smoothstep(0.35, 0.0, round);
  totalEmissiveRadiance += vPartColor * power;
  diffuseColor.rgb *= 0.25;
}
totalEmissiveRadiance += robotFlash * vNumbers.x;`],
      ["#include <aomap_fragment>", `reflectedLight.indirectDiffuse *= vRobot.x;
reflectedLight.indirectSpecular *= mix(vRobot.x * vRobot.x, 1.0, 0.15);`],
    ];
    for (const [from, to] of swaps) shader.fragmentShader = replace(shader.fragmentShader, from, to);
  };
  material.customProgramCacheKey = () => "robot";
  return Object.assign(material, {
    setColor(color: TargetColor) {
      const palette = TARGET_PALETTES[color];
      ROBOT_PARTS.forEach(({ color: name }, index) => {
        if (name === "head" || name === "top" || name === "bottom") colors[index].set(palette[name]);
      });
      flash.set(palette.flash).multiplyScalar(FLASH_GLOW);
    },
  });
}
