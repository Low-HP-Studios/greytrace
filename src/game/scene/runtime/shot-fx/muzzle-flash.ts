import * as THREE from "three";
import { getWeapon, type WeaponClass, type WeaponId } from "../../../weapons/catalog";
import { ADS_READY_T } from "../../../weapons/ads";
import { VIEW_MODEL_DEPTH_VERTEX, viewModelDepth, viewModelScale } from "../view-model";
import { fxAim, fxGlass, fxSeconds, fxTime } from "./instance-ring";

/**
 * Muzzle flash: a ragged star around the muzzle that faces the camera and a
 * tongue of flame along the barrel, both drawn by the shader with a hot, nearly
 * white core and edges that fade out. Every shot turns and stretches the star
 * differently. It is a child of the held gun (barrel along +X), so it stays on
 * the muzzle while the gun kicks.
 *
 * The flash fades towards the middle of the screen, so it can never cover what
 * is being shot at. While aiming the muzzle is close to that middle, behind the
 * gun: there the flash becomes two jets that come out left and right of the gun
 * below the sight line, with a size set on the screen instead of in metres.
 * On the way to the eye the flash stays on the muzzle, gets smaller and keeps
 * off the strip under the crosshair, where the target's legs are. It changes to
 * the jets once the shot counts as aimed and the gun hides the muzzle: first the
 * one on the gun's own side, then, with the gun in the middle, the other.
 * Through a scope, whose glass leaves out the gun, the flash lights the lower rim
 * of the glass instead. Behind the window of a dot or ring sight the jets come out
 * at its foot, so they stay off the target. The look belongs to the shot: it stays the one the flash
 * was fired with, also when the sight goes down meanwhile.
 */

type FlashStyle = {
  /** Reach of the star's longest rays, metres. */
  radius: number;
  /** Length of the flame along the barrel, metres. */
  tongue: number;
  /** Number of rays. */
  rays: number;
  /** Extra jets to the left and right (muzzle brakes), 0 to 1. */
  jets: number;
  /** How round and full it is: 0 thin rays, 1 a ball of fire. */
  fill: number;
  strength: number;
  durationMs: number;
  /** While aiming, how far the jets reach past the sides of the gun; 1 is half the height of the screen. */
  aimedReach: number;
  /** Half the width of the gun under the sight line, in the same measure: the jets start there. */
  aimedSide: number;
};

const CLASS_STYLE: Record<WeaponClass, FlashStyle> = {
  sidearm: { radius: 0.1, tongue: 0.13, rays: 5, jets: 0, fill: 0.35, strength: 0.9, durationMs: 36, aimedReach: 0.26, aimedSide: 0.2 },
  smg: { radius: 0.1, tongue: 0.17, rays: 5, jets: 0, fill: 0.25, strength: 0.9, durationMs: 34, aimedReach: 0.24, aimedSide: 0.12 },
  rifle: { radius: 0.14, tongue: 0.26, rays: 6, jets: 0.25, fill: 0.2, strength: 1, durationMs: 40, aimedReach: 0.28, aimedSide: 0.12 },
  shotgun: { radius: 0.17, tongue: 0.36, rays: 9, jets: 0, fill: 0.8, strength: 1, durationMs: 60, aimedReach: 0.36, aimedSide: 0.08 },
  sniper: { radius: 0.24, tongue: 0.42, rays: 6, jets: 1, fill: 0.35, strength: 1, durationMs: 60, aimedReach: 0.3, aimedSide: 0.12 },
  heavy: { radius: 0.18, tongue: 0.3, rays: 7, jets: 0.35, fill: 0.45, strength: 1, durationMs: 42, aimedReach: 0.32, aimedSide: 0.13 },
};

const GUN_STYLE: Partial<Record<WeaponId, Partial<FlashStyle>>> = {
  hornet: { radius: 0.085, tongue: 0.1, durationMs: 30 },
  anvil: { radius: 0.145, tongue: 0.24, rays: 7, jets: 0.5, fill: 0.6, strength: 1, durationMs: 55, aimedReach: 0.34, aimedSide: 0.15 },
  // Suppressed: a dull glow in the end cap and nothing else.
  hush: { radius: 0.03, tongue: 0, fill: 1, strength: 0.3, durationMs: 26, aimedReach: 0 },
  forge: { radius: 0.16, tongue: 0.3, rays: 5, jets: 0.15, fill: 0.35 },
  tally: { radius: 0.17, tongue: 0.32, jets: 0.6, durationMs: 48 },
};

const uniforms = {
  uTime: fxTime,
  gtViewModelScale: viewModelScale,
  gtViewModelDepth: viewModelDepth,
  /** x start (s), y duration (s), z shape seed, w strength. */
  uShot: { value: new THREE.Vector4(-1e6, 1, 0, 0) },
  /** x radius, y tongue, z rays, w jets. */
  uShape: { value: new THREE.Vector4(0.1, 0.1, 5, 0) },
  uFill: { value: 0.3 },
  /** x reach and y side while aiming, on the screen. */
  uAimed: { value: new THREE.Vector2() },
  /** How far the sight was up when the shot was fired. */
  uAim: { value: 0 },
  /** The radius of the scope's glass on the screen, 1 being half its height; 0: no scope. */
  uLens: { value: 0 },
  /** How far the foot of an open sight's window is under the sight line, in the same measure; 0: none. */
  uFoot: { value: 0 },
};

const vertexShader = /* glsl */ `
  attribute float tongue;
  uniform float uTime;
  uniform float gtViewModelScale;
  uniform float gtViewModelDepth;
  uniform vec4 uShot;
  uniform vec4 uShape;
  uniform vec2 uAimed;
  uniform float uAim;
  uniform float uLens;
  uniform float uFoot;
  varying vec2 vAt;
  varying vec2 vScreen;
  varying float vTongue;
  varying float vAge;
  varying float vSide;
  varying float vJets;
  varying float vBeside;
  void main() {
    vAt = position.xy;
    vTongue = tongue;
    vAge = (uTime - uShot.x) / uShot.y;
    if (vAge < 0.0 || vAge >= 1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vec3 muzzle = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 barrel = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
    float grow = 0.85 + 0.3 * vAge;
    // Star or jets, never a mix of the two: half way it would leave the muzzle.
    vJets = step(${ADS_READY_T.toFixed(2)}, uAim) * step(0.001, uAimed.x);
    // Half the height of the screen, in metres at the muzzle.
    float screen = -muzzle.z / (projectionMatrix[1][1] * gtViewModelScale);
    vBeside = muzzle.x / screen;
    // The nearer the muzzle comes to the target, the smaller the star; the
    // gun hides the core of it, so its rays have to reach past the gun.
    float room = (abs(vBeside) - 0.04) * 2.6 * screen / uShape.x;
    float raised = mix(1.0, clamp(room, 0.7, 1.0), smoothstep(0.05, 0.35, uAim) * (1.0 - vJets));
    vec3 at;
    vSide = 0.0;
    if (tongue > 0.5) {
      vec3 across = cross(barrel, muzzle);
      float size = length(across);
      across = size > 1e-5 ? across / size : vec3(1.0, 0.0, 0.0);
      at = muzzle + (barrel * (position.y * 0.5 + 0.46) * grow + across * position.x * 0.24) * uShape.y * raised;
    } else {
      float wide = uAimed.y + uAimed.x * grow * mix(0.8, 1.0, smoothstep(${ADS_READY_T.toFixed(2)}, 0.97, uAim));
      float size = mix(uShape.x * grow * raised, wide * screen, vJets);
      vSide = uAimed.y / wide;
      vec3 center = muzzle + barrel * uShape.x * raised * 0.15;
      // The gun covers more of the view further down: the jets come out where
      // it is narrow, right under the sights.
      center.y = mix(center.y, clamp(center.y, -max(0.17, uFoot) * screen, -max(0.14, uFoot) * screen), vJets);
      at = center + vec3(position.xy, 0.0) * size;
      at = mix(at, vec3(position.x, position.y * 0.5 - 0.5, 0.0) * screen + vec3(0.0, 0.0, muzzle.z), step(0.001, uLens));
    }
    gl_Position = projectionMatrix * vec4(at, 1.0);
    gl_Position.xy *= gtViewModelScale;
    ${VIEW_MODEL_DEPTH_VERTEX}
    vScreen = gl_Position.xy / gl_Position.w * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec4 uShot;
  uniform vec4 uShape;
  uniform float uFill;
  uniform vec2 uAimed;
  uniform float uAim;
  uniform float uLens;
  uniform float uFoot;
  varying vec2 vAt;
  varying vec2 vScreen;
  varying float vTongue;
  varying float vAge;
  varying float vSide;
  varying float vJets;
  /** How far the muzzle is to the right of the middle of the screen. */
  varying float vBeside;

  float hash(float n) { return fract(sin(n * 91.345 + uShot.z * 47.13) * 4375.85); }
  float noise(float x) {
    float i = floor(x);
    float f = fract(x);
    return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f));
  }

  void main() {
    float heat;
    if (vTongue > 0.5) {
      // A flame that swells just past the muzzle and frays towards its tip.
      float along = vAt.y * 0.5 + 0.5;
      float wave = (noise(along * 5.0 + 7.0) - 0.5) * 0.5 * along;
      float width = 0.75 * smoothstep(-0.08, 0.22, along) * (1.0 - along) * (0.75 + 0.5 * noise(along * 9.0));
      float side = abs(vAt.x + wave) / max(width, 1e-3);
      heat = pow(max(1.0 - side, 0.0), 1.3) * pow(1.0 - along, 0.7) * 1.25;
    } else {
      float r = length(vAt);
      float turn = atan(vAt.y, vAt.x) / 6.28318 + 0.5;
      // Rays: every sector gets its own length and lean.
      float rays = uShape.z;
      float sector = turn * rays + uShot.z * rays;
      float id = mod(floor(sector), rays);
      float tip = 0.5 + (hash(id + 3.0) - 0.5) * 0.5;
      float across = fract(sector);
      float ray = across < tip ? across / tip : (1.0 - across) / (1.0 - tip);
      float reach = mix(0.35, 1.0, hash(id + 11.0));
      float jet = uShape.w * pow(abs(cos(turn * 6.28318)), 14.0);
      float edge = mix(0.3, 0.62, uFill) + (reach - 0.25) * 0.8 * pow(max(ray, 0.0), mix(3.0, 1.2, uFill));
      edge = min(max(edge, 0.25 + jet * 0.75), 1.0);
      heat = pow(max(1.0 - r / edge, 0.0), 1.5) * mix(0.9, 1.15, uFill) + 1.1 * exp(-r * r * 40.0);
      heat *= smoothstep(1.0, 0.8, r);

      // Aiming: one jet to each side, leaning down a little, never the same twice.
      float hand = step(0.0, vAt.x);
      vec2 beside = vec2(max(abs(vAt.x) - vSide, 0.0), vAt.y) / (1.0 - vSide);
      float away = length(beside);
      float lean = mix(-0.02, 0.4, hash(hand + 21.0));
      float blast = pow(max(dot(beside / max(away, 1e-3), vec2(cos(lean), -sin(lean))), 0.0), 7.0);
      float frayed = 0.8 + 0.3 * noise(atan(beside.y, beside.x) * 5.0 + hand * 9.0 + 3.0);
      float end = (0.4 + 0.6 * blast * mix(0.7, 1.0, hash(hand + 31.0))) * frayed;
      float jets = pow(max(1.0 - away / end, 0.0), 1.4) * 1.15 + 0.35 * exp(-away * away * 30.0);
      jets *= smoothstep(1.0, 0.8, away);
      heat = mix(heat, jets, vJets);
    }
    heat *= uShot.w * (1.0 - vAge * vAge);

    // Clear of the middle of the screen: the target is there. While aiming also
    // nothing above the sight line, where the jets would hang in the air.
    float middle = length(vScreen);
    float aimed = smoothstep(0.08, 0.17, middle) * (1.0 - smoothstep(-0.1, 0.03, vScreen.y));
    heat *= mix(smoothstep(0.02, 0.1, middle), aimed, uAim);
    // Raising or lowering, the gun is still beside the target and hides nothing
    // of it, and light on the far side of the target would hang in the air.
    float between = smoothstep(0.05, 0.35, uAim) * (1.0 - smoothstep(0.95, 1.0, uAim));
    float clear = smoothstep(0.045, 0.1, abs(vScreen.x));
    clear *= mix(1.0, 1.0 - smoothstep(0.014, 0.032, abs(vBeside)), step(vScreen.x * vBeside, 0.0));
    heat *= mix(1.0, clear, between);
    // In a window there is no post in front of the target: only its foot lights up.
    heat *= mix(1.0, 1.0 - smoothstep(0.02, 0.085, vScreen.y + uFoot), step(0.001, uFoot) * vJets);
    // The lens shows the target down to its feet: only its lower rim lights up.
    vec2 onGlass = vScreen / max(uLens, 0.001);
    float out1 = length(onGlass);
    float rim = 0.5 * smoothstep(0.7, 0.95, out1) * (1.0 - smoothstep(0.97, 1.02, out1)) * smoothstep(-0.3, -0.85, onGlass.y);
    rim *= 0.65 + 0.7 * noise(atan(vScreen.x, -vScreen.y) * 5.0 + 20.0);
    heat = mix(heat, rim * uShot.w * (1.0 - vAge * vAge) * (1.0 - vTongue), step(0.001, uLens));

    vec3 color = mix(vec3(0.93, 0.25, 0.03), vec3(1.0, 0.58, 0.14), smoothstep(0.05, 0.4, heat));
    color = mix(color, vec3(1.0, 0.94, 0.72), smoothstep(0.35, 0.95, heat));
    float alpha = smoothstep(0.0, 0.5, heat);
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
    // Mostly added light, but some cover too: pure light is lost on a bright sky.
    gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha * 0.72);
  }
`;

export const muzzleFlashMaterial = new THREE.ShaderMaterial({
  uniforms,
  vertexShader,
  fragmentShader,
  transparent: true,
  premultipliedAlpha: true,
  depthWrite: false,
  fog: false,
  toneMapped: false,
  side: THREE.DoubleSide,
});

/** Two quads: the star (tongue 0) and the flame along the barrel (tongue 1). */
function createFlashGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const corners = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([...corners, ...corners], 3));
  geometry.setAttribute("tongue", new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 1, 1, 1], 1));
  geometry.setIndex([4, 5, 6, 4, 6, 7, 0, 1, 2, 0, 2, 3]);
  return geometry;
}

export const muzzleFlashGeometry = createFlashGeometry();

/** Per gun, resolved once: firing must not build objects. */
const styles = new Map<WeaponId, FlashStyle>();
function flashStyle(id: WeaponId): FlashStyle {
  let style = styles.get(id);
  if (!style) {
    style = { ...CLASS_STYLE[getWeapon(id).class], ...GUN_STYLE[id] };
    styles.set(id, style);
  }
  return style;
}

export function fireMuzzleFlash(id: WeaponId, nowMs: number): void {
  const style = flashStyle(id);
  uniforms.uAim.value = fxAim.value;
  uniforms.uLens.value = lens;
  uniforms.uFoot.value = windowFoot;
  const size = 0.85 + Math.random() * 0.3;
  uniforms.uShot.value.set(
    fxSeconds(nowMs),
    style.durationMs / 1000,
    Math.random(),
    style.strength,
  );
  uniforms.uShape.value.set(
    style.radius * size,
    style.tongue * size * (0.8 + Math.random() * 0.4),
    style.rays,
    style.jets,
  );
  uniforms.uFill.value = style.fill;
  uniforms.uAimed.value.set(style.aimedReach * size, style.aimedSide);
}

/** What one looks through, for the next shot (`uLens`, `uFoot`), and at once for smoke and cases (`fxGlass`). */
let lens = 0;
let windowFoot = 0;
export function setMuzzleFlashSight(scopeRadius: number, foot: number): void {
  lens = scopeRadius;
  windowFoot = foot;
  fxGlass.value = scopeRadius;
}

export function clearMuzzleFlash(): void {
  uniforms.uShot.value.x = -1e6;
}
