/**
 * Still pictures of the guns for the menu (Play screen and Loadout).
 *
 * Each gun in each finish is drawn once from its own GLB (and optic) into a
 * small offscreen WebGL renderer, saved as an image URL and cached, so the
 * menu itself shows plain <img> elements and never runs a render loop. The
 * finish swatches are close-ups of the same gun, all on one sheet. They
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
import { type FinishId, WEAPON_FINISHES } from "../weapons/finishes/catalog";
import { getFinishDetailTexture } from "../weapons/finishes/detail-texture";
import {
  GunFinish,
  loadModelFinishData,
  type ModelFinishData,
} from "../weapons/finishes/gun-finish";

const WEAPON_MODEL_MANIFEST_URL = "/assets/weapons/weapons.json";
const WIDTH = 560;
const HEIGHT = 240;
const PIXEL_RATIO = 2;
/** Fraction of the picture left empty round the gun. */
const PADDING = 0.1;
const RENDERER_IDLE_MS = 2_000;
/** The pictures sit on dark cards, so the sky fill is lifted a little. */
const MENU_SKY_BOOST = 1.6;

/** Pictures kept at once; the ones used longest ago are dropped first. */
const MAX_PICTURES = 36;
/** One swatch, CSS pixels. */
const SWATCH_WIDTH = 140;
const SWATCH_HEIGHT = 90;
const SWATCH_COLUMNS = WIDTH / SWATCH_WIDTH;
/** A swatch shows this many receiver heights of the gun, within the limits (metres). */
const SWATCH_ZOOM = 1.9;
const SWATCH_MIN_HEIGHT_M = 0.06;
const SWATCH_MAX_HEIGHT_M = 0.11;
/**
 * Where a swatch looks, [up, along the barrel] in gun space (metres), when the
 * middle of the receiver is no good: the Pike's is sunk in its stock, so it
 * shows the front end, where receiver, barrel and stock meet.
 */
const SWATCH_AIM: Partial<Record<WeaponId, readonly [number, number]>> = {
  pike: [0.094, 0.136],
};

type ManifestEntry = { model?: string; optic?: string | null };

let manifestRequest: Promise<Partial<Record<WeaponId, ManifestEntry>>> | null = null;
/** Image URLs by "gun|finish", oldest use first. */
const pictures = new Map<string, Promise<string | null>>();
/** Guns set up in the current renderer. */
const stages = new Map<WeaponId, Promise<GunStage | null>>();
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
    for (const stage of stages.values()) void stage.then((built) => built?.dispose());
    stages.clear();
    environment?.dispose();
    environment = null;
    renderer?.dispose();
    renderer?.forceContextLoss();
    renderer = null;
  }, RENDERER_IDLE_MS);
}

function buildStage(
  id: WeaponId,
  gun: THREE.Object3D,
  receiver: THREE.Box3,
  skyLight: THREE.Texture | null,
) {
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

  // The swatches look at the middle of the receiver, on the side that is seen,
  // and closer on the slim ones.
  const swatchCamera = camera.clone();
  const receiverSize = receiver.getSize(new THREE.Vector3());
  const aim = viewCenter.clone();
  if (!receiver.isEmpty()) {
    receiver.getCenter(aim).setX(receiver.min.x);
    const own = SWATCH_AIM[id];
    if (own) aim.set(aim.x, own[0], own[1]);
    aim.applyMatrix4(gun.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
  }
  const swatchHalfH = THREE.MathUtils.clamp(
    receiverSize.y * SWATCH_ZOOM,
    SWATCH_MIN_HEIGHT_M,
    SWATCH_MAX_HEIGHT_M,
  ) / 2;
  const swatchHalfW = (swatchHalfH * SWATCH_WIDTH) / SWATCH_HEIGHT;
  swatchCamera.left = aim.x - swatchHalfW;
  swatchCamera.right = aim.x + swatchHalfW;
  swatchCamera.top = aim.y + swatchHalfH;
  swatchCamera.bottom = aim.y - swatchHalfH;
  swatchCamera.updateProjectionMatrix();
  return { scene, camera, swatchCamera };
}

type GunStage = ReturnType<typeof buildStage> & { finish: GunFinish; dispose: () => void };

async function createStage(id: WeaponId): Promise<GunStage | null> {
  const manifest = await loadManifest();
  const entry = manifest[id];
  const model = entry?.model ?? `/assets/weapons/gt_wpn_${id}.glb`;
  const [gun, optic, gunData, opticData] = await Promise.all([
    loadGlbAsset(model),
    entry?.optic ? loadGlbAsset(entry.optic) : Promise.resolve(null),
    loadModelFinishData(model),
    entry?.optic ? loadModelFinishData(entry.optic) : Promise.resolve(null),
  ]);
  if (!gun) return null;
  // buildGunRig clones the shared GLB, so the game's copy is left alone.
  const rig = buildGunRig(gun, optic);
  const own = createOwnCopies();
  const finish = new GunFinish(
    rig,
    [
      { scene: gun, data: own.data(gunData) },
      ...(optic ? [{ scene: optic, data: own.data(opticData) }] : []),
    ],
    own.texture(getFinishDetailTexture()),
  );
  own.adopt(rig.root);
  finish.dress(rig.root);
  getRenderer();
  return {
    ...buildStage(id, rig.root, finish.getReceiverBox(), environment?.texture ?? null),
    finish,
    dispose: () => {
      finish.dispose();
      own.dispose();
    },
  };
}

/**
 * The throwaway renderer gets its own handles on the shared textures, materials
 * and geometries (the image data stays shared). A handle that was once drawn
 * keeps its renderer in memory until it is disposed, and the game's own must
 * never be disposed from here.
 */
function createOwnCopies() {
  const copies = new Map<object, { dispose: () => void }>();
  const copy = <T extends { clone: () => T; dispose: () => void }>(source: T): T => {
    let made = copies.get(source) as T | undefined;
    if (!made) {
      made = source.clone();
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
        // A finished geometry is the rig's own already.
        if (!mesh.geometry.hasAttribute("gtFinish")) mesh.geometry = copy(mesh.geometry);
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

/** The gun ready to draw, kept while the renderer lives: another finish is one more draw. */
async function getStage(id: WeaponId): Promise<{ target: THREE.WebGLRenderer; stage: GunStage } | null> {
  // Holds the renderer (and its environment) while the models load.
  const target = getRenderer();
  let request = stages.get(id);
  if (!request) {
    request = createStage(id);
    stages.set(id, request);
  }
  const stage = await request;
  return stage ? { target, stage } : null;
}

function toImageUrl(canvas: HTMLCanvasElement): Promise<string | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null), "image/png");
  });
}

async function renderPicture(id: WeaponId, finish: FinishId): Promise<string | null> {
  const ready = await getStage(id);
  if (!ready) return null;
  const { target, stage } = ready;
  stage.finish.set(finish);
  target.setScissorTest(false);
  target.setViewport(0, 0, WIDTH, HEIGHT);
  target.render(stage.scene, stage.camera);
  return toImageUrl(target.domElement);
}

async function renderSwatches(id: WeaponId): Promise<string | null> {
  const ready = await getStage(id);
  if (!ready) return null;
  const { target, stage } = ready;
  target.setScissorTest(false);
  target.clear();
  target.setScissorTest(true);
  WEAPON_FINISHES.forEach((finish, index) => {
    const x = (index % SWATCH_COLUMNS) * SWATCH_WIDTH;
    // The viewport counts from the bottom, the image from the top.
    const y = HEIGHT - (Math.floor(index / SWATCH_COLUMNS) + 1) * SWATCH_HEIGHT;
    target.setViewport(x, y, SWATCH_WIDTH, SWATCH_HEIGHT);
    target.setScissor(x, y, SWATCH_WIDTH, SWATCH_HEIGHT);
    stage.finish.set(finish.id);
    target.render(stage.scene, stage.swatchCamera);
  });
  return toImageUrl(target.domElement);
}

function getPicture(key: string, draw: () => Promise<string | null>): Promise<string | null> {
  let request = pictures.get(key);
  if (request) {
    pictures.delete(key);
  } else {
    // One at a time through the shared renderer.
    request = queue
      .then(draw)
      .catch((error: unknown) => {
        console.warn(`[Menu] Could not draw the ${key} preview`, error);
        return null;
      })
      .finally(scheduleRendererDispose);
    queue = request;
  }
  pictures.set(key, request);
  if (pictures.size > MAX_PICTURES) {
    const [oldest, dropped] = pictures.entries().next().value!;
    pictures.delete(oldest);
    void dropped.then((url) => url && URL.revokeObjectURL(url));
  }
  return request;
}

/** A picture of the gun in a finish (image URL), or null if its model did not load. */
export function getGunThumbnail(id: WeaponId, finish: FinishId): Promise<string | null> {
  return getPicture(`${id}|${finish}`, () => renderPicture(id, finish));
}

/**
 * Close-ups of the gun in every finish, on one image: show one with
 * `getSwatchStyle`. Null if the model did not load.
 */
export function getFinishSwatches(id: WeaponId): Promise<string | null> {
  return getPicture(`${id}|swatches`, () => renderSwatches(id));
}

/** CSS background that shows one finish of a swatch sheet in a box of any size. */
export function getSwatchStyle(sheet: string, finish: FinishId) {
  const index = WEAPON_FINISHES.findIndex((entry) => entry.id === finish);
  const column = index % SWATCH_COLUMNS;
  const row = Math.floor(index / SWATCH_COLUMNS);
  return {
    backgroundImage: `url("${sheet}")`,
    backgroundSize: `${(WIDTH / SWATCH_WIDTH) * 100}% ${(HEIGHT / SWATCH_HEIGHT) * 100}%`,
    backgroundPosition: `${(column * SWATCH_WIDTH * 100) / (WIDTH - SWATCH_WIDTH)}% ${
      (row * SWATCH_HEIGHT * 100) / (HEIGHT - SWATCH_HEIGHT)
    }%`,
  };
}
