import * as THREE from "three";
import { keepIfLoaded, loadGlbAsset } from "../AssetLoader";
import { trackAssetLoad } from "../load-progress";
import { readBitmap } from "../phone/files";
import { loadForPhone } from "../phone/load-for-phone";
import { isPhone } from "../phone/phone-profile";
import { shareGeometry } from "../weapons/finishes/gun-finish";
import type { Outfit } from "./catalog";
import { plainBoneName, restJoint } from "./rest-pose";

/**
 * The outfits that have a shape of their own, worn by one body: two skinned
 * meshes on its bones, the clothes and the hat, in one material.
 *
 * Both meshes are in the model from the start, also in the T-shirt: so the
 * body's shader patches (fp-body.ts, cloth-paint.ts) reach them by themselves,
 * and their program is built and drawn once with the body's. Putting an outfit
 * on only swaps geometry and one picture, and hides the skin under it.
 */

const DIR = "/assets/models/character/outfits";
const CLOTHES = "gt-clothes";
const HAT = "gt-hat";
/** Of the body, by material name: what an outfit covers whole. */
const COVERED = new Set(["cloth_base_top", "cloth_base_bottom", "skin_legs", "skin_feet"]);
const LEGS = "skin_legs";

/** One outfit, ready to be shown on this body. */
type Shape = {
  clothes: THREE.BufferGeometry;
  hat: THREE.BufferGeometry;
  /** The arms without the skin under the sleeves. */
  arms: THREE.BufferGeometry;
  picture: THREE.Texture;
  /** The body's own legs show, in their leggings. */
  leggings: boolean;
};

const pictures = new Map<string, Promise<ImageBitmap | null>>();

/** The normal picture, decoded beside the game; the same for both bodies. */
function loadPicture(files: string): Promise<ImageBitmap | null> {
  const known = pictures.get(files);
  if (known) return known;
  const loader = new THREE.ImageBitmapLoader();
  const options = { imageOrientation: "none", premultiplyAlpha: "none", colorSpaceConversion: "none" } as const;
  loader.setOptions(options);
  return keepIfLoaded(pictures, files, trackAssetLoad(
    loadForPhone(`${DIR}/${files}.webp`, (file) => isPhone ? readBitmap(file, options) : loader.loadAsync(file)).catch(() => null),
  ));
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** One triangle without a size, on the hips, laid out like the outfits' own geometry. */
function createNothing(skeleton: THREE.Skeleton): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const hips = Math.max(0, skeleton.bones.findIndex(({ name }) => plainBoneName(name) === "hips"));
  const { x, y, z } = restJoint(skeleton, "hips");
  const floats = (name: string, ...values: number[]) =>
    geometry.setAttribute(name, new THREE.Float32BufferAttribute([...values, ...values, ...values], values.length));
  floats("position", x, y, z);
  floats("normal", 0, 1, 0);
  floats("uv", 0, 0);
  floats("gtZone", 0);
  floats("skinWeight", 1, 0, 0, 0);
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([hips, 0, 0, 0, hips, 0, 0, 0, hips, 0, 0, 0], 4));
  geometry.setIndex([0, 1, 2]);
  return geometry;
}

/** A mesh of an outfit file, on the bones of `skeleton`; null if it has a bone the body does not. */
function fitToBody(source: THREE.SkinnedMesh, skeleton: THREE.Skeleton): THREE.BufferGeometry | null {
  const bones = source.skeleton.bones.map(({ name }) =>
    skeleton.bones.findIndex((bone) => plainBoneName(bone.name) === plainBoneName(name)));
  const color = source.geometry.getAttribute("color");
  if (bones.includes(-1) || !color) return null;
  const geometry = shareGeometry(source.geometry);
  const from = source.geometry.getAttribute("skinIndex");
  const index = new Uint16Array(from.count * 4);
  const zone = new Float32Array(from.count);
  for (let i = 0; i < from.count; i++) {
    for (let j = 0; j < 4; j++) index[i * 4 + j] = bones[from.getComponent(i, j)];
    zone[i] = Math.round(color.getX(i) * 8);
  }
  geometry.deleteAttribute("color");
  geometry.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
  geometry.setAttribute("gtZone", new THREE.BufferAttribute(zone, 1));
  return geometry;
}

/** The body's arms without the triangles above the sleeve's end, `coversTo` metres above the elbow. Shares all points. */
function cutArms(arms: THREE.BufferGeometry, skeleton: THREE.Skeleton, coversTo: number): THREE.BufferGeometry {
  const shoulder = restJoint(skeleton, "leftarm");
  const along = restJoint(skeleton, "leftforearm").sub(shoulder);
  const end = along.length() - coversTo;
  along.normalize();
  const position = arms.getAttribute("position");
  const at = new THREE.Vector3();
  const covered = Array.from({ length: position.count }, (_, i) => {
    at.fromBufferAttribute(position, i);
    at.x = Math.abs(at.x);
    return at.sub(shoulder).dot(along) < end;
  });
  const index = arms.getIndex();
  const kept: number[] = [];
  for (let i = 0; i < (index ?? position).count; i += 3) {
    const triangle = [i, i + 1, i + 2].map((k) => index ? index.getX(k) : k);
    if (!triangle.every((point) => covered[point])) kept.push(...triangle);
  }
  const cut = shareGeometry(arms);
  cut.setIndex(kept);
  return cut;
}

/** Frees a geometry without the buffers it shares with `owner`, which is still drawn. */
export function disposeShared(geometry: THREE.BufferGeometry, owner: THREE.BufferGeometry) {
  if (geometry.index === owner.index) geometry.setIndex(null);
  for (const name of Object.keys(geometry.attributes)) {
    if (geometry.attributes[name] === owner.attributes[name]) geometry.deleteAttribute(name);
  }
  geometry.dispose();
}

/** `onHead`: all of it goes with the head in first person, also what lies on the shoulders. */
export type AddMasks = (geometry: THREE.BufferGeometry, skeleton: THREE.Skeleton, onHead?: boolean) => void;

export class OutfitMeshes {
  private readonly arms: THREE.SkinnedMesh | null;
  /** The arms as the body came; the bots of this body draw the same ones. */
  private readonly wholeArms: THREE.BufferGeometry | null;
  private readonly clothes: THREE.SkinnedMesh;
  private readonly hat: THREE.SkinnedMesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly nothing: THREE.BufferGeometry;
  private readonly flat: THREE.DataTexture;
  private readonly shapes = new Map<string, Promise<Shape | null>>();
  private disposed = false;

  /**
   * Adds the two empty meshes to a body, behind its own; null for a model
   * without a skinned mesh. `addMasks` gives a geometry what the body's shaders
   * need at each point (fp-body.ts).
   */
  static addTo(model: THREE.Object3D, addMasks: AddMasks): OutfitMeshes | null {
    const meshes: THREE.SkinnedMesh[] = [];
    model.traverse((child) => {
      if ((child as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(child as THREE.SkinnedMesh);
    });
    const body = meshes.filter(({ name }) => name !== CLOTHES && name !== HAT);
    if (body.length === 0) return null;
    // There already when the same model comes again: SunLight has listed its meshes.
    const had = (name: string) => meshes.find((mesh) => mesh.name === name);
    return new OutfitMeshes(body, addMasks, had(CLOTHES), had(HAT));
  }

  private constructor(
    private readonly body: readonly THREE.SkinnedMesh[],
    private readonly addMasks: AddMasks,
    clothes?: THREE.SkinnedMesh,
    hat?: THREE.SkinnedMesh,
  ) {
    const [first] = body;
    this.arms = body.find(({ material }) => (material as THREE.Material).name === "skin_arms") ?? null;
    this.wholeArms = this.arms?.geometry ?? null;
    this.nothing = createNothing(first.skeleton);
    this.flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    this.flat.needsUpdate = true;
    this.material = clothes?.material as THREE.MeshStandardMaterial ?? new THREE.MeshStandardMaterial({ metalness: 0 });
    this.material.name = "outfit";
    // One can look up into a trouser leg or a sleeve: without its far side the sand shows through.
    // The shadow is still made by the far side alone, as with every other cloth.
    this.material.side = THREE.DoubleSide;
    this.material.shadowSide = THREE.BackSide;
    const add = (name: string) => {
      const mesh = new THREE.SkinnedMesh(this.nothing, this.material);
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      mesh.position.copy(first.position);
      mesh.quaternion.copy(first.quaternion);
      mesh.scale.copy(first.scale);
      first.parent?.add(mesh);
      mesh.bind(first.skeleton, first.bindMatrix);
      return mesh;
    };
    this.clothes = clothes ?? add(CLOTHES);
    this.hat = hat ?? add(HAT);
    this.show(null, false);
  }

  /**
   * Gets an outfit ready; null if a file is missing (the next call tries again). With `gl` its picture is
   * on the graphics card before this ends, in frames before the change.
   */
  async load(outfit: Outfit, gl?: THREE.WebGLRenderer): Promise<Shape | null> {
    const { files } = outfit;
    if (!files) return null;
    const known = this.shapes.get(files);
    if (known) return known;
    const request = this.make(files, outfit).then(async (shape) => {
      if (shape && gl && !this.disposed) {
        gl.initTexture(shape.picture);
        await nextFrame();
        await nextFrame();
      }
      return shape;
    });
    return keepIfLoaded(this.shapes, files, request);
  }

  private async make(files: string, { coversTo, leggings = false }: Outfit): Promise<Shape | null> {
    // Each body has its own file; which one it is stands in the name of its mesh.
    const which = this.body[0].name.startsWith("gt_f_") ? "f" : "m";
    const [scene, image] = await Promise.all([
      loadGlbAsset(`${DIR}/gt_${which}_outfit_${files}.glb`),
      loadPicture(files),
    ]);
    if (this.disposed) return null;
    const { skeleton } = this.body[0];
    const part = (name: string) => {
      const mesh = scene?.getObjectByName(name) as THREE.SkinnedMesh | undefined;
      return mesh?.isSkinnedMesh ? fitToBody(mesh, skeleton) : null;
    };
    const clothes = part("clothes");
    const hat = part("hat");
    if (!clothes || !hat || !image || !this.wholeArms) {
      console.warn(`[Outfits] ${files} is missing or does not fit the body (${which})`);
      return null;
    }
    this.addMasks(clothes, skeleton);
    this.addMasks(hat, skeleton, true);
    const picture = new THREE.Texture(image);
    picture.flipY = false;
    picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
    picture.anisotropy = 4;
    picture.needsUpdate = true;
    return { clothes, hat, picture, leggings, arms: cutArms(this.wholeArms, skeleton, coversTo) };
  }

  /** From the next frame on; null puts the body's own clothes back. */
  show(shape: Shape | null, hat: boolean): void {
    this.clothes.geometry = shape?.clothes ?? this.nothing;
    this.hat.geometry = shape?.hat ?? this.nothing;
    this.hat.visible = shape !== null && hat;
    this.material.normalMap = shape?.picture ?? this.flat;
    if (this.arms && this.wholeArms) this.arms.geometry = shape?.arms ?? this.wholeArms;
    for (const mesh of this.body) {
      const { name } = mesh.material as THREE.Material;
      if (COVERED.has(name)) mesh.visible = !shape || (shape.leggings && name === LEGS);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.show(null, false);
    for (const request of this.shapes.values()) {
      void request.then((shape) => {
        if (!shape) return;
        shape.clothes.dispose();
        shape.hat.dispose();
        shape.picture.dispose();
        if (this.wholeArms) disposeShared(shape.arms, this.wholeArms);
      });
    }
    this.nothing.dispose();
    this.flat.dispose();
    this.material.dispose();
  }
}
