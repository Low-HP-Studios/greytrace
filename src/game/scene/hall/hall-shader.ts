import * as THREE from "three";
import { getNoiseTexture } from "../beach/beach-shaders";
import { getGrainTexture } from "../beach/grain-texture";
import { MAP_COLORS } from "../map-palette";
import { RANGE_DISTANCE_LINES } from "../playground/layout";
import { addDetailUniforms, DETAIL_GLSL } from "../surface-detail";
import { DOORWAY, HALLS, LAMPS, lampLines, lampRows, middleOf } from "./halls";
import { LOOK } from "./hall-mesh";

/**
 * How everything built into the halls is drawn (hall-pieces.ts), in one shader:
 * the light worked out ahead (hall-light.ts) times what the hall's lamps do right
 * now, a look per material drawn in metres, and the shine of floor and steel. The
 * shine is a trick for rooms that are boxes: where the reflected ray meets the
 * box is a sum, and what is there (lamps, pale walls, the lit trap) is known.
 */

const f = (value: number) => value.toFixed(4);
const vec = (...values: number[]) => `vec${values.length}(${values.map(f).join(", ")})`;
const array = (type: string, values: string[]) => `${type}[${values.length}](${values.join(", ")})`;

/** Shared by all halls: the light is switched by numbers, never by another shader. */
export const HALL_UNIFORMS = {
  /** How far the lamps of each hall have come on, 0 to 1 (hall-level.ts). */
  uLevel: { value: new THREE.Vector3(0, 1, 0) },
  /** 1: all details; 0: a phone and the Low preset, without the finest. */
  uFine: { value: 1 },
  /** Pixels of the drawn picture: how wide a far lamp has to be at least. */
  uPicture: { value: new THREE.Vector2(1920, 1080) },
};

const LOOKS = Object.entries(LOOK).map(([name, value]) => `const int L_${name.toUpperCase()} = ${value};`).join("\n");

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
  #include <common>
  #include <fog_pars_vertex>
  #include <shadowmap_pars_vertex>
  void main() {
    vPos = position; // the halls stand where they are built
    vNormal = normal;
    vMetre = uv;
    vFace = face;
    vTint = vec4(tint.rgb * tint.rgb / 65025.0, tint.a);
    vLight = light;
    vWriting = writing;
    vec3 transformedNormal = normalMatrix * normal;
    vec4 worldPosition = vec4(position, 1.0);
    vec4 mvPosition = viewMatrix * worldPosition;
    gl_Position = projectionMatrix * mvPosition;
    vShown = 1.0;
    int look = int(tint.a + 0.5);
    if (look == L_LAMP || look == L_GLOW) {
      // A thin light far away is never drawn thinner than a pixel and a half, only weaker: without
      // smoothing (Low, a phone) it would fall to pieces.
      vec3 v = abs(normal.y) > 0.5 ? vec3(0.0, 0.0, -sign(normal.y)) : vec3(0.0, 1.0, 0.0);
      vec3 u = cross(v, normal);
      bool upright = face.z < face.w;
      vec3 thin = upright ? u * face.x : v * face.y;
      vec3 along = upright ? v * (face.y > 0.0 ? -1.0 : 1.0) : u * (face.x > 0.0 ? -1.0 : 1.0);
      vec4 middle = projectionMatrix * viewMatrix * vec4(position - thin, 1.0);
      vec4 inward = projectionMatrix * viewMatrix * vec4(position - thin + along * 0.5, 1.0);
      if (middle.w > 0.2 && inward.w > 0.2 && gl_Position.w > 0.2) {
        vec2 at = middle.xy / middle.w * uPicture * 0.5;
        vec2 way = inward.xy / inward.w * uPicture * 0.5 - at;
        vec2 out2 = gl_Position.xy / gl_Position.w * uPicture * 0.5 - at;
        vec2 side = normalize(vec2(-way.y, way.x) + vec2(1e-6));
        float far = dot(out2, side);
        if (abs(far) < 0.75) {
          vShown = max(0.3, abs(far) / 0.75);
          gl_Position.xy = (at + side * (far < 0.0 ? -0.75 : 0.75)) / (uPicture * 0.5) * middle.w;
          gl_Position.zw = middle.zw;
          gl_Position.z -= 2e-5 * middle.w;
        }
      }
    }
    #include <shadowmap_vertex>
    #include <fog_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  #include <common>
  #include <packing>
  #include <fog_pars_fragment>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  ${LOOKS}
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
  uniform vec3 uLevel;
  uniform vec3 uLamp;
  uniform vec3 uSteady;
  uniform vec3 uAccent;
  uniform float uFine;
  ${DETAIL_GLSL}

  const vec4 HALL[3] = ${array("vec4", HALLS.map((hall) => vec(middleOf(hall), (hall.maxX - hall.minX) / 2, hall.minZ, hall.maxZ)))};
  // The first line of lamps and how many, by hall.
  const vec2 LINES[3] = ${array("vec2", HALLS.map((hall) => vec(lampLines(hall)[0], lampLines(hall).length)))};
  const float ROWS[3] = ${array("float", HALLS.map((hall) => f(lampRows(hall))))};
  const float LAMP_Y = ${f(LAMPS.y)};
  const vec3 PALE = vec3(0.47, 0.50, 0.505);
  const vec3 DARK = vec3(0.045, 0.052, 0.058);

  int hallOf(float x) { return x < -33.75 ? 0 : x > 33.75 ? 2 : 1; }
  float levelOf(int h) { return h == 0 ? uLevel.x : h == 1 ? uLevel.y : uLevel.z; }
  // The lamps come on from behind the shooter toward the targets.
  float lit(int h, float z, float soft) {
    float late = (HALL[h].w - z) / (HALL[h].w - HALL[h].z);
    return clamp((levelOf(h) * (1.0 + soft) - late) / soft, 0.0, 1.0);
  }
  float rowOf(float z) { return floor((${f(LAMPS.firstZ + LAMPS.gapZ / 2)} - z) / ${f(LAMPS.gapZ)}); }
  float lampLit(int h, float z) {
    float row = clamp(rowOf(z), 0.0, ROWS[h] - 1.0);
    return lit(h, ${f(LAMPS.firstZ)} - row * ${f(LAMPS.gapZ)}, 0.04);
  }
  float softBox(float u, float inner, float blur) {
    return clamp((u + inner) / blur + 0.5, 0.0, 1.0) - clamp((u - inner) / blur + 0.5, 0.0, 1.0);
  }

  // The room as a mirror at p sees it along r. "blur": how rough the mirror is.
  vec3 mirror(int h, vec3 p, vec3 r, float blur) {
    vec4 hall = HALL[h];
    r += step(abs(r), vec3(1e-4)) * 1e-4;
    float tx = ((r.x > 0.0 ? hall.x + hall.y : hall.x - hall.y) - p.x) / r.x;
    float tz = ((r.z > 0.0 ? hall.w : hall.z) - p.z) / r.z;
    float ty = ((r.y > 0.0 ? LAMP_Y : 0.0) - p.y) / r.y;
    float tw = min(tx, tz);
    vec3 at = p + r * tw;
    float wide = 0.04 + blur * tw;
    // Walls: pale below, dark slats over it, the colored line; the trap at the end is lit from its hood.
    float pale = 1.0 - smoothstep(-0.5, 0.5, (at.y - 2.62) / wide);
    float level = lit(h, at.z, 0.3);
    vec3 side = mix(DARK * 0.8, PALE * 0.62, pale) * uLamp * level;
    side += uAccent * 0.5 * softBox(at.y - 5.72, 0.03, max(wide, 0.06));
    float lift = clamp(at.y / 7.0, 0.0, 1.0);
    vec3 end = PALE * uLamp * level * (0.75 + 0.6 * lift);
    float window = softBox(at.y - 4.35, 0.85, wide);
    vec3 back = vec3(0.09, 0.1, 0.108) * uLamp * level * 0.7 + uSteady * 0.32 * window;
    // At the corner the two run into one another, more the rougher the mirror.
    float past = (abs((p + r * tz).x - hall.x) - hall.y) / max(wide * 1.6, 0.05);
    vec3 wall = mix(r.z > 0.0 ? back : end, side, smoothstep(-1.0, 1.0, past));
    // Lamps hang under the dark roof.
    vec3 up = p + r * ty;
    vec3 ground = ty < tw ? vec3(0.07) * uLamp * lit(h, up.z, 0.3) : wall;
    float spread = 0.03 + blur * ty;
    float line = (up.x - LINES[h].x) / ${f(LAMPS.gapX)};
    float nearest = clamp(floor(line + 0.5), 0.0, LINES[h].y - 1.0);
    float across = softBox((line - nearest) * ${f(LAMPS.gapX)}, ${f(LAMPS.halfWidth)}, spread);
    float row = clamp(rowOf(up.z), 0.0, ROWS[h] - 1.0);
    float along = softBox(up.z - (${f(LAMPS.firstZ)} - row * ${f(LAMPS.gapZ)}), ${f(LAMPS.length / 2)}, max(spread, 0.04));
    // Where the tubes run together far away they are one line.
    vec3 roof = DARK * 0.35 * uLamp * lit(h, up.z, 0.3) + uLamp * across * along * 6.5 * lampLit(h, up.z);
    return r.y <= 0.0 ? ground : mix(wall, roof, smoothstep(-0.5, 0.5, (at.y - LAMP_Y) / max(wide * 1.5, 0.05)));
  }

  float overlap(float z, float from, float to, float pixel) {
    return clamp((min(z + pixel * 0.5, to) - max(z - pixel * 0.5, from)) / pixel, 0.0, 1.0);
  }

  void main() {
    int look = int(vTint.a + 0.5);
    vec3 n = normalize(vNormal);
    int h = hallOf(vPos.x + n.x * 0.35);
    vec4 hall = HALL[h];
    vec2 px = max(fwidth(vFace.xy), vec2(1e-4));
    float pixel = max(px.x, px.y);
    vec3 toEye = normalize(cameraPosition - vPos);
    vec2 edge = vFace.zw - abs(vFace.xy);
    float rim = min(edge.x, edge.y);
    vec3 v = abs(n.y) > 0.5 ? vec3(0.0, 0.0, -sign(n.y)) : vec3(0.0, 1.0, 0.0);
    vec3 u = cross(v, n);

    if (look == L_LAMP) {
      float on = lampLit(h, vPos.z);
      float ends = smoothstep(0.0, 0.05, edge.y) * 0.25 + 0.75;
      gl_FragColor = vec4(uLamp * mix(0.05, 2.6 * ends, on) * vShown, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
      return;
    }

    vec4 light = vLight;
    if (vLight.z < -0.5) {
      light = texture2D(uLight, vLight.xy);
      light.rgb *= light.rgb * 4.0;
    }
    float on = lit(h, vPos.z, 0.3);
    vec4 broad = texture2D(uNoise, vMetre * 0.083 + 0.17);
    vec4 grain = texture2D(uGrain, vMetre * 1.35) * 2.0 - 1.0;
    float close = uFine * (1.0 - smoothstep(0.004, 0.02, pixel));
    vec2 wear = close > 0.0 ? detailWear(vMetre) * close : vec2(0.0);

    vec3 color = vTint.rgb;
    vec3 glow = vec3(0.0);
    float gloss = 0.0;   // how much of the mirror shows, over the glance
    float blur = 0.2;
    float occlude = 1.0;
    vec2 bump = vec2(0.0);
    float base = vPos.y; // over the floor

    if (look == L_FLOOR) {
      // Ground and polished concrete in slabs of 5 m, cut with a saw.
      vec2 slab = vec2(vMetre.x - hall.x, vMetre.y) / 5.0;
      vec2 cut = (0.5 - abs(fract(slab) - 0.5)) * 5.0;
      float joint = max(detailLine(cut.x, 0.005, fwidth(vMetre.x)), detailLine(cut.y, 0.005, fwidth(vMetre.y)));
      vec4 h4 = detailHash(floor(slab) + 7.0);
      float cloud = (broad.r - 0.5) * 0.24 + (broad.b - 0.5) * 0.16 + (h4.x - 0.5) * 0.09;
      vec4 stones = texture2D(uGrain, vMetre * 0.53);
      float speck = smoothstep(0.66, 0.78, stones.r) - smoothstep(0.7, 0.8, 1.0 - stones.r) * 0.8;
      color = vec3(0.078, 0.085, 0.090) * (1.0 + cloud + speck * 0.2 * uFine + grain.r * 0.05 * uFine);
      // Trodden and dragged over: dull where the polish has gone.
      float worn = smoothstep(0.52, 0.8, broad.g * 0.6 + texture2D(uNoise, vMetre * 0.021).r * 0.5);
      color *= 1.0 - worn * 0.07;
      color = mix(color, color * 1.35, wear.x * 0.5);
      color = mix(color, color * 0.62, smoothstep(0.55, 0.75, wear.y) * 0.4);
      color *= 1.0 - joint * 0.62;
      // Painted lines, worn by feet and wheels; far ones stay whole.
      if (h == 1) {
        float cover = 0.0;
        float one = max(fwidth(vPos.z), 1e-3);
        ${RANGE_DISTANCE_LINES.map(({ metres, lineWidth }) => `cover += overlap(vPos.z, ${f(-metres - lineWidth)}, ${f(-metres)}, one);`).join("\n        ")}
        float chips = 1.0 - 0.9 * smoothstep(0.3, 0.55, wear.y + (broad.a - 0.5) * 0.5 * close) - wear.x * 0.35;
        cover *= clamp(chips, 0.0, 1.0) * (1.0 - joint * 0.7) * smoothstep(0.35, 0.38, hall.y - abs(vPos.x - hall.x));
        color = mix(color, vec3(0.6, 0.63, 0.64) * (1.0 + (broad.b - 0.5) * 0.14), cover * 0.94);
        worn = mix(worn, 0.8, cover);
      }
      // Dust against the walls and in the corners.
      float side = min(hall.y - abs(vPos.x - hall.x), vPos.z - hall.z);
      float dust = exp(-max(side, 0.0) * 2.6) * (0.35 + 0.65 * broad.a);
      color = mix(color, vec3(0.19, 0.19, 0.185), dust * 0.5);
      gloss = mix(0.85, 0.6, worn) * (0.86 + 0.28 * broad.b) * (1.0 - joint) * (1.0 - dust * 0.8);
      blur = 0.062;
      bump = grain.ba * 0.0012 * uFine;
    } else if (look == L_MAT) {
      // Tiles of pressed rubber, each lying a little different, locked into one another.
      vec2 tile = vMetre;
      tile += 0.028 * sin(vMetre.yx * 37.7) * step(abs(fract(vMetre + 0.5) - 0.5), vec2(0.06));
      vec2 cut = 0.5 - abs(fract(tile) - 0.5);
      float seam = max(detailLine(cut.x, 0.004, px.x), detailLine(cut.y, 0.004, px.y));
      vec4 h4 = detailHash(floor(tile) + 3.0);
      vec4 bits = texture2D(uGrain, vMetre * 1.1);
      float bit = smoothstep(0.7, 0.8, bits.r);
      color = vec3(0.058, 0.064, 0.069) * (1.0 + (h4.x - 0.5) * 0.24 + grain.r * 0.4 + (broad.r - 0.5) * 0.2);
      color = mix(color, vec3(0.22, 0.205, 0.21), bit * 0.55 * uFine);
      // Grey where people stand and walk.
      color += vec3(0.012) * smoothstep(0.3, 0.8, broad.g);
      color *= 1.0 - seam * 0.7;
      gloss = 0.12;
      blur = 0.35;
      bump = grain.ba * 0.05 * uFine;
    } else if (look == L_PANEL || look == L_REAR) {
      // Coated steel panels, 2.5 m wide, screwed on, with a kick strip of steel at the foot.
      bool pale = look == L_PANEL;
      float width = 2.5;
      float place = vMetre.x / width;
      float id = floor(place) + (pale ? 0.0 : 31.0);
      vec2 cut = vec2((0.5 - abs(fract(place) - 0.5)) * width, 10.0);
      float level = pale ? 1.3 : 3.4;
      cut.y = min(abs(vPos.y - level), pale ? 10.0 : abs(vPos.y - 1.7));
      float joint = max(detailLine(cut.x, 0.007, fwidth(vMetre.x)), detailLine(cut.y, 0.005, fwidth(vPos.y)));
      float lip = max(detailLine(cut.x - 0.013, 0.004, fwidth(vMetre.x)), detailLine(vPos.y - level + 0.011, 0.004, fwidth(vPos.y)));
      vec4 h4 = detailHash(vec2(id, step(level, vPos.y)));
      color = (pale ? PALE : vec3(0.088, 0.098, 0.106)) * (1.0 + (h4.x - 0.5) * 0.05 + (broad.r - 0.5) * 0.07);
      vec2 screw = detailScrew(vec2(cut.x - 0.07, mod(vPos.y + 0.32, 0.65) - 0.325), 0.013, pixel);
      color *= 1.0 - screw.x * 0.5 + screw.y * 0.07;
      // Rain never comes here, but hands, boots and carts do.
      float low = 1.0 - smoothstep(0.0, 1.5, base);
      float rubbed = smoothstep(0.5, 0.78, texture2D(uNoise, vMetre * vec2(0.11, 0.5) + 0.4).b) * low;
      color *= 1.0 - rubbed * 0.17 * (pale ? 1.0 : 0.5);
      color = mix(color, pale ? vec3(0.17, 0.185, 0.19) : vec3(0.19, 0.2, 0.21), wear.x * (0.1 + 0.5 * low));
      float chip = detailChips(wear.y, max(exp(-min(cut.x, base) * 16.0), smoothstep(0.62, 0.8, broad.a) * 0.8 * low));
      color = mix(color, vec3(0.14, 0.15, 0.155), chip * 0.85);
      if (vPos.z < -1.5) {
        vec2 scar = detailScar(vMetre, 0.05 * smoothstep(3.0, 1.0, base) + 0.012, pixel) * uFine;
        color = mix(color, vec3(0.03), scar.x * 0.9);
        color = mix(color, vec3(0.36, 0.38, 0.39), scar.y * 0.75);
      }
      color *= 1.0 - joint * 0.6;
      color *= 1.0 + lip * 0.14;
      color = mix(color, vec3(0.2, 0.195, 0.185), (1.0 - smoothstep(0.0, 0.35 + 0.3 * broad.a, base)) * 0.32);
      gloss = pale ? 0.2 : 0.42;
      blur = 0.16;
      bump = (vec2(broad.g, broad.a) - 0.5) * 0.03;
    } else if (look == L_SLATS) {
      // Upright slats of 12 cm with a gap of 8: deep, so one sees more of their flanks from the side.
      float pitch = 0.2;
      float slope = -dot(toEye, u) / max(dot(toEye, n), 0.06);
      float s = vMetre.x * (abs(n.x) > 0.5 ? -sign(n.x) : 1.0);
      float one = fwidth(s);
      float x = fract(s / pitch) * pitch;
      const float FRONT = 0.12;
      const float DEEP = 0.075;
      // How far in the ray gets before it meets the flank of a neighbor.
      float gapAt = x - FRONT;
      float reach = slope > 0.0 ? (pitch - x) / max(slope, 1e-3) : gapAt / max(-slope, 1e-3);
      float front = 1.0 - smoothstep(FRONT - one * 0.5, FRONT + one * 0.5, x) + smoothstep(pitch - one * 0.5, pitch + one * 0.5, x);
      float deep = min(reach, DEEP);
      float flank = step(reach, DEEP);
      float inside = mix(0.16, 0.5, flank) * (1.0 - deep / DEEP * 0.72);
      vec4 h4 = detailHash(vec2(floor(s / pitch), 5.0));
      float body = 1.0 + (h4.x - 0.5) * 0.12 + (broad.r - 0.5) * 0.08;
      float bevel = exp(-min(x, abs(FRONT - x)) * 260.0) * 0.35 * close;
      // Far away it is one even tone; gaps close as one looks along the wall.
      float open = clamp(0.4 / (1.0 + abs(slope) * 0.6), 0.0, 0.4);
      float far = smoothstep(0.35, 1.0, one / pitch);
      float shade = mix(mix(inside, body + bevel, front), 1.0 - open * 0.7, far);
      vec3 slat = vec3(0.098, 0.109, 0.118);
      if (vWriting.z > 0.5) {
        float paint = texture2D(uWriting, vWriting.xy).r;
        paint *= 1.0 - 0.5 * wear.y;
        // Cut from sheet and screwed onto the slats: the gaps do not go through it.
        shade = mix(shade, 1.0, paint);
        slat = mix(slat, vec3(0.74, 0.77, 0.775), paint);
      }
      color = slat * shade;
      gloss = 0.12 * front;
      blur = 0.25;
    } else if (look == L_TRAP) {
      // Blocks of pressed rubber in courses, pale from years of dust, shot most at the height of the targets.
      vec2 brick = vec2(0.5, 0.25);
      vec2 course = vec2(vMetre.x, vPos.y) / brick;
      course.x += 0.5 * mod(floor(course.y), 2.0);
      vec2 cut = (0.5 - abs(fract(course) - 0.5)) * brick;
      float bed = max(detailLine(cut.x, 0.007, px.x), detailLine(cut.y, 0.007, px.y));
      vec4 h4 = detailHash(floor(course));
      color = vec3(0.45, 0.475, 0.475) * (1.0 + (h4.x - 0.5) * 0.13 + (broad.r - 0.5) * 0.14 + grain.r * 0.1);
      color *= 1.0 - bed * 0.35;
      float height = exp(-pow((base - 1.25) / 0.6, 2.0));
      float shot = texture2D(uNoise, vMetre * 0.37).b * 0.6 + texture2D(uNoise, vMetre * 1.3).a * 0.4;
      color *= 1.0 - height * 0.42 * smoothstep(0.3, 0.75, shot);
      vec2 hole = detailScar(vMetre * 2.2, 0.15 + 0.8 * height, pixel * 2.2) * uFine;
      vec2 more = detailScar(vMetre * 1.7 + 3.3, 0.1 + 0.8 * height, pixel * 1.7);
      color *= 1.0 - max(hole.x, more.x) * 0.82 - max(hole.y, more.y) * 0.12;
      float crumbs = 1.0 - smoothstep(0.0, 0.5, base);
      color *= 1.0 - crumbs * 0.4 * (0.5 + broad.b);
    } else if (look == L_COVER) {
      // Sheet steel in a welded frame: satin paint, scratched, dented by bullets.
      color *= 1.0 + (broad.r - 0.5) * 0.09 + (broad.b - 0.5) * 0.04;
      float low = 1.0 - smoothstep(0.0, 0.8, base);
      float wide = step(0.3, min(vFace.z, vFace.w));
      // Two swages pressed into every large sheet stiffen it.
      vec2 in2 = edge - vec2(0.17);
      float swage = (1.0 - smoothstep(0.0, 0.012 + px.y, abs(min(in2.x, in2.y)))) * wide;
      float side = sign(in2.x - in2.y);
      bump += swage * vec2(side < 0.0 ? sign(vFace.x) : 0.0, side < 0.0 ? 0.0 : sign(vFace.y)) * 0.5;
      color *= 1.0 - swage * 0.1;
      vec3 bare = vec3(0.4, 0.42, 0.43);
      vec3 primer = vec3(0.16, 0.17, 0.175);
      float heaps = texture2D(uNoise, vMetre * 0.31 + vPos.zx * 0.07).g;
      float chip = detailChips(wear.y, clamp(exp(-rim * 14.0) * (0.45 + broad.a) + smoothstep(0.62, 0.78, heaps) * (0.55 + 0.45 * low), 0.0, 1.0));
      color = mix(color, primer, chip * 0.9);
      color = mix(color, bare, wear.x * 0.6 * (0.35 + broad.g));
      color = mix(color, bare, exp(-rim * 160.0) * 0.4 * smoothstep(0.45, 0.7, broad.a + broad.b * 0.4) * close);
      vec2 scar = max(detailScar(vMetre + n.xz * 3.3, 0.2 * wide, pixel), detailScar(vMetre * 1.31 + 5.0, 0.3 * wide * smoothstep(0.45, 0.6, heaps), pixel * 1.31)) * uFine;
      // Wide ones are two sheets, riveted along the middle.
      if (vFace.z > 1.3) {
        color *= 1.0 - 0.55 * detailLine(abs(vFace.x), 0.003, px.x);
        vec2 seam = detailScrew(vec2(abs(vFace.x) - 0.045, mod(vFace.y + vFace.w, 0.3) - 0.15), 0.011, pixel);
        color *= 1.0 - seam.x * 0.45 + seam.y * 0.1;
      }
      color = mix(color, bare * 1.15, scar.y * 0.85);
      color = mix(color, vec3(0.025), scar.x * 0.92);
      vec2 rivet = detailScrew(abs(vec2(edge.x, mod(vFace.y + vFace.w, 0.42) - 0.21)) - vec2(0.05, 0.0), 0.011, pixel) * wide * step(edge.x, 0.09);
      color *= 1.0 - rivet.x * 0.45 + rivet.y * 0.1;
      color = mix(color, vec3(0.2, 0.195, 0.185), low * low * (0.2 + 0.45 * broad.a));
      gloss = 0.4 * (1.0 - chip) * (1.0 - low * 0.5);
      blur = 0.12;
      bump += (vec2(broad.g, broad.a) - 0.5) * 0.05;
    } else if (look == L_STEEL || look == L_DUCT || look == L_LOCKER) {
      color *= 1.0 + (broad.r - 0.5) * 0.14 + grain.r * 0.04 * uFine;
      if (look == L_LOCKER) {
        // Doors of 60 cm, with slots at the top and a latch.
        float door = vFace.x + vFace.z;
        float cut = (0.5 - abs(fract(door / 0.6) - 0.5)) * 0.6;
        float x = fract(door / 0.6) * 0.6;
        float top = vFace.w - vFace.y;
        color *= 1.0 - 0.75 * detailLine(cut, 0.005, px.x);
        float slots = step(abs(x - 0.3), 0.12) * step(0.14, top) * step(top, 0.3);
        color *= 1.0 - 0.7 * slots * detailLine(abs(fract(top / 0.04) - 0.5) * 0.04, 0.008, px.y);
        float latch = step(abs(x - 0.52), 0.014) * step(abs(top - 0.95), 0.07);
        color = mix(color, vec3(0.3), latch);
      } else if (look == L_DUCT) {
        float ring = (0.5 - abs(fract(vPos.z / 1.25) - 0.5)) * 1.25;
        color *= 1.0 - 0.3 * detailLine(ring, 0.02, fwidth(vPos.z)) ;
      }
      color = mix(color, color * 2.2 + 0.03, exp(-rim * 120.0) * 0.5 * close);
      color = mix(color, color * 1.9 + 0.02, wear.x * 0.35);
      gloss = 0.5;
      blur = 0.14;
      bump = (vec2(broad.g, broad.a) - 0.5) * 0.01;
    } else if (look == L_DECK) {
      // Trapezoid sheets under the roof.
      float wave = abs(fract(vMetre.x / 0.3) - 0.5) * 2.0;
      float far = smoothstep(0.1, 0.4, fwidth(vMetre.x) / 0.3);
      color = vec3(0.05, 0.057, 0.063) * mix(mix(0.55, 1.15, smoothstep(0.35, 0.65, wave)), 0.85, far);
    } else if (look == L_FOAM) {
      // Boards of pressed wool that swallow sound, in frames.
      color *= 1.0 + grain.r * 0.18 + (broad.b - 0.5) * 0.12;
      float board = (0.5 - abs(fract(vMetre.x / 1.2) - 0.5)) * 1.2;
      color *= 1.0 - 0.5 * detailLine(board, 0.006, fwidth(vMetre.x));
    } else if (look == L_WOOD) {
      float fibre = texture2D(uNoise, vec2(vMetre.x * 0.12, vMetre.y * 2.1)).a;
      color *= 0.86 + fibre * 0.3 + (broad.r - 0.5) * 0.12;
      gloss = 0.22;
      blur = 0.15;
    } else if (look == L_RUBBER) {
      color *= 1.0 + grain.r * 0.2;
    } else if (look == L_CRATE) {
      // Ribbed plastic cases with a lid.
      float rib = abs(fract(vFace.x / 0.09) - 0.5) * 2.0;
      float lid = vFace.w - vFace.y;
      color *= lid > 0.09 ? 0.82 + 0.25 * smoothstep(0.3, 0.6, rib) : 1.12;
      color *= 1.0 - 0.6 * detailLine(abs(lid - 0.09), 0.005, px.y);
      color = mix(color, color * 1.8 + 0.02, wear.x * 0.4);
      gloss = 0.15;
    } else if (look == L_SCREEN) {
      float ink = texture2D(uWriting, vWriting.xy).r;
      // Dim ink is the plan, bright ink the words.
      vec3 shown = mix(uAccent * 0.9, vec3(0.9, 0.95, 0.95), smoothstep(0.62, 0.8, ink)) * ink;
      glow = (shown * 1.15 + vec3(0.008, 0.018, 0.018)) * step(0.0, rim);
      color = vec3(0.01);
      gloss = 0.6;
      blur = 0.03;
    } else if (look == L_SIGN) {
      float ink = vWriting.z > 0.5 ? texture2D(uWriting, vWriting.xy).r : 0.0;
      color = mix(color, vec3(0.68, 0.71, 0.71), ink * (1.0 - wear.y * 0.4));
      gloss = 0.25;
    } else if (look == L_WINDOW) {
      // A lit room behind glass: where the ray meets its back wall, side walls, floor and lamps.
      vec3 ray = vec3(-dot(toEye, u), -toEye.y, dot(toEye, n));
      vec3 from = vec3(vFace.x, vFace.y + vFace.w, 0.0);
      const vec3 ROOM = vec3(4.8, 2.6, 4.2); // what one sees from below: the upper half of it
      float cell = floor(from.x / ROOM.x);
      from.x -= cell * ROOM.x;
      float tx = ((ray.x > 0.0 ? ROOM.x : 0.0) - from.x) / (abs(ray.x) < 1e-4 ? 1e-4 : ray.x);
      float ty = ((ray.y > 0.0 ? 2.5 : -0.9) - from.y) / (abs(ray.y) < 1e-4 ? 1e-4 : ray.y);
      float tz = ROOM.z / max(ray.z, 0.02);
      float t = min(tx, min(ty, tz));
      vec3 at = from + ray * t;
      vec4 h4 = detailHash(vec2(cell, 11.0));
      vec3 room = vec3(0.52, 0.53, 0.53);
      if (t == ty) {
        float strip = step(abs(at.x - 2.4), 0.55) * step(abs(mod(at.z, 1.7) - 0.85), 0.14);
        room = ray.y > 0.0 ? vec3(0.3) + strip * 2.2 : vec3(0.1);
      } else if (t == tz) {
        // Shelves, a door and chairs at the far wall.
        float shelf = step(abs(at.x - 1.2), 0.8) * step(at.y, 2.05);
        float boards = step(0.05, abs(mod(at.y + 0.9, 0.42) - 0.02));
        float books = step(0.35, detailHash(vec2(floor(at.x * 9.0), floor((at.y + 0.9) / 0.42) + cell * 7.0)).x);
        room *= 1.0 - shelf * mix(0.15, 0.45 + 0.35 * books, boards);
        float door = step(abs(at.x - 3.6), 0.5) * step(at.y, 1.95);
        room = mix(room, vec3(0.13, 0.14, 0.145) * (1.0 + step(abs(at.x - 3.6), 0.4) * 0.3), door * step(0.4, h4.x));
      } else room *= 0.72;
      room *= 1.0 - 0.32 * t / 6.0;
      // The backs of two rows of seats before it.
      float row = 1.4 / max(ray.z, 0.02);
      vec3 seat = from + ray * row;
      float back = step(abs(mod(seat.x, 0.8) - 0.4), 0.27) * step(seat.y, -0.02 + 0.03 * sin(mod(seat.x, 0.8) * 8.0));
      if (row < t) room = mix(room, vec3(0.045, 0.05, 0.055), back);
      float post = detailLine((0.5 - abs(fract((vFace.x + vFace.z) / 1.6) - 0.5)) * 1.6, 0.03, px.x);
      glow = room * uSteady * 0.9 * (1.0 - post);
      color = vec3(0.02) + vec3(0.03) * post;
      gloss = 0.7 * (1.0 - post);
      blur = 0.012;
      light.a = 1.0;
    } else if (look == L_GLOW) {
      gl_FragColor = vec4(uAccent * mix(0.55, 1.35, on) * vShown, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
      return;
    }

    float shadow = mix(1.0, getShadowMask(), on * smoothstep(0.1, 0.5, light.r));
    // From the next hall a little comes through the way between them.
    float door = exp(-max(abs(vPos.z - ${f((DOORWAY.minZ + DOORWAY.maxZ) / 2)}) - 2.0, 0.0) * 0.5) * exp(-(hall.y - abs(vPos.x - hall.x)) * 0.22);
    vec3 falls = uLamp * light.r * (on * mix(0.5, 1.0, shadow) + 0.045 * (1.0 - on))
      + uSteady * light.g * mix(0.7, 1.0, shadow)
      + uAccent * light.b * (0.4 + 0.6 * on)
      + uLamp * 0.06 * door * light.a * (1.0 - on);
    // Most of it comes from above: what leans up gets more.
    falls *= 1.0 + (abs(n.y) > 0.5 ? 0.0 : bump.y * 0.9);
    vec3 lightOut = color * falls * occlude + glow;

    if (gloss > 0.0 && (uFine > 0.5 || look == L_FLOOR || look == L_WINDOW)) {
      vec3 bent = normalize(n + u * bump.x + v * bump.y);
      float glance = clamp(dot(toEye, bent), 0.0, 1.0);
      float fresnel = 0.04 + 0.96 * pow(1.0 - glance, 5.0);
      vec3 ray = reflect(-toEye, bent);
      if (dot(ray, n) < 0.02) ray += n * (0.02 - dot(ray, n));
      vec3 seen = mirror(h, vPos + n * 0.01, normalize(ray), blur);
      lightOut += seen * min(fresnel, 0.5) * gloss * light.a * mix(0.55, 1.0, shadow);
    }

    gl_FragColor = vec4(lightOut, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export const HALL_LAMP_COLOR = "#f1f6ff";
/** The light of the room behind the window: a warm white, no orange. */
const STEADY_COLOR = "#f6f1e8";
export const HALL_LAMP_STRENGTH = 1.5;

export function createHallMaterial(light: THREE.Texture, writing: THREE.Texture): THREE.ShaderMaterial {
  const uniforms: Record<string, THREE.IUniform> = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    ...HALL_UNIFORMS,
    receiveShadow: { value: true },
    uLight: { value: light },
    uWriting: { value: writing },
    uNoise: { value: getNoiseTexture() },
    uGrain: { value: getGrainTexture() },
    uLamp: { value: new THREE.Color(HALL_LAMP_COLOR).multiplyScalar(HALL_LAMP_STRENGTH) },
    uSteady: { value: new THREE.Color(STEADY_COLOR) },
    uAccent: { value: new THREE.Color(MAP_COLORS.hallControl) },
  };
  addDetailUniforms(uniforms);
  return new THREE.ShaderMaterial({ name: "range-hall", uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, lights: true, fog: true });
}

