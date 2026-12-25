/** What everything drawn by the menu's own renderer needs: the range's light, and copies of its own. */
import * as THREE from "three";
import { DAY_ENVIRONMENT } from "../../scene/day-environment";
import { SUN_DIRECTION } from "../../scene/runtime/sun-shadow";
import { type ModelFinishData, shareGeometry } from "../../weapons/finishes/gun-finish";

/** The pages are dark, so the sky fill is lifted a little. */
const MENU_SKY_BOOST = 1.6;

/** Lights a scene like the range, for a camera that looks along +X. Returns the sun. */
export function lightPictureScene(scene: THREE.Scene, skyLight: THREE.Texture | null): THREE.DirectionalLight {
  const { lighting } = DAY_ENVIRONMENT;
  scene.environment = skyLight;
  scene.environmentIntensity = lighting.environmentIntensity * MENU_SKY_BOOST;
  scene.environmentRotation.y = -Math.PI / 2;
  scene.add(
    new THREE.HemisphereLight(lighting.skyLight, lighting.groundLight, lighting.hemisphereIntensity),
  );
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
  return sun;
}

/**
 * The menu's renderer gets its own handles on the shared textures, materials
 * and geometries (the image data stays shared). A handle that was once drawn
 * keeps its renderer in memory until it is disposed, and the game's own must
 * never be disposed from here.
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
        const geometry = mesh.geometry;
        mesh.geometry = copy(geometry, () => shareGeometry(geometry));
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
