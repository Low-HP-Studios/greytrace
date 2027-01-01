/** What everything drawn by the menu's own renderer needs: the range's light, and copies of its own. */
import * as THREE from "three";
import { DAY_ENVIRONMENT, type SceneLighting } from "../../scene/day-environment";
import { SUN_DIRECTION } from "../../scene/runtime/sun-shadow";
import type { ModelFinishData } from "../../weapons/finishes/gun-finish";

/** The pages are dark, so the sky fill is lifted a little. */
const MENU_SKY_BOOST = 1.6;
/** Metres to the sun: near enough for a shadow camera of a few metres. */
const SUN_FAR = 4;

/** The lights of a scene, for a place whose light is another (place-view.ts). */
export type PictureLights = {
  sun: THREE.DirectionalLight;
  /** `from`: the way to its sun, in the directions of its map. `around`: what shines from all sides, null for the sky. */
  set: (light: Omit<SceneLighting, "exposure">, from: THREE.Vector3, around: THREE.Texture | null) => void;
  reset: () => void;
};

/** Lights a scene like the range, for a camera that looks along +X. */
export function lightPictureScene(scene: THREE.Scene, skyLight: THREE.Texture | null): PictureLights {
  const { lighting } = DAY_ENVIRONMENT;
  scene.environment = skyLight;
  scene.environmentIntensity = lighting.environmentIntensity * MENU_SKY_BOOST;
  scene.environmentRotation.y = -Math.PI / 2;
  const sky = new THREE.HemisphereLight(lighting.skyLight, lighting.groundLight, lighting.hemisphereIntensity);
  scene.add(sky);
  // The range's sun, turned with the camera (it looks along +X here, down
  // range in the game), so the light comes over the left shoulder as in play.
  const sun = new THREE.DirectionalLight(lighting.sunColor, lighting.sunIntensity);
  sun.position.set(-SUN_DIRECTION.z, SUN_DIRECTION.y, SUN_DIRECTION.x);
  scene.add(sun);
  // The pages are nearly black, not bright sky: a cool edge from behind keeps
  // the outline of dark guns.
  const rim = new THREE.DirectionalLight(lighting.skyLight, 2.4);
  rim.position.set(2, 1.6, -1.8);
  scene.add(rim);
  const own = { from: sun.position.clone(), rim: rim.intensity };
  const set = (light: Omit<SceneLighting, "exposure">, from: THREE.Vector3) => {
    sky.color.set(light.skyLight);
    sky.groundColor.set(light.groundLight);
    sky.intensity = light.hemisphereIntensity;
    sun.color.set(light.sunColor);
    sun.intensity = light.sunIntensity;
    sun.position.copy(from).multiplyScalar(SUN_FAR);
  };
  sun.position.multiplyScalar(SUN_FAR);
  return {
    sun,
    set(light, from, around) {
      set(light, from);
      scene.environment = around ?? skyLight;
      scene.environmentIntensity = light.environmentIntensity;
      scene.environmentRotation.y = 0;
      // Left in, but dark: the number of lights is part of every shader.
      rim.intensity = 0;
    },
    reset() {
      set(lighting, own.from);
      scene.environment = skyLight;
      scene.environmentIntensity = lighting.environmentIntensity * MENU_SKY_BOOST;
      scene.environmentRotation.y = -Math.PI / 2;
      rim.intensity = own.rim;
    },
  };
}

/** Gives back what the shadow of a light takes on the graphics card (8 MB at 1024 x 1024). The next picture with it makes it anew, with the same shaders. */
export function letGoOfShadow({ shadow }: THREE.DirectionalLight) {
  shadow.dispose();
  shadow.map = null;
}

/** Takes the shadow round the feet and lets it fade out before its edge would cut it. */
export function createGround(size: number, opacity: number) {
  const material = new THREE.ShadowMaterial({ opacity });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGround;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvGround = position.xz / ${(size / 2).toFixed(3)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGround;")
      .replace("#include <tonemapping_fragment>", "gl_FragColor.a *= smoothstep(0.92, 0.25, length(vGround));");
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), material);
  ground.receiveShadow = true;
  return ground;
}

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/**
 * The menu's renderer gets its own handles on the shared textures, materials
 * and geometries (the image data and the points stay shared). A handle that was
 * once drawn keeps its renderer in memory until it is disposed, and the game's
 * own must never be disposed from here.
 *
 * That goes for each buffer of a geometry too: disposing a geometry deletes its
 * buffers on the graphics card, and two guns can wear the same sight.
 */
export function createOwnCopies() {
  const copies = new Map<object, { dispose: () => void }>();
  const copy = <T extends { clone: () => T; dispose: () => void }>(
    source: T,
    make: () => T = () => source.clone(),
  ): T => {
    let made = copies.get(source) as T | undefined;
    if (!made) {
      made = make();
      copies.set(source, made);
    }
    return made;
  };
  /** Buffers go with the geometries that use them. */
  const buffers = new Map<object, object>();
  const buffer = <T extends object>(source: T, make: () => T): T => {
    let made = buffers.get(source) as T | undefined;
    if (!made) {
      made = make();
      buffers.set(source, made);
    }
    return made;
  };
  const attribute = (source: Attribute): Attribute => buffer(source, () => {
    if (!(source instanceof THREE.InterleavedBufferAttribute)) {
      const { itemSize, normalized, gpuType } = source;
      return Object.assign(new THREE.BufferAttribute(source.array, itemSize, normalized), { gpuType });
    }
    const { data, itemSize, offset, normalized } = source;
    return new THREE.InterleavedBufferAttribute(
      buffer(data, () => new THREE.InterleavedBuffer(data.array, data.stride)),
      itemSize,
      offset,
      normalized,
    );
  });
  const geometry = (source: THREE.BufferGeometry) => copy(source, () => {
    const made = new THREE.BufferGeometry();
    made.setIndex(source.index && attribute(source.index) as THREE.BufferAttribute);
    for (const [name, values] of Object.entries(source.attributes)) made.setAttribute(name, attribute(values));
    for (const { start, count, materialIndex } of source.groups) made.addGroup(start, count, materialIndex);
    made.boundingBox = source.boundingBox;
    made.boundingSphere = source.boundingSphere;
    return made;
  });
  const texture = (source: THREE.Texture) => copy(source);
  return {
    texture,
    data: (data: ModelFinishData | null) => data && { ...data, edge: texture(data.edge) },
    adopt(root: THREE.Object3D) {
      root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        const known = copies.has(mesh.material);
        const material = copy<THREE.Material>(mesh.material);
        mesh.material = material;
        mesh.geometry = geometry(mesh.geometry);
        if (known) return;
        for (const [key, value] of Object.entries(material)) {
          if (value instanceof THREE.Texture) Object.assign(material, { [key]: texture(value) });
        }
      });
    },
    dispose() {
      for (const made of copies.values()) made.dispose();
    },
  };
}

/** Resolves after the next frame has been drawn: a pause between two slices of work. */
export const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => window.setTimeout(resolve)));
