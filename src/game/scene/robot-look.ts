import * as THREE from "three";
import { isPhone } from "../phone/phone-profile";
import { TARGET_PALETTES } from "../settings/target-colors";
import type { TargetColor } from "../types";
import { WOUNDS, type RobotWounds } from "./robot-wounds";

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
  // Joint, metal, face, lamp, coolant, cable, liner, hose, the lights on the shoulders, the loose belly plate, its bolts.
  { color: "#1b1b1f", roughness: 0.62, metalness: 0.25, wear: 0.3, light: 0 },
  { color: "#85868a", roughness: 0.36, metalness: 0.9, wear: 0, light: 0 },
  { color: "#07090c", roughness: 0.12, metalness: 0, wear: 0, light: 0 },
  { color: "#c4f0ff", roughness: 0.2, metalness: 0, wear: 0, light: 2.6 },
  { color: "#19b8f5", roughness: 0.25, metalness: 0, wear: 0, light: 1.5 },
  { color: "#17171a", roughness: 0.55, metalness: 0, wear: 0, light: 0 },
  { color: "#2b2c31", roughness: 0.52, metalness: 0.4, wear: 0.4, light: 0 },
  { color: "#0d4f6e", roughness: 0.3, metalness: 0, wear: 0, light: 0 },
  { color: "#7fdcff", roughness: 0.2, metalness: 0, wear: 0, light: 1.7 },
  paint("top", 0.46),
  { color: "#85868a", roughness: 0.36, metalness: 0.9, wear: 0, light: 0 },
];
const COOL = 7;
const BEACON = 11;
/** These parts and all after them are not drawn once the belly plate is off, and no shot meets them. */
export const LOOSE_FROM = 12;

/** Under the paint. */
const BARE_METAL = "#77736d";
/** Of a fresh dent: brighter than what an old scratch shows. */
const FRESH_METAL = "#a19e99";
/** What runs out of a dent: the light blue of the drops, nearly white on a blue robot. */
const COOLANT = "#53c8fb";
const COOLANT_ON_BLUE = "#dcf4ff";
/** Dust of the range, on feet and in corners. */
const DUST = "#a4937a";
/** Middle of the eye in the rest pose (metres), as in `head()` of robot/plate.py. */
const EYE = new THREE.Vector2(0, 1.6945);
/** Of the palette's own bright shade, at the moment of a hit. */
const FLASH_GLOW = 0.24;

/** Numbers of one robot, in the spare place at the end of its bone texture: all robots share the material. */
export const ROBOT_NUMBER = {
  /** Glow of the hit flash, 0 to 1. */
  flash: 0,
  /** How far the light of the eye and the coolant is out, 0 to 1. */
  dark: 1,
  /** How many dents count. */
  dents: 2,
  /** Light of the chest line, 1 is whole, and of the shoulders. */
  chest: 3,
  left: 4,
  right: 5,
  /** 1: the belly plate is gone. */
  plateOff: 6,
} as const;
/** A matrix; the 52 bones leave 12 of the texture's 64 free. */
const NUMBERS = 16;
/** The dents lie right before it (robot-wounds.ts). */
const DENTS = WOUNDS.most * WOUNDS.numbers;
/** The bone picture of 52 bones has 16 by 16 texels. */
const BONE_TEXELS = 256;
/** From the end of the texture, in texels of four. */
const DENTS_FROM_END = (NUMBERS + DENTS) / 4;

/** Its bone texture, made ahead of the first drawing: three makes a longer list for it, and one written before would be lost. */
function readyNumbers(skeleton: THREE.Skeleton): void {
  if (!skeleton.boneTexture) skeleton.computeBoneTexture();
  if (skeleton.boneMatrices!.length < skeleton.bones.length * 16 + NUMBERS + DENTS) throw new Error("no room for a robot's numbers");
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

/** Its wounds, all at once. */
export function setRobotWounds(skeleton: THREE.Skeleton, wounds: Readonly<RobotWounds>): void {
  readyNumbers(skeleton);
  const list = skeleton.boneMatrices!;
  const at = list.length - NUMBERS;
  list.set(wounds.list, at - DENTS);
  list[at + ROBOT_NUMBER.dents] = wounds.count;
  list[at + ROBOT_NUMBER.chest] = wounds.chest;
  list[at + ROBOT_NUMBER.left] = wounds.shoulders[0];
  list[at + ROBOT_NUMBER.right] = wounds.shoulders[1];
  list[at + ROBOT_NUMBER.plateOff] = wounds.isPlateOff ? 1 : 0;
  skeleton.boneTexture!.needsUpdate = true;
}

/** Whether the picture of it has no belly plate now. */
export function isPlateGone({ boneMatrices }: THREE.Skeleton): boolean {
  return boneMatrices !== null && boneMatrices[boneMatrices.length - NUMBERS + ROBOT_NUMBER.plateOff] > 0.5;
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
// Flash, how many dents, and the light of this part now.
flat varying vec3 vNumbers;`;

/** Bends the normal by a slope given on the resting body, by how that and the drawn one run over the screen. */
const DENTS_GLSL = /* glsl */ `
uniform highp sampler2D boneTexture;
uniform vec3 robotFresh;
uniform vec3 robotCoolant;
vec4 robotTexel(int fromEnd) {
  int at = ${BONE_TEXELS} - fromEnd;
  return texelFetch(boneTexture, ivec2(at & 15, at >> 4), 0);
}
vec3 robotBend(vec3 n, vec2 rise, vec3 px, vec3 py, float face) {
  vec3 a = cross(py, n);
  vec3 b = cross(n, px);
  float det = dot(px, a) * face;
  return normalize(abs(det) * n - sign(det) * (rise.x * a + rise.y * b));
}`;

/**
 * Every dent near this place: into bare, hole, soot, wet and the slope. Lengths are metres of the resting body. Keep
 * noise and whole-number division out of the loop: with them in it this shader took five times as long to build.
 */
const DENTS_LOOP = /* glsl */ `
vec3 dentSlope = vec3(0.0);
float dentBare = 0.0;
float dentHole = 0.0;
float dentSoot = 0.0;
float dentWet = 0.0;
float dentPrimer = 0.0;
float dentRim = 0.0;
vec3 restX = dFdx(vRest);
vec3 restY = dFdy(vRest);
if (vNumbers.y > 0.5) {
  bool glass = vPartLook.x < 0.15;
  // From afar a dent is never smaller than about two pixels, up to a limit.
  float least = min(robotPixel * 1.1, 0.016);
  float ragged = (robotNoise(vRest * 330.0) * 0.6 + robotNoise(vRest * 150.0) * 0.4 - 0.5) * robotNear;
  float flake = robotNoise(vRest * 120.0 + 3.0) * 0.6 + robotBlot * 0.25;
  for (int i = 0; i < int(vNumbers.y + 0.5); i++) {
    int texel = ${DENTS_FROM_END} - i * 3;
    vec4 place = robotTexel(texel);
    vec3 away = vRest - place.xyz;
    vec4 out_ = robotTexel(texel - 1);
    float deep = dot(away, out_.xyz);
    // No "continue": that too takes longer to build.
    if (dot(away, away) < 0.04 && abs(deep) < 0.045) {
      vec4 run = robotTexel(texel - 2);
      vec3 across = cross(out_.xyz, run.xyz);
      vec2 at = vec2(dot(away, across), dot(away, run.xyz));
      float kind = out_.w;
      float size = max(place.w, least);
      float soft = clamp(robotPixel / size, 0.04, 1.0);
      vec2 q = at;
      // A cut: a long narrow dent along this way.
      vec2 way = kind < 2.5 ? vec2(0.989, 0.149) : vec2(0.582, kind < 3.5 ? 0.813 : -0.813);
      if (kind > 1.5) {
        float half_ = kind < 2.5 ? 0.015 : 0.058;
        float along = dot(at, way) / half_;
        q = vec2(dot(at, vec2(-way.y, way.x)) / max(0.12, 1.0 - along * along), max(0.0, abs(along) - 1.0) * half_);
      }
      float r = length(q) / size;
      float r2 = r * (1.0 + ragged * (kind > 0.5 && kind < 1.5 ? 0.9 : 0.75));
      // Nothing of it on what lies further in or stands out, but for the leak.
      float here = 1.0 - smoothstep(0.55, 1.0, abs(deep) / (0.018 + size));
      vec3 outward = r > 1e-4 ? (across * q.x + run.xyz * q.y) / (length(q) + 1e-5) : vec3(0.0);
      if (kind > 1.5) outward = (across * -way.y + run.xyz * way.x) * sign(q.x);
      if (kind > 0.5 && kind < 1.5) {
        // A fist: a wide shallow dent, the paint knocked off in flakes.
        float flakes = smoothstep(0.42, 0.56, flake + (1.0 - r) * 0.34);
        dentBare = max(dentBare, here * mix(0.55, flakes, robotNear) * (1.0 - smoothstep(0.80, 0.80 + soft, r2)));
        dentSoot = max(dentSoot, here * 0.45 * (1.0 - smoothstep(0.3, 1.25, r)));
        dentHole = max(dentHole, here * robotNear * (1.0 - smoothstep(0.0, 0.0011 + robotPixel, abs(q.x + ragged * 0.014))) * (1.0 - smoothstep(0.35, 0.5, r)));
        if (r < 1.0) dentSlope += outward * here * 2.0 * r * (1.0 - r * r) * (1.0 + ragged);
        else dentSlope -= outward * here * 0.35 * smoothstep(1.35, 1.0, r);
      } else {
        float bare = 1.0 - smoothstep(1.0 - soft * 0.5, 1.0 + soft * 0.6, r2);
        if (glass) {
          // The dark glass of the face crazes.
          float turn = atan(at.y, at.x + 1e-5) * 1.7507 + ragged * 0.7;
          float craze = 1.0 - smoothstep(0.02, 0.10 + soft, abs(fract(turn) - 0.5) * r);
          bare = max(bare * 0.6, craze * (1.0 - smoothstep(1.2, 3.4, r)) * 0.8);
        }
        dentBare = max(dentBare, here * bare);
        if (!glass) dentPrimer = max(dentPrimer, here * robotNear * (1.0 - smoothstep(1.12, 1.12 + soft, r2)));
        dentHole = max(dentHole, here * (1.0 - smoothstep(0.40 - soft * 0.4, 0.44 + soft * 0.5, r2)) * (1.0 - soft * 0.55));
        dentSoot = max(dentSoot, here * 0.8 * (1.0 - smoothstep(0.9, 2.1 + ragged * 2.0, r)));
        if (r < 1.0) dentSlope += outward * here * 3.4 * r * (1.0 - r * r) * (1.0 + ragged * 2.0);
        else dentSlope -= outward * here * 0.7 * smoothstep(1.5, 1.0, r);
      }

      // The leak: a thread that wavers a little, with a drop at its end.
      if (run.w > 0.001 && at.y > 0.0 && at.y < run.w + 0.006 && deep < 0.02) {
        float own = place.x * 900.0 + place.y * 500.0;
        float waver = (sin(at.y * 88.0 + own) + 0.7 * sin(at.y * 157.0 + own * 1.7) + 0.35 * sin(at.y * 391.0 + own)) * 0.0016 * smoothstep(0.0, 0.03, at.y);
        float end = at.y / run.w;
        float wide = (0.0014 + place.w * 0.045) * mix(1.25, 0.72, end) + 0.0012 * smoothstep(0.006, 0.0, abs(run.w - 0.002 - at.y));
        wide = max(wide, min(robotPixel * 0.8, 0.0055));
        float side = (at.x + waver) / wide;
        float wet = (1.0 - smoothstep(1.0 - min(0.5, robotPixel / wide), 1.0 + min(1.0, robotPixel / wide), abs(side))) * (1.0 - smoothstep(run.w, run.w + 0.002 + robotPixel, at.y))
          * smoothstep(0.15, 0.6, at.y / size + 0.25 * (1.0 - abs(side)));
        if (wet > 0.01) {
          dentWet = max(dentWet, wet);
          dentRim = min(1.0, side * side);
          dentSlope = mix(dentSlope, -across * side * 0.8, wet);
        }
      }
    }
  }
}`;

export type RobotMaterial = THREE.MeshStandardMaterial & { setColor: (color: TargetColor) => void };

/** One for all robots of a model; a colour is changed in place. */
export function createRobotMaterial(): RobotMaterial {
  const material = new THREE.MeshStandardMaterial({ name: "robot" });
  const count = ROBOT_PARTS.length;
  const colors = ROBOT_PARTS.map(({ color }) => new THREE.Color(color.startsWith("#") ? color : "#000"));
  const flash = new THREE.Color();
  const coolant = new THREE.Color(COOLANT);
  const uniforms = {
    robotColor: { value: colors },
    robotLook: { value: ROBOT_PARTS.map(({ roughness, metalness, wear, light }) => new THREE.Vector4(roughness, metalness, wear, light)) },
    robotMetal: { value: new THREE.Color(BARE_METAL) },
    robotDust: { value: new THREE.Color(DUST) },
    robotFresh: { value: new THREE.Color(FRESH_METAL) },
    robotCoolant: { value: coolant },
    robotFlash: { value: flash },
    robotEye: { value: EYE },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = replace(replace(replace(shader.vertexShader, "#include <common>", `#include <common>
attribute vec4 _look;
uniform vec3 robotColor[${count}];
uniform vec4 robotLook[${count}];
bool robotGone = false;${VARYINGS}`), "#include <begin_vertex>", `#include <begin_vertex>
{
  int part = int(_look.z * 15.0 + 0.5);
  vPartColor = robotColor[part];
  vPartLook = robotLook[part];
  vRest = position;
  vRobot = _look.xyw;
  vNumbers = vec3(0.0, 0.0, vPartLook.w);
  #ifdef USE_SKINNING
    ivec2 last = textureSize(boneTexture, 0) - ivec2(${NUMBERS / 4}, 1);
    vec4 all = texelFetch(boneTexture, last, 0);
    vec4 hurt = texelFetch(boneTexture, last + ivec2(1, 0), 0);
    float light = 1.0 - all.y;
    if (part == ${COOL}) light *= all.w;
    if (part == ${BEACON}) light *= position.x > 0.0 ? hurt.x : hurt.y;
    vNumbers = vec3(all.x, all.z, vPartLook.w * light);
    robotGone = part >= ${LOOSE_FROM} && hurt.z > 0.5;
  #endif
}`), "#include <project_vertex>", `#include <project_vertex>
// Behind the far end of the picture: nothing of it is drawn.
if (robotGone) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);`);
    const swaps: Array<[string, string]> = [
      ["#include <common>", `#include <common>
uniform vec3 robotMetal;
uniform vec3 robotDust;
uniform vec3 robotFlash;
uniform vec2 robotEye;${VARYINGS}
${NOISE}
${DENTS_GLSL}`],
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
diffuseColor.rgb = mix(diffuseColor.rgb, robotDust, robotDirt * 0.2);
// Old paint is not one even tone.
diffuseColor.rgb *= 0.93 + robotBlot * 0.14;
diffuseColor.rgb *= 0.55 + 0.45 * vRobot.x;
${DENTS_LOOP}
// The paint is scorched round it, then comes a light rim of primer, then the metal.
diffuseColor.rgb *= 1.0 - dentSoot * 0.6;
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.7 + 0.05, dentPrimer);
diffuseColor.rgb = mix(diffuseColor.rgb, robotFresh * (0.75 + 0.5 * robotGrain), dentBare);
diffuseColor.rgb *= 1.0 - dentHole * 0.94;
// Deep blue at its edges, light where it is thick; from afar only the light.
float dentThick = dentWet * (1.0 - 0.55 * robotNear * dentRim);
diffuseColor.rgb = mix(diffuseColor.rgb, robotCoolant * mix(0.45, 1.0, dentThick), dentWet * 0.94);`],
      ["#include <roughnessmap_fragment>", `float roughnessFactor = vPartLook.x + (robotBlot - 0.5) * 0.16;
roughnessFactor = clamp(mix(mix(roughnessFactor, 0.4, robotBare), 0.95, robotDirt * 0.7), 0.06, 1.0);
roughnessFactor = mix(mix(mix(roughnessFactor, 0.38, dentBare), 0.9, max(dentHole, dentSoot * 0.5)), 0.12, dentWet);`],
      ["#include <metalnessmap_fragment>", `float metalnessFactor = mix(mix(vPartLook.y, 0.75, robotBare), 0.0, robotDirt * 0.6);
metalnessFactor = mix(metalnessFactor, 0.7, dentBare) * (1.0 - max(dentHole, dentWet));`],
      ["#include <normal_fragment_maps>", `vec3 seenX = dFdx(-vViewPosition);
vec3 seenY = dFdy(-vViewPosition);
if (vNumbers.y > 0.5) normal = robotBend(normal, vec2(dot(dentSlope, restX), dot(dentSlope, restY)), seenX, seenY, gl_FrontFacing ? 1.0 : -1.0);`],
      ["#include <emissivemap_fragment>", `if (vPartLook.w > 0.0) {
  float power = vNumbers.z * (1.0 - max(dentHole, dentBare));
  // The eye: a bright middle, a dark ring round it and a soft rim.
  float round = length(vRest.xy - robotEye) / 0.0176;
  if (vPartLook.w > 2.0) power *= mix(1.0, 0.18 + 0.16 * round, smoothstep(0.52, 0.60, round)) + 0.5 * smoothstep(0.35, 0.0, round);
  totalEmissiveRadiance += vPartColor * power;
  diffuseColor.rgb *= mix(0.06, 0.25, vNumbers.z / vPartLook.w);
}
// Its coolant has a little light of its own, as in the chest.
totalEmissiveRadiance += robotCoolant * dentWet * mix(0.34, 0.16 * (1.0 - dentRim), robotNear);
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
      coolant.set(color === "blue" ? COOLANT_ON_BLUE : COOLANT);
      flash.set(palette.flash).multiplyScalar(FLASH_GLOW);
    },
  });
}
