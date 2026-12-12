/**
 * Still pictures of the guns for the menu (Play screen and Loadout).
 *
 * Each gun is drawn once from its own GLB (and optic) into a small offscreen
 * WebGL renderer, saved as an image URL and cached for the session, so the
 * menu itself shows plain <img> elements and never runs a render loop. The
 * renderer is thrown away shortly after the last picture is done.
 */
import * as THREE from "three";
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

type ManifestEntry = { model?: string; optic?: string | null };

let manifestRequest: Promise<Partial<Record<WeaponId, ManifestEntry>>> | null = null;
const thumbnails = new Map<WeaponId, Promise<string | null>>();
let queue: Promise<unknown> = Promise.resolve();
let renderer: THREE.WebGLRenderer | null = null;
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
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
  }
  return renderer;
}

function scheduleRendererDispose() {
  window.clearTimeout(disposeTimer);
  disposeTimer = window.setTimeout(() => {
    renderer?.dispose();
    renderer?.forceContextLoss();
    renderer = null;
  }, RENDERER_IDLE_MS);
}

function buildStage(gun: THREE.Object3D) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#d9dde2", "#2a2420", 1.4));
  const key = new THREE.DirectionalLight("#fff4e8", 2.6);
  key.position.set(-2, 3, 1.5);
  scene.add(key);
  // Warm rim from behind, in the menu's accent.
  const rim = new THREE.DirectionalLight("#ff7a3d", 1.6);
  rim.position.set(2, 1.2, -2.5);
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
  const { scene, camera } = buildStage(rig.root);
  const target = getRenderer();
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
