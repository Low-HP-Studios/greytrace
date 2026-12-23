import * as THREE from "three";
import { cloneWithShader } from "../weapons/finishes/gun-finish";
import type { LoadedGun } from "./WeaponModels";

/**
 * What a gun needs on the graphics card before it can be drawn without
 * stopping the picture: its textures and its shaders.
 */

export type Stage = {
  gl: THREE.WebGLRenderer;
  camera: THREE.Camera;
  scene: THREE.Scene;
};

/** Waits until there is time for one more slice of work. */
export type Pause = () => Promise<void>;

/** Textures on the graphics card, per renderer. */
const uploads = new WeakMap<THREE.WebGLRenderer, WeakSet<THREE.Texture>>();

export function uploadOnce(gl: THREE.WebGLRenderer, texture: THREE.Texture) {
  let done = uploads.get(gl);
  if (!done) {
    done = new WeakSet();
    uploads.set(gl, done);
  }
  if (done.has(texture)) return;
  gl.initTexture(texture);
  done.add(texture);
}

/** Uploads the gun's textures, each after a `pause`: one takes a few ms. */
export async function uploadGunTextures(
  gl: THREE.WebGLRenderer,
  gun: LoadedGun,
  pause: Pause,
) {
  const textures = new Set<THREE.Texture>();
  gun.hand.traverse((object) => {
    const { material } = object as THREE.Mesh;
    for (const one of Array.isArray(material) ? material : material ? [material] : []) {
      for (const value of Object.values(one)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  for (const texture of textures) {
    if (uploads.get(gl)?.has(texture)) continue;
    await pause();
    uploadOnce(gl, texture);
  }
}

/**
 * Starts the gun's shaders in the background and resolves when all of them can
 * be drawn with. A shader takes about 0.2 s, and drawing before that freezes the
 * game for the rest of it. Resolves at once when they are there already.
 */
export async function compileGun(
  { gl, camera, scene }: Stage,
  gun: LoadedGun,
  pause: Pause,
): Promise<void> {
  // Lenses are drawn in two passes, back and front, each with its own shader,
  // but compileAsync waits only for the front one: a copy per side is waited for.
  const sides = new THREE.Group();
  const copies: THREE.Material[] = [];
  for (const root of [gun.hand, gun.back]) {
    root.traverse((object) => {
      const { isMesh, geometry, material, receiveShadow } = object as THREE.Mesh;
      if (!isMesh || Array.isArray(material)) return;
      if (!material.transparent || material.side !== THREE.DoubleSide || material.forceSinglePass) return;
      for (const side of [THREE.BackSide, THREE.FrontSide]) {
        const copy = cloneWithShader(material);
        copy.side = side;
        copies.push(copy);
        const mesh = new THREE.Mesh(geometry, copy);
        mesh.receiveShadow = receiveShadow;
        sides.add(mesh);
      }
    });
  }
  const compiling: Promise<unknown>[] = [];
  for (const objects of [gun.hand, gun.back, sides]) {
    const before = gl.info.programs?.length;
    // If this fails the shaders compile on their first draw instead.
    compiling.push(gl.compileAsync(objects, camera, scene).catch(() => undefined));
    // Writing the text of a new shader takes a few ms too.
    if (gl.info.programs?.length !== before) await pause();
  }
  await Promise.all(compiling);
  for (const copy of copies) copy.dispose();
}

/** Resolves once the next frame has been drawn, so it does not hold that one up. */
const nextFrame: Pause = () =>
  new Promise((resolve) => requestAnimationFrame(() => window.setTimeout(resolve)));

/** Gets a gun he has just picked ready to be drawn, as fast as the frames allow. */
export async function readyPickedGun(stage: Stage, gun: LoadedGun): Promise<void> {
  await Promise.all([uploadGunTextures(stage.gl, gun, nextFrame), compileGun(stage, gun, nextFrame)]);
}
