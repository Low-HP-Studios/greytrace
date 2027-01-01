import * as THREE from "three";
import type { MovementMap } from "../../../sim/maps/moves/movement-map";
import { getNoiseTexture } from "../beach/beach-shaders";
import { getGrainTexture } from "../beach/grain-texture";
import { HALL_LAMP_COLOR } from "../hall/hall-shader";
import { MAP_COLORS } from "../map-palette";
import { sceneryTime } from "../scenery-time";
import { addDetailUniforms, DETAIL_GLSL } from "../surface-detail";
import { roofLamps, TEAL, WALL_LAMPS, wallRows } from "./moves-light";
import { MOVES_LOOK, PALE_HIGH, SIDE_COLOR, SLIDES } from "./moves-pieces";
import { EDGE, isShaft, WALL_GAP } from "./moves-shape";

/**
 * How a movement map is drawn: one shader for everything built (moves-pieces.ts) and one for the
 * water. Light is worked out ahead (moves-light.ts); what shines is the lamps, the teal lines and
 * the frames of the checkpoints. The same shaders serve every map, only numbers differ.
 */

/** No map has more checkpoints. */
export const MOST_GATES = 16;

const LOOKS = Object.entries(MOVES_LOOK).map(([name, value]) => `const int L_${name.toUpperCase()} = ${value};`).join("\n");
const EDGES = Object.entries(EDGE).map(([name, value]) => `const int E_${name.toUpperCase()} = ${value};`).join("\n");
const f = (value: number) => value.toFixed(4);

const PARS = /* glsl */ `
  uniform vec4 uRoom;   // its walls: x from, x to, z from, z to
  uniform vec4 uHeights; // water, where the pale wall ends, roof, 1 for a shaft
  uniform vec4 uLamps;  // the lines under the roof: first x, gap, count, height
  uniform vec2 uRows;   // the rows round the walls: first height, gap
  uniform vec3 uLamp;
  uniform vec3 uAccent;
  uniform vec3 uHaze;
  uniform vec2 uHazeAt; // where it begins and where it is thickest, metres

  vec3 throughHaze(vec3 color, float metres, float most) {
    return mix(color, uHaze, smoothstep(uHazeAt.x, uHazeAt.y, metres) * most);
  }
  // A bright line of half width "inner" as something rough shows it: a core with long, faint skirts.
  float streak(float u, float inner, float w) {
    return (atan((u + inner) / w) - atan((u - inner) / w)) * 0.3183;
  }
  // The lamps of the room, and a hint of its walls, as a mirror at p sees them along r. "blur": how rough it is.
  vec3 lampsSeen(vec3 p, vec3 r, float blur) {
    r += step(abs(r), vec3(1e-4)) * 1e-4;
    float tx = ((r.x > 0.0 ? uRoom.y : uRoom.x) - p.x) / r.x;
    float tz = ((r.z > 0.0 ? uRoom.w : uRoom.z) - p.z) / r.z;
    float tw = min(tx, tz);
    vec3 at = p + r * tw;
    float wide = 0.04 + blur * tw;
    if (uHeights.w > 0.5) {
      float row = (at.y - uRows.x) / uRows.y;
      float from = (fract(row + 0.5) - 0.5) * uRows.y;
      float there = step(-0.5, row) * step(at.y, uHeights.z - 0.6);
      return uLamp * (vec3(0.055) + streak(from, 0.065, wide) * 1.7 * there);
    }
    float pale = 1.0 - smoothstep(-0.5, 0.5, (at.y - uHeights.y) / max(wide, 0.1));
    vec3 wall = uLamp * mix(0.018, 0.085, pale) + uAccent * streak(at.y - uHeights.z + ${f(TEAL.underRoof)}, 0.035, wide) * 1.4;
    if (r.y <= 0.0) return wall;
    float ty = (uLamps.w - p.y) / r.y;
    vec3 up = p + r * ty;
    float line = (up.x - uLamps.x) / uLamps.y;
    float nearest = clamp(floor(line + 0.5), 0.0, uLamps.z - 1.0);
    float spread = (0.02 + blur * ty) * 0.6;
    vec3 roof = uLamp * (0.006 + streak((line - nearest) * uLamps.y, 0.11, spread) * 2.0);
    return mix(wall, roof, smoothstep(-0.5, 0.5, (at.y - uLamps.w) / max(wide * 1.5, 0.05)));
  }
`;

const VERTEX = /* glsl */ `
  ${LOOKS}
  attribute vec4 tint;
  attribute vec4 face;
  attribute vec4 light;
  attribute vec3 writing;
  uniform vec2 uPicture;
  varying float vShown;
  varying vec3 vPos;
  varying vec3 vNormal;
  varying vec2 vMetre;
  varying vec4 vFace;
  flat varying vec4 vTint;
  varying vec4 vLight;
  varying vec3 vWriting;
  #ifndef MIRROR
    #include <common>
    #include <shadowmap_pars_vertex>
  #endif
  void main() {
    vPos = position;
    vNormal = normal;
    vMetre = uv;
    vFace = face;
    vTint = vec4(tint.rgb * tint.rgb / 65025.0, tint.a);
    vLight = light;
    vWriting = writing;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    vShown = 1.0;
    int look = int(tint.a + 0.5);
    if (look == L_LAMP || look == L_GLOW) {
      // A thin light far away is never drawn thinner than a pixel and a half, only weaker, or it falls to pieces.
      vec3 v = abs(normal.y) > 0.5 ? vec3(0.0, 0.0, -sign(normal.y)) : vec3(0.0, 1.0, 0.0);
      vec3 u = cross(v, normal);
      bool upright = face.z < face.w;
      vec3 thin = upright ? u * face.x : v * face.y;
      vec3 along = upright ? v * (face.y > 0.0 ? -1.0 : 1.0) : u * (face.x > 0.0 ? -1.0 : 1.0);
      vec4 middle = projectionMatrix * viewMatrix * vec4(position - thin, 1.0);
      vec4 inward = projectionMatrix * viewMatrix * vec4(position - thin + along * 0.2, 1.0);
      if (middle.w > 0.2 && inward.w > 0.2 && gl_Position.w > 0.2) {
        vec2 at = middle.xy / middle.w * uPicture * 0.5;
        vec2 way = inward.xy / inward.w * uPicture * 0.5 - at;
        vec2 outward = gl_Position.xy / gl_Position.w * uPicture * 0.5 - at;
        vec2 side = normalize(vec2(-way.y, way.x) + vec2(1e-6));
        float far = dot(outward, side);
        if (abs(far) < 0.75) {
          vShown = max(0.3, abs(far) / 0.75);
          gl_Position.xy = (at + side * (far < 0.0 ? -0.75 : 0.75)) / (uPicture * 0.5) * middle.w;
          gl_Position.zw = middle.zw;
          gl_Position.z -= 2e-5 * middle.w;
        }
      }
    }
    #ifndef MIRROR
      vec3 transformedNormal = normalMatrix * normal;
      vec4 worldPosition = vec4(position, 1.0);
      #include <shadowmap_vertex>
    #endif
  }
`;

const FRAGMENT = /* glsl */ `
  #ifndef MIRROR
    #include <common>
    #include <packing>
    #include <bsdfs>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
  #endif
  ${LOOKS}
  ${EDGES}
  varying float vShown;
  varying vec3 vPos;
  varying vec3 vNormal;
  varying vec2 vMetre;
  varying vec4 vFace;
  flat varying vec4 vTint;
  varying vec4 vLight;
  varying vec3 vWriting;
  uniform sampler2D uLight;
  uniform sampler2D uNoise;
  uniform sampler2D uGrain;
  uniform sampler2D uWriting;
  uniform float uFine;
  uniform float uGates[${MOST_GATES}];
  uniform float uFeet;
  uniform vec3 uSide;
  ${PARS}
  ${DETAIL_GLSL}

  // How much of a pixel lies between "from" and "to", measured from an edge.
  float overlap(float d, float from, float to, float pixel) {
    return clamp((min(d + pixel * 0.5, to) - max(d - pixel * 0.5, from)) / pixel, 0.0, 1.0);
  }
  bool has(int bits, int one) { return (bits & one) != 0; }

  void main() {
    int look = int(vTint.a + 0.5);
    vec3 n = normalize(vNormal);
    vec3 toEye = cameraPosition - vPos;
    float metres = length(toEye);
    toEye /= metres;
    vec3 lightOut;

    if (look == L_LAMP || look == L_GLOW) {
      float level = look == L_LAMP ? 2.5 : 1.3;
      int gate = int(vLight.w + 0.5);
      if (gate > 0) level = uGates[gate - 1];
      lightOut = (look == L_LAMP ? uLamp : uAccent) * level * vShown;
      // So much light is white in its middle.
      if (gate > 0) lightOut += vec3(0.5) * max(level - 1.2, 0.0) * vShown;
      lightOut = throughHaze(lightOut, metres, 0.45);
    } else {
      vec2 px = max(fwidth(vFace.xy), vec2(1e-4));
      float pixel = max(px.x, px.y);
      vec2 edge = vFace.zw - abs(vFace.xy);
      float rim = min(edge.x, edge.y);
      int marks = int(vLight.w + 0.5);
      vec4 light = vLight;
      if (vLight.z < -0.5) {
        light = texture2D(uLight, vLight.xy);
        light.rgb *= light.rgb * 4.0;
      }
      vec4 broad = texture2D(uNoise, vMetre * 0.083 + 0.17);
      vec4 fine = texture2D(uNoise, vMetre * 0.41 + 0.61);
      vec4 grain = texture2D(uGrain, vMetre * 1.35) * 2.0 - 1.0;
      float close = uFine * (1.0 - smoothstep(0.004, 0.02, pixel));
      vec2 wear = close > 0.0 ? detailWear(vMetre) * close : vec2(0.0);
      vec3 color = vTint.rgb;
      float gloss = 0.0;
      float blur = 0.2;
      float paint = 0.0; // of a line that has to be seen: it is never quite in the dark

      // Clouds of cast concrete, small holes of air in it, and grain.
      float cloud = (broad.r - 0.5) * 0.24 + (broad.b - 0.5) * 0.16 + (fine.g - 0.5) * 0.1;
      float air = smoothstep(0.72, 0.8, texture2D(uGrain, vMetre * 0.5).r) * 0.3 * close;
      float stone = 1.0 + cloud + grain.r * 0.13 * uFine - air;

      if (look == L_TOP) {
        vec2 cut = (0.5 - abs(fract(vMetre / 3.0) - 0.5)) * 3.0;
        vec2 each = max(fwidth(vMetre), vec2(1e-4));
        float joint = max(detailLine(cut.x, 0.006, each.x), detailLine(cut.y, 0.006, each.y));
        vec4 h4 = detailHash(floor(vMetre / 3.0) + 5.0);
        color *= (stone * 0.6 + 0.4) * (1.0 + (h4.x - 0.5) * 0.09) * (1.0 - joint * 0.45);
        // Where many have run it is ground smooth and a little darker.
        float worn = smoothstep(0.42, 0.75, broad.g * 0.6 + fine.b * 0.4);
        color *= 1.0 - worn * 0.1;
        color = mix(color, color * 0.55, wear.x * 0.25);
        float chip = detailChips(wear.y, exp(-rim * 9.0) * 0.8);
        color = mix(color, color * 0.5, chip * 0.6);
        float drawn = 0.0;
        // Arrows down a slide, in the color of everything hands and feet work on.
        if (marks >= ${SLIDES}) {
          marks -= ${SLIDES};
          float s = vFace.y + abs(vFace.x) * 0.55;
          float bar = abs(fract(s / 2.4) - 0.5) * 2.4;
          float one = fwidth(s);
          float arrow = clamp((0.17 + one * 0.5 - bar) / one, 0.0, 1.0) * min(1.0, 0.34 / one) * overlap(abs(vFace.x), 0.0, vFace.z * 0.55, px.x);
          color = mix(color, vec3(0.74, 0.39, 0.02), arrow * (1.0 - 0.5 * wear.y - 0.35 * worn));
          paint = max(paint, arrow * 0.5);
        }
        // A white rim wherever it ends in a drop. Far away it stays whole, only weaker.
        float left = vFace.x + vFace.z;
        float right = vFace.z - vFace.x;
        float low = vFace.y + vFace.w;
        float high = vFace.w - vFace.y;
        const float W = 0.13;
        if (has(marks, E_LEFT)) drawn = max(drawn, overlap(left, 0.0, W, px.x));
        if (has(marks, E_RIGHT)) drawn = max(drawn, overlap(right, 0.0, W, px.x));
        if (has(marks, E_LOW)) drawn = max(drawn, overlap(low, 0.0, W, px.y));
        if (has(marks, E_HIGH)) drawn = max(drawn, overlap(high, 0.0, W, px.y));
        if (has(marks, E_LEFTLOW)) drawn = max(drawn, overlap(left, 0.0, W, px.x) * overlap(low, 0.0, W, px.y));
        if (has(marks, E_RIGHTLOW)) drawn = max(drawn, overlap(right, 0.0, W, px.x) * overlap(low, 0.0, W, px.y));
        if (has(marks, E_RIGHTHIGH)) drawn = max(drawn, overlap(right, 0.0, W, px.x) * overlap(high, 0.0, W, px.y));
        if (has(marks, E_LEFTHIGH)) drawn = max(drawn, overlap(left, 0.0, W, px.x) * overlap(high, 0.0, W, px.y));
        drawn *= 1.0 - 0.45 * chip - 0.25 * wear.y;
        color = mix(color, vec3(0.93, 0.95, 0.95), drawn);
        paint = max(paint, drawn);
        gloss = mix(0.35, 0.7, worn) * (1.0 - drawn * 0.5);
        blur = mix(0.14, 0.07, worn);
      } else if (look == L_SIDE || look == L_TOUCH || look == L_BLOCK || look == L_HALL) {
        float top = vFace.w - vFace.y;
        bool isHall = look == L_HALL;
        // Concrete under its yellow band, the same as the sides beside it.
        if (look == L_TOUCH) color = uSide;
        // Cast in forms: joints between the sheets and the holes of what held them together.
        vec2 sheet = isHall ? vec2(2.5, 1.25) : vec2(2.0, 1.2);
        vec2 joint = (0.5 - abs(fract(vMetre / sheet) - 0.5)) * sheet;
        vec2 one = max(fwidth(vMetre), vec2(1e-4));
        float line = detailLine(joint.x, isHall ? 0.012 : 0.006, one.x);
        line = max(line, detailLine(joint.y, 0.005, one.y) * 0.6);
        vec4 h4 = detailHash(floor(vMetre / sheet) + 9.0);
        color *= stone * (1.0 + (h4.x - 0.5) * 0.1);
        color *= 1.0 - line * 0.45;
        vec2 hole = vec2(joint.x - sheet.x * 0.2, joint.y - sheet.y * 0.5);
        float tie = (1.0 - smoothstep(0.022 - pixel, 0.022 + pixel, length(hole))) * min(1.0, 0.03 / pixel);
        color *= 1.0 - tie * 0.6;
        // Rain of years from above, and what the water left where it stood higher.
        float run = texture2D(uNoise, vMetre * vec2(0.37, 0.035) + 0.2).b * 0.6 + texture2D(uNoise, vMetre * vec2(1.1, 0.06)).a * 0.4;
        color *= 1.0 - smoothstep(0.5, 0.8, run) * 0.22;
        float over = vPos.y - uHeights.x;
        float wet = 1.0 - smoothstep(0.25, 0.9, over + (fine.a - 0.5) * 0.5);
        color *= mix(vec3(1.0), vec3(0.36, 0.44, 0.42), wet);
        gloss = (look == L_BLOCK ? 0.2 : 0.1) + wet * 0.4;
        blur = 0.2;
        if (look == L_TOUCH) {
          color = mix(color, vTint.rgb * (1.0 + cloud * 0.5 - wear.x * 0.15), overlap(top, 0.0, 0.5, px.y));
          paint = overlap(top, 0.0, 0.5, px.y) * 0.4;
        } else if (look == L_SIDE && marks == 1) {
          // The lip one sees from the far side of a gap.
          float lip = overlap(top, 0.0, 0.1, px.y) * (1.0 - 0.3 * wear.y);
          color = mix(color, vec3(0.93, 0.95, 0.95), lip);
          paint = lip;
        }
        if (vWriting.z > 0.5) {
          float ink = texture2D(uWriting, vWriting.xy).r;
          float held = ink * (1.0 - 0.3 * wear.y - 0.16 * smoothstep(0.4, 0.7, broad.b)) * (1.0 - tie * 0.5 - line * 0.3);
          vec3 inkColor = marks == 1 ? vec3(0.5, 0.53, 0.53) : marks == 2 ? vec3(0.035, 0.043, 0.047) : uAccent * 1.1;
          color = mix(color, inkColor, held);
          if (marks == 3) paint = held * 0.8;
        }
      } else if (look == L_YELLOW) {
        // Sheets of steel, painted: scuffed by boots in the lower half, bare at the edges.
        vec2 joint = (0.5 - abs(fract(vMetre / 2.2) - 0.5)) * 2.2;
        color *= 1.0 + cloud * 0.45;
        color *= 1.0 - 0.45 * max(detailLine(joint.x, 0.006, px.x), detailLine(joint.y, 0.006, px.y));
        float scuff = smoothstep(0.52, 0.8, texture2D(uNoise, vMetre * vec2(1.3, 0.11) + 0.3).b * 0.6 + broad.g * 0.4);
        color *= 1.0 - scuff * 0.22;
        float chip = detailChips(wear.y, exp(-rim * 16.0));
        color = mix(color, vec3(0.16, 0.165, 0.17), chip * 0.75 + wear.x * 0.15);
        paint = 0.35;
        gloss = 0.4;
        blur = 0.13;
      } else if (look == L_STEEL) {
        color *= 1.0 + (broad.r - 0.5) * 0.3 + grain.r * 0.05 * uFine;
        color = mix(color, color * 1.9 + 0.01, exp(-rim * 90.0) * 0.5 * close);
        gloss = 0.5;
        blur = 0.15;
      } else if (look == L_ROOF) {
        float wave = abs(fract(vMetre.x / 0.6) - 0.5) * 2.0;
        color *= mix(mix(0.5, 1.2, smoothstep(0.35, 0.65, wave)), 0.85, smoothstep(0.1, 0.4, fwidth(vMetre.x) / 0.6));
      } else {
        // The pipe: one narrow sheet beside the other, in lengths of four metres.
        float length4 = (0.5 - abs(fract((vPos.y - uRows.x) / uRows.y) - 0.5)) * uRows.y;
        color *= 1.0 + cloud * 0.6 + (fract(float(int(atan(vNormal.z, vNormal.x) * 40.0)) * 0.37) - 0.5) * 0.08;
        color *= 1.0 - 0.55 * detailLine(edge.x, 0.008, px.x);
        color *= 1.0 - 0.6 * detailLine(length4, 0.03, px.y);
        float run = texture2D(uNoise, vec2(vFace.x * 0.6 + vNormal.x * 3.0, vPos.y * 0.03)).b;
        color *= 1.0 - smoothstep(0.5, 0.8, run) * 0.3;
        color *= 1.0 - 0.5 * (1.0 - smoothstep(0.2, 0.9, vPos.y - uHeights.x));
        gloss = 0.55;
        blur = 0.13;
      }

      float shadow = 1.0;
      #ifndef MIRROR
        // Only what stands on it throws one: the light of the figures knows nothing of the slabs between.
        shadow = mix(1.0, getShadowMask(), smoothstep(-4.5, -3.0, vPos.y - uFeet) * smoothstep(0.1, 0.5, light.r));
      #endif
      vec3 falls = uLamp * max(light.r, paint * 0.45) * mix(0.42, 1.0, shadow) + uAccent * (light.b + light.g * 0.11);
      lightOut = color * falls;
      if (gloss > 0.0 && uFine > 0.5) {
        vec3 bent = normalize(n + vec3(broad.g - 0.5, 0.0, broad.a - 0.5) * 0.03);
        float glance = clamp(dot(toEye, bent), 0.0, 1.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - glance, 5.0);
        vec3 ray = reflect(-toEye, bent);
        lightOut += lampsSeen(vPos, normalize(ray), blur) * min(fresnel, 0.45) * gloss * light.a * light.a * mix(0.6, 1.0, shadow) * (light.r / (light.r + 0.35));
      }
      lightOut = throughHaze(lightOut, metres, look == L_HALL || look == L_ROOF ? 0.9 : 0.7);
    }

    #ifdef MIRROR
      // How far it is, for whatever else shows in the water.
      gl_FragColor = vec4(lightOut, metres);
    #else
      gl_FragColor = vec4(lightOut, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    #endif
  }
`;

const WATER_VERTEX = /* glsl */ `
  uniform mat4 uMirrorView;
  varying vec3 vPos;
  varying vec4 vMirror;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPos = world.xyz;
    vMirror = uMirrorView * world;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const WATER_FRAGMENT = /* glsl */ `
  #include <common>
  varying vec3 vPos;
  varying vec4 vMirror;
  uniform sampler2D uNoise;
  uniform sampler2D uGrain;
  uniform sampler2D uPool;
  uniform sampler2D uMirror;
  uniform float uHasMirror;
  uniform float uTime;
  uniform float uNow;
  uniform vec3 uDeep;
  uniform vec4 uSplash; // where somebody fell in, and when
  uniform vec4 uBody;   // his feet and how tall he is; 0: nobody
  ${PARS}

  // The swell: long and slow, with a small quick one over it. The slope of it, not its height.
  vec2 slopeAt(vec2 p, float metres) {
    vec2 a = texture2D(uNoise, p * 0.042 + uTime * vec2(0.009, 0.006)).rg - 0.5;
    vec2 b = texture2D(uNoise, p.yx * 0.11 - uTime * vec2(0.013, -0.01)).gr - 0.5;
    vec2 c = texture2D(uNoise, p * 0.29 + uTime * vec2(-0.03, 0.024)).rg - 0.5;
    return a * 0.035 + b * 0.04 + c * 0.03 * exp(-metres * 0.04);
  }

  void main() {
    vec3 toEye = cameraPosition - vPos;
    float metres = length(toEye);
    toEye /= metres;
    vec2 slope = slopeAt(vPos.xz, metres);
    float foam = 0.0;
    float age = uNow - uSplash.w;
    if (age > 0.0 && age < 3.0) {
      // Rings that run out from where he fell in.
      vec2 from = vPos.xz - uSplash.xz;
      float far = length(from);
      float front = 0.35 + age * 2.3;
      float ring = sin((far - front) * 7.0) * exp(-abs(far - front + 0.7) * 1.5) * exp(-age * 1.3);
      slope += from / max(far, 0.05) * ring * 0.34;
      foam = exp(-far * far / (0.3 + age * 0.9)) * exp(-age * 2.2) * smoothstep(0.35, 0.7, texture2D(uNoise, vPos.xz * 0.7 + uTime * 0.05).b + 0.25 * exp(-age));
    }
    vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
    vec4 pool = texture2D(uPool, (vPos.xz - uRoom.xz) / (uRoom.yw - uRoom.xz));
    float glance = clamp(dot(toEye, n), 0.0, 1.0);
    float fresnel = 0.16 + 0.84 * pow(1.0 - glance, 3.2);
    vec3 ray = reflect(-toEye, n);
    ray.y = max(ray.y, 0.01);

    vec3 seen;
    if (uHasMirror > 0.5) {
      // Drawn out toward the eye, as in every water one looks over.
      vec2 uv = vMirror.xy / vMirror.w;
      float lean = 1.0 / (0.25 + toEye.y);
      vec2 flatWay = toEye.xz / max(length(toEye.xz), 1e-3);
      vec2 bend = vec2(dot(slope, vec2(-flatWay.y, flatWay.x)) * 0.45, dot(slope, flatWay) * 0.9) * min(lean, 2.2) * 0.5;
      // Shallow things near the water are bent less.
      bend *= min(1.0, 6.0 / metres + 0.25);
      vec4 near = texture2D(uMirror, clamp(uv + bend, 0.002, 0.998));
      seen = near.rgb * 0.5 + texture2D(uMirror, clamp(uv + bend * 1.5, 0.002, 0.998)).rgb * 0.3 + texture2D(uMirror, clamp(uv + bend * 0.5, 0.002, 0.998)).rgb * 0.2;
      if (uBody.w > 0.0) {
        // Himself: as far from this ray as the nearest of his middle is, if nothing stands before him.
        vec2 to = uBody.xz - vPos.xz;
        float run = max(dot(ray.xz, ray.xz), 1e-4);
        float t = clamp(dot(to, ray.xz) / run, 0.0, 60.0);
        vec3 at = vPos + ray * t;
        float y = clamp(at.y, uBody.y + 0.2, uBody.y + uBody.w - 0.14);
        float share = (y - uBody.y) / uBody.w;
        float girth = mix(0.16, 0.3, smoothstep(0.1, 0.68, share)) * mix(1.0, 0.42, smoothstep(0.8, 0.9, share));
        float off = length(vec3(at.x - uBody.x, at.y - y, at.z - uBody.z));
        float body = (1.0 - smoothstep(girth * 0.75, girth * 1.15, off)) * step(metres + t, near.a + 0.4);
        seen = mix(seen, vec3(0.05, 0.055, 0.058), body * 0.85);
      }
    } else {
      // No walls in it, only what shines: so it is darker than a mirror, and stays water to the far end.
      seen = lampsSeen(vPos, normalize(ray), 0.02) * pool.a * vec3(0.72, 0.9, 0.9);
      fresnel *= 0.62;
    }
    vec3 deep = uDeep * (0.25 + pool.r * 0.9) * (0.9 + (texture2D(uNoise, vPos.xz * 0.05 - uTime * 0.004).r - 0.5) * 0.5) + uAccent * pool.b * 0.05;
    deep *= 1.0 + (slope.x + slope.y * 0.6) * 9.0;
    vec3 color = mix(deep, seen, fresnel);
    color = mix(color, vec3(0.62, 0.72, 0.71) * (0.3 + pool.r * 0.6), clamp(foam, 0.0, 1.0) * 0.8);
    color = throughHaze(color, metres, 0.75);
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** What play changes, shared by all materials of the map that is up. */
export function createMovesState() {
  return {
    /** How bright each checkpoint is. */
    gates: { value: new Float32Array(MOST_GATES) },
    /** How high his feet are. */
    feet: { value: 0 },
    /** 0 on Low and a phone: without the finest. */
    fine: { value: 1 },
    /** Seconds of the range's clock, for what happens in the water. */
    now: { value: 0 },
    splash: { value: new THREE.Vector4(0, 0, 0, -1e3) },
    body: { value: new THREE.Vector4() },
    hasMirror: { value: 0 },
    mirror: { value: null as THREE.Texture | null },
    mirrorView: { value: new THREE.Matrix4() },
  };
}
export type MovesState = ReturnType<typeof createMovesState>;

export const DEEP = { hall: "#0b3a3a", shaft: "#093234" } as const;
const HAZE = "#1d2528";
const LAMP_STRENGTH = 1.28;

function roomUniforms(map: MovementMap): Record<string, THREE.IUniform> {
  const { hall, waterY } = map;
  const lamps = roofLamps(map);
  const shaft = isShaft(map);
  const long = Math.hypot(hall.maxX - hall.minX, hall.maxZ - hall.minZ);
  return {
    uRoom: { value: new THREE.Vector4(hall.minX - WALL_GAP, hall.maxX + WALL_GAP, hall.minZ - WALL_GAP, hall.maxZ + WALL_GAP) },
    uHeights: { value: new THREE.Vector4(waterY, waterY + PALE_HIGH, hall.roofY, shaft ? 1 : 0) },
    uLamps: { value: new THREE.Vector4(lamps.first, lamps.gap, lamps.count, lamps.y) },
    uRows: { value: new THREE.Vector2(wallRows(map)[0] ?? waterY, WALL_LAMPS.gap) },
    uLamp: { value: new THREE.Color(HALL_LAMP_COLOR).multiplyScalar(LAMP_STRENGTH) },
    uAccent: { value: new THREE.Color(MAP_COLORS.hallControl) },
    uHaze: { value: new THREE.Color(HAZE) },
    uHazeAt: { value: new THREE.Vector2(shaft ? 14 : long * 0.16, shaft ? long * 2 : long * 1.25) },
  };
}

/** `mirror`: for the picture in the water, without shadows and without the finest. */
export function createMovesMaterial(map: MovementMap, state: MovesState, light: THREE.Texture, writing: THREE.Texture, mirror: boolean): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    ...(mirror ? {} : THREE.UniformsUtils.clone(THREE.UniformsLib.lights)),
    ...roomUniforms(map),
    receiveShadow: { value: true },
    uPicture: { value: new THREE.Vector2(1920, 1080) },
    uLight: { value: light },
    uWriting: { value: writing },
    uNoise: { value: getNoiseTexture() },
    uGrain: { value: getGrainTexture() },
    uFine: mirror ? { value: 0 } : state.fine,
    uGates: state.gates,
    uFeet: state.feet,
    uSide: { value: new THREE.Color(SIDE_COLOR) },
  };
  addDetailUniforms(uniforms);
  return new THREE.ShaderMaterial({
    name: mirror ? "moves-mirror" : "moves", uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, lights: !mirror, defines: mirror ? { MIRROR: 1 } : {},
  });
}

/** `pool`: how much light falls on it, place by place (createPool in MovesStatic.tsx). */
export function createWaterMaterial(map: MovementMap, state: MovesState, pool: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "moves-water",
    uniforms: {
      ...roomUniforms(map),
      uNoise: { value: getNoiseTexture() },
      uGrain: { value: getGrainTexture() },
      uPool: { value: pool },
      uMirror: state.mirror,
      uHasMirror: state.hasMirror,
      uMirrorView: state.mirrorView,
      uTime: sceneryTime,
      uNow: state.now,
      uSplash: state.splash,
      uBody: state.body,
      uDeep: { value: new THREE.Color(isShaft(map) ? DEEP.shaft : DEEP.hall) },
    },
    vertexShader: WATER_VERTEX,
    fragmentShader: WATER_FRAGMENT,
  });
}
