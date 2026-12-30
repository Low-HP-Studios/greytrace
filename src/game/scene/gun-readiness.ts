import * as THREE from "three";
import { cloneWithShader } from "../weapons/finishes/gun-finish";
import { isPhone } from "../phone/phone-profile";
import { compileAhead, readAhead } from "./runtime/compile-ahead";
import { compileInPlayLights, drawForPlay } from "./runtime/compile-for-play";
import { WINDOW_NAME } from "./runtime/sight-glass";
import type { LoadedGun } from "./WeaponModels";

/**
 * What a gun needs on the graphics card before it can be drawn without
 * stopping the picture: its textures and its shaders.
 */

export type Stage = {
  gl: THREE.WebGLRenderer;
  camera: THREE.Camera;
  scene: THREE.Scene;
  /** Whether the sun casts shadows in play: behind the menu it does not, but the shaders are built for play. Without it: as the scene stands. */
  shadows?: boolean;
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

/**
 * A slice runs at the latest after this long: with an unlimited frame rate the
 * browser never has a moment to spare. The largest slice takes a few ms.
 */
const IDLE_TIMEOUT_MS = 40;

/** Resolves when the browser has a moment to spare. */
export function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => resolve(), { timeout: IDLE_TIMEOUT_MS });
    } else {
      window.setTimeout(resolve, 16);
    }
  });
}

/** Uploads the textures of a gun or a body, each after a `pause`: one takes a few ms. `stopped`: no longer wanted. */
export async function uploadTextures(
  gl: THREE.WebGLRenderer,
  root: THREE.Object3D,
  pause: Pause,
  stopped?: () => boolean,
) {
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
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
    if (stopped?.()) return;
    uploadOnce(gl, texture);
  }
}

/** Builds shaders ahead: in the lights of play with `shadows` (the setting), without it as the scene stands. */
export function compileForStage(
  { gl, camera, scene, shadows }: Stage,
  objects: THREE.Object3D,
): Promise<void> {
  return shadows === undefined
    ? compileAhead(gl, objects, camera, scene)
    : compileInPlayLights(gl, objects, camera, scene, shadows);
}

/**
 * Starts the gun's shaders in the background and resolves when all of them can
 * be drawn with. A shader takes about 0.2 s, and drawing before that freezes the
 * game for the rest of it. Resolves at once when they are there already.
 */
export async function compileGun(
  stage: Stage,
  gun: LoadedGun,
  pause: Pause,
): Promise<void> {
  const { gl } = stage;
  // Lenses are drawn in two passes, back and front, each with its own shader,
  // but compileAhead waits only for the front one: a copy per side is waited for.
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
    compiling.push(compileForStage(stage, objects).catch(() => undefined));
    // Writing the text of a new shader takes a few ms too.
    if (gl.info.programs?.length !== before) await pause();
  }
  await Promise.all(compiling);
  for (const copy of copies) copy.dispose();
}

/**
 * What the gun would draw with another sight, for the warm-up: the same meshes
 * once more, so the sight he sees stays on. Null for a gun without a choice.
 * The window of a glass is not among them (HitEffectsWarmup has that).
 */
export function copyUnseenSights(gun: LoadedGun): THREE.Group | null {
  if (gun.sights.size < 2) return null;
  const copies = new THREE.Group();
  const add = (object: THREE.Object3D, seen: boolean) => {
    if (object.name === WINDOW_NAME) return;
    const { isMesh, geometry, material, receiveShadow } = object as THREE.Mesh;
    const shown = seen && object.visible;
    if (isMesh && !shown) {
      const copy = new THREE.Mesh(geometry, material);
      copy.receiveShadow = receiveShadow;
      copy.frustumCulled = false;
      copies.add(copy);
    }
    for (const child of object.children) add(child, shown);
  };
  // Not the instances themselves: one that is in the other place is hidden as a whole.
  for (const root of [...gun.hand.children, ...gun.back.children]) add(root, true);
  return copies;
}

/** Resolves once the next frame has been drawn, so it does not hold that one up. */
const nextFrame: Pause = () =>
  new Promise((resolve) => requestAnimationFrame(() => window.setTimeout(resolve)));

/** So much of a frame goes to something he waits for on a phone (ms). */
const HURRY_MS = 8;

/**
 * For something he has just tapped: on a PC one slice a frame, on a phone as many as fit. There a picture is a
 * quarter as large, and with a frame for each he would wait for a dozen of them.
 */
export function createHurry(): Pause {
  if (!isPhone) return nextFrame;
  let until = 0;
  return async () => {
    // eslint-disable-next-line no-restricted-properties -- real time: what a slice costs
    if (performance.now() < until) return;
    await nextFrame();
    // eslint-disable-next-line no-restricted-properties -- real time: what a slice costs
    until = performance.now() + HURRY_MS;
  };
}

/** Gets a gun he has just picked ready to be drawn, as fast as the frames allow. */
export async function readyPickedGun(stage: Stage, gun: LoadedGun): Promise<void> {
  const pause = createHurry();
  await Promise.all([uploadTextures(stage.gl, gun.hand, pause), compileGun(stage, gun, pause)]);
}

/**
 * Behind the menu: a gun in the finish it wears, built for play and drawn unseen on both instances, in small
 * slices. Costs nothing for a gun that has been through it.
 */
export async function readyGunForPlay(
  stage: Stage & { shadows: boolean },
  gun: LoadedGun,
  pause: Pause,
  stopped: () => boolean,
): Promise<void> {
  const { gl, scene, shadows } = stage;
  await Promise.all([uploadTextures(gl, gun.hand, pause, stopped), compileGun(stage, gun, pause)]);
  for (const root of [gun.hand, gun.back]) {
    if (stopped()) return;
    await drawForPlay(gl, root, scene, shadows, pause, stopped);
  }
  // The glass of a sight, which is not drawn here.
  if (!stopped()) await readAhead(gl, pause, stopped);
}
