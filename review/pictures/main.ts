/**
 * Draws the still pictures of the gun rack from the game's own models,
 * finishes, sun and sky. Not a page to look at: `scripts/weapons/make-pictures.cjs`
 * opens it without a window and writes the files.
 *
 * - `<gun>.<finish>.webp`: the gun side-on and level, barrel to the right,
 *   without its optic.
 * - `<gun>.<collection>.webp`: the same view of its model in a collection.
 * - `<gun>.irons.webp`: its iron sights, which an optic replaces.
 * - `<gun>.mount.webp`: what carries an optic on a gun without a rail for one.
 * - `opt_<optic>.<finish>.webp`: an optic, to be laid on the gun's mount point.
 * - `<gun>.swatches.webp`: a close-up of the receiver in every finish, in one row.
 *
 * `__viewGun` draws no picture for the game: the normal gun beside its model in the collection.
 */
import * as THREE from "three";
import { loadGlbAsset } from "../../src/game/AssetLoader";
import { type GunPictures, SWATCH_AIM } from "../../src/game/hud/rack/gun-pictures";
import { DAY_ENVIRONMENT } from "../../src/game/scene/day-environment";
import { createSkyEnvironment } from "../../src/game/scene/sky-environment";
import { WEAPON_IDS, type WeaponId } from "../../src/game/weapons/catalog";
import { compileAhead } from "../../src/game/scene/runtime/compile-ahead";
import { GunLookMotion } from "../../src/game/scene/runtime/gun-look";
import { getGunLook } from "../../src/game/weapons/collections";
import { COLLECTION_FINISHES, WEAPON_FINISHES } from "../../src/game/weapons/finishes/catalog";
import {
  type FinishSource,
  GunFinish,
  loadModelFinishData,
} from "../../src/game/weapons/finishes/gun-finish";
import { buildGunRig, type GunRig } from "../../src/game/weapons/gun-rig";

/** Widest picture, and the most pixels a metre of gun gets (the pistols). */
const MAX_WIDTH = 932;
const MAX_GUN_SCALE = 2600;
const OPTIC_SCALE = 1500;
/** Empty pixels round the gun, so its edges can fade. */
const BORDER = 4;
/** Every picture is drawn this many times too large, then made smaller. */
const OVERSAMPLE = 2;
const QUALITY = 0.86;
/** The cells are dark: more sky, and a cool light on the edges, than the range has. */
const SKY_BOOST = 1.75;
const RIM_INTENSITY = 3;

const SWATCH_WIDTH = 132;
const SWATCH_HEIGHT = 96;
/** A swatch shows this many receiver heights of the gun, within the limits (metres). */
const SWATCH_ZOOM = 1.5;
const SWATCH_MIN_HEIGHT_M = 0.05;
const SWATCH_MAX_HEIGHT_M = 0.095;

type Save = (name: string, base64: string) => Promise<void>;
type ManifestEntry = { model: string; optic: string | null };

const opticName = (url: string) => /gt_opt_([^/]+)\.glb$/.exec(url)![1];

const isFoldingSight = (object: THREE.Object3D) => {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (/^part_sight_(rear|front)/.test(node.name)) return true;
  }
  return false;
};

const MOUNT_PART = "part_optic_mount";

const isShown = (mesh: THREE.Mesh) => {
  let visible = mesh.visible;
  mesh.traverseAncestors((node) => (visible &&= node.visible));
  return visible;
};

function meshesUnder(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
}

function createRenderer() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = DAY_ENVIRONMENT.lighting.exposure;
  return { renderer, sky: createSkyEnvironment(renderer).texture };
}

function lightScene(root: THREE.Object3D, sky: THREE.Texture) {
  const { lighting } = DAY_ENVIRONMENT;
  const scene = new THREE.Scene();
  scene.environment = sky;
  scene.environmentIntensity = lighting.environmentIntensity * SKY_BOOST;
  scene.environmentRotation.y = -Math.PI / 2;
  scene.add(
    new THREE.HemisphereLight(lighting.skyLight, lighting.groundLight, lighting.hemisphereIntensity * 1.2),
  );
  const sun = new THREE.DirectionalLight(lighting.sunColor, lighting.sunIntensity * 1.05);
  sun.position.set(-2.2, 2.6, 0.9);
  const rim = new THREE.DirectionalLight(lighting.skyLight, RIM_INTENSITY);
  rim.position.set(1.4, 2.2, -1);
  // Seen from -X the barrel points right. A little turn and roll shows the top edge.
  const holder = new THREE.Group();
  holder.rotation.set(0, -0.1, -0.14);
  holder.add(root);
  scene.add(sun, rim, holder);
  scene.updateMatrixWorld(true);
  return scene;
}

function boundsOf(meshes: readonly THREE.Mesh[]) {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute("position");
    for (let i = 0; i < position.count; i += 1) {
      box.expandByPoint(point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
    }
  }
  return box;
}

/** A flat view along +X: right is +Z, up is +Y. */
class View {
  readonly camera: THREE.OrthographicCamera;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly scale: number,
    private readonly z: number,
    private readonly y: number,
  ) {
    const halfW = width / scale / 2;
    const halfH = height / scale / 2;
    this.camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.01, 20);
    this.camera.position.set(-5, y, z);
    this.camera.lookAt(0, y, z);
    this.camera.updateMatrixWorld(true);
  }

  static round(box: THREE.Box3, scale: number) {
    const size = box.getSize(new THREE.Vector3());
    return new View(
      Math.ceil(size.z * scale) + BORDER * 2,
      Math.ceil(size.y * scale) + BORDER * 2,
      scale,
      (box.max.z + box.min.z) / 2,
      (box.max.y + box.min.y) / 2,
    );
  }

  /** Where a point of the scene lies in the picture. */
  pixel(point: THREE.Vector3): [number, number] {
    const round = (value: number) => Math.round(value * 10) / 10;
    return [
      round((point.z - this.z) * this.scale + this.width / 2),
      round(this.height / 2 - (point.y - this.y) * this.scale),
    ];
  }
}

/** `only`: nothing but the pictures of these guns in the collections; null: everything. */
async function drawAll(save: Save, only: WeaponId[] | null = null): Promise<GunPictures> {
  const { renderer, sky } = createRenderer();
  const manifest = await fetch("/assets/weapons/weapons.json").then((response) => response.json()) as
    Record<WeaponId, ManifestEntry>;
  const finishes = WEAPON_FINISHES.map((finish) => finish.id);

  const paint = document.createElement("canvas");
  const paper = paint.getContext("2d")!;
  /** The scene as the view sees it, at `x` on the paper. */
  const draw = (scene: THREE.Scene, view: View, x = 0) => {
    renderer.setSize(view.width * OVERSAMPLE, view.height * OVERSAMPLE, false);
    renderer.render(scene, view.camera);
    paper.imageSmoothingQuality = "high";
    paper.drawImage(renderer.domElement, x, 0, view.width, view.height);
  };
  const newPaper = (width: number, height: number) => {
    paint.width = width;
    paint.height = height;
  };
  const savePaper = async (name: string) => {
    const blob = await new Promise<Blob | null>((resolve) => paint.toBlob(resolve, "image/webp", QUALITY));
    const url = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsDataURL(blob!);
    });
    await save(`${name}.webp`, url.slice(url.indexOf(",") + 1));
  };

  const load = async (gunUrl: string, opticUrl: string | null) => {
    const [gun, optic] = await Promise.all([loadGlbAsset(gunUrl), opticUrl ? loadGlbAsset(opticUrl) : null]);
    if (!gun || (opticUrl && !optic)) throw new Error(`Could not load ${gun ? opticUrl : gunUrl}`);
    const rig = buildGunRig(gun, optic ? [{ scene: optic }] : []);
    const sources: FinishSource[] = [{ scene: gun, data: await loadModelFinishData(gunUrl) }];
    if (optic && opticUrl) sources.push({ scene: optic, data: await loadModelFinishData(opticUrl) });
    return { rig, sources };
  };
  const wearer = (id: WeaponId, rig: GunRig, sources: FinishSource[], scene: THREE.Scene, camera: THREE.Camera) => {
    const finish = new GunFinish(id, rig, sources);
    return {
      finish,
      wear: (name: typeof finishes[number]) =>
        finish.wear(name, [rig.root], (objects) => compileAhead(renderer, objects, camera, scene)),
    };
  };

  const pictures: GunPictures = { guns: {}, optics: {} } as GunPictures;

  for (const id of only ?? WEAPON_IDS) {
    const { model, optic } = manifest[id];
    const { rig, sources } = await load(model, null);
    // Some ride on the slide, which is not in their picture.
    for (const name of ["part_sight_rear", "part_sight_front"]) {
      const sight = rig.root.getObjectByName(name);
      if (sight) rig.root.attach(sight);
    }
    const scene = lightScene(rig.root, sky);
    const shown = meshesUnder(rig.root).filter(isShown);
    const carrier = rig.root.getObjectByName(MOUNT_PART);
    const irons = shown.filter(isFoldingSight);
    const rest = shown.filter((mesh) => !irons.includes(mesh));
    const box = boundsOf(shown);
    const view = View.round(box, Math.min(MAX_WIDTH / (box.max.z - box.min.z), MAX_GUN_SCALE));
    const { finish, wear } = wearer(id, rig, sources, scene, view.camera);

    const mount = rig.root.getObjectByName("socket_optic")?.getWorldPosition(new THREE.Vector3());
    pictures.guns[id] = {
      width: view.width,
      height: view.height,
      scale: Math.round(view.scale * 10) / 10,
      mount: mount ? view.pixel(mount) : null,
      optic: optic && opticName(optic),
      irons: irons.length > 0,
      carrier: carrier !== undefined,
    };

    for (const { id: collection } of COLLECTION_FINISHES) {
      const look = getGunLook(id, collection);
      const model = look && await loadGlbAsset(look.model);
      if (!model) continue;
      const other = buildGunRig(model);
      const lit = new GunLookMotion(look, other.root, new THREE.Group());
      lit.show();
      const pose = lightScene(other.root, sky);
      for (const mesh of meshesUnder(other.root).filter(isFoldingSight)) mesh.visible = false;
      newPaper(view.width, view.height);
      // As large and in the same place as the normal gun: the sights are laid on both.
      draw(pose, view);
      await savePaper(`${id}.${collection}`);
    }
    if (only) continue;

    const receiver = finish.getReceiverBox();
    const aim = receiver.getCenter(new THREE.Vector3());
    const own = SWATCH_AIM[id];
    if (own) aim.set(aim.x, own[0], own[1]);
    aim.applyMatrix4(rig.root.matrixWorld);
    const swatchHeight = THREE.MathUtils.clamp(
      (receiver.max.y - receiver.min.y) * SWATCH_ZOOM,
      SWATCH_MIN_HEIGHT_M,
      SWATCH_MAX_HEIGHT_M,
    );
    const closeUp = new View(SWATCH_WIDTH, SWATCH_HEIGHT, SWATCH_HEIGHT / swatchHeight, aim.z, aim.y);

    for (const mesh of irons) mesh.visible = false;
    newPaper(SWATCH_WIDTH * finishes.length, SWATCH_HEIGHT);
    for (const [index, name] of finishes.entries()) {
      await wear(name);
      draw(scene, closeUp, index * SWATCH_WIDTH);
    }
    await savePaper(`${id}.swatches`);
    for (const name of finishes) {
      await wear(name);
      newPaper(view.width, view.height);
      draw(scene, view);
      await savePaper(`${id}.${name}`);
    }
    if (irons.length > 0) {
      for (const mesh of irons) mesh.visible = true;
      for (const mesh of rest) mesh.visible = false;
      newPaper(view.width, view.height);
      draw(scene, view);
      await savePaper(`${id}.irons`);
    }
    if (carrier) {
      for (const mesh of [...irons, ...rest]) mesh.visible = false;
      carrier.visible = true;
      newPaper(view.width, view.height);
      draw(scene, view);
      await savePaper(`${id}.mount`);
    }
  }

  if (only) return pictures;
  // The optics are drawn on the Arc's mount: that part is the same on every gun.
  const opticUrls = new Set(Object.values(manifest).flatMap(({ optic }) => (optic ? [optic] : [])));
  for (const url of opticUrls) {
    const name = opticName(url);
    const { rig, sources } = await load(manifest.arc.model, url);
    const scene = lightScene(rig.root, sky);
    const body = rig.opticBody.filter((object): object is THREE.Mesh => (object as THREE.Mesh).isMesh);
    for (const mesh of meshesUnder(rig.root)) mesh.visible = body.includes(mesh);
    const view = View.round(boundsOf(body), OPTIC_SCALE);
    const { wear } = wearer("arc", rig, sources, scene, view.camera);
    pictures.optics[name] = {
      width: view.width,
      height: view.height,
      scale: view.scale,
      mount: view.pixel(rig.root.getObjectByName("socket_optic")!.getWorldPosition(new THREE.Vector3())),
    };
    for (const finish of [...finishes, ...COLLECTION_FINISHES.map((entry) => entry.id)]) {
      await wear(finish);
      newPaper(view.width, view.height);
      draw(scene, view);
      await savePaper(`opt_${name}.${finish}`);
    }
  }
  return pictures;
}

/** Where the views look from: left of the gun, above it, along the barrel, in lengths of the gun. */
const VIEWS: readonly (readonly [text: string, from: readonly [number, number, number]])[] = [
  ["left", [2.6, 0.15, 0]],
  ["right", [-2.6, 0.15, 0]],
  ["from the shoulder", [0.75, 0.9, -1.9]],
  ["left, from the front", [1.5, 0.35, 2]],
  ["right, from below", [-1.7, -1, 1.2]],
  ["top", [0.01, 2.6, 0]],
];
const VIEW_WIDTH = 1000;
const VIEW_HEIGHT = 400;

/** One row for each view: the normal gun, then its model in the collection. */
async function viewGun(id: WeaponId, collection = "strake"): Promise<string> {
  const { renderer, sky } = createRenderer();
  renderer.setSize(VIEW_WIDTH, VIEW_HEIGHT, false);
  renderer.setClearColor(0x59636f, 1);
  const paper = Object.assign(document.createElement("canvas"), { width: VIEW_WIDTH * 2, height: VIEW_HEIGHT * VIEWS.length });
  const pen = paper.getContext("2d")!;
  pen.font = "bold 24px sans-serif";
  pen.fillStyle = "#ffffff";
  const urls = [`/assets/weapons/gt_wpn_${id}.glb`, `/assets/weapons/${collection}/gt_wpn_${id}_${collection}.glb`];
  for (const [column, url] of urls.entries()) {
    const model = await loadGlbAsset(url);
    if (!model) throw new Error(`Could not load ${url}`);
    const { root } = buildGunRig(model);
    const scene = lightScene(root, sky);
    scene.environmentIntensity = DAY_ENVIRONMENT.lighting.environmentIntensity;
    root.parent!.rotation.set(0, 0, 0);
    // As the player has it: full, and nothing open.
    root.traverse((object) => { if (object.name === "skin_light_in") object.visible = false; });
    scene.updateMatrixWorld(true);
    const box = boundsOf(meshesUnder(root).filter(isShown));
    const middle = box.getCenter(new THREE.Vector3());
    const length = box.max.z - box.min.z;
    const camera = new THREE.PerspectiveCamera(16, VIEW_WIDTH / VIEW_HEIGHT, 0.01, 20);
    for (const [row, [text, [left, up, along]]] of VIEWS.entries()) {
      camera.position.set(left, up, along).multiplyScalar(length * 0.62).add(middle);
      camera.lookAt(middle);
      renderer.render(scene, camera);
      pen.drawImage(renderer.domElement, column * VIEW_WIDTH, row * VIEW_HEIGHT);
      pen.fillText(`${column === 0 ? id : collection}: ${text}`, column * VIEW_WIDTH + 14, row * VIEW_HEIGHT + 32);
    }
  }
  return paper.toDataURL("image/png");
}

declare global {
  interface Window {
    __viewGun?: (id: WeaponId) => Promise<string>;
    __drawGunPictures?: (save: Save, only?: WeaponId[] | null) => Promise<GunPictures>;
  }
}

window.__drawGunPictures = drawAll;
window.__viewGun = viewGun;
