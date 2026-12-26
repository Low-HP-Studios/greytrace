import * as THREE from "three";
import type { WeaponId } from "../catalog";
import {
  BARRELS_UNDER_SIGHTS,
  DEFAULT_BAND_FRONT,
  FINISH_PATTERNS,
  type FinishId,
  getFinish,
} from "./catalog";
import { DETAIL_TILE_MM } from "./detail-texture";
import { FINISH_ZONES } from "./zones";

/**
 * The one shader every finish on every gun is drawn with. It is added to the
 * gun's own standard material: normal map, occlusion and lighting stay, only
 * colour, roughness and metalness are replaced, per zone.
 *
 * - Patterns are laid out in the gun's own space at rest (millimetres, from
 *   the `gtFinish` attribute), so they run across parts in one piece and move
 *   with a bolt or magazine.
 * - `uFinEdge` holds the distance to the nearest outer edge (made by
 *   scripts/blender/make_finish_data.py): wear and coachlines stay sharp
 *   close to the eye, whatever the texture size.
 * - A finish is a set of uniform values. Changing it compiles nothing, uploads
 *   no texture and allocates nothing; `factory` skips the whole block.
 */

/** Range of the edge distance maps (EDGE_RANGE_MM in make_finish_data.py). */
const EDGE_RANGE_MM = 8;
const ZONES = FINISH_ZONES.length;

export type FinishUniforms = {
  uFinOn: { value: number };
  /** rgb base colour (linear), a = 1 where the zone is painted. */
  uFinBase: { value: Float32Array };
  /** rgb second colour, a = pattern number. */
  uFinSecond: { value: Float32Array };
  /** rgb line colour, a = coachline strength. */
  uFinLine: { value: Float32Array };
  /** roughness, metalness, wear, unused. */
  uFinSurface: { value: Float32Array };
  /**
   * The gun at rest, mm: rear end, length; then the pattern scale (small guns:
   * finer) and where the bands cross, usually the middle of the receiver.
   */
  uFinBox: { value: THREE.Vector4 };
  /** How far ahead of there the small copy of the bands sits. */
  uFinBandFront: { value: number };
  /** 1 where the barrel goes back to its factory steel while aiming. */
  uFinBarrelClears: { value: number };
  /** Set before the first draw (it is made when a finish is first worn). */
  uFinDetail: { value: THREE.Texture | null };
};

type FinishValues = {
  on: number;
  base: Float32Array;
  second: Float32Array;
  line: Float32Array;
  surface: Float32Array;
  barrelClears: number;
};

/** By finish, and by gun as well where its barrel or its scope is a special case. */
const finishValues = new Map<string, FinishValues>();

function getFinishValues(id: FinishId, gun: WeaponId): FinishValues {
  const finish = getFinish(id);
  const paintedBarrel = finish.paintedBarrels?.includes(gun) ?? false;
  const barrelClears = paintedBarrel || BARRELS_UNDER_SIGHTS.includes(gun);
  const scope = finish.scopes?.guns.includes(gun) ? finish.scopes.optic : null;
  const key = barrelClears || scope ? `${id}|${gun}` : id;
  const known = finishValues.get(key);
  if (known) return known;
  const values: FinishValues = {
    on: Object.keys(finish.zones).length > 0 ? 1 : 0,
    base: new Float32Array(ZONES * 4),
    second: new Float32Array(ZONES * 4),
    line: new Float32Array(ZONES * 4),
    surface: new Float32Array(ZONES * 4),
    barrelClears: barrelClears ? 1 : 0,
  };
  const color = new THREE.Color();
  FINISH_ZONES.forEach((name, index) => {
    const zone = name === "optic" && scope
      ? scope
      : finish.zones[name === "barrel" && paintedBarrel ? "shell" : name];
    if (!zone) return;
    const at = index * 4;
    const put = (target: Float32Array, hex: string, w: number) => {
      color.set(hex).toArray(target, at);
      target[at + 3] = w;
    };
    put(values.base, zone.base, 1);
    put(values.second, zone.second ?? zone.base, FINISH_PATTERNS[zone.pattern]);
    put(values.line, zone.line ?? zone.base, zone.coachline ?? 0);
    values.surface.set([zone.roughness, zone.metalness, zone.wear, 0], at);
  });
  finishValues.set(key, values);
  return values;
}

export function createFinishUniforms(id: FinishId, gun: WeaponId): FinishUniforms {
  const values = getFinishValues(id, gun);
  return {
    uFinOn: { value: values.on },
    uFinBase: { value: values.base },
    uFinSecond: { value: values.second },
    uFinLine: { value: values.line },
    uFinSurface: { value: values.surface },
    uFinBox: { value: new THREE.Vector4(0, 1, 1, 0) },
    uFinBandFront: { value: DEFAULT_BAND_FRONT },
    uFinBarrelClears: { value: values.barrelClears },
    uFinDetail: { value: null },
  };
}

/** Switches what is drawn from the next frame on. */
export function setFinishUniforms(uniforms: FinishUniforms, id: FinishId, gun: WeaponId) {
  const values = getFinishValues(id, gun);
  uniforms.uFinOn.value = values.on;
  uniforms.uFinBase.value = values.base;
  uniforms.uFinSecond.value = values.second;
  uniforms.uFinLine.value = values.line;
  uniforms.uFinSurface.value = values.surface;
  uniforms.uFinBarrelClears.value = values.barrelClears;
}

const VERTEX_HEAD = /* glsl */ `
attribute vec4 gtFinish;
uniform float uFinBarrelClears;
varying vec3 vFinPos;
varying vec3 vFinNormal;
flat varying int vFinZone;
flat varying float vFinCover;
`;

const VERTEX_BODY = /* glsl */ `
vFinPos = gtFinish.xyz;
vFinNormal = normal;
vFinZone = int(gtFinish.w + 0.5);
// A bright barrel lies right under the sights, so while aiming it goes back to
// its own dark steel. What tells aiming from every other pose is the eye: it is
// on the gun's middle plane and close behind the sights. From the hip and in a
// reload it stays 13 cm or more to the side. (The barrel is part of the gun's
// body, which has the gun's own axes, in metres.)
vFinCover = 1.0;
if (vFinZone == ${FINISH_ZONES.indexOf("barrel")} && uFinBarrelClears > 0.5) {
  vec3 finEye = -(modelViewMatrix[3].xyz * mat3(modelViewMatrix)) / dot(modelViewMatrix[0].xyz, modelViewMatrix[0].xyz);
  vFinCover = max(smoothstep(0.02, 0.07, abs(finEye.x)), smoothstep(0.3, 0.5, length(finEye)));
}
`;

/** Also used by the player's suit (suits/suit-shader.ts). */
export const FINISH_NOISE_GLSL = /* glsl */ `// Value noise. The eight corners are hashed together: written out one by one
// they made most of the shader's compile time.
float finNoise(vec3 p) {
  vec3 i = floor(p);
  // Not fract(p): on a flat face that lies on a whole number, the compiler may
  // round p differently in floor and fract, and single pixels jump a full cell.
  vec3 f = p - i;
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec4 x = fract((i.x + vec4(0, 1, 0, 1)) * 0.1031);
  vec4 y = fract((i.y + vec4(0, 0, 1, 1)) * 0.1030);
  vec2 z = fract((i.z + vec2(0, 1)) * 0.0973);
  vec4 mixed = x * (y + 33.33) + y * (x + 33.33);
  vec4 rear = mixed + z.x * (z.x + 33.33);
  vec4 front = mixed + z.y * (z.y + 33.33);
  vec4 corners = mix(
    fract((x + y + rear * 2.0) * (z.x + rear)),
    fract((x + y + front * 2.0) * (z.y + front)),
    f.z);
  vec2 edges = mix(corners.xy, corners.zw, f.y);
  return mix(edges.x, edges.y, f.x);
}`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float uFinOn;
uniform vec4 uFinBase[${ZONES}];
uniform vec4 uFinSecond[${ZONES}];
uniform vec4 uFinLine[${ZONES}];
uniform vec4 uFinSurface[${ZONES}];
uniform vec4 uFinBox;
uniform float uFinBandFront;
uniform sampler2D uFinDetail;
uniform sampler2D uFinEdge;
varying vec3 vFinPos;
varying vec3 vFinNormal;
flat varying int vFinZone;
flat varying float vFinCover;

${FINISH_NOISE_GLSL}

// Distance in mm to the nearest whole number of a field that changes by
// slope per mm: lines keep their width however fast the field runs.
float finLineDistance(float field, float slope) {
  return abs(fract(field + 0.5) - 0.5) / max(slope, 1e-4);
}

float finLine(float distanceMm, float widthMm, float pixelMm) {
  float soft = max(pixelMm * 0.75, 0.04);
  // Thinner than a pixel: fade instead of flickering.
  float cover = min(1.0, widthMm / max(pixelMm * 0.6, 1e-4));
  return cover * (1.0 - smoothstep(widthMm * 0.5 - soft * 0.5, widthMm * 0.5 + soft, distanceMm));
}
`;

/**
 * Written to compile fast (a slow shader holds up the page when a gun is first
 * drawn): the patterns share one noise loop, and gradients are worked out
 * outside the branches, or the compiler has to run every branch.
 */
const FRAGMENT_BODY = /* glsl */ `
float finEdge = texture2D(uFinEdge, vRoughnessMapUv).r;
if (uFinOn > 0.5 && uFinBase[vFinZone].a > 0.5) {
  vec4 finBase = uFinBase[vFinZone];
  vec4 finSecond = uFinSecond[vFinZone];
  vec4 finLineColor = uFinLine[vFinZone];
  vec4 finSurface = uFinSurface[vFinZone];
  int finPattern = int(finSecond.a + 0.5);
  // Aiming: what faces the shooter's eye (back, and back and up) turns dark and
  // dull, so no finish glares or draws the eye below the sights.
  float finRear = smoothstep(0.62, 0.84, dot(vFinNormal, vec3(0.0, 0.5, -0.866)));
  // Everything below is in pattern millimetres: a pistol gets the same design
  // drawn finer, with wear and lines to suit.
  vec3 p = vFinPos / uFinBox.z;
  vec3 px = dFdx(p);
  vec3 py = dFdy(p);
  float mm = max(max(length(px), length(py)), 1e-4);

  // Flat projection along the face's main axis. The gradients are taken from
  // the position, so switching axis at an edge leaves no seam in the mip level.
  vec3 n = abs(vFinNormal);
  vec2 q, qx, qy;
  if (n.x >= n.y && n.x >= n.z) { q = p.zy; qx = px.zy; qy = py.zy; }
  else if (n.y >= n.z) { q = p.zx + 19.0; qx = px.zx; qy = py.zx; }
  else { q = p.xy + 37.0; qx = px.xy; qy = py.xy; }
  const float finTile = 1.0 / ${DETAIL_TILE_MM.toFixed(1)};
  vec4 finDetail = textureGrad(uFinDetail, q * finTile, qx * finTile, qy * finTile);
  float edgeMm = finEdge * ${EDGE_RANGE_MM.toFixed(1)} / uFinBox.z;
  float finOcclusion = texelRoughness.r;

  const float FIN_ROUND = 14.0;
  // Across the gun: climbs the sides and runs in over the top to the middle,
  // so a raked band meets its mirror image in a chevron.
  // Ripples and wood grain go round the middle instead: on a wide flat stock
  // the mirrored lines would meet in long dark spikes, right below the sights.
  float finSide = abs(p.x);
  if (finSide < FIN_ROUND && (finPattern == ${FINISH_PATTERNS.ripples} || finPattern == ${FINISH_PATTERNS.timber})) {
    finSide = 0.5 * (finSide * finSide / FIN_ROUND + FIN_ROUND);
  }
  float finRise = p.y - finSide;
  vec3 finGrain = p;
  // Wood grain runs along the barrel, and down a grip.
  bool finUpright = vFinZone == ${FINISH_ZONES.indexOf("grip")};
  if (finUpright) finGrain = vec3(p.x, p.z + p.y * 0.25, p.y);

  // Up to three layers of slow noise, each pattern at its own sizes.
  int finLayers = 0;
  vec3 finAt0 = p;
  vec3 finAt1 = p;
  if (finPattern == ${FINISH_PATTERNS.contours}) {
    finLayers = 2;
    finAt0 = p / 52.0 + 3.0;
    finAt1 = p / 21.0 + 11.0;
  } else if (finPattern == ${FINISH_PATTERNS.crackle}) {
    finLayers = 2;
    finAt0 = p / 17.0;
    finAt1 = finAt0 + 31.0;
  } else if (finPattern == ${FINISH_PATTERNS.heat}) {
    finLayers = 1;
    finAt0 = p / 34.0;
  } else if (finPattern == ${FINISH_PATTERNS.timber}) {
    finLayers = 1;
    finAt0 = finGrain / vec3(26.0, 26.0, 150.0);
  } else if (finPattern == ${FINISH_PATTERNS.ripples}) {
    finLayers = 3;
    finAt0 = p / vec3(70.0, 70.0, 60.0);
    finAt1 = p / 22.0 + 5.0;
  }
  vec3 finSlow = vec3(0.0);
  for (int layer = 0; layer < finLayers; layer++) {
    float noise = finNoise(layer == 0 ? finAt0 : layer == 1 ? finAt1 : p / 55.0 + 21.0);
    if (layer == 0) finSlow.x = noise;
    else if (layer == 1) finSlow.y = noise;
    else finSlow.z = noise;
  }
  vec2 finSlowStep0 = vec2(dFdx(finSlow.x), dFdy(finSlow.x));
  vec2 finSlowStep1 = vec2(dFdx(finSlow.y), dFdy(finSlow.y));
  vec2 finRiseStep = vec2(dFdx(finRise), dFdy(finRise));

  vec3 finColor = finBase.rgb;
  float finRough = finSurface.x;
  float finMetal = finSurface.y;

  if (finPattern == ${FINISH_PATTERNS.coat}) {
    finColor *= 0.93 + 0.14 * finDetail.r;
    finRough += (finDetail.r - 0.5) * 0.1;
  } else if (finPattern == ${FINISH_PATTERNS.contours}) {
    float depth = (finSlow.x * 0.72 + finSlow.y * 0.28) * 11.0;
    float slope = length(finSlowStep0 * 0.72 + finSlowStep1 * 0.28) * 11.0 / mm;
    float level = clamp((floor(depth) - 2.0) / 6.0, 0.0, 1.0);
    finColor = mix(finBase.rgb, finSecond.rgb, level * level);
    finColor *= 0.95 + 0.1 * finDetail.g;
    float major = 1.0 - step(0.5, mod(floor(depth + 0.5), 3.0));
    float line = finLine(finLineDistance(depth, slope), mix(0.3, 0.62, major), mm);
    finColor = mix(finColor, finLineColor.rgb, line * mix(0.6, 0.92, major));
    finRough += line * 0.08;
  } else if (finPattern == ${FINISH_PATTERNS.bands}) {
    float s = p.z * 0.86 + finRise * 0.5 - uFinBox.w / uFinBox.z;
    float soft = max(mm, 0.05);
    float wide = smoothstep(-soft, soft, 27.0 - abs(s));
    float second = smoothstep(-soft, soft, 6.0 - abs(s - 44.0));
    float line = smoothstep(-soft, soft, 1.5 - abs(s + 33.0));
    float hair = smoothstep(-soft, soft, 0.7 - abs(s - 55.0));
    // Long guns carry a small copy further forward: from the hip the shooter
    // sees the front of the gun, not the middle of its receiver.
    float front = s - uFinBandFront;
    float copies = step(1.0, uFinBox.z);
    second = max(second, copies * smoothstep(-soft, soft, 11.0 - abs(front)));
    line = max(line, copies * smoothstep(-soft, soft, 1.5 - abs(front + 17.0)));
    finColor = mix(finColor, finSecond.rgb, max(wide, second));
    finColor = mix(finColor, finLineColor.rgb, max(line, hair));
    finColor *= 0.96 + 0.08 * finDetail.r;
    finRough += (finDetail.r - 0.5) * 0.06;
  } else if (finPattern == ${FINISH_PATTERNS.crackle}) {
    // Two nets bent by slow noise: long cracks, and finer ones that come and go.
    vec2 bend = finSlow.xy * 9.0 + (finDetail.r - 0.5) * 3.0;
    vec2 at = (q + bend) * finTile * 0.62;
    vec4 net = textureGrad(uFinDetail, at, qx * finTile * 0.62, qy * finTile * 0.62);
    vec4 finer = textureGrad(uFinDetail, at.yx * 2.9 + 0.37, qx.yx * finTile * 1.8, qy.yx * finTile * 1.8);
    float cell = ${(DETAIL_TILE_MM / 8 / 0.62).toFixed(2)};
    float crack = finLine(net.a * 0.5 * cell, 0.14 + 0.3 * finDetail.r, mm) * mix(0.45, 1.0, finDetail.r);
    float craze = finLine(finer.a * 0.5 * cell / 2.9, 0.1, mm) * smoothstep(0.3, 0.7, net.r);
    // The glaze runs thin over an edge and pools away from it.
    float thin = 1.0 - smoothstep(0.2, 2.4 + 2.0 * finDetail.r, edgeMm);
    finColor *= 0.86 + 0.26 * finDetail.r;
    finColor = mix(finColor, finSecond.rgb, thin * 0.85);
    finColor = mix(finColor, finLineColor.rgb, max(crack * 0.8, craze * 0.5));
    // Iron flecks.
    finColor = mix(finColor, finLineColor.rgb, smoothstep(0.8, 0.88, finDetail.g) * 0.5);
    finRough += max(crack, craze) * 0.3 + thin * 0.12;
  } else if (finPattern == ${FINISH_PATTERNS.heat}) {
    float along = clamp((vFinPos.z - uFinBox.x) / uFinBox.y, 0.0, 1.0);
    float cloud = finSlow.x * 0.6 + finDetail.r * 0.4;
    // The blooms sit at the ends of the gun and creep in along the edges.
    float ends = max(smoothstep(0.55, 0.98, along), 0.8 * smoothstep(0.2, 0.0, along));
    float edgeHeat = 1.0 - smoothstep(0.0, 6.5, edgeMm - cloud * 1.5);
    float heat = clamp(edgeHeat * (0.25 + 0.5 * cloud) + ends * 0.8 + (cloud - 0.55) * 0.8, 0.0, 1.0);
    vec3 straw = vec3(0.56, 0.41, 0.20);
    vec3 plum = vec3(0.32, 0.13, 0.27);
    vec3 blue = vec3(0.08, 0.15, 0.42);
    vec3 pale = vec3(0.22, 0.40, 0.50);
    finColor = mix(finColor, straw, smoothstep(0.18, 0.4, heat));
    finColor = mix(finColor, plum, smoothstep(0.4, 0.58, heat));
    finColor = mix(finColor, blue, smoothstep(0.56, 0.74, heat));
    finColor = mix(finColor, pale, smoothstep(0.8, 1.0, heat));
    finColor *= 0.82 + 0.36 * finDetail.b;
    finRough += (finDetail.b - 0.5) * 0.22;
  } else if (finPattern == ${FINISH_PATTERNS.timber}) {
    float fibre = finDetail.b;
    if (finUpright) fibre = textureGrad(uFinDetail, q.yx * finTile, qx.yx * finTile, qy.yx * finTile).b;
    float warp = finSlow.x * 5.0;
    float rings = (finGrain.y + finSide * 0.6) * 0.11 + warp;
    float ring = fract(rings);
    float late = smoothstep(0.25, 0.95, ring) * (1.0 - smoothstep(0.95, 1.0, ring));
    finColor = mix(finColor, finSecond.rgb, late * 0.75);
    finColor *= 0.72 + 0.56 * fibre;
    float pore = smoothstep(0.68, 0.86, fibre) * smoothstep(0.4, 0.7, finDetail.r);
    finColor = mix(finColor, finLineColor.rgb, pore * 0.55);
    finRough += pore * 0.12;
  } else if (finPattern == ${FINISH_PATTERNS.ripples}) {
    // Each ripple has a sharp crest: sunlit sand climbs to it, shade falls away behind.
    float warp = finSlow.x * 4.2 + finSlow.y * 0.8;
    float field = finRise * 0.05 + p.z * 0.035 + warp;
    vec2 fieldStep = finRiseStep * 0.05 + vec2(px.z, py.z) * 0.035 + finSlowStep0 * 4.2 + finSlowStep1 * 0.8;
    float soft = clamp(length(fieldStep), 0.004, 0.5);
    float ridge = fract(field);
    float crest = smoothstep(1.0 - soft, 1.0, ridge);
    float swell = smoothstep(0.3, 0.7, finSlow.z);
    float shade = pow(1.0 - ridge, 2.2) * (1.0 - crest) + crest;
    float light = smoothstep(0.55, 0.97, ridge) * (1.0 - crest);
    finColor = mix(finColor, finSecond.rgb, shade * mix(0.4, 0.95, swell));
    finColor = mix(finColor, finLineColor.rgb, light * mix(0.85, 0.45, swell));
    // Blown grains.
    finColor *= 0.8 + 0.4 * finDetail.g;
  } else if (finPattern == ${FINISH_PATTERNS.brushed}) {
    finColor = mix(finColor, finSecond.rgb, finDetail.b);
    finRough += (finDetail.b - 0.5) * 0.2;
  } else {
    // Ruled paper: 5 mm squares, heavier every 25 mm.
    vec2 ruled = q + vec2(1.3, 0.7);
    vec2 fine = abs(fract(ruled / 5.0 + 0.5) - 0.5) * 5.0;
    vec2 heavy = abs(fract(ruled / 25.0 + 0.5) - 0.5) * 25.0;
    finColor = mix(finColor, finSecond.rgb, finDetail.r);
    float line = max(finLine(min(fine.x, fine.y), 0.16, mm) * 0.45, finLine(min(heavy.x, heavy.y), 0.34, mm) * 0.85);
    finColor = mix(finColor, finLineColor.rgb, line);
  }

  if (finLineColor.a > 0.0) {
    finColor = mix(finColor, finLineColor.rgb, finLineColor.a * (1.0 - finRear) * finLine(abs(edgeMm - 4.2), 0.75, mm));
  }
  finColor *= mix(0.45, 1.0, smoothstep(0.25, 0.85, finOcclusion));

  // Wear: chips run in from the outer edges, through a dark undercoat, down
  // to the steel or polymer the part was made of.
  if (finSurface.z > 0.0) {
    float chipNoise = finDetail.r * 0.55 + finDetail.g * 0.45;
    float reach = finSurface.z * (1.0 - 0.7 * finRear) * (max(chipNoise - 0.47, 0.0) * 5.0 + 0.06);
    float soft = max(mm, 0.08);
    float under = 1.0 - smoothstep(-soft, soft, edgeMm - reach * 1.35 - 0.08);
    float bare = 1.0 - smoothstep(-soft, soft, edgeMm - reach);
    float steel = smoothstep(0.35, 0.65, metalnessFactor);
    finColor = mix(finColor, finColor * 0.35, under * 0.7);
    finColor = mix(finColor, mix(vec3(0.035, 0.034, 0.033), vec3(0.46, 0.45, 0.43), steel), bare);
    finRough = mix(finRough, mix(0.7, 0.36, steel), bare);
    finMetal = mix(finMetal, steel * 0.95, bare);
  }

  finColor *= mix(1.0, 0.2, finRear);
  finRough = mix(finRough, max(finRough, 0.62), finRear);

  diffuseColor.rgb = mix(diffuseColor.rgb, finColor, vFinCover);
  roughnessFactor = mix(roughnessFactor, clamp(finRough, 0.08, 1.0), vFinCover);
  metalnessFactor = mix(metalnessFactor, clamp(finMetal, 0.0, 1.0), vFinCover);
}
`;

/**
 * Adds the finish to a gun material (on top of an onBeforeCompile it already
 * has, such as the view model's). All guns share one compiled program per kind
 * of base material.
 */
export function addFinishShader(
  material: THREE.Material,
  uniforms: FinishUniforms,
  edgeMap: THREE.Texture,
) {
  const patched = Object.prototype.hasOwnProperty.call(material, "onBeforeCompile");
  const before = patched ? material.onBeforeCompile : null;
  const beforeKey = patched ? material.customProgramCacheKey() : "";
  const edge = { value: edgeMap };
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms, { uFinEdge: edge });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${VERTEX_HEAD}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${FRAGMENT_HEAD}`)
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>${FRAGMENT_BODY}`,
      );
  };
  material.customProgramCacheKey = () => `gt-finish|${beforeKey}`;
}
