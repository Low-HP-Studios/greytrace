import * as THREE from "three";
import { keepIfLoaded, loadGlbAsset } from "../AssetLoader";
import { shareGeometry } from "../weapons/finishes/gun-finish";
import { getHairStyle, type HairColorId, type HairId } from "./hair-catalog";
import { createHairMaterial, createHairUniforms, type HairUniforms, measureScalp, SCALP_ATTRIBUTE, setHair } from "./hair-shader";
import { type AddMasks, disposeShared } from "./outfit-meshes";
import { plainBoneName, restJoint } from "./rest-pose";

/**
 * The hair of one body: one skinned mesh that hangs on the head bone, in a
 * material of its own, and the paint on the scalp. Like the outfits' meshes it
 * is in the model from the start, empty without locks, so the body's shader
 * patches, the hidden head and the view after V reach it by themselves and a
 * change of hair compiles nothing.
 */

const DIR = "/assets/models/character/hair";
const MESH = "gt-hair";
/** Metres for one step of the bytes in `_under`. */
const PRESS_STEP = 0.00025;

/** One style, fitted to this body. */
export type Locks = {
  full: THREE.BufferGeometry;
  /** For each hat the files know: how far each point goes toward `middle` under it. */
  hats: readonly string[];
  under: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  middle: THREE.Vector3;
  pressed: Map<string, THREE.BufferGeometry>;
};

/** The values of a file's attribute in a buffer that belongs to this body alone, so it can be freed with it. */
function own(from: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number): THREE.BufferAttribute {
  const source = from.array as Float32Array;
  const values = new (source.constructor as Float32ArrayConstructor)(from.count * size);
  const { offset = 0, data } = from as THREE.InterleavedBufferAttribute;
  const stride = data?.stride ?? from.itemSize;
  for (let i = 0; i < from.count; i++) {
    for (let j = 0; j < Math.min(size, from.itemSize); j++) values[i * size + j] = source[i * stride + offset + j];
  }
  return new THREE.BufferAttribute(values, size, from.normalized);
}

export class HairMesh {
  readonly uniforms: HairUniforms;
  private readonly body: "m" | "f";
  private readonly mesh: THREE.SkinnedMesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly nothing: THREE.BufferGeometry;
  /** The head as the body came; the bots of this body draw the same one. */
  private readonly bareHead: THREE.BufferGeometry;
  private readonly locks = new Map<string, Promise<Locks | null>>();
  /** The locks worn now, and the files of the outfit whose hat lies on them. */
  private worn: Locks | null = null;
  private hat: string | null = null;
  /** False until the first hair: up to then the head is bald. */
  started = false;
  private disposed = false;

  /** Adds the empty mesh to a body, behind its own; null for a model without a head of its own. */
  static addTo(model: THREE.Object3D, addMasks: AddMasks): HairMesh | null {
    let head: THREE.SkinnedMesh | null = null;
    let had: THREE.SkinnedMesh | null = null;
    model.traverse((child) => {
      const mesh = child as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      if (mesh.name === MESH) had = mesh;
      else if ((mesh.material as THREE.Material).name === "skin_head") head = mesh;
    });
    return head ? new HairMesh(head, addMasks, had) : null;
  }

  private constructor(
    private readonly head: THREE.SkinnedMesh,
    private readonly addMasks: AddMasks,
    had: THREE.SkinnedMesh | null,
  ) {
    // Which body it is stands in the name of its mesh.
    this.body = head.name.startsWith("gt_f_") ? "f" : "m";
    this.uniforms = createHairUniforms(this.body);
    this.bareHead = head.geometry;
    head.geometry = shareGeometry(this.bareHead);
    head.geometry.setAttribute(SCALP_ATTRIBUTE, measureScalp(this.bareHead.getAttribute("position"), this.body));
    this.nothing = this.createNothing();
    // There already when the same model comes again: SunLight has listed its meshes.
    this.material = had?.material as THREE.MeshStandardMaterial ?? createHairMaterial();
    this.mesh = had ?? new THREE.SkinnedMesh(this.nothing, this.material);
    this.mesh.geometry = this.nothing;
    if (had) return;
    this.mesh.name = MESH;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = head.castShadow;
    this.mesh.receiveShadow = head.receiveShadow;
    this.mesh.position.copy(head.position);
    this.mesh.quaternion.copy(head.quaternion);
    this.mesh.scale.copy(head.scale);
    head.parent?.add(this.mesh);
    this.mesh.bind(head.skeleton, head.bindMatrix);
  }

  /** One triangle without a size, at the head joint, laid out like the locks. */
  private createNothing(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    const { x, y, z } = restJoint(this.head.skeleton, "head");
    const floats = (name: string, ...values: number[]) =>
      geometry.setAttribute(name, new THREE.Float32BufferAttribute([...values, ...values, ...values], values.length));
    floats("position", x, y, z);
    floats("normal", 0, 1, 0);
    floats("gtHairUv", 0, 0);
    floats("gtHairLock", 0, 0, 0, 0);
    floats("gtHairFlow", 0, 1, 0);
    geometry.setIndex([0, 1, 2]);
    this.hang(geometry);
    return geometry;
  }

  /** All of it on the head bone. */
  private hang(geometry: THREE.BufferGeometry): void {
    const { count } = geometry.getAttribute("position");
    const { skeleton } = this.head;
    const bone = Math.max(0, skeleton.bones.findIndex(({ name }) => plainBoneName(name) === "head"));
    const index = new Uint8Array(count * 4);
    const weight = new Uint8Array(count * 4);
    for (let i = 0; i < index.length; i += 4) {
      index[i] = bone;
      weight[i] = 255;
    }
    geometry.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
    geometry.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4, true));
    this.addMasks(geometry, skeleton, true);
  }

  /** Whether a style has a file that `load` has to bring. */
  static needsFile(hair: HairId): boolean {
    return getHairStyle(hair).file !== null;
  }

  /** Gets the locks of a style ready; null without any, or if the file is missing (the next call tries again). */
  async load(hair: HairId): Promise<Locks | null> {
    const { file } = getHairStyle(hair);
    if (!file) return null;
    return this.locks.get(file) ?? keepIfLoaded(this.locks, file, this.make(file));
  }

  private async make(file: string): Promise<Locks | null> {
    const scene = await loadGlbAsset(`${DIR}/gt_${this.body}_hair_${file}.glb`);
    if (this.disposed) return null;
    const mesh = scene?.getObjectByName("hair") as THREE.Mesh | undefined;
    const { middle, hats } = (mesh?.userData ?? {}) as { middle?: number[]; hats?: string[] };
    const from = mesh?.isMesh ? mesh.geometry.attributes : {};
    if (!mesh || !middle || !hats || !from.uv || !from.color || !from._flow || !from._under) {
      console.warn(`[Hair] ${file} is missing or not made for this body (${this.body})`);
      return null;
    }
    const full = new THREE.BufferGeometry();
    full.setAttribute("position", own(from.position, 3));
    full.setAttribute("normal", own(from.normal, 4));
    full.setAttribute("gtHairUv", own(from.uv, 2));
    full.setAttribute("gtHairLock", own(from.color, 4));
    full.setAttribute("gtHairFlow", own(from._flow, 4));
    full.setIndex(Array.from(mesh.geometry.getIndex()?.array ?? []));
    this.hang(full);
    return { full, hats, under: from._under, middle: new THREE.Vector3(...middle), pressed: new Map() };
  }

  /** The locks lying flat under a hat; they share everything but their places with the full ones. */
  private press(locks: Locks, hat: string): THREE.BufferGeometry {
    const at = locks.hats.indexOf(hat);
    if (at < 0) return locks.full;
    const known = locks.pressed.get(hat);
    if (known) return known;
    const position = locks.full.getAttribute("position").clone() as THREE.BufferAttribute;
    const point = new THREE.Vector3();
    const inward = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i);
      inward.subVectors(locks.middle, point).normalize();
      point.addScaledVector(inward, (locks.under.array as Uint8Array)[this.at(locks.under, i) + at] * PRESS_STEP);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    const geometry = shareGeometry(locks.full);
    geometry.setAttribute("position", position);
    locks.pressed.set(hat, geometry);
    return geometry;
  }

  /** Where point `i` of a file's attribute begins. */
  private at(from: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number): number {
    const { offset = 0, data } = from as THREE.InterleavedBufferAttribute;
    return i * (data?.stride ?? from.itemSize) + offset;
  }

  /** From the next frame on. Without its locks a style is only the paint on the scalp. */
  show(locks: Locks | null, hair: HairId, hairColor: HairColorId): void {
    this.started = true;
    this.worn = locks;
    this.lay();
    setHair(this.uniforms, hair, hairColor);
  }

  /** From the next frame on. `hat`: the files of the outfit whose hat is worn over the hair, or null. */
  wearHat(hat: string | null): void {
    this.hat = hat;
    this.lay();
  }

  private lay(): void {
    const { worn, hat } = this;
    this.mesh.geometry = worn ? hat ? this.press(worn, hat) : worn.full : this.nothing;
  }

  dispose(): void {
    this.disposed = true;
    this.mesh.geometry = this.nothing;
    this.uniforms.gtScalpOn.value = 0;
    for (const request of this.locks.values()) {
      void request.then((locks) => {
        if (!locks) return;
        // They share buffers with each other and with nobody else, and all go together.
        for (const geometry of locks.pressed.values()) geometry.dispose();
        locks.full.dispose();
      });
    }
    const head = this.head.geometry;
    this.head.geometry = this.bareHead;
    disposeShared(head, this.bareHead);
    this.nothing.dispose();
    this.material.dispose();
  }
}
