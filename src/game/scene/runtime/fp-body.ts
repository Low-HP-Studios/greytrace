import * as THREE from "three";
import { HairMesh } from "../../suits/hair-mesh";
import { HAIR_MATERIAL, paintHair, paintScalp } from "../../suits/hair-shader";
import { OutfitMeshes } from "../../suits/outfit-meshes";
import { PlayerSuit } from "../../suits/player-suit";
import { clothProgramKey, paintCloth } from "./cloth-paint";
import { createGloveUniforms, type GloveUniforms } from "./gloves";
import { bodyViewModelVertex, viewModelArms, viewModelDepth, viewModelScale } from "./view-model";

/**
 * True first-person body: in first person the player's own character stays
 * solid and visible (torso, legs, feet, arms on the gun) and only the head is
 * taken away.
 *
 * - The head is collapsed onto the head joint in the colour pass only, by a
 *   small vertex-shader patch on the body materials (like scaling the head
 *   bone to zero, but the shadow pass draws the normal depth material, so the
 *   shadow keeps its head).
 * - The body is placed so its head joint sits just behind and above the
 *   camera: sideways by rolling the whole body about its feet (peeks), forward
 *   and back by sliding it, a little further back as the view pitches down
 *   and as far as needed to keep the chest and collar clear of the camera.
 *   Vertical follow is limited, so the feet stay on the player's ground.
 *
 * Everything works per frame from the camera and bones, not from clip names.
 */

// Head joint relative to the camera, in the character's own frame (+Z
// forward): a little above and behind the eye.
const HEAD_FROM_CAMERA = new THREE.Vector3(0, 0.085, -0.07);
// Extra distance the body slides back as the view pitches down (metres at
// full look-down), so looking straight down shows chest, legs and feet
// rather than only the top of the chest.
const LOOK_DOWN_BACK = 0.04;
const LOOK_DOWN_START = 0.25; // rad below the horizon
const LOOK_DOWN_FULL = 1.35;
// The clips stand upright where our own motion bends forward: as much further
// back again, from steeper down on, or the chest covers a pistol and the hands.
const UPRIGHT_BACK = 0.14;
const UPRIGHT_START = 0.7;
// Vertical follow is limited so the feet stay on (or within a few
// centimetres of) the ground the player stands on.
export const MAX_SINK = 0.04;
const MAX_LIFT = 0.02;
// Largest sideways body roll (sine): about 24 degrees.
const MAX_ROLL_SIN = 0.4;
// Smallest distance from the camera to the front of the chest. Poses that
// bring the chest up under the eye (a slide leaning back, a hunched clip) push
// the body back until the camera is this far from it. The chest front is
// estimated from the bones: the chest joint plus CHEST_DEPTH along the body's
// forward, square to the spine.
const CHEST_CLEARANCE = 0.17;
const CHEST_DEPTH = 0.11;
// The same for the collar (the neck joint plus NECK_DEPTH forward), which only
// comes into view when looking down: scaled by the look-down amount.
const NECK_CLEARANCE = 0.1;
const NECK_DEPTH = 0.06;

// Aiming down sights puts the camera on the sights, right over the shoulders.
// In the colour pass, upper arm and shoulder skin closer than ARM_FADE_FAR is
// pushed sideways out of the view (fully by ARM_FADE_NEAR), away from the
// view centre. The mesh stays whole, so there is no cut edge: the arm just
// leaves the frame at the screen edge, and gun, hands and forearms stay.
const ARM_FADE_NEAR = 0.25;
const ARM_FADE_FAR = 0.5;
// Push at full strength, in view widths (x tan of the depth): well past the
// widest view edge.
const ARM_PUSH = 2.5;

// After V the camera comes into the head from behind, through the neck. What it has not passed
// yet (nearer than the eye, over ARRIVE_SOFT metres) sinks out of the picture the same way:
// whole, in the colour pass only. Hands and gun are ahead of the eye and stay.
const ARRIVE_SOFT = 0.12;
/** Over the last of its way (metres) arms that were left out of the picture come back. */
const ARRIVE_LAST = 0.02;
const UPPER_ARM_BONES = ["leftshoulder", "leftarm", "rightshoulder", "rightarm"];

const HEAD_HIDE_ATTRIBUTE = "gtHeadHide";
const UPPER_ARM_ATTRIBUTE = "gtUpperArm";
/** 1 on the left arm, -1 on the right one, from the collarbone to the fingers. */
const ARM_SIDE_ATTRIBUTE = "gtArmSide";
const BODY_PROGRAM_KEY = "gt-fp-body";

export type FirstPersonBody = {
  meshes: THREE.SkinnedMesh[];
  materials: THREE.Material[];
  /** skin_arms / skin_hands: hidden while a sniper scope covers the view. */
  armMaterials: THREE.Material[];
  head: THREE.Bone | null;
  /** Upper chest (Spine2, else Spine1/Spine): kept clear of the camera. */
  chest: THREE.Bone | null;
  /** Spine base and neck: the torso's up axis for the chest-front estimate. */
  spineBase: THREE.Bone | null;
  neck: THREE.Bone | null;
  /** 0 = head drawn, 1 = head collapsed onto the head joint (colour pass only). */
  headHide: { value: number };
  /** Head joint in the body meshes' local space, refreshed every frame. */
  headPivot: { value: THREE.Vector3 };
  /**
   * 0..1: pushes upper arm and shoulder skin that comes within ARM_FADE_FAR
   * of the camera out of the view (colour pass only). Used while aiming.
   */
  armFade: { value: number };
  /** After V into first person: x how far this goes (0-1), y how far the eye is ahead of the camera, z how far both arms go along whole, however far ahead they are (0-1). */
  arrive: { value: THREE.Vector3 };
  /** The range suit and the colours of the gloves (suits/). */
  suit: PlayerSuit;
  /** Material state before the patch, restored by disposeFirstPersonBody. */
  restore: Array<{
    material: THREE.Material;
    onBeforeCompile: THREE.Material["onBeforeCompile"];
    customProgramCacheKey: THREE.Material["customProgramCacheKey"];
    visible: boolean;
  }>;
};

function findBone(root: THREE.Object3D, name: string): THREE.Bone | null {
  let found: THREE.Bone | null = null;
  root.traverse((child) => {
    if (found || !(child as THREE.Bone).isBone) return;
    const normalized = child.name.replace(/^mixamorig[:_]?/i, "").toLowerCase();
    if (normalized === name) found = child as THREE.Bone;
  });
  return found;
}

/** Per-vertex share of the skin weights that belongs to `bones`. */
function ensureWeightAttribute(
  geometry: THREE.BufferGeometry,
  skeleton: THREE.Skeleton,
  attribute: string,
  bones: THREE.Bone[],
  /** Their share counts as less than nothing. */
  against: THREE.Bone[] = [],
): void {
  if (geometry.getAttribute(attribute)) return;
  const skinIndex = geometry.getAttribute("skinIndex");
  const skinWeight = geometry.getAttribute("skinWeight");
  const wanted = skeleton.bones.map((bone) => (bones.includes(bone) ? 1 : against.includes(bone) ? -1 : 0));
  const values = new Float32Array(geometry.getAttribute("position").count);
  if (skinIndex && skinWeight && wanted.some(Boolean)) {
    for (let i = 0; i < skinIndex.count; i++) {
      let share = 0;
      let total = 0;
      for (let j = 0; j < 4; j++) {
        const weight = skinWeight.getComponent(i, j);
        total += weight;
        share += weight * wanted[skinIndex.getComponent(i, j)];
      }
      values[i] = total > 0 ? share / total : 0;
    }
  }
  geometry.setAttribute(attribute, new THREE.BufferAttribute(values, 1));
}

function patchMaterial(material: THREE.Material, body: FirstPersonBody, gloves: GloveUniforms | null): void {
  const suit = body.suit.uniformsFor(material);
  const hair = body.suit.hair?.uniforms;
  const paint = !hair ? "" : material.name === HAIR_MATERIAL ? "hair" : material.name === "skin_head" ? "scalp" : "";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.gtHeadHideAmount = body.headHide;
    shader.uniforms.gtHeadPivot = body.headPivot;
    shader.uniforms.gtArmFade = body.armFade;
    shader.uniforms.gtArrive = body.arrive;
    shader.uniforms.gtViewModelScale = viewModelScale;
    shader.uniforms.gtViewModelArms = viewModelArms;
    shader.uniforms.gtViewModelDepth = viewModelDepth;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute float ${HEAD_HIDE_ATTRIBUTE};
attribute float ${UPPER_ARM_ATTRIBUTE};
attribute float ${ARM_SIDE_ATTRIBUTE};
uniform float gtHeadHideAmount;
uniform vec3 gtHeadPivot;
uniform float gtArmFade;
uniform vec3 gtArrive;
uniform float gtViewModelScale;
uniform vec2 gtViewModelArms;
uniform float gtViewModelDepth;`,
      )
      .replace(
        "#include <skinning_vertex>",
        `#include <skinning_vertex>\ntransformed = mix(transformed, gtHeadPivot, ${HEAD_HIDE_ATTRIBUTE} * gtHeadHideAmount);`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
if (gtArmFade > 0.0) {
  float gtPush = gtArmFade * smoothstep(0.2, 0.7, ${UPPER_ARM_ATTRIBUTE}) *
    (1.0 - smoothstep(${ARM_FADE_NEAR.toFixed(3)}, ${ARM_FADE_FAR.toFixed(3)}, length(mvPosition.xyz)));
  if (gtPush > 0.0) {
    vec2 gtDir = length(mvPosition.xy) > 1e-4 ? normalize(mvPosition.xy) : vec2(-0.7071, -0.7071);
    mvPosition.xy += gtDir * gtPush * ${ARM_PUSH.toFixed(2)} * max(-mvPosition.z, 0.05);
    gl_Position = projectionMatrix * mvPosition;
  }
}
if (gtArrive.x > 0.0) {
  float gtDepth = max(-mvPosition.z, 0.05);
  float gtSink = 1.0 - smoothstep(gtArrive.y, gtArrive.y + ${ARRIVE_SOFT.toFixed(3)}, gtDepth);
  // One amount for a whole arm: it moves down in the picture as it is, and no finger is drawn out.
  gtSink = max(gtSink, gtArrive.z * abs(${ARM_SIDE_ATTRIBUTE}));
  mvPosition.y -= gtArrive.x * gtSink * ${ARM_PUSH.toFixed(2)} * gtDepth;
  gl_Position = projectionMatrix * mvPosition;
}
${bodyViewModelVertex(gloves !== null, ARM_SIDE_ATTRIBUTE)}`,
      );
    if (hair && paint === "hair") paintHair(shader, hair);
    else paintCloth(shader, suit, gloves);
    if (hair && paint === "scalp") paintScalp(shader, hair);
  };
  material.customProgramCacheKey = () =>
    `${BODY_PROGRAM_KEY}-${paint === "hair" ? paint : `${clothProgramKey(suit, gloves)}${paint && `-${paint}`}`}`;
  material.needsUpdate = true;
}

export function createFirstPersonBody(model: THREE.Object3D): FirstPersonBody | null {
  const head = findBone(model, "head");
  const upperArmBones: THREE.Bone[] = [];
  for (const name of UPPER_ARM_BONES) {
    const bone = findBone(model, name);
    if (bone) upperArmBones.push(bone);
  }
  const armOf = (side: string): THREE.Bone[] => {
    const bones: THREE.Bone[] = [];
    findBone(model, `${side}shoulder`)?.traverse((child) => {
      if ((child as THREE.Bone).isBone) bones.push(child as THREE.Bone);
    });
    return bones;
  };
  const leftArm = armOf("left");
  const rightArm = armOf("right");
  // A hood or a neck cloth reaches down to the shoulders and is taken away whole, or it would hang before the eye.
  const addMasks = (geometry: THREE.BufferGeometry, skeleton: THREE.Skeleton, onHead = false) => {
    ensureWeightAttribute(geometry, skeleton, HEAD_HIDE_ATTRIBUTE, onHead ? skeleton.bones : head ? [head] : []);
    ensureWeightAttribute(geometry, skeleton, UPPER_ARM_ATTRIBUTE, upperArmBones);
    ensureWeightAttribute(geometry, skeleton, ARM_SIDE_ATTRIBUTE, leftArm, rightArm);
  };
  const outfits = OutfitMeshes.addTo(model, addMasks);
  if (!outfits) return null;
  const hair = HairMesh.addTo(model, addMasks);
  const meshes: THREE.SkinnedMesh[] = [];
  model.traverse((child) => {
    if ((child as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(child as THREE.SkinnedMesh);
  });

  const gloves = createGloveUniforms(meshes[0].skeleton);
  const body: FirstPersonBody = {
    meshes,
    materials: [],
    armMaterials: [],
    head,
    chest: findBone(model, "spine2") ?? findBone(model, "spine1") ?? findBone(model, "spine"),
    spineBase: findBone(model, "spine"),
    neck: findBone(model, "neck"),
    headHide: { value: 0 },
    headPivot: { value: new THREE.Vector3() },
    armFade: { value: 0 },
    arrive: { value: new THREE.Vector3() },
    suit: new PlayerSuit(meshes, gloves, outfits, hair),
    restore: [],
  };
  const seen = new Set<THREE.Material>();
  for (const mesh of meshes) {
    addMasks(mesh.geometry, mesh.skeleton);
    const materials = ([] as THREE.Material[]).concat(mesh.material);
    for (const material of materials) {
      if (!material || seen.has(material)) continue;
      seen.add(material);
      body.materials.push(material);
      body.restore.push({
        material,
        onBeforeCompile: material.onBeforeCompile,
        customProgramCacheKey: material.customProgramCacheKey,
        visible: material.visible,
      });
      const name = (material.name ?? "").toLowerCase();
      if (name.includes("skin_arm") || name.includes("skin_hand") || name.includes("glove")) {
        body.armMaterials.push(material);
      }
      patchMaterial(material, body, body.armMaterials.includes(material) ? gloves : null);
    }
  }
  return body;
}

export function disposeFirstPersonBody(body: FirstPersonBody): void {
  body.suit.dispose();
  for (const entry of body.restore) {
    entry.material.onBeforeCompile = entry.onBeforeCompile;
    entry.material.customProgramCacheKey = entry.customProgramCacheKey;
    entry.material.visible = entry.visible;
    entry.material.needsUpdate = true;
  }
  body.headHide.value = 0;
}

/** Behind the head by this much the camera sees all of it: the two ends of a fade (metres). */
const HEAD_CLEAR = [0.35, 0.5] as const;

/**
 * How much of the head is hidden while V moves the camera. On the way in it goes early, or the
 * camera would pass through the face. On the way out it is there as soon as the camera is behind it.
 */
export class HeadHide {
  private last = 0;
  private leaves = false;

  /** `view`: 0 behind the shoulder to 1 in the eye; `ownEyes`: the picture is still the one for them; `eyeAhead`: the eye is this far ahead of the camera (metres). */
  step(view: number, ownEyes: boolean, eyeAhead: number): number {
    if (view !== this.last) this.leaves = view < this.last;
    this.last = view;
    const hidden = THREE.MathUtils.smoothstep(view, 0.2, 0.5);
    return this.leaves && !ownEyes ? hidden * (1 - THREE.MathUtils.smoothstep(eyeAhead, HEAD_CLEAR[0], HEAD_CLEAR[1])) : hidden;
  }
}

/**
 * Per-frame material state. `headHide` 0..1 collapses the head (colour pass
 * only); `armsVisible` false hides the arms (sniper scope overlay); `armFade`
 * 0..1 hides upper arm and shoulder skin near the camera (aiming); `arriving` 0..1
 * sinks what is between the camera and the eye, `eyeAhead` metres before it.
 */
export function updateFirstPersonBodyMaterials(
  body: FirstPersonBody,
  headHide: number,
  armsVisible: boolean,
  armFade = 0,
  arriving = 0,
  eyeAhead = 0,
): void {
  body.headHide.value = THREE.MathUtils.clamp(headHide, 0, 1);
  body.armFade.value = THREE.MathUtils.clamp(armFade, 0, 1);
  body.arrive.value.x = eyeAhead > 0 ? arriving : 0;
  body.arrive.value.y = eyeAhead;
  for (let i = 0; i < body.armMaterials.length; i++) {
    body.armMaterials[i].visible = armsVisible;
  }
}

/**
 * While the camera comes into the eye both arms sink out of the picture too, by this share (0-1). After
 * the hands are placed: the frame in which they let go of the gun counts already.
 */
export function leaveArmsOut(body: FirstPersonBody, share: number): void {
  body.arrive.value.z = share * Math.min(1, body.arrive.value.y / ARRIVE_LAST);
}

const _head = new THREE.Vector3();
const _target = new THREE.Vector3();
const _shift = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _up = new THREE.Vector3();
let _lastClearanceDist = 0;
const _front = new THREE.Vector3();

export type FirstPersonBodyDebug = {
  pitch: number;
  back: number;
  roll: number;
  push: number;
  chestDist: number;
  neckDist: number;
  shiftX: number;
  shiftY: number;
  shiftZ: number;
  wantedY: number;
  groundY: number;
  body: FirstPersonBody | null;
  camera: THREE.Camera | null;
  playerChar: THREE.Object3D | null;
  /** Dev check: how the visible body meets the camera's near plane. */
  probe: () => unknown;
};

const debugEnabled = typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("fpdebug");
const debugState: FirstPersonBodyDebug | null = debugEnabled
  ? {
    pitch: 0,
    back: 0,
    roll: 0,
    push: 0,
    chestDist: 0,
    neckDist: 0,
    shiftX: 0,
    shiftY: 0,
    shiftZ: 0,
    wantedY: 0,
    groundY: 0,
    body: null,
    camera: null,
    playerChar: null,
    probe: () => (debugState ? probeNearPlane(debugState) : null),
  }
  : null;
if (debugState) {
  (window as unknown as { __fpBody: unknown }).__fpBody = debugState;
}

/**
 * Debug only (allocates): counts body triangles that cross the near plane
 * inside the view (the camera would see into the mesh there), the nearest
 * visible vertex depth, and the feet height against the player's ground.
 */
function probeNearPlane(state: FirstPersonBodyDebug) {
  const { body, camera, playerChar } = state;
  if (!body || !camera || !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
    return null;
  }
  const cam = camera as THREE.PerspectiveCamera;
  cam.updateMatrixWorld();
  const near = cam.near;
  const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  const tanH = tanV * cam.aspect;
  const hide = body.headHide.value;
  const view = cam.matrixWorldInverse;
  const v = new THREE.Vector3();
  let cut = 0;
  let cutByMaterial: Record<string, number> = {};
  let minDepth = Infinity;
  let minDepthMaterial = "";
  let lowestFoot = Infinity;
  for (const mesh of body.meshes) {
    const material = mesh.material as THREE.Material;
    if (!material.visible) continue;
    const geometry = mesh.geometry;
    const count = geometry.getAttribute("position").count;
    const hideAttr = geometry.getAttribute(HEAD_HIDE_ATTRIBUTE);
    const pts = new Float32Array(count * 3);
    const armAttr = geometry.getAttribute(UPPER_ARM_ATTRIBUTE);
    for (let i = 0; i < count; i++) {
      mesh.getVertexPosition(i, v);
      if (hideAttr && hide > 0) v.lerp(body.headPivot.value, hideAttr.getX(i) * hide);
      v.applyMatrix4(mesh.matrixWorld);
      if (v.y < lowestFoot) lowestFoot = v.y;
      v.applyMatrix4(view);
      pts[i * 3] = v.x;
      pts[i * 3 + 1] = v.y;
      pts[i * 3 + 2] = v.z;
      if (armAttr && body.armFade.value > 0) {
        // Same push as the shader.
        const push = body.armFade.value *
          THREE.MathUtils.smoothstep(armAttr.getX(i), 0.2, 0.7) *
          (1 - THREE.MathUtils.smoothstep(v.length(), ARM_FADE_NEAR, ARM_FADE_FAR));
        if (push > 0) {
          const len = Math.hypot(v.x, v.y);
          const dx = len > 1e-4 ? v.x / len : -0.7071;
          const dy = len > 1e-4 ? v.y / len : -0.7071;
          const k = push * ARM_PUSH * Math.max(-v.z, 0.05);
          v.x += dx * k;
          v.y += dy * k;
          pts[i * 3] = v.x;
          pts[i * 3 + 1] = v.y;
        }
      }
      const depth = -v.z;
      if (depth > near && Math.abs(v.x) < depth * tanH && Math.abs(v.y) < depth * tanV) {
        if (depth < minDepth) {
          minDepth = depth;
          const si = geometry.getAttribute("skinIndex");
          const sw = geometry.getAttribute("skinWeight");
          let best = 0;
          for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, best)) best = j;
          minDepthMaterial = `${material.name}/${mesh.skeleton.bones[si.getComponent(i, best)].name}`;
        }
      }
    }
    const index = geometry.getIndex();
    const triCount = index ? index.count / 3 : count / 3;
    const w = near * tanH;
    const h = near * tanV;
    for (let t = 0; t < triCount; t++) {
      const ids = [0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k));
      const zs = ids.map((id) => -pts[id * 3 + 2] - near);
      if ((zs[0] > 0 && zs[1] > 0 && zs[2] > 0) || (zs[0] < 0 && zs[1] < 0 && zs[2] < 0)) continue;
      // Intersection points of the triangle edges with the near plane.
      const hits: Array<[number, number]> = [];
      for (let e = 0; e < 3; e++) {
        const a = ids[e];
        const b = ids[(e + 1) % 3];
        const za = zs[e];
        const zb = zs[(e + 1) % 3];
        if ((za > 0) === (zb > 0)) continue;
        const s = za / (za - zb);
        hits.push([
          pts[a * 3] + (pts[b * 3] - pts[a * 3]) * s,
          pts[a * 3 + 1] + (pts[b * 3 + 1] - pts[a * 3 + 1]) * s,
        ]);
      }
      if (hits.length < 2) continue;
      // Segment vs the near-plane rectangle (sampled).
      let inside = false;
      for (let k = 0; k <= 8 && !inside; k++) {
        const x = hits[0][0] + (hits[1][0] - hits[0][0]) * (k / 8);
        const y = hits[0][1] + (hits[1][1] - hits[0][1]) * (k / 8);
        if (Math.abs(x) < w && Math.abs(y) < h) inside = true;
      }
      if (inside) {
        cut++;
        cutByMaterial = { ...cutByMaterial, [material.name]: (cutByMaterial[material.name] ?? 0) + 1 };
      }
    }
  }
  return {
    near,
    cut,
    cutByMaterial,
    minDepth: Number(minDepth.toFixed(3)),
    minDepthMaterial,
    lowestVertexY: Number(lowestFoot.toFixed(3)),
    groundY: Number(state.groundY.toFixed(3)),
    rootY: playerChar ? Number(playerChar.position.y.toFixed(3)) : null,
    pitchDeg: Number(THREE.MathUtils.radToDeg(state.pitch).toFixed(1)),
    shift: [state.shiftX, state.shiftY, state.shiftZ].map((n) => Number(n.toFixed(3))),
    wantedY: Number(state.wantedY.toFixed(3)),
    push: Number(state.push.toFixed(3)),
    chestDist: Number(state.chestDist.toFixed(3)),
    neckDist: Number(state.neckDist.toFixed(3)),
    rollDeg: Number(THREE.MathUtils.radToDeg(state.roll).toFixed(1)),
  };
}

/**
 * Slides the (already animated) body so its head joint sits just behind the
 * camera. Horizontal follow is full (a peek moves the camera and the
 * camera-held gun half a metre out; the shoulders must come along); vertical
 * follow is limited so the feet stay on the ground. Call after the mixer and
 * the torso adjustments, before the arms are solved onto the gun.
 * `eyeSoft`: how far the body goes with the eye over stairs, where the eye has a
 * ramp (`Footing.eye`): all of it, or the arms could not reach the gun.
 * `upright`: the clips pose the body, not our own motion.
 */
export function placeFirstPersonBody(
  body: FirstPersonBody,
  playerChar: THREE.Object3D,
  camera: THREE.Camera,
  pitch: number,
  blend: number,
  eyeSoft = 0,
  upright = false,
): void {
  if (debugState) debugState.pitch = pitch;
  // The roll is set here every frame; the caller only sets the yaw.
  if (playerChar.rotation.z !== 0) {
    playerChar.rotation.z = 0;
    playerChar.updateMatrixWorld(true);
  }
  const head = body.head;
  if (!head || blend <= 0.001) return;
  const lookDown = THREE.MathUtils.smoothstep(-pitch, LOOK_DOWN_START, LOOK_DOWN_FULL);
  const back = LOOK_DOWN_BACK * lookDown +
    (upright ? UPRIGHT_BACK * THREE.MathUtils.smoothstep(-pitch, UPRIGHT_START, LOOK_DOWN_FULL) : 0);
  measureHeadShift(head, playerChar, camera, back);
  // Sideways (a peek moves the camera half a metre out, the strafe clips sway
  // the torso): roll the whole body about the ground point between the feet,
  // so the shoulders come along and the feet stay where the player stands.
  const headHeight = Math.max(_head.y, 0.5);
  const roll = -Math.asin(THREE.MathUtils.clamp(_shift.x / headHeight, -MAX_ROLL_SIN, MAX_ROLL_SIN)) *
    blend;
  if (Math.abs(roll) > 1e-4) {
    playerChar.rotation.z = roll;
    playerChar.updateMatrixWorld(true);
    measureHeadShift(head, playerChar, camera, back);
  }
  const wantedY = _shift.y;
  _shift.y = THREE.MathUtils.clamp(_shift.y, eyeSoft - MAX_SINK, eyeSoft + MAX_LIFT);
  // Torso clearance, measured as if the shift were already applied.
  let push = 0;
  if (body.chest && body.spineBase && body.neck) {
    // Torso up axis and the forward square to it (body frame).
    body.neck.getWorldPosition(_up);
    body.spineBase.getWorldPosition(_chest);
    playerChar.worldToLocal(_up);
    playerChar.worldToLocal(_chest);
    _up.sub(_chest).normalize();
    _front.set(0, 0, 1).addScaledVector(_up, -_up.z);
    if (_front.lengthSq() > 1e-6) _front.normalize();
    const chestPush = clearancePush(body.chest, CHEST_DEPTH, CHEST_CLEARANCE, playerChar, back);
    if (debugState) debugState.chestDist = _lastClearanceDist;
    const neckPush = clearancePush(
      body.neck,
      NECK_DEPTH,
      NECK_CLEARANCE * lookDown,
      playerChar,
      back,
    );
    if (debugState) debugState.neckDist = _lastClearanceDist;
    push = Math.max(chestPush, neckPush);
    _shift.z -= push;
  }
  if (debugState) {
    debugState.push = push;
    debugState.back = back;
    debugState.roll = roll;
    debugState.shiftX = _shift.x;
    debugState.shiftY = _shift.y;
    debugState.shiftZ = _shift.z;
    debugState.wantedY = wantedY;
    debugState.groundY = playerChar.position.y;
    debugState.body = body;
    debugState.camera = camera;
    debugState.playerChar = playerChar;
  }
  _shift.multiplyScalar(blend).applyQuaternion(playerChar.quaternion);
  playerChar.position.add(_shift);
  playerChar.updateMatrixWorld(true);
}

/**
 * How far back the body must go so the point `depth` ahead of `bone` (square
 * to the spine, _front) is at least `radius` from the camera. Uses _shift,
 * _target and _front from placeFirstPersonBody.
 */
function clearancePush(
  bone: THREE.Bone,
  depth: number,
  radius: number,
  playerChar: THREE.Object3D,
  back: number,
): number {
  bone.getWorldPosition(_chest);
  playerChar.worldToLocal(_chest).addScaledVector(_front, depth);
  // Minus the camera (= _target - HEAD_FROM_CAMERA + back along +Z), with the
  // shift applied: the point relative to the camera, body frame.
  _chest.add(_shift).sub(_target).add(HEAD_FROM_CAMERA);
  _chest.z -= back;
  const lateral = _chest.x * _chest.x + _chest.y * _chest.y;
  const distSq = lateral + _chest.z * _chest.z;
  _lastClearanceDist = Math.sqrt(distSq);
  if (distSq >= radius * radius) return 0;
  return Math.max(0, _chest.z + Math.sqrt(radius * radius - lateral));
}

/** _shift = where the head joint should be minus where it is (body frame). */
function measureHeadShift(
  head: THREE.Bone,
  playerChar: THREE.Object3D,
  camera: THREE.Camera,
  back: number,
): void {
  head.getWorldPosition(_head);
  playerChar.worldToLocal(_head);
  _target.copy(camera.position);
  playerChar.worldToLocal(_target);
  _target.add(HEAD_FROM_CAMERA);
  _target.z -= back;
  _shift.subVectors(_target, _head);
}

/** Head joint into the body meshes' local space (the shader's collapse point). */
export function updateFirstPersonHeadPivot(body: FirstPersonBody): void {
  const head = body.head;
  const mesh = body.meshes[0];
  if (!head || !mesh || body.headHide.value <= 0) return;
  head.getWorldPosition(body.headPivot.value);
  mesh.worldToLocal(body.headPivot.value);
}
