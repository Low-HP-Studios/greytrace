import * as THREE from "three";
import { gunScale } from "../../weapons/ads";

/**
 * The view model's own field of view while aiming.
 *
 * Gun, arms and world share one camera, so zooming the world in would blow
 * the held gun up as well. The gun and the arms are instead scaled about the
 * centre of the screen as the last step of the vertex shader, which draws
 * them exactly as a camera with their own field of view would. The sight line
 * runs through the centre, so the sights stay on the point of aim. Only the
 * picture changes: positions, hands, shadows and hits do not.
 */
export const viewModelScale = { value: 1 };

/**
 * The same for each arm of his body: x the left one, y the right one. A hand on the edge of a real
 * block is drawn where the camera sees that edge, so with a chosen field of view it leaves the gun's size.
 */
export const viewModelArms = { value: new THREE.Vector2(1, 1) };
let atEdge = 1;

/** What the right hand holds and may strike with goes with that arm: a knife. */
export const viewModelKnife = { value: 1 };

/** For the materials `makeViewModel` has made: a knife's, which leaves the gun's size with the arm. */
export function followRightArm(root: THREE.Object3D) {
  const done = new Set<THREE.Material>();
  root.traverse((object) => {
    for (const material of [(object as THREE.Mesh).material ?? []].flat()) {
      if (done.has(material)) continue;
      done.add(material);
      const { onBeforeCompile } = material;
      // The shader is that of the guns; only the number it reads is another one.
      material.onBeforeCompile = (shader, renderer) => {
        onBeforeCompile.call(material, shader, renderer);
        shader.uniforms.gtViewModelScale = viewModelKnife;
      };
    }
  });
}

/**
 * Close to a wall the held gun reaches into it: a pistol held out goes in whole. In first person gun
 * and arms are therefore drawn in the front part of the depth range (this share of it), so that no
 * wall cuts them and they still cover each other as they did. With the camera's near plane at 5 cm,
 * all that is up to 1 m away then lies before a wall 13 cm from the eye. 1: as it is.
 */
export const viewModelDepth = { value: 1 };
const IN_FRONT = 0.6;

/** `share` 0-1: how much of it. Needs `gtViewModelDepth`. */
const depthVertex = (share: string) => `gl_Position.z = mix(gl_Position.z, mix(-gl_Position.w, gl_Position.z, gtViewModelDepth), ${share});`;
export const VIEW_MODEL_DEPTH_VERTEX = depthVertex("1.0");

/** The body's arms scale fully up to here (metres from the eye) ... */
const BODY_NEAR = 0.8;
/** ... and the body not at all from here: the legs stay on the ground. */
const BODY_FAR = 1.3;

/**
 * Forearms and hands are drawn in front with the gun; of the rest only the sleeves this near
 * (metres), or a foot that sinks into the sand a little would show through it.
 */
const SLEEVE_NEAR = 0.6;
const SLEEVE_FAR = 0.8;

/**
 * For a body material: scales what is within arm's reach. `side`: how much of a point follows an arm,
 * the left one to 1, the right one to -1. Needs `gtViewModelScale`, `gtViewModelArms` and `gtViewModelDepth`.
 */
export const bodyViewModelVertex = (arms: boolean, side: string) => `
float gtNearScale = gtViewModelScale + ((${side} > 0.0 ? gtViewModelArms.x : gtViewModelArms.y) - gtViewModelScale) * abs(${side});
gl_Position.xy *= mix(gtNearScale, 1.0, smoothstep(${BODY_NEAR.toFixed(2)}, ${BODY_FAR.toFixed(2)}, length(mvPosition.xyz)));
${depthVertex(arms ? "1.0" : `1.0 - smoothstep(${SLEEVE_NEAR.toFixed(2)}, ${SLEEVE_FAR.toFixed(2)}, length(mvPosition.xyz))`)}`;

export function viewModelOnBeforeCompile(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.gtViewModelScale = viewModelScale;
  shader.uniforms.gtViewModelDepth = viewModelDepth;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nuniform float gtViewModelScale;\nuniform float gtViewModelDepth;")
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>\ngl_Position.xy *= gtViewModelScale;\n${VIEW_MODEL_DEPTH_VERTEX}`,
    );
}

export const viewModelProgramKey = () => "gt-view-model";

/**
 * Gives the meshes under `root` copies of their materials, which nothing else
 * draws with. `change` is called once for each copy.
 */
export function ownMaterials(root: THREE.Object3D, change?: (own: THREE.Material) => void) {
  const copies = new Map<THREE.Material, THREE.Material>();
  const copy = (material: THREE.Material) => {
    let own = copies.get(material);
    if (!own) {
      own = material.clone();
      change?.(own);
      copies.set(material, own);
    }
    return own;
  };
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(copy)
      : copy(mesh.material);
  });
}

/** Gives every mesh under `root` its own view-model copy of its materials. */
export function makeViewModel(root: THREE.Object3D) {
  ownMaterials(root, (own) => {
    own.onBeforeCompile = viewModelOnBeforeCompile;
    own.customProgramCacheKey = viewModelProgramKey;
  });
}

/** `held`: a gun or arms before his own eyes, with nothing of them on a real edge and no body between. */
export function updateViewModelDepth(held: boolean) {
  viewModelDepth.value = held ? IN_FRONT : 1;
}

/**
 * Sets the scale for this frame: `fromHip` with the sight down (1 in third
 * person and with the default field of view), the gun's own aimed field of view
 * once `raised` reaches 1.
 */
export function updateViewModelScale(
  cameraFov: number,
  liveZoom: number,
  gunFov: number,
  raised: number,
  fromHip = 1,
) {
  viewModelScale.value = gunScale(cameraFov, liveZoom, gunFov, raised, fromHip);
  atEdge = fromHip === 1 ? viewModelScale.value : gunScale(cameraFov, liveZoom, gunFov, raised);
  updateViewModelArms(0, 0);
}

/** After the scale and the arms: how far each hand is off the gun and on a real edge (0-1). */
export function updateViewModelArms(left: number, right: number) {
  const scale = viewModelScale.value;
  viewModelArms.value.set(scale + (atEdge - scale) * left, scale + (atEdge - scale) * right);
  viewModelKnife.value = viewModelArms.value.y;
}

const _inverse = new THREE.Quaternion();

/** Moves a world point on the held gun to where the view model draws it. */
export function toViewModelPoint(point: THREE.Vector3, camera: THREE.Camera) {
  if (viewModelScale.value === 1) return;
  point.sub(camera.position).applyQuaternion(_inverse.copy(camera.quaternion).invert());
  point.x *= viewModelScale.value;
  point.y *= viewModelScale.value;
  point.applyQuaternion(camera.quaternion).add(camera.position);
}
