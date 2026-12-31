import * as THREE from "three";
import { getNoiseTexture } from "../beach/beach-shaders";
import { getGrainTexture } from "../beach/grain-texture";
import { MAP_COLORS } from "../map-palette";
import { BOT_ARENA_VOLUMES, RANGE_DISTANCE_LINES } from "../playground/layout";
import { addDetailUniforms, DETAIL_GLSL } from "../surface-detail";
import { DOORWAY, HALLS, LAMPS, lampLines, lampRows, middleOf } from "./halls";
import { LOOK } from "./hall-mesh";
import { NUMBER_STEP, STENCIL_RECTS } from "./hall-writing";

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
  const vec3 PALE = vec3(0.468, 0.492, 0.498);
  const vec3 DARK = vec3(0.046, 0.052, 0.056);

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

  // A bright line of half width "inner" as rough, polished stone shows it: a core with long, faint skirts.
  float streak(float u, float inner, float w) {
    return (atan((u + inner) / w) - atan((u - inner) / w)) * 0.3183;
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
    float pale = 1.0 - smoothstep(-0.8, 0.8, (at.y - 2.62) / wide);
    float level = lit(h, at.z, 0.3);
    vec3 side = mix(DARK * 0.8, PALE * 0.62, pale) * uLamp * level;
    side += uAccent * 0.5 * softBox(at.y - 5.72, 0.03, max(wide, 0.06));
    // Its steel posts break the pale band up.
    side *= 1.0 - 0.6 * softBox(abs(fract(at.z / 10.0) - 0.5) * 10.0, 0.12, max(wide * 0.5, 0.05)) * level;
    float lift = clamp(at.y / 7.0, 0.0, 1.0);
    vec3 end = PALE * uLamp * level * (0.62 + 0.55 * lift);
    float window = softBox(at.y - 4.35, 0.85, wide);
    vec3 back = vec3(0.09, 0.1, 0.105) * uLamp * level * 0.7 + uSteady * 0.2 * window;
    // At the corner the two run into one another, more the rougher the mirror.
    float past = (abs((p + r * tz).x - hall.x) - hall.y) / max(wide * 1.6, 0.05);
    vec3 wall = mix(r.z > 0.0 ? back : end, side, smoothstep(-1.0, 1.0, past));
    // Lamps hang under the dark roof. Seen flat, a rough mirror draws them out toward the eye and keeps them thin across.
    vec3 up = p + r * ty;
    vec3 ground = ty < tw ? vec3(0.07) * uLamp * lit(h, up.z, 0.3) : wall;
    float steep = clamp(abs(r.y), 0.12, 1.0);
    vec2 flatWay = abs(r.xz) / max(length(r.xz), 1e-4);
    float spread = 0.016 + blur * ty;
    vec2 stretch = spread * mix(vec2(max(steep, 0.3)), vec2(1.0 / steep), flatWay);
    float line = (up.x - LINES[h].x) / ${f(LAMPS.gapX)};
    float nearest = clamp(floor(line + 0.5), 0.0, LINES[h].y - 1.0);
    float other = clamp(nearest + (line > nearest ? 1.0 : -1.0), 0.0, LINES[h].y - 1.0);
    float across = streak((line - nearest) * ${f(LAMPS.gapX)}, ${f(LAMPS.halfWidth)}, stretch.x * 0.5);
    if (other != nearest) across += streak((line - other) * ${f(LAMPS.gapX)}, ${f(LAMPS.halfWidth)}, stretch.x * 0.5);
    float row = clamp(rowOf(up.z), 0.0, ROWS[h] - 1.0);
    float along = softBox(up.z - (${f(LAMPS.firstZ)} - row * ${f(LAMPS.gapZ)}), ${f(LAMPS.length / 2)}, max(stretch.y, 0.04));
    float gaps = smoothstep(1.5, 5.0, stretch.y); // far away the tubes are one line
    along = mix(along, ${f(LAMPS.length / LAMPS.gapZ)}, gaps);
    vec3 roof = DARK * 0.35 * uLamp * lit(h, up.z, 0.3) + uLamp * across * along * 7.5 * lampLit(h, up.z);
    return r.y <= 0.0 ? ground : mix(wall, roof, smoothstep(-0.5, 0.5, (at.y - LAMP_Y) / max(wide * 1.5, 0.05)));
  }

  // The covers of the bot hall in its polished floor: by how far the ray passes inside each one's outline.
  const vec4 COVERS[${BOT_ARENA_VOLUMES.length}] = ${array("vec4", BOT_ARENA_VOLUMES.map(({ center, size }) => vec(center[0], center[2], size[0] / 2, size[2] / 2)))};
  const float COVER_TOPS[${BOT_ARENA_VOLUMES.length}] = ${array("float", BOT_ARENA_VOLUMES.map(({ center, size }) => f(center[1] + size[1] / 2)))};
  vec3 mirrorCovers(vec3 p, vec3 r, float blur, vec3 seen) {
    float run = max(length(r.xz), 1e-3);
    vec2 way = r.xz / run;
    vec2 side = vec2(-way.y, way.x);
    float nearest = 1e5;
    float most = 0.0;
    for (int i = 0; i < ${BOT_ARENA_VOLUMES.length}; i++) {
      vec2 from = COVERS[i].xy - p.xz;
      float reach = dot(COVERS[i].zw, abs(side));
      float deep = dot(from, way) - dot(COVERS[i].zw, abs(way)); // to its nearest corner
      float inside = reach - abs(dot(from, side));
      float metres = max(deep, 0.0);
      float soft = 0.012 + blur * metres * 0.5;
      float share = smoothstep(-soft, soft, inside) * (1.0 - smoothstep(-soft * 2.0, soft * 2.0, metres * r.y / run - COVER_TOPS[i])) * step(0.0, dot(from, way));
      most = max(most, share);
      nearest = share > 0.5 ? min(nearest, metres) : nearest;
    }
    return mix(seen, vec3(0.16, 0.21, 0.225) * uLamp * uLevel.z * (0.9 - 0.4 * exp(-nearest * 3.0)), most);
  }

  // How a height drawn on a face (metres) leans, along the face's own two directions.
  vec2 leanOf(float height, vec2 metre) {
    vec2 a = dFdx(metre);
    vec2 b = dFdy(metre);
    vec2 d = vec2(dFdx(height), dFdy(height));
    float area = a.x * b.y - a.y * b.x;
    return vec2(d.x * b.y - d.y * a.y, d.y * a.x - d.x * b.x) / (abs(area) < 1e-9 ? 1e-9 : area);
  }
  // A groove or a lip with soft shoulders: 1 in its middle, 0 beyond "w".
  float swell(float d, float w, float pixel) {
    float reach = max(w, pixel);
    return (1.0 - smoothstep(0.0, reach, abs(d))) * min(1.0, w / reach);
  }

  float overlap(float z, float from, float to, float pixel) {
    return clamp((min(z + pixel * 0.5, to) - max(z - pixel * 0.5, from)) / pixel, 0.0, 1.0);
  }

  // Paint through a stencil anywhere on a face: which one and where goes with the face (hall-mesh.ts).
  const vec4 STENCILS[${STENCIL_RECTS.length}] = ${array("vec4", STENCIL_RECTS.map((rect) => vec(...rect)))};
  float stencil() {
    if (vWriting.z < 1.5) return 0.0;
    vec2 p = vWriting.xy;
    int which = int(vWriting.z - 1.5);
    vec4 rect = which < ${STENCIL_RECTS.length - 1} ? STENCILS[which] : STENCILS[${STENCIL_RECTS.length - 1}] + vec4(1.0, 0.0, 1.0, 0.0) * float(which - ${STENCIL_RECTS.length - 1}) * ${f(NUMBER_STEP)};
    float inside = step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0);
    return texture2D(uWriting, mix(rect.xy, rect.zw, p)).r * inside;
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
    float relief = 0.0;  // metres out of the face
    float base = vPos.y; // over the floor

    if (look == L_FLOOR) {
      // Ground and polished concrete in slabs of 5 m, cut with a saw.
      vec2 slab = vec2(vMetre.x - hall.x, vMetre.y) / 5.0;
      vec2 cut = (0.5 - abs(fract(slab) - 0.5)) * 5.0;
      float joint = max(detailLine(cut.x, 0.004, fwidth(vMetre.x)), detailLine(cut.y, 0.004, fwidth(vMetre.y)));
      vec4 h4 = detailHash(floor(slab) + 7.0);
      vec4 wide = texture2D(uNoise, vMetre * 0.029 + h4.zw * 0.02);
      // Clouds of the trowel, then sand and small stones where the grinder opened it.
      float cloud = (broad.r - 0.5) * 0.2 + (broad.b - 0.5) * 0.18 + (broad.a - 0.5) * 0.14 + (wide.r - 0.5) * 0.22 + (h4.x - 0.5) * 0.12;
      vec4 stones = texture2D(uGrain, vMetre * 0.62);
      vec4 sandy = texture2D(uGrain, vMetre.yx * 2.3 + 0.31);
      float opened = 0.35 + 0.65 * smoothstep(0.4, 0.62, wide.b);
      float speck = (smoothstep(0.6, 0.78, stones.r) - smoothstep(0.62, 0.8, 1.0 - stones.r) * 1.1) * 0.3 * opened + (sandy.r - 0.5) * 0.34;
      color = vec3(0.079, 0.085, 0.089) * (1.0 + cloud + speck * uFine);
      // Trodden and dragged over: dull where the polish has gone, dark where something was spilled.
      float worn = smoothstep(0.46, 0.78, broad.g * 0.55 + wide.g * 0.5);
      float spill = smoothstep(0.66, 0.82, wide.a * 0.7 + broad.b * 0.34);
      color *= 1.0 - worn * 0.06 - spill * 0.14;
      // Wheels of the carts that carry the targets leave rubber in wide bends.
      vec2 bay = floor(vMetre / 17.0);
      vec4 bend = detailHash(bay + 41.0);
      vec2 off = vMetre - (bay + 0.5) * 17.0 - (bend.xy - 0.5) * 9.0;
      float away = length(off);
      float tyre = abs(abs(away - 2.6 - 3.0 * bend.z) - 0.62);
      float skid = (1.0 - smoothstep(0.03, 0.09, tyre)) * smoothstep(0.42, 0.62, broad.a * 0.45 + wide.r * 0.6) * step(0.3, bend.w)
        * smoothstep(-0.2, 0.7, dot(off / max(away, 0.01), normalize(bend.zw - 0.48)));
      color *= 1.0 - skid * 0.34;
      // A hair crack in some slabs.
      float way = broad.r * 0.6 + broad.g * 0.3 + grain.g * 0.02;
      vec2 lean = leanOf(way, vMetre);
      float crack = h4.y > 0.7 && uFine > 0.5 ? detailLine(abs(way - 0.46) / max(length(lean), 0.05), 0.0011, max(px.x, px.y)) : 0.0;
      color *= 1.0 - crack * 0.5;
      color = mix(color, color * 1.4, wear.x * 0.4);
      // The saw broke small corners off its cut.
      float spall = detailChips(wear.y, exp(-min(cut.x, cut.y) * 22.0) * 0.9) * uFine;
      color = mix(color, vec3(0.045), spall * 0.7);
      color *= 1.0 - joint * 0.66;
      // Painted lines, worn by feet and wheels; far ones stay whole.
      if (h == 1) {
        float cover = 0.0;
        float one = max(fwidth(vPos.z), 1e-3);
        ${RANGE_DISTANCE_LINES.map(({ metres, lineWidth }) => `cover += overlap(vPos.z, ${f(-metres - lineWidth)}, ${f(-metres)}, one);`).join("\n        ")}
        float chips = 1.0 - 0.85 * smoothstep(0.36, 0.6, wear.y * 0.9 + (broad.a - 0.5) * 0.6 * close) - wear.x * 0.4 - (0.5 - sandy.r) * 0.5 * close;
        cover *= clamp(chips, 0.0, 1.0) * (1.0 - joint * 0.7) * (1.0 - skid * 0.3) * smoothstep(0.35, 0.38, hall.y - abs(vPos.x - hall.x));
        color = mix(color, vec3(0.6, 0.62, 0.62) * (1.0 + (broad.b - 0.5) * 0.14), cover * 0.94);
        worn = mix(worn, 0.8, cover);
      }
      // Dust against the walls and in the corners.
      float side = min(hall.y - abs(vPos.x - hall.x), vPos.z - hall.z);
      float dust = exp(-max(side, 0.0) * 2.6) * (0.35 + 0.65 * broad.a);
      color = mix(color, vec3(0.19, 0.187, 0.18), dust * 0.5);
      gloss = mix(0.95, 0.68, worn) * (0.88 + 0.24 * broad.b) * (1.0 - joint) * (1.0 - dust * 0.8) * (1.0 - skid * 0.4) * (1.0 - spall) ;
      gloss *= 1.0 + (sandy.r - 0.5) * 0.7 * close;
      blur = mix(0.03, 0.085, clamp(worn * 0.8 + (broad.a - 0.5) * 0.5, 0.0, 1.0));
      // No floor is a mirror: what it shows wavers with the hand that ground it.
      bump = (vec2(broad.b, broad.a) - 0.5) * 0.005 + (vec2(wide.a, wide.b) - 0.5) * 0.005 + grain.ba * 0.005 * close;
    } else if (look == L_MAT) {
      // Tiles of pressed rubber, each lying a little different, locked into one another.
      vec2 tile = vMetre;
      tile += 0.026 * sin(vMetre.yx * 37.7) * smoothstep(0.1, 0.05, abs(fract(vMetre + 0.5) - 0.5));
      vec2 cut = 0.5 - abs(fract(tile) - 0.5);
      vec2 one = max(fwidth(vMetre), vec2(1e-4)) * 1.4;
      float seam = max(detailLine(cut.x, 0.003, one.x), detailLine(cut.y, 0.003, one.y));
      vec4 h4 = detailHash(floor(tile) + 3.0);
      vec4 bits = texture2D(uGrain, vMetre * 0.9);
      vec4 crumb = texture2D(uGrain, vMetre.yx * 2.7 + 0.4);
      float bit = smoothstep(0.7, 0.78, bits.r);
      color = vec3(0.058, 0.061, 0.063) * (1.0 + (h4.x - 0.5) * 0.22 + (crumb.r - 0.5) * 1.1 * uFine + (broad.r - 0.5) * 0.24);
      color = mix(color, vec3(0.2, 0.198, 0.19), bit * 0.6 * uFine);
      // Grey where people stand and walk.
      color += vec3(0.016, 0.0155, 0.0145) * smoothstep(0.35, 0.75, broad.g * 0.6 + broad.a * 0.4);
      color *= 1.0 - seam * 0.72;
      relief = -0.004 * max(swell(cut.x, 0.012, one.x), swell(cut.y, 0.012, one.y));
      gloss = 0.14;
      blur = 0.3;
      bump = grain.ba * 0.07 * uFine;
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
      vec4 h4 = detailHash(vec2(id, step(level, vPos.y)));
      color = (pale ? PALE : vec3(0.091, 0.099, 0.105)) * (1.0 + (h4.x - 0.5) * 0.05 + (broad.r - 0.5) * 0.07);
      vec2 screw = detailScrew(vec2(cut.x - 0.07, mod(vPos.y + 0.32, 0.65) - 0.325), 0.013, pixel);
      color *= 1.0 - screw.x * 0.5 + screw.y * 0.07;
      relief = -0.006 * max(swell(cut.x, 0.016, fwidth(vMetre.x)), swell(cut.y, 0.014, fwidth(vPos.y))) + 0.0025 * screw.y;
      // Rain never comes here, but hands, boots and carts do: rubber drawn along the wall, and grey where all lean and pass.
      float low = 1.0 - smoothstep(0.0, 1.5, base);
      vec4 drawn = texture2D(uNoise, vMetre * vec2(0.16, 2.3) + 0.4);
      vec4 passed = texture2D(uNoise, vMetre * vec2(0.31, 0.47) + 0.13);
      float rubbed = smoothstep(0.62, 0.86, drawn.b * 0.62 + passed.g * 0.42) * low * smoothstep(0.02, 0.3, base);
      float grey = (passed.a * 0.35 + passed.b * 0.4 + grain.g * 0.06) * low;
      color *= 1.0 - (rubbed * 0.3 + grey * 0.16) * (pale ? 1.0 : 0.6);
      color = mix(color, pale ? vec3(0.17, 0.18, 0.18) : vec3(0.19, 0.197, 0.2), wear.x * (0.1 + 0.5 * low));
      float chip = detailChips(wear.y, max(exp(-min(cut.x, base) * 16.0), smoothstep(0.62, 0.8, broad.a) * 0.8 * low));
      color = mix(color, vec3(0.14, 0.147, 0.15), chip * 0.85);
      relief -= chip * 0.0012;
      if (vPos.z < -1.5) {
        vec2 scar = detailScar(vMetre, 0.05 * smoothstep(3.0, 1.0, base) + 0.012, pixel) * uFine;
        color = mix(color, vec3(0.03), scar.x * 0.9);
        color = mix(color, vec3(0.36, 0.38, 0.385), scar.y * 0.75);
      }
      color *= 1.0 - joint * 0.6;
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
      vec3 slat = vec3(0.102, 0.109, 0.113);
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
      // Some were put in new and are still dark.
      float fresh = step(0.98, h4.y);
      color = mix(vec3(0.43, 0.452, 0.456), vec3(0.2, 0.21, 0.213), fresh * 0.5) * (1.0 + (h4.x - 0.5) * 0.15 + (broad.r - 0.5) * 0.12 + grain.r * 0.22);
      color *= 1.0 - bed * 0.4;
      relief = -0.006 * max(swell(cut.x, 0.02, px.x), swell(cut.y, 0.02, px.y)) + grain.r * 0.0008 * close;
      float height = exp(-pow((base - 1.25) / 0.6, 2.0));
      // Where most bullets go in the face is eaten away, in crumbs, not in clouds.
      float shot = texture2D(uNoise, vMetre * 0.37).b * 0.35 + texture2D(uNoise, vMetre * 1.3).a * 0.35 + texture2D(uNoise, vMetre * 3.7).a * 0.3;
      float eaten = height * smoothstep(0.44, 0.68, shot);
      color *= 1.0 - eaten * 0.36 - height * 0.08;
      relief -= eaten * 0.0022;
      vec2 hole = detailScar(vMetre * 2.2, 0.15 + 0.85 * height, pixel * 2.2) * uFine;
      vec2 more = detailScar(vMetre * 1.7 + 3.3, 0.1 + 0.85 * height, pixel * 1.7);
      vec2 third = detailScar(vMetre * 3.1 + 7.7, 0.75 * height, pixel * 3.1) * uFine;
      color *= 1.0 - max(max(hole.x, more.x), third.x) * 0.84 - max(max(hole.y, more.y), third.y) * 0.14;
      float crumbs = 1.0 - smoothstep(0.0, 0.5, base);
      color *= 1.0 - crumbs * 0.4 * (0.5 + broad.b);
    } else if (look == L_COVER) {
      // Sheet steel in a welded frame: satin paint, scratched, dented by bullets.
      color *= 1.0 + (broad.r - 0.5) * 0.09 + (broad.b - 0.5) * 0.04;
      float low = 1.0 - smoothstep(0.0, 0.8, base);
      float wide = step(0.3, min(vFace.z, vFace.w));
      // Two swages pressed into every large sheet stiffen it.
      vec2 in2 = edge - vec2(0.17);
      float swage = swell(min(in2.x, in2.y), 0.022, pixel) * wide;
      relief += 0.007 * swage;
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
        relief += 0.002 * seam.y - 0.004 * swell(vFace.x, 0.008, px.x);
      }
      color = mix(color, vec3(0.055, 0.06, 0.062), stencil() * clamp(1.05 - wear.y * 1.3 - wear.x * 0.4 - chip, 0.0, 1.0) * 0.86);
      color = mix(color, bare * 1.15, scar.y * 0.85);
      color = mix(color, vec3(0.025), scar.x * 0.92);
      relief += scar.y * 0.0015 - scar.x * 0.004 - chip * 0.0008;
      vec2 rivet = detailScrew(abs(vec2(edge.x, mod(vFace.y + vFace.w, 0.42) - 0.21)) - vec2(0.05, 0.0), 0.011, pixel) * wide * step(edge.x, 0.09);
      color *= 1.0 - rivet.x * 0.45 + rivet.y * 0.1;
      relief += 0.002 * rivet.y;
      color = mix(color, vec3(0.2, 0.195, 0.185), low * low * (0.2 + 0.45 * broad.a));
      gloss = 0.4 * (1.0 - chip) * (1.0 - low * 0.5);
      blur = 0.12;
      bump += (vec2(broad.g, broad.a) - 0.5) * 0.05;
    } else if (look == L_STEEL || look == L_DUCT || look == L_LOCKER) {
      color *= 1.0 + (broad.r - 0.5) * 0.14 + grain.r * 0.04 * uFine;
      if (look == L_LOCKER) {
        // Doors of 60 cm, set into the frame, with louvers at the top, a handle in its cup and a lock.
        float door = vFace.x + vFace.z;
        float cut = (0.5 - abs(fract(door / 0.6) - 0.5)) * 0.6;
        float x = fract(door / 0.6) * 0.6;
        float top = vFace.w - vFace.y;
        float inset = min(cut, min(top, vFace.y + vFace.w)) - 0.012;
        relief += 0.012 * smoothstep(0.0, max(0.006, pixel), inset);
        color *= 1.0 - 0.85 * detailLine(cut, 0.004, px.x);
        if (vFace.w > 0.5) {
          float slot = fract((top - 0.14) / 0.036) * 0.036;
          float slots = step(abs(x - 0.3), 0.13) * step(0.14, top) * step(top, 0.32);
          float louver = smoothstep(0.004, 0.028, slot) * slots;
          relief += 0.014 * louver;
          color *= 1.0 - 0.8 * slots * (1.0 - smoothstep(0.004, 0.01 + px.y, slot));
          vec2 cup = abs(vec2(x - 0.5, top - 0.98)) - vec2(0.028, 0.075);
          float held = max(cup.x, cup.y);
          relief -= 0.01 * (1.0 - smoothstep(-0.012, 0.0, held));
          color *= 1.0 - 0.55 * (1.0 - smoothstep(-0.004, pixel, held));
          vec2 grip = abs(vec2(x - 0.5, top - 0.98)) - vec2(0.009, 0.05);
          float bar = 1.0 - smoothstep(-0.003, pixel, max(grip.x, grip.y));
          color = mix(color, vec3(0.34, 0.345, 0.35), bar);
          relief += 0.016 * bar;
          vec2 lock = detailScrew(vec2(x - 0.5, top - 1.12), 0.014, pixel);
          color = mix(color, vec3(0.3) * (1.0 - lock.x * 0.7), lock.y);
          relief += 0.003 * lock.y;
        }
        else {
          // Low doors of a cabinet: a strip bent out along the top to pull at.
          float pull = 1.0 - smoothstep(-0.002, pixel, max(abs(top - 0.07) - 0.01, abs(x - 0.3) - 0.1));
          relief += 0.012 * pull;
          color = mix(color, vec3(0.3, 0.305, 0.31), pull);
        }
        color = mix(color, vec3(0.6, 0.61, 0.6), stencil() * (0.94 - wear.y * 0.5));
      } else if (look == L_DUCT) {
        float ring = (0.5 - abs(fract(vPos.z / 1.25) - 0.5)) * 1.25;
        // Wound from sheet: a seam that climbs round it, and a flange at every length.
        color *= 1.0 - 0.3 * detailLine(ring, 0.02, fwidth(vPos.z));
        color *= 1.0 - 0.16 * detailLine(abs(fract(vPos.z / 0.16 + vMetre.x / 1.7) - 0.5) * 0.16, 0.006, fwidth(vPos.z)) * uFine;
        color *= 0.86 + 0.3 * broad.a;
      }
      color = mix(color, color * 2.2 + 0.03, exp(-rim * 120.0) * 0.5 * close);
      color = mix(color, color * 1.9 + 0.02, wear.x * 0.35);
      gloss = 0.5;
      blur = 0.14;
      bump = (vec2(broad.g, broad.a) - 0.5) * 0.01;
    } else if (look == L_WARNING) {
      // Slanted bars, yellow and black, half rubbed off.
      float bar = abs(fract((vFace.x + vFace.y) / 0.36) - 0.5) * 0.36;
      float one = fwidth(vFace.x + vFace.y);
      float dark = mix(smoothstep(0.09 - one * 0.5, 0.09 + one * 0.5, bar), 0.5, smoothstep(0.1, 0.3, one));
      color = mix(vec3(0.4, 0.29, 0.055), vec3(0.035), dark);
      color = mix(color, vec3(0.16, 0.165, 0.17), detailChips(wear.y, 0.5 + 0.5 * exp(-rim * 30.0)) * 0.9 + wear.x * 0.2);
      color *= 1.0 - 0.3 * broad.a;
      gloss = 0.3;
      blur = 0.15;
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
      // Birch ply: long flames in the face, its layers at the cut edges. A box of it has battens round every side, nailed on.
      bool across = vFace.z < vFace.w && min(vFace.z, vFace.w) > 0.1;
      vec2 along = across ? vMetre.yx : vMetre;
      float flame = texture2D(uNoise, along * vec2(0.55, 5.1)).b * 0.6 + texture2D(uNoise, along * vec2(1.3, 11.0) + 0.3).a * 0.4;
      float fibre = texture2D(uGrain, along * vec2(0.24, 2.6)).r;
      color *= 0.84 + (flame - 0.5) * 0.42 + (fibre - 0.5) * 0.3 + (broad.r - 0.5) * 0.16 + 0.16;
      float thin = min(vFace.z, vFace.w);
      if (thin < 0.034) color *= 0.72 + 0.34 * step(0.5, fract((vFace.z < vFace.w ? vFace.x : vFace.y) / 0.009)) * step(pixel, 0.006) + 0.17 * step(0.006, pixel);
      if (thin > 0.1 && abs(n.y) < 0.5) {
        float batten = 1.0 - smoothstep(0.05, 0.05 + pixel, rim);
        relief += 0.012 * batten;
        color *= 1.0 + 0.1 * batten - 0.55 * swell(rim - 0.052, 0.012, pixel);
        vec2 nail = detailScrew(vec2(abs(vFace.x) - vFace.z + 0.025, mod(vFace.y + vFace.w, 0.12) - 0.06), 0.005, pixel);
        color *= 1.0 - nail.y * 0.5 * batten;
      }
      // Hands and gun oil.
      color *= 1.0 - 0.22 * smoothstep(0.5, 0.75, texture2D(uNoise, vMetre * 0.45).g) - wear.x * 0.12;
      if (abs(n.y) < 0.5 && thin > 0.1) color *= 1.0 - 0.5 * exp(-(vFace.y + vFace.w) * 22.0);
      gloss = 0.2;
      blur = 0.18;
    } else if (look == L_RUBBER) {
      color *= 1.0 + grain.r * 0.2;
    } else if (look == L_CRATE) {
      // Cases of molded plastic: ribs, a lid that stands out, two latches.
      color *= 1.0 + grain.r * 0.1 * uFine + (broad.b - 0.5) * 0.12;
      if (abs(n.y) < 0.5) {
        float lid = vFace.w - vFace.y;
        float rib = abs(fract((vFace.x + vFace.z) / 0.09) - 0.5) * 2.0;
        float body = step(0.1, lid) * step(0.02, vFace.y + vFace.w - 0.02);
        relief += 0.007 * smoothstep(0.35, 0.6, rib) * body * step(0.03, edge.x) + 0.012 * (1.0 - smoothstep(0.085, 0.09 + pixel, lid));
        color *= 1.0 - 0.7 * detailLine(abs(lid - 0.094), 0.005, px.y);
        if (vFace.z > 0.18) {
          vec2 latch = abs(vec2(abs(vFace.x) - vFace.z * 0.62, lid - 0.1)) - vec2(0.024, 0.045);
          float clip = 1.0 - smoothstep(-0.003, pixel, max(latch.x, latch.y));
          color = mix(color, vec3(0.2, 0.205, 0.21), clip);
          relief += 0.012 * clip;
          color *= 1.0 - 0.5 * clip * detailLine(abs(lid - 0.1), 0.003, px.y);
        }
        color = mix(color, vec3(0.6, 0.61, 0.6), stencil() * (0.92 - wear.y * 0.8) * (0.86 + 0.14 * smoothstep(0.35, 0.6, rib)));
        color *= 1.0 - 0.5 * exp(-(vFace.y + vFace.w) * 22.0);
      }
      color = mix(color, color * 1.8 + 0.02, wear.x * 0.4);
      color = mix(color, color * 1.7 + 0.015, exp(-rim * 130.0) * 0.6 * close);
      gloss = 0.3;
      blur = 0.2;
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
      // A lit office behind tinted glass: where the ray meets its walls, its ceiling, and what stands in it.
      vec3 ray = vec3(-dot(toEye, u), -toEye.y, dot(toEye, n));
      vec3 from = vec3(vFace.x + vFace.z, vFace.y + vFace.w, 0.0);
      const vec3 ROOM = vec3(4.8, 2.5, 4.2); // up to its ceiling; the floor lies 90 cm under the glass
      float cell = floor(from.x / ROOM.x);
      from.x -= cell * ROOM.x;
      float tx = ((ray.x > 0.0 ? ROOM.x : 0.0) - from.x) / (abs(ray.x) < 1e-4 ? 1e-4 : ray.x);
      float ty = ((ray.y > 0.0 ? ROOM.y : -0.9) - from.y) / (abs(ray.y) < 1e-4 ? 1e-4 : ray.y);
      float tz = ROOM.z / max(ray.z, 0.02);
      float t = min(tx, min(ty, tz));
      vec3 at = from + ray * t;
      float soft = pixel * (1.0 + t / max(length(toEye * 6.0), 1.0)) * 1.5; // of what lies deep in it
      vec4 h4 = detailHash(vec2(cell, 11.0));
      // Dark where two walls meet, and brighter up where the lamps are.
      vec3 gap = vec3(min(at.x, ROOM.x - at.x), min(at.y + 0.9, ROOM.y - at.y), min(at.z + 1.0, ROOM.z - at.z));
      vec3 corner = 1.0 - 0.42 * exp(-max(gap, vec3(0.0)) * 2.4);
      float lamps = exp(-pow((at.x - 2.4) / 2.2, 2.0)) * 0.5 + 0.5;
      float shade;
      vec3 room;
      if (t == ty) {
        vec2 strip = vec2(abs(at.x - 2.4) - 0.6, abs(mod(at.z, 1.7) - 0.85) - 0.09);
        float lampOn = 1.0 - smoothstep(-soft, soft, max(strip.x, strip.y));
        room = ray.y > 0.0 ? vec3(0.34) : vec3(0.1);
        // Ceiling boards in a grid.
        vec2 board = (0.5 - abs(fract(at.xz / 0.6) - 0.5)) * 0.6;
        room *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.012 + soft, min(board.x, board.y)));
        shade = corner.x * corner.z * (0.55 + 0.6 * exp(-max(max(strip.x, strip.y), 0.0) * 1.8));
        room = room * shade + lampOn * vec3(1.9);
      } else {
        shade = (0.3 + 0.62 * smoothstep(-0.9, 2.2, at.y)) * lamps * corner.y;
        room = vec3(0.44, 0.44, 0.43);
        if (t == tz) {
          shade *= corner.x;
          // A shelf with folders, a board on the wall, a door.
          vec2 inShelf = vec2(at.x - 0.35, at.y + 0.9);
          if (inShelf.x > 0.0 && inShelf.x < 1.7 && inShelf.y < 2.75) {
            vec2 bay = fract(inShelf / vec2(0.85, 0.44)) * vec2(0.85, 0.44);
            vec2 which = floor(inShelf / vec2(0.85, 0.44)) + cell * 7.0;
            float slot = floor(bay.x / 0.062);
            vec4 folder = detailHash(vec2(slot + which.x * 17.0, which.y + 3.0));
            float full = step(detailHash(which + 0.7).x * 14.0, slot) * step(0.18, folder.w);
            float tall = 0.27 + 0.07 * folder.x;
            vec3 back = folder.y > 0.8 ? vec3(0.1, 0.24, 0.23) : folder.y > 0.62 ? vec3(0.34, 0.29, 0.2) : folder.y > 0.3 ? vec3(0.1, 0.11, 0.12) : vec3(0.42, 0.42, 0.41);
            float seamx = abs(fract(bay.x / 0.062) - 0.5) * 2.0;
            back *= 1.0 - 0.6 * smoothstep(0.7, 1.0, seamx);
            back = mix(back, vec3(0.5), step(abs(bay.y - 0.2), 0.035) * step(seamx, 0.5) * 0.8);
            room = mix(vec3(0.05), back, full * step(bay.y, tall));
            room *= 0.6 + 0.4 * smoothstep(0.42, 0.1, bay.y - tall * 0.3);
            room = mix(room, vec3(0.3, 0.3, 0.29), max(step(0.41, bay.y), step(0.825, bay.x)));
          } else if (h4.x > 0.45) {
            vec2 door = abs(vec2(at.x - 3.6, at.y - 0.15)) - vec2(0.45, 1.05);
            float inDoor = 1.0 - smoothstep(-soft, soft, max(door.x, door.y));
            float frame = 1.0 - smoothstep(-soft, soft, max(door.x, door.y) - 0.06);
            room = mix(room, vec3(0.16), frame);
            room = mix(room, vec3(0.24, 0.25, 0.25), inDoor);
            vec2 pane = abs(vec2(at.x - 3.82, at.y - 0.5)) - vec2(0.07, 0.45);
            room = mix(room, vec3(0.75), 1.0 - smoothstep(-soft, soft, max(pane.x, pane.y)));
          } else {
            vec2 board = abs(vec2(at.x - 3.4, at.y - 0.95)) - vec2(0.85, 0.5);
            float inBoard = max(board.x, board.y);
            room = mix(room, vec3(0.12), 1.0 - smoothstep(-soft, soft, inBoard - 0.03));
            float note = step(0.78, detailHash(floor(at.xy * vec2(6.0, 9.0)) + cell).x) * step(inBoard, -0.08);
            float drawnLine = step(0.62, texture2D(uNoise, at.xy * vec2(0.4, 3.0)).a) * step(inBoard, -0.1) * 0.35;
            room = mix(room, vec3(0.72 - 0.4 * max(note * 0.6, drawnLine)), 1.0 - smoothstep(-soft, soft, inBoard));
          }
        } else shade *= corner.z * 0.8;
        room *= shade;
      }
      // Before it a desk with screens, seen from behind, and the backs of chairs.
      vec3 desk = from + ray * (0.75 / max(ray.z, 0.02));
      if (0.75 / max(ray.z, 0.02) < t) {
        float place = mod(desk.x + 0.35, 1.6) - 0.8;
        vec2 panel = abs(vec2(place, desk.y - 0.42)) - vec2(0.31, 0.19);
        vec2 stand = abs(vec2(place, desk.y - 0.12)) - vec2(0.035, 0.14);
        float dark = max(1.0 - smoothstep(-soft, soft, max(panel.x, panel.y)), 1.0 - smoothstep(-soft, soft, max(stand.x, stand.y)));
        dark = max(dark, 1.0 - smoothstep(-soft, soft, desk.y - 0.02));
        room = mix(room, vec3(0.026, 0.028, 0.03), dark);
        float lit2 = (1.0 - smoothstep(0.0, 0.012 + soft, abs(max(panel.x, panel.y)))) * step(0.3, detailHash(vec2(floor((desk.x + 0.35) / 1.6) + cell * 3.0, 5.0)).x);
        room += uAccent * 0.12 * lit2;
      }
      // Blinds, let down in some of them.
      float drop = h4.z > 0.55 ? 1.9 : 0.35 + 1.1 * h4.w;
      float slat = abs(fract(from.y / 0.05) - 0.5) * 2.0;
      float hangs = smoothstep(drop - pixel, drop + pixel, from.y);
      float seen = smoothstep(0.15, 0.55, pixel / 0.05);
      room = mix(room, vec3(0.3, 0.3, 0.29) * mix(0.45 + 0.65 * slat, 0.8, seen), hangs * mix(0.72 + 0.25 * step(0.3, slat), 0.9, seen));
      room = mix(room, vec3(0.16), smoothstep(0.02 + pixel, 0.02, abs(from.y - drop)) * step(from.y, 1.8));
      float post = detailLine((0.5 - abs(fract((vFace.x + vFace.z) / 1.6) - 0.5)) * 1.6, 0.03, px.x);
      glow = room * vec3(0.86, 0.92, 0.93) * uSteady * 0.76 * (1.0 - post);
      color = mix(vec3(0.012), vec3(0.05, 0.054, 0.057), post);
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
    vec3 falls = uLamp * light.r * (on * mix(0.5, 1.0, shadow) + 0.11 * (1.0 - on))
      + uSteady * light.g * mix(0.7, 1.0, shadow)
      + uAccent * light.b * (0.4 + 0.6 * on)
      + uLamp * 0.06 * door * light.a * (1.0 - on);
    // What hangs beside a lamp gets a pool of light of its own.
    if (vPos.y > 5.9) {
      float line = (vPos.x - LINES[h].x) / ${f(LAMPS.gapX)};
      float beside = (line - clamp(floor(line + 0.5), 0.0, LINES[h].y - 1.0)) * ${f(LAMPS.gapX)};
      float high = vPos.y - LAMP_Y;
      falls += uLamp * lampLit(h, vPos.z) * (0.42 / (1.0 + (beside * beside + high * high * 0.6) * 5.0) + 0.3 / (1.0 + beside * beside * 0.7));
    }
    // Most of it comes from above: what leans up gets more, what leans down less.
    vec2 slope = leanOf(relief, vFace.xy);
    slope = clamp(slope, vec2(-2.0), vec2(2.0)) * (1.0 - smoothstep(0.012, 0.05, pixel));
    vec3 leans = normalize(vec3(-slope, 1.0));
    falls *= abs(n.y) > 0.5 ? 0.55 + 0.45 * leans.z + leans.y * 0.12 : (1.0 + bump.y * 0.9) * clamp((leans.z * 0.62 + leans.y * 0.72 + leans.x * 0.16) / 0.62, 0.25, 1.9);
    bump -= slope;
    vec3 lightOut = color * falls * occlude + glow;

    if (gloss > 0.0 && (uFine > 0.5 || look == L_FLOOR || look == L_WINDOW)) {
      vec3 bent = normalize(n + u * bump.x + v * bump.y);
      float glance = clamp(dot(toEye, bent), 0.0, 1.0);
      float fresnel = 0.04 + 0.96 * pow(1.0 - glance, 5.0);
      vec3 ray = reflect(-toEye, bent);
      if (dot(ray, n) < 0.02) ray += n * (0.02 - dot(ray, n));
      // At the outline of a round thing one pixel would catch a whole lamp.
      if (look == L_DUCT) fresnel *= smoothstep(0.0, 0.3, glance);
      vec3 seen = mirror(h, vPos + n * 0.01, normalize(ray), blur);
      if (look == L_FLOOR && h == 2 && uFine > 0.5) seen = mirrorCovers(vPos, normalize(ray), blur, seen);
      lightOut += seen * min(fresnel, 0.5) * gloss * light.a * mix(0.55, 1.0, shadow);
    }

    gl_FragColor = vec4(lightOut, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export const HALL_LAMP_COLOR = "#fafbff";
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

