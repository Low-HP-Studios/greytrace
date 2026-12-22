/**
 * Still pictures of the guns for the menu (Play screen and Loadout).
 *
 * Each gun is drawn once from its own GLB (and optic) into a small offscreen
 * WebGL renderer, saved as an image URL and cached for the session, so the
 * menu itself shows plain <img> elements and never runs a render loop. They
 * are lit like the range (same sun colour, sky reflections and tone mapping),
 * so a gun looks the same in the menu as in the hand. The
 * renderer is thrown away shortly after the last picture is done.
 */
import * as THREE from "three";
import { DAY_ENVIRONMENT } from "../scene/day-environment";
import { SUN_DIRECTION } from "../scene/runtime/sun-shadow";
import { createSkyEnvironment } from "../scene/sky-environment";
import { loadGlbAsset } from "../AssetLoader";
import { buildGunRig } from "../weapons/gun-rig";
import type { WeaponId } from "../weapons/catalog";

const WEAPON_MODEL_MANIFEST_URL = "/assets/weapons/weapons.json";
const WIDTH = 560;
const HEIGHT = 240;
const PIXEL_RATIO = 2;
/** Fraction of the picture left empty round the gun. */
const PADDING = 0.1;
const RENDERER_IDLE_MS = 2_000;
/** The pictures sit on dark cards, so the sky fill is lifted a little. */
const MENU_SKY_BOOST = 1.6;

type ManifestEntry = { model?: string; optic?: string | null };

let manifestRequest: Promise<Partial<Record<WeaponId, ManifestEntry>>> | null = null;
const thumbnails = new Map<WeaponId, Promise<string | null>>();
let queue: Promise<unknown> = Promise.resolve();
let renderer: THREE.WebGLRenderer | null = null;
let environment: THREE.WebGLRenderTarget | null = null;
let disposeTimer = 0;

function loadManifest() {
  manifestRequest ??= fetch(WEAPON_MODEL_MANIFEST_URL)
    .then((response) => (response.ok ? response.json() : {}))
    .catch(() => ({})) as Promise<Partial<Record<WeaponId, ManifestEntry>>>;
  return manifestRequest;
}

function getRenderer() {
  window.clearTimeout(disposeTimer);
  if (!renderer) {
    const canvas = document.createElement("canvas");
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: "low-power",
    });
    renderer.setPixelRatio(PIXEL_RATIO);
    renderer.setSize(WIDTH, HEIGHT, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = DAY_ENVIRONMENT.lighting.exposure;
    environment = createSkyEnvironment(renderer);
  }
  return renderer;
}

function scheduleRendererDispose() {
  window.clearTimeout(disposeTimer);
  disposeTimer = window.setTimeout(() => {
    environment?.dispose();
    environment = null;
    renderer?.dispose();
    renderer?.forceContextLoss();
    renderer = null;
  }, RENDERER_IDLE_MS);
}

function buildStage(gun: THREE.Object3D, skyLight: THREE.Texture | null) {
  const scene = new THREE.Scene();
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
  // The cards are nearly black, not bright sky: a cool edge from behind keeps
  // the outline of dark guns.
  const rim = new THREE.DirectionalLight(lighting.skyLight, 2.4);
  rim.position.set(2, 1.6, -1.8);
  scene.add(rim);

  // The GLB points the barrel along +Z with the top +Y. Seen from -X the
  // barrel points right; a small turn and tilt give it some depth.
  const holder = new THREE.Group();
  holder.rotation.set(0.12, -0.32, 0);
  holder.add(gun);
  scene.add(holder);
  scene.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(holder);
  const center = box.getCenter(new THREE.Vector3());
  const camera = new THREE.OrthographicCamera();
  camera.position.set(center.x - 5, center.y, center.z);
  camera.up.set(0, 1, 0);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);

  // Fit the box as the camera sees it.
  const viewBox = box.clone().applyMatrix4(camera.matrixWorldInverse);
  const size = viewBox.getSize(new THREE.Vector3());
  const aspect = WIDTH / HEIGHT;
  const halfW = Math.max(size.x / 2, (size.y / 2) * aspect) / (1 - PADDING * 2);
  const halfH = halfW / aspect;
  const viewCenter = viewBox.getCenter(new THREE.Vector3());
  camera.left = viewCenter.x - halfW;
  camera.right = viewCenter.x + halfW;
  camera.top = viewCenter.y + halfH;
  camera.bottom = viewCenter.y - halfH;
  camera.near = 0.01;
  camera.far = 20;
  camera.updateProjectionMatrix();
  return { scene, camera };
}

async function renderThumbnail(id: WeaponId): Promise<string | null> {
  const manifest = await loadManifest();
  const entry = manifest[id];
  const [gun, optic] = await Promise.all([
    loadGlbAsset(entry?.model ?? `/assets/weapons/gt_wpn_${id}.glb`),
    entry?.optic ? loadGlbAsset(entry.optic) : Promise.resolve(null),
  ]);
  if (!gun) return null;

  // buildGunRig clones the shared GLB, so the game's copy is left alone.
  const rig = buildGunRig(gun, optic);
  const target = getRenderer();
  const { scene, camera } = buildStage(rig.root, environment?.texture ?? null);
  target.render(scene, camera);
  return target.domElement.toDataURL("image/png");
}

/** A picture of the gun (image URL), or null if its model did not load. */
export function getGunThumbnail(id: WeaponId): Promise<string | null> {
  let request = thumbnails.get(id);
  if (!request) {
    // One at a time through the shared renderer.
    request = queue
      .then(() => renderThumbnail(id))
      .catch((error: unknown) => {
        console.warn(`[Menu] Could not draw the ${id} preview`, error);
        return null;
      })
      .finally(scheduleRendererDispose);
    queue = request;
    thumbnails.set(id, request);
  }
  return request;
}
