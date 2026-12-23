import * as THREE from "three";

/**
 * Starts building the shaders of `object` side by side, with the shadows they
 * will have in play. The sun casts none behind the menu, and shadows are part
 * of every shader: built as they stand there, none would be used, and the
 * first frame of play would build the right ones one after another.
 */
export function compileForPlay(
  gl: THREE.WebGLRenderer,
  object: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene,
  shadows: boolean,
): void {
  const { shadowMap } = gl;
  const { enabled, type } = shadowMap;
  const suns: { light: THREE.DirectionalLight; castShadow: boolean }[] = [];
  scene.traverseVisible((child) => {
    if (!(child instanceof THREE.DirectionalLight)) return;
    suns.push({ light: child, castShadow: child.castShadow });
    child.castShadow = shadows;
  });
  shadowMap.enabled = shadows;
  // The type of `shadows="percentage"` on the canvas.
  shadowMap.type = THREE.PCFShadowMap;
  try {
    gl.compile(object, camera, scene);
  } finally {
    shadowMap.enabled = enabled;
    shadowMap.type = type;
    for (const { light, castShadow } of suns) light.castShadow = castShadow;
  }
}
