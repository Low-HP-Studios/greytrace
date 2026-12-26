/**
 * three.js draws every physical material with one small lookup texture (`dfgLUT`) that all renderers of
 * the page share and nobody can dispose of. It keeps a listener of each renderer that ever drew with it,
 * and with the listener the whole renderer. Closing a 3D view takes back its own listener and nothing
 * else: the game's renderer still draws with that texture.
 */
import * as THREE from "three";

/** The lookup texture, from a material the renderer has drawn; null if none of these uses it. */
export function findLookup(renderer: THREE.WebGLRenderer, root: THREE.Object3D): THREE.Texture | null {
  let found: THREE.Texture | null = null;
  root.traverse((object) => {
    const { material } = object as THREE.Mesh;
    if (found || !material || Array.isArray(material)) return;
    const { uniforms } = renderer.properties.get(material) as { uniforms?: Record<string, THREE.IUniform> };
    found = uniforms?.dfgLUT?.value ?? null;
  });
  return found;
}

type Free = (event: { type: "dispose"; target: THREE.Texture }) => void;

/** Call it before `renderer.dispose()`. */
export function letGoOfLookup(renderer: THREE.WebGLRenderer, lookup: THREE.Texture) {
  // A renderer listens to all textures with one and the same function: a throwaway one shows which.
  const probe = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  probe.needsUpdate = true;
  const heard: Free[] = [];
  probe.addEventListener = ((_type: string, free: Free) => heard.push(free)) as unknown as typeof probe.addEventListener;
  renderer.initTexture(probe);
  // As if both had been disposed of, but for this renderer alone. It stops listening by itself.
  for (const free of heard) {
    for (const target of [probe, lookup]) free({ type: "dispose", target });
  }
}
