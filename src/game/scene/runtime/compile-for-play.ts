import * as THREE from "three";
import { compileAhead } from "./compile-ahead";
import { disposeSkeletons } from "./skeleton-share";

/** Runs `work` with the renderer's shadows as they are in play. */
function withPlayShadows<T>(gl: THREE.WebGLRenderer, shadows: boolean, work: () => T): T {
  const { shadowMap } = gl;
  const { enabled, type } = shadowMap;
  shadowMap.enabled = shadows;
  // The canvas's own: `shadows="percentage"`, or `shadows={false}`. The type is part of every
  // shader, also of one without shadows.
  shadowMap.type = shadows ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  try {
    return work();
  } finally {
    shadowMap.enabled = enabled;
    shadowMap.type = type;
  }
}

/** A character that is still faded out (`transparent`) is solid in play, which is part of its shaders too. */
function withSolidMaterials<T>(object: THREE.Object3D, work: () => T): T {
  const faded = new Set<THREE.Material>();
  object.traverse((child) => {
    for (const material of [(child as THREE.Mesh).material ?? []].flat()) {
      if (material.transparent) faded.add(material);
    }
  });
  for (const material of faded) material.transparent = false;
  try {
    return work();
  } finally {
    for (const material of faded) material.transparent = true;
  }
}

/**
 * Starts building the shaders of `object` side by side, with the shadows they
 * will have in play. The sun casts none behind the menu, and shadows are part
 * of every shader: built as they stand there, none would be used, and the
 * first frame of play would build the right ones one after another. Resolves
 * when they are ready.
 */
export function compileForPlay(
  gl: THREE.WebGLRenderer,
  object: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene,
  shadows: boolean,
): Promise<void> {
  const suns: { light: THREE.DirectionalLight; castShadow: boolean }[] = [];
  scene.traverseVisible((child) => {
    if (!(child instanceof THREE.DirectionalLight)) return;
    suns.push({ light: child, castShadow: child.castShadow });
    child.castShadow = shadows;
  });
  try {
    // It reads all of this before it returns; after that it only waits.
    return withPlayShadows(gl, shadows, () => withSolidMaterials(object, () => compileAhead(gl, object, camera, scene)));
  } finally {
    for (const { light, castShadow } of suns) light.castShadow = castShadow;
  }
}

/**
 * Draws a character once on a single pixel of the canvas, in lights like those of
 * `scene`: the graphics card finishes a shader, and gets the shape, only when
 * something is drawn with it. For behind the menu, where the canvas is hidden.
 */
export function drawForPlay(
  gl: THREE.WebGLRenderer,
  character: THREE.Object3D,
  scene: THREE.Scene,
  shadows: boolean,
): void {
  const stage = new THREE.Scene();
  stage.fog = scene.fog;
  stage.environment = scene.environment;
  const lights: THREE.Light[] = [];
  scene.traverseVisible((child) => {
    if ((child as THREE.Light).isLight) lights.push((child as THREE.Light).clone());
  });
  for (const light of lights) {
    if (!(light instanceof THREE.DirectionalLight)) continue;
    light.castShadow = shadows;
    light.shadow.mapSize.set(16, 16);
  }
  stage.add(...lights);
  character.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const twin = new THREE.SkinnedMesh(mesh.geometry, mesh.material);
    twin.bind(mesh.skeleton, mesh.bindMatrix);
    twin.frustumCulled = false;
    twin.castShadow = twin.receiveShadow = true;
    stage.add(twin);
  });
  const viewport = gl.getViewport(new THREE.Vector4());
  const { autoClear } = gl;
  gl.autoClear = false;
  gl.setViewport(0, 0, 1, 1);
  try {
    withPlayShadows(gl, shadows, () => withSolidMaterials(character, () => gl.render(stage, new THREE.PerspectiveCamera())));
  } finally {
    gl.autoClear = autoClear;
    gl.setViewport(viewport);
    for (const light of lights) light.dispose();
    // Its bones get their texture back with the first real frame.
    disposeSkeletons(character);
  }
}
