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

/** The body's arms scale fully up to here (metres from the eye) ... */
const BODY_NEAR = 0.8;
/** ... and the body not at all from here: the legs stay on the ground. */
const BODY_FAR = 1.3;

/** For a body material: scales what is within arm's reach. Needs `gtViewModelScale`. */
export const BODY_VIEW_MODEL_VERTEX =
  `gl_Position.xy *= mix(gtViewModelScale, 1.0, smoothstep(${BODY_NEAR.toFixed(2)}, ${BODY_FAR.toFixed(2)}, length(mvPosition.xyz)));`;

export function viewModelOnBeforeCompile(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.gtViewModelScale = viewModelScale;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nuniform float gtViewModelScale;")
    .replace(
      "#include <project_vertex>",
      "#include <project_vertex>\ngl_Position.xy *= gtViewModelScale;",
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
