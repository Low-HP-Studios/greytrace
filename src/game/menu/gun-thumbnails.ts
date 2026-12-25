/**
 * Still pictures of the guns for the menu (Play screen and Loadout).
 *
 * Each gun in each finish, with each sight, is drawn once from its own GLB into a
 * small offscreen WebGL renderer, saved as an image URL and cached, so the
 * menu itself shows plain <img> elements and never runs a render loop. The
 * finish swatches are close-ups of the same gun, all on one sheet. They
 * are lit like the range (same sun colour, sky reflections and tone mapping),
 * so a gun looks the same in the menu as in the hand.
 *
 * What takes time here is compiling shaders, so:
 * - they compile in the background and a picture is drawn when they are ready;
 * - a gun in its factory look never loads or compiles anything of the finishes;
 * - the renderer lives as long as the menu holds it (`holdGunPictures`), with
 *   the last few guns ready to draw, and is thrown away when play starts.
 *
 * suit-pictures.ts draws the player's body with the same renderer and light.
 */
import * as THREE from "three";
import { DAY_ENVIRONMENT } from "../scene/day-environment";
import { SUN_DIRECTION } from "../scene/runtime/sun-shadow";
import { createSkyEnvironment } from "../scene/sky-environment";
import { loadGlbAsset } from "../AssetLoader";
import { buildGunRig, showSight } from "../weapons/gun-rig";
import type { WeaponId } from "../weapons/catalog";
import { DEFAULT_FINISH_ID, type FinishId, WEAPON_FINISHES } from "../weapons/finishes/catalog";
import { getFinishDetailTexture } from "../weapons/finishes/detail-texture";
import {
  GunFinish,
  loadModelFinishData,
  type ModelFinishData,
  shareGeometry,
} from "../weapons/finishes/gun-finish";
import { opticUrl } from "../weapons/optics";
import { getDefaultSight, getOpticsOf, type SightId } from "../weapons/sight-choice";

const WEAPON_MODEL_MANIFEST_URL = "/assets/weapons/weapons.json";
const WIDTH = 560;
const HEIGHT = 240;
const PIXEL_RATIO = 2;
/** Fraction of the picture left empty round the gun. */
const PADDING = 0.1;
/** The pictures sit on dark cards, so the sky fill is lifted a little. */
const MENU_SKY_BOOST = 1.6;

/** Pictures kept at once; the ones used longest ago are dropped first. */
const MAX_PICTURES = 36;
/** Guns kept ready to draw in the renderer (models and textures on the GPU). */
const MAX_STAGES = 4;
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
export const SWATCH_AIM: Partial<Record<WeaponId, readonly [number, number]>> = {
  pike: [0.094, 0.136],
};

type ManifestEntry = { model?: string };

let manifestRequest: Promise<Partial<Record<WeaponId, ManifestEntry>>> | null = null;
/** Image URLs by "gun|sight|finish", oldest use first. */
const pictures = new Map<string, Promise<string | null>>();
/** Guns set up in the current renderer, oldest use first. */
const stages = new Map<WeaponId, Promise<GunStage | null>>();
let queue: Promise<unknown> = Promise.resolve();
let renderer: THREE.WebGLRenderer | null = null;
let environment: THREE.WebGLRenderTarget | null = null;
let holders = 0;
const leaving = new Set<() => void>();

function loadManifest() {
  manifestRequest ??= fetch(WEAPON_MODEL_MANIFEST_URL)
    .then((response) => (response.ok ? response.json() : {}))
    .catch(() => ({})) as Promise<Partial<Record<WeaponId, ManifestEntry>>>;
  return manifestRequest;
}

function getRenderer() {
  if (!renderer) {
    const canvas = document.createElement("canvas");
    const made = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: "low-power",
    });
    renderer = made;
    // The driver may take the context away while the menu is up: start over then.
    canvas.addEventListener("webglcontextlost", () => {
      if (renderer === made) disposeRenderer();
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

/** The renderer for another kind of menu picture (suit-pictures.ts) and its sky light; `onGone` runs before it goes. */
export function getPictureRenderer(onGone: () => void) {
  leaving.add(onGone);
  return { renderer: getRenderer(), skyLight: environment?.texture ?? null };
}

function disposeRenderer() {
  for (const onGone of leaving) onGone();
  leaving.clear();
  for (const stage of stages.values()) void stage.then((built) => built?.dispose());
  stages.clear();
  environment?.dispose();
  environment = null;
  const old = renderer;
  renderer = null;
  old?.dispose();
  old?.forceContextLoss();
}

/**
 * Pictures are drawn only while something (the menu) holds this. The returned
 * function lets go: what is still waiting is dropped and the renderer goes.
 */
export function holdGunPictures(): () => void {
  holders += 1;
  return () => {
    holders -= 1;
    queue = queue.then(() => {
      if (holders === 0) disposeRenderer();
    });
  };
}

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
  // The cards are nearly black, not bright sky: a cool edge from behind keeps
  // the outline of dark guns.
  const rim = new THREE.DirectionalLight(lighting.skyLight, 2.4);
  rim.position.set(2, 1.6, -1.8);
  scene.add(rim);
  return sun;
}

function buildStage(gun: THREE.Object3D, skyLight: THREE.Texture | null) {
  const scene = new THREE.Scene();
  lightPictureScene(scene, skyLight);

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

  return { scene, camera, viewCenter };
}

/**
 * The swatches look at the middle of the receiver, on the side that is seen,
 * and closer on the slim ones.
 */
function createSwatchCamera(
  id: WeaponId,
  gun: THREE.Object3D,
  receiver: THREE.Box3,
  { camera, viewCenter }: Pick<ReturnType<typeof buildStage>, "camera" | "viewCenter">,
) {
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
  return swatchCamera;
}

type GunStage = Pick<ReturnType<typeof buildStage>, "scene" | "camera"> & {
  /** Puts a finish on the gun; the factory look needs nothing before the first one. */
  wear: (finish: FinishId) => Promise<void>;
  /** Puts another sight on it, for the next picture. */
  mount: (sight: SightId) => void;
  getSwatchCamera: () => Promise<THREE.Camera>;
  dispose: () => void;
};

async function createStage(id: WeaponId, target: THREE.WebGLRenderer): Promise<GunStage | null> {
  const manifest = await loadManifest();
  const model = manifest[id]?.model ?? `/assets/weapons/gt_wpn_${id}.glb`;
  const [gun, ...loaded] = await Promise.all([
    loadGlbAsset(model),
    ...getOpticsOf(id).map(async (optic) => {
      const scene = await loadGlbAsset(opticUrl(optic));
      return scene && { id: optic, scene };
    }),
  ]);
  if (!gun) return null;
  const optics = loaded.filter((optic) => optic !== null);
  const [main = null, ...spares] = optics.map(({ scene }) => scene);
  // buildGunRig clones the shared GLB, so the game's copy is left alone.
  const rig = buildGunRig(gun, main, undefined, spares);
  const own = createOwnCopies();
  own.adopt(rig.root);
  const stage = buildStage(rig.root, environment?.texture ?? null);
  const compile = (objects: THREE.Object3D) => target.compileAsync(objects, stage.camera, stage.scene);

  let finishRequest: Promise<GunFinish> | null = null;
  const getFinish = () => {
    finishRequest ??= (async () => {
      const sources = [{ scene: gun, url: model }, ...optics.map(({ id: optic, scene }) => ({ scene, url: opticUrl(optic) }))];
      return new GunFinish(
        id,
        rig,
        await Promise.all(sources.map(async ({ scene, url }) =>
          ({ scene, data: own.data(await loadModelFinishData(url)) })
        )),
      );
    })();
    return finishRequest;
  };

  await compile(stage.scene);
  return {
    scene: stage.scene,
    camera: stage.camera,
    wear: async (id) => {
      if (id === DEFAULT_FINISH_ID && !finishRequest) return;
      const finish = await getFinish();
      await finish.wear(id, [rig.root], compile, () => own.texture(getFinishDetailTexture()));
    },
    mount: (sight) => {
      if (optics.length === 0) return;
      const place = optics.findIndex((optic) => optic.id === sight);
      showSight(rig.root, place < 0 ? null : place);
    },
    getSwatchCamera: async () =>
      createSwatchCamera(id, rig.root, (await getFinish()).getReceiverBox(), stage),
    dispose: () => {
      void finishRequest?.then((finish) => finish.dispose());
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

/** The gun ready to draw, kept for a while: another finish is one more draw. */
async function getStage(id: WeaponId): Promise<{ target: THREE.WebGLRenderer; stage: GunStage } | null> {
  const target = getRenderer();
  const request = stages.get(id) ?? createStage(id, target);
  stages.delete(id);
  stages.set(id, request);
  const stage = await request;
  // A file is missing: the next picture tries again.
  if (!stage && stages.get(id) === request) stages.delete(id);
  // Dropped only now: the new gun has taken over the compiled shaders.
  if (stages.size > MAX_STAGES) {
    const [oldest, dropped] = stages.entries().next().value!;
    stages.delete(oldest);
    void dropped.then((built) => built?.dispose());
  }
  return stage ? { target, stage } : null;
}

export function toImageUrl(canvas: HTMLCanvasElement): Promise<string | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null), "image/png");
  });
}

/** Back to the size of the gun pictures, after a picture of another size. */
function sizeForGuns(target: THREE.WebGLRenderer) {
  const size = target.getSize(new THREE.Vector2());
  if (size.x !== WIDTH || size.y !== HEIGHT) target.setSize(WIDTH, HEIGHT, false);
}

async function renderPicture(id: WeaponId, finish: FinishId, sight: SightId): Promise<string | null> {
  const ready = await getStage(id);
  if (!ready) return null;
  const { target, stage } = ready;
  await stage.wear(finish);
  stage.mount(sight);
  sizeForGuns(target);
  target.setScissorTest(false);
  target.setViewport(0, 0, WIDTH, HEIGHT);
  target.render(stage.scene, stage.camera);
  return toImageUrl(target.domElement);
}

async function renderSwatches(id: WeaponId): Promise<string | null> {
  const ready = await getStage(id);
  if (!ready) return null;
  const { target, stage } = ready;
  const camera = await stage.getSwatchCamera();
  stage.mount(getDefaultSight(id));
  sizeForGuns(target);
  target.setScissorTest(false);
  target.clear();
  target.setScissorTest(true);
  for (const [index, finish] of WEAPON_FINISHES.entries()) {
    // Compiles once, for the first painted one.
    await stage.wear(finish.id);
    const x = (index % SWATCH_COLUMNS) * SWATCH_WIDTH;
    // The viewport counts from the bottom, the image from the top.
    const y = HEIGHT - (Math.floor(index / SWATCH_COLUMNS) + 1) * SWATCH_HEIGHT;
    target.setViewport(x, y, SWATCH_WIDTH, SWATCH_HEIGHT);
    target.setScissor(x, y, SWATCH_WIDTH, SWATCH_HEIGHT);
    target.render(stage.scene, camera);
  }
  return toImageUrl(target.domElement);
}

/**
 * One picture at a time, kept by its key; null once the menu is gone. Null, or one `draw` calls
 * `forget` for because a file was missing, is not kept: it is drawn again when it is asked for again.
 */
export function getPicture(key: string, draw: (forget: () => void) => Promise<string | null>): Promise<string | null> {
  let request = pictures.get(key);
  if (request) {
    pictures.delete(key);
  } else {
    // One at a time through the shared renderer.
    const forget = () => {
      if (pictures.get(key) === drawn) pictures.delete(key);
    };
    const drawn: Promise<string | null> = queue
      .then(() => (holders > 0 ? draw(forget) : null))
      .catch((error: unknown) => {
        console.warn(`[Menu] Could not draw the ${key} preview`, error);
        return null;
      })
      .then((url) => {
        if (url === null) forget();
        return url;
      });
    request = drawn;
    queue = drawn;
  }
  pictures.set(key, request);
  if (pictures.size > MAX_PICTURES) {
    const [oldest, dropped] = pictures.entries().next().value!;
    pictures.delete(oldest);
    void dropped.then((url) => url && URL.revokeObjectURL(url));
  }
  return request;
}

/** A picture of the gun in a finish and with a sight (image URL), or null if its model did not load. */
export function getGunThumbnail(id: WeaponId, finish: FinishId, sight: SightId): Promise<string | null> {
  return getPicture(`${id}|${sight}|${finish}`, () => renderPicture(id, finish, sight));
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
