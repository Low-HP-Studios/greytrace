import * as THREE from "three";
import { getWeapon, type WeaponId } from "../../weapons/catalog";
import { OPTICS, zoomStepShare, type OpticId, type Reticle } from "../../weapons/optics";
import { getSightView } from "../../weapons/sight-choice";
import type { FirstPersonBody } from "./fp-body";
import { gunSide } from "./gun-side";
import { sightLook } from "./sight-look";
import { viewModelScale } from "./view-model";

/**
 * Looking through an optic. There is one camera and one picture: while a sight
 * is up, the held gun, its sight, the gloves and the player's own body leave
 * out exactly the shape of the glass, so the zoomed range shows in it and
 * everything round it stays. This is done with the stencil buffer
 * (`CANVAS_GL.stencil`): `mask` marks the glass before anything is drawn, and
 * those materials are not drawn where it is marked. Targets, bots and all of
 * the range know nothing of it, so the glass can never cut one of them.
 *
 * On top of the finished picture `window` draws what belongs to the glass: the
 * dot, ring or lines in the middle of the screen, where the bullet goes, the
 * dark edge and the eye shadow of a scope, the bolt cycle and the zoom lights.
 */

/** Name of the group with a glass's mask and window. */
export const WINDOW_NAME = "sight-window";

/** Before everything else, among the solid things. */
const MASK_ORDER = -50;
/** After everything see-through on the range: health bars, tracers, flashes. */
const SHADE_ORDER = 59;
const WINDOW_ORDER = 60;
const IN_THE_GLASS = 1;
/** How much darker the view beside a scope's glass gets. */
const SHADE = 0.18;

const RETICLE_KIND: Record<Reticle, number> = { dot: 1, ring: 2, arrow: 3, cross: 4 };

/** The size of the picture in drawn pixels, set as it is drawn. */
const picture = { value: new THREE.Vector2(1920, 1080) };
/** The bolt cycle, 0 to 1, or -1 while the gun is ready. */
const boltCycle = { value: -1 };
const shade = { value: 0 };

const PLACE_VERTEX = /* glsl */ `
uniform float gtViewModelScale;
vec4 place(vec3 at) {
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
  clip.xy *= gtViewModelScale;
  return clip;
}`;

const maskMaterial = new THREE.ShaderMaterial({
  name: "sight-mask",
  uniforms: { gtViewModelScale: viewModelScale },
  vertexShader: `${PLACE_VERTEX}
void main() { gl_Position = place(position); }`,
  fragmentShader: "void main() { gl_FragColor = vec4(0.0); }",
  colorWrite: false,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
  stencilWrite: true,
  stencilRef: IN_THE_GLASS,
  stencilFunc: THREE.AlwaysStencilFunc,
  stencilZPass: THREE.ReplaceStencilOp,
});

const shadeMaterial = new THREE.ShaderMaterial({
  name: "sight-shade",
  uniforms: { uShade: shade },
  vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
  fragmentShader: "uniform float uShade; void main() { gl_FragColor = vec4(0.0, 0.01, 0.02, uShade); }",
  transparent: true,
  depthWrite: false,
  depthTest: false,
  fog: false,
  toneMapped: false,
  stencilWrite: true,
  stencilRef: IN_THE_GLASS,
  stencilFunc: THREE.NotEqualStencilFunc,
});

const WINDOW_VERTEX = `${PLACE_VERTEX}
uniform vec3 uCentre;
uniform float uRadius;
uniform float gtGunSide;
/** On the glass, from its middle, 1 at the edge of a round one; right and up as the shooter sees it. */
varying vec2 vOnGlass;
/** From the middle of the screen to the middle of the glass, in the same measure. */
flat varying vec2 vOff;
void main() {
  gl_Position = place(position);
  vOnGlass = (position.xy - uCentre.xy) / uRadius * vec2(-gtGunSide, 1.0);
  vec4 middle = place(uCentre);
  vec4 top = place(uCentre + vec3(0.0, uRadius, 0.0));
  vec2 round = vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
  vec2 at = middle.xy / middle.w * round;
  vOff = at / max(length(top.xy / top.w * round - at), 1e-4);
}`;

// Sizes are pixels of a picture 1080 high.
const WINDOW_FRAGMENT = /* glsl */ `
uniform vec2 uPicture;
uniform vec3 uColor;
uniform float uSize;
uniform float uLineSize;
uniform float uKind;
uniform float uScope;
uniform float uLines;
uniform float uLights;
uniform float uGlassPixels;
uniform float uBolt;
varying vec2 vOnGlass;
flat varying vec2 vOff;

float toLine(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0));
}
/** One see-through layer over what is there. */
void over(inout vec4 under, vec3 color, float alpha) {
  float both = alpha + under.a * (1.0 - alpha);
  under.rgb = (color * alpha + under.rgb * under.a * (1.0 - alpha)) / max(both, 1e-4);
  under.a = both;
}
/** The lower edge of the glass: how far along from left to right (0 to 1), and beside it. */
vec2 alongFoot(vec2 g) {
  return vec2(0.5 + atan(g.x, -g.y) / 1.5, length(g) - 0.935);
}

void main() {
  float drawn = uPicture.y / 1080.0;
  // Small pictures get wider strokes: they never fall under two drawn pixels.
  float grow = drawn * max(1.0, 0.95 / drawn);
  // The ring keeps its size against the target there, the dot and the arrow nearly so.
  float keep = drawn / grow;
  float spot = max(2.1 * keep, 1.5);
  vec2 fromAim = gl_FragCoord.xy - 0.5 * uPicture;
  vec2 p = fromAim / (grow * uSize);
  float soft = 0.5 / (grow * uSize);
  float away = length(p);

  float shape;
  if (uKind < 1.5) shape = away - spot;
  else if (uKind < 2.5) shape = min(away - spot, abs(away - 26.0 * keep) - 0.8);
  else if (uKind < 3.5) {
    vec2 q = vec2(abs(p.x), p.y);
    shape = toLine(q, vec2(0.0, -0.9), vec2(0.0, -0.9) + vec2(3.9, -3.7) * max(keep, 0.7)) - 0.9;
  } else shape = away - spot;

  vec4 glass;
  float seen = 1.0;
  if (uScope > 0.5) {
    float r = length(vOnGlass);
    // Off the middle the eye loses the picture: the far side goes dark first.
    float lost = smoothstep(0.89, 1.03, length(vOnGlass + vOff * 1.25));
    seen = 1.0 - lost;
    glass = vec4(0.004, 0.005, 0.007, max(max(0.03, 0.45 * smoothstep(0.83, 1.0, r)), lost));
    vec2 u = vOnGlass - vOff * 0.35;
    float slant = u.x * -0.8 + u.y * 0.6;
    float streaks = 0.75 * exp(-pow((slant - 0.42) / 0.13, 2.0)) + 0.45 * exp(-pow((slant - 0.12) / 0.05, 2.0));
    glass.rgb += lost * (vec3(0.02, 0.034, 0.055) * smoothstep(-0.2, 1.0, vOnGlass.y) +
      vec3(0.10, 0.13, 0.17) * streaks * smoothstep(1.02, 0.7, r));
  } else {
    float top = smoothstep(0.45, 1.0, vOnGlass.y);
    glass = vec4(mix(vec3(0.05, 0.12, 0.16), vec3(0.8, 0.9, 1.0), 0.5 * top), 0.03 + 0.05 * top);
  }

  if (uLines > 0.0) {
    // Left, right and down, never up: above the point is the head.
    vec2 q = fromAim / (grow * uLineSize);
    float end = uLines * uGlassPixels / (grow * uLineSize);
    float across = max(abs(q.y) - 1.0, max(14.0 * keep - abs(q.x), abs(q.x) - end));
    float down = max(abs(q.x) - 1.0, max(14.0 * keep + q.y, -q.y - end));
    float line = min(across, down);
    float fine = 0.5 / (grow * uLineSize);
    over(glass, vec3(0.9), 0.3 * (1.0 - smoothstep(0.0, 1.0, line - 0.2)) * seen);
    over(glass, vec3(0.02), 0.92 * (1.0 - smoothstep(-fine, fine, line)) * seen);
  }

  over(glass, uColor, 0.1 * exp(-max(shape, 0.0) / 3.0) * seen);
  over(glass, vec3(0.01, 0.02, 0.01), 0.85 * (1.0 - smoothstep(0.0, 0.8 + soft, shape - 0.4)) * seen);
  over(glass, uColor, (1.0 - smoothstep(-soft, soft, shape)) * seen);

  if (uScope > 0.5) {
    float pixel = 1.0 / uGlassPixels;
    if (uLights > 0.5) {
      // One light for the near step, two for the far one.
      float at = uLights > 1.5 ? abs(vOnGlass.x) - 0.03 : vOnGlass.x;
      float light = length(vec2(at, vOnGlass.y + 0.86)) - 0.0125;
      over(glass, uColor, (1.0 - smoothstep(-pixel, pixel, light)) * seen);
    }
    if (uBolt >= 0.0) {
      vec2 foot = alongFoot(vOnGlass);
      float inside = step(0.0, foot.x) * step(foot.x, 1.0);
      float band = abs(foot.y);
      over(glass, vec3(0.012), 0.8 * inside * (1.0 - smoothstep(0.014 - pixel, 0.014 + pixel, band)) * seen);
      float filled = inside * step(foot.x, uBolt);
      over(glass, vec3(1.0, 0.41, 0.055), filled * (1.0 - smoothstep(0.007 - pixel, 0.007 + pixel, band)) * seen);
    }
  }
  gl_FragColor = linearToOutputTexel(glass);
}`;

function windowMaterial(id: OpticId) {
  const { reticle, scope, lines } = OPTICS[id];
  return new THREE.ShaderMaterial({
    name: "sight-window",
    uniforms: {
      gtViewModelScale: viewModelScale,
      gtGunSide: gunSide,
      uPicture: picture,
      uColor: sightLook.color,
      uSize: scope ? sightLook.scopeSize : sightLook.dotSize,
      uLineSize: sightLook.dotSize,
      uBolt: boltCycle,
      uKind: { value: RETICLE_KIND[reticle] },
      uScope: { value: scope ? 1 : 0 },
      uLines: { value: lines },
      uLights: { value: 0 },
      uGlassPixels: { value: 400 },
      uCentre: { value: new THREE.Vector3() },
      uRadius: { value: 0.01 },
    },
    vertexShader: WINDOW_VERTEX,
    fragmentShader: WINDOW_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false,
  });
}

/** One triangle over the whole screen. */
const screenGeometry = new THREE.BufferGeometry();
screenGeometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));

function drawMesh(geometry: THREE.BufferGeometry, material: THREE.Material, order: number) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  return mesh;
}

/** The glass of one gun's optic. */
export type SightGlass = {
  weaponId: WeaponId;
  optic: OpticId;
  scope: boolean;
  /** The glass of the model, for the hip and for others to see. */
  plain: THREE.Mesh;
  window: THREE.Mesh<THREE.BufferGeometry, ReturnType<typeof windowMaterial>>;
  /** Everything that is only there while one looks through it. */
  open: THREE.Group;
  /** Its radius over its distance from the eye while aiming, and how far its foot is under the sight line. */
  tangent: number;
  foot: number;
  zoomLights: boolean;
  /** Turns with the zoom, if the model has one. */
  lever: THREE.Object3D | null;
};

/** `root` is the rig's, in its own frame, `optic` the one mounted on it; `eye` the point to aim from, in the rig's frame. */
export function addSightGlass(
  root: THREE.Object3D,
  optic: THREE.Object3D,
  eye: THREE.Vector3,
  weaponId: WeaponId,
  id: OpticId,
): SightGlass | null {
  const plain = optic.getObjectByName("sight_glass") as THREE.Mesh | undefined;
  if (!plain?.isMesh || !plain.parent) return null;
  const { scope, zoomLights } = OPTICS[id];
  plain.geometry.computeBoundingBox();
  const box = plain.geometry.boundingBox!;
  const radius = (box.max.y - box.min.y) / 2;
  const window = drawMesh(plain.geometry, windowMaterial(id), WINDOW_ORDER) as SightGlass["window"];
  box.getCenter(window.material.uniforms.uCentre.value);
  window.material.uniforms.uRadius.value = radius;
  window.onBeforeRender = (renderer) => {
    renderer.getDrawingBufferSize(picture.value);
  };
  const open = new THREE.Group();
  open.name = WINDOW_NAME;
  open.visible = false;
  open.position.copy(plain.position);
  open.quaternion.copy(plain.quaternion);
  open.scale.copy(plain.scale);
  open.add(drawMesh(plain.geometry, maskMaterial, MASK_ORDER), window);
  if (scope) open.add(drawMesh(screenGeometry, shadeMaterial, SHADE_ORDER));
  plain.parent.add(open);
  root.updateMatrixWorld(true);
  const middle = plain.localToWorld(box.getCenter(new THREE.Vector3()));
  root.worldToLocal(middle);
  const distance = Math.max(0.01, middle.z - eye.z);
  return {
    weaponId,
    optic: id,
    scope,
    plain,
    window,
    open,
    tangent: radius / distance,
    foot: (eye.y - (middle.y - radius)) / distance,
    zoomLights,
    lever: optic.getObjectByName("part_lever") ?? null,
  };
}

/** What `SightWindow` needs of a loaded gun. */
export type SightedGun = { hand: THREE.Object3D; back: THREE.Object3D; glass: SightGlass | null };

/** The lever is upright in the model: it leans left at the first step and right at the last. */
const LEVER_LEAN = THREE.MathUtils.degToRad(38);

function leaveOutGlass(material: THREE.Material, on: boolean) {
  material.stencilWrite = on;
  material.stencilRef = IN_THE_GLASS;
  material.stencilFunc = on ? THREE.NotEqualStencilFunc : THREE.AlwaysStencilFunc;
}

/** Opens and closes the glass of the gun in the hand, once per frame. */
export class SightWindow {
  /** What else hangs on his body and is not seen in the glass: the sheath of his knife. */
  worn: readonly THREE.Material[] | null = null;
  private glass: SightGlass | null = null;
  /** The guns that leave out the glass now. */
  private readonly cutGuns: [SightedGun | null, SightedGun | null] = [null, null];
  private readonly meshes = new WeakMap<object, THREE.Mesh[]>();

  /**
   * `gun` is the one in the hand, `raised` how far its sight is up, 0 in third
   * person. A finish or a suit may bring new materials at any time, so all of
   * them are gone through while the glass is open; nothing is created for it.
   */
  step(
    gun: SightedGun | null,
    carried: { slotA: SightedGun | null; slotB: SightedGun | null },
    body: FirstPersonBody | null,
    raised: number,
    sightZoom: number,
    bolt: number,
  ): void {
    const glass = raised > 0 ? gun?.glass ?? null : null;
    if (this.glass && this.glass !== glass) {
      this.glass.open.visible = false;
      this.glass.plain.visible = true;
    }
    if (glass || this.glass) {
      this.cutSlot(0, glass ? carried.slotA : null);
      this.cutSlot(1, glass ? carried.slotB : null);
      if (body) for (const material of body.materials) leaveOutGlass(material, glass !== null);
      if (this.worn) for (const material of this.worn) leaveOutGlass(material, glass !== null);
    }
    this.glass = glass;
    if (!glass) return;

    glass.open.visible = true;
    glass.plain.visible = false;
    shade.value = SHADE * THREE.MathUtils.smoothstep(raised, 0.5, 1);
    boltCycle.value = glass.scope ? bolt : -1;
    const { uniforms } = glass.window.material;
    uniforms.uGlassPixels.value = 0.5 * picture.value.y * this.onScreen(glass.tangent);
    if (!glass.zoomLights) return;
    const share = zoomStepShare(sightZoom, getSightView(getWeapon(glass.weaponId), glass.optic).adsZoom);
    uniforms.uLights.value = share > 0.5 ? 2 : 1;
    if (glass.lever) glass.lever.rotation.z = LEVER_LEAN * (2 * share - 1);
  }

  /** The radius of the scope's glass, 1 being half the height of the screen; 0 without a scope. */
  get scopeRadius(): number {
    return this.glass?.scope ? this.onScreen(this.glass.tangent) : 0;
  }

  /** How far the foot of a dot or ring sight's window is under the middle, in the same measure; 0 without one. */
  get windowFoot(): number {
    return this.glass && !this.glass.scope ? this.onScreen(this.glass.foot) : 0;
  }

  /** What an angle from the sight line measures on the screen with the sight all the way up. */
  private onScreen(tangent: number): number {
    if (!this.glass) return 0;
    const { adsGunFov } = getSightView(getWeapon(this.glass.weaponId), this.glass.optic);
    return tangent / Math.tan(THREE.MathUtils.degToRad(adsGunFov / 2));
  }

  /** Cuts `gun`, and makes the one before it whole again if that was another. */
  private cutSlot(slot: 0 | 1, gun: SightedGun | null) {
    const before = this.cutGuns[slot];
    if (before && before !== gun) this.cut(before, false);
    if (gun) this.cut(gun, true);
    this.cutGuns[slot] = gun;
  }

  /** Never the materials of a target: they would lose what is behind the glass. */
  private cut(gun: SightedGun, on: boolean) {
    for (const { material } of this.meshesOf(gun)) {
      if (!Array.isArray(material)) leaveOutGlass(material, on);
      else for (const one of material) leaveOutGlass(one, on);
    }
  }

  private meshesOf(gun: SightedGun): THREE.Mesh[] {
    let meshes = this.meshes.get(gun);
    if (!meshes) {
      const found: THREE.Mesh[] = [];
      for (const root of [gun.hand, gun.back]) {
        root.traverse((object) => {
          const mesh = object as THREE.Mesh;
          // Of no glass on it: the mask is one material for all optics.
          if (mesh.isMesh && mesh.parent?.name !== WINDOW_NAME) found.push(mesh);
        });
      }
      this.meshes.set(gun, found);
      meshes = found;
    }
    return meshes;
  }
}

const warmupGeometry = new THREE.PlaneGeometry(0.01, 0.01);

/** All that is drawn with a glass, once, so the first look through one builds nothing. */
export function createSightWarmup(): THREE.Object3D[] {
  shade.value = 0;
  return [
    drawMesh(warmupGeometry, maskMaterial, MASK_ORDER),
    drawMesh(warmupGeometry, windowMaterial("8x"), WINDOW_ORDER),
    drawMesh(screenGeometry, shadeMaterial, SHADE_ORDER),
  ];
}
