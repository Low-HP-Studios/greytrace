import * as THREE from "three";
import { readBitmap, readJson } from "../../phone/files";
import { loadForPhone } from "../../phone/load-for-phone";
import { isPhone } from "../../phone/phone-profile";
import type { GunRig } from "../gun-rig";
import type { WeaponId } from "../catalog";
import { DEFAULT_FINISH_ID, type FinishId, GUN_BANDS } from "./catalog";
import { getFinishDetailTexture } from "./detail-texture";
import {
  addFinishShader,
  createFinishUniforms,
  type FinishUniforms,
  setFinishUniforms,
} from "./finish-shader";
import { FINISH_ZONES } from "./zones";

/**
 * Loads what a finish needs to know about a gun or optic model and puts the
 * finish shader on a built gun rig. The model files themselves know nothing
 * about finishes; without finish data (or when a model no longer matches it)
 * the gun simply keeps its factory look.
 *
 * The finish shader takes several times longer to compile than the plain gun
 * material, so a gun keeps its own material until it first wears a finish.
 */

const FINISH_DIR = "/assets/weapons/finishes";
/** Patterns are drawn full size on guns this long, and finer on shorter ones. */
const FULL_SCALE_LENGTH_MM = 480;

const SHELL_ZONE = FINISH_ZONES.indexOf("shell");

/** Per mesh: [zone, vertex count, zone, vertex count, ...]. */
type MeshZones = Record<string, number[]>;

/** One model in zones.json. */
type ModelZones = {
  meshes: MeshZones;
  /** Guns only: rear and front end of the receiver along the barrel, mm. */
  receiver?: [number, number];
};

export type ModelFinishData = ModelZones & {
  /** Distance to the nearest outer edge, in the model's UV layout. */
  edge: THREE.Texture;
};

/** A loaded model file with its finish data, as the rig was built from it. */
export type FinishSource = { scene: THREE.Object3D; data: ModelFinishData | null };

/** Compiles the materials under `objects` for the scene they will be drawn in. */
export type CompileAhead = (objects: THREE.Object3D) => Promise<unknown>;

let zonesRequest: Promise<Record<string, ModelZones> | null> | null = null;
const dataRequests = new Map<string, Promise<ModelFinishData | null>>();

async function loadEdgeMap(url: string): Promise<THREE.Texture | null> {
  const loader = new THREE.ImageBitmapLoader();
  const options = { imageOrientation: "none", premultiplyAlpha: "none", colorSpaceConversion: "none" } as const;
  loader.setOptions(options);
  const image = await (isPhone ? readBitmap(url, options) : loader.loadAsync(url));
  if (!image) return null;
  const texture = new THREE.Texture(image);
  texture.format = THREE.RedFormat;
  texture.flipY = false;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Finish data of a model, by its file name; loaded once. Null if there is none. */
export function loadModelFinishData(modelUrl: string): Promise<ModelFinishData | null> {
  const model = /([^/]+)\.glb$/.exec(modelUrl)?.[1] ?? modelUrl;
  let request = dataRequests.get(model);
  if (!request) {
    request = (async () => {
      zonesRequest ??= readJson<Record<string, ModelZones>>(`${FINISH_DIR}/zones.json`);
      const [all, edge] = await Promise.all([
        zonesRequest,
        loadForPhone(`${FINISH_DIR}/${model.replace(/^gt_/, "gt_fin_")}.webp`, loadEdgeMap),
      ]);
      // On a phone a line that was gone for a moment is no reason to be without finishes for good.
      if (!all) zonesRequest = null;
      if (isPhone && !(all && edge)) dataRequests.delete(model);
      const zones = all?.[model];
      return zones && edge ? { ...zones, edge } : null;
    })().catch((error: unknown) => {
      console.warn(`[Finishes] No finish data for ${model}`, error);
      return null;
    });
    dataRequests.set(model, request);
  }
  return request;
}

/** The mesh's rest position in the gun (mm) and its zone, per vertex. */
function buildFinishAttribute(
  geometry: THREE.BufferGeometry,
  toGun: THREE.Matrix4,
  runs: number[],
): THREE.BufferAttribute | null {
  const position = geometry.getAttribute("position");
  let total = 0;
  for (let i = 1; i < runs.length; i += 2) total += runs[i];
  if (total !== position.count) return null;
  const values = new Float32Array(position.count * 4);
  const point = new THREE.Vector3();
  let vertex = 0;
  for (let i = 0; i < runs.length; i += 2) {
    for (const end = vertex + runs[i + 1]; vertex < end; vertex += 1) {
      point.fromBufferAttribute(position, vertex).applyMatrix4(toGun).multiplyScalar(1000);
      point.toArray(values, vertex * 4);
      values[vertex * 4 + 3] = runs[i];
    }
  }
  return new THREE.BufferAttribute(values, 4);
}

/** A new geometry that shares every buffer with `source`. */
export function shareGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(source.index);
  for (const name of Object.keys(source.attributes)) {
    geometry.setAttribute(name, source.attributes[name]);
  }
  for (const { start, count, materialIndex } of source.groups) {
    geometry.addGroup(start, count, materialIndex);
  }
  geometry.boundingBox = source.boundingBox;
  geometry.boundingSphere = source.boundingSphere;
  return geometry;
}

/** A copy that keeps an earlier shader patch (the view model's): clone() leaves it behind. */
export function cloneWithShader(source: THREE.Material): THREE.Material {
  const material = source.clone();
  if (Object.prototype.hasOwnProperty.call(source, "onBeforeCompile")) {
    material.onBeforeCompile = source.onBeforeCompile;
    material.customProgramCacheKey = source.customProgramCacheKey;
  }
  return material;
}

export class GunFinish {
  private readonly uniforms: FinishUniforms;
  private readonly edges = new Map<THREE.BufferGeometry, THREE.Texture>();
  private readonly materials: THREE.Material[] = [];
  /** Rear and front end of the receiver along the barrel, mm. */
  private receiver: readonly [number, number] = [-Infinity, Infinity];
  private current: FinishId = DEFAULT_FINISH_ID;
  private dressing: Promise<void> | null = null;
  private changes: Promise<{ mesh: THREE.Mesh; material: THREE.Material }[]> | null = null;

  /**
   * Call right after buildGunRig, before the rig is moved or cloned: the
   * parts must be at rest. The first source is the gun itself.
   */
  constructor(private readonly gun: WeaponId, rig: GunRig, sources: readonly FinishSource[]) {
    this.uniforms = createFinishUniforms(DEFAULT_FINISH_ID, gun);
    const bands = GUN_BANDS[gun];
    if (bands?.front !== undefined) this.uniforms.uFinBandFront.value = bands.front;
    // The rig shares its vertex buffers with the cached models: find each mesh's data by them.
    const known = new Map<unknown, { runs: number[]; data: ModelFinishData }>();
    for (const { scene, data } of sources) {
      if (!data) continue;
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        const runs = mesh.isMesh ? data.meshes[mesh.name] : undefined;
        if (runs) known.set(mesh.geometry.getAttribute("position"), { runs, data });
      });
    }
    const box = new THREE.Box3();
    const toGun = new THREE.Matrix4();
    const rootInverse = new THREE.Matrix4().copy(rig.root.matrixWorld).invert();
    rig.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      const entry = mesh.isMesh ? known.get(mesh.geometry.getAttribute("position")) : undefined;
      if (!entry) return;
      toGun.multiplyMatrices(rootInverse, mesh.matrixWorld);
      const attribute = buildFinishAttribute(mesh.geometry, toGun, entry.runs);
      if (!attribute) {
        console.warn(`[Finishes] ${mesh.name} does not match its finish data: factory look only`);
        return;
      }
      const geometry = shareGeometry(mesh.geometry);
      geometry.setAttribute("gtFinish", attribute);
      mesh.geometry = geometry;
      this.edges.set(geometry, entry.data.edge);
      box.union(new THREE.Box3().setFromBufferAttribute(attribute));
    });
    if (!box.isEmpty()) {
      const length = box.max.z - box.min.z;
      const receiver = sources[0]?.data?.receiver ?? [box.min.z, box.max.z];
      this.receiver = receiver;
      this.uniforms.uFinBox.value.set(
        box.min.z,
        length,
        THREE.MathUtils.clamp(length / FULL_SCALE_LENGTH_MM, 0.5, 1),
        bands?.middle ?? (receiver[0] + receiver[1]) / 2,
      );
    }
  }

  /**
   * The box round the painted shell of the receiver, in gun space (metres):
   * where a finish shows best. Stocks and shrouds that share the zone are left
   * out. Empty without finish data.
   */
  getReceiverBox(): THREE.Box3 {
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    const [rear, front] = this.receiver;
    for (const geometry of this.edges.keys()) {
      const values = geometry.getAttribute("gtFinish");
      for (let i = 0; i < values.count; i += 1) {
        if (values.getW(i) !== SHELL_ZONE) continue;
        point.fromBufferAttribute(values, i);
        if (point.z >= rear && point.z <= front) box.expandByPoint(point);
      }
    }
    if (!box.isEmpty()) {
      box.min.multiplyScalar(0.001);
      box.max.multiplyScalar(0.001);
    }
    return box;
  }

  /**
   * Shows a finish on every instance of the gun in `roots`. The first finish
   * compiles its shader in the background and appears when that is done; from
   * then on a change costs nothing and shows in the next frame.
   */
  wear(
    id: FinishId,
    roots: readonly THREE.Object3D[],
    compile: CompileAhead,
    getDetail: () => THREE.Texture = getFinishDetailTexture,
  ): Promise<void> {
    if (this.current !== id) {
      this.current = id;
      setFinishUniforms(this.uniforms, id, this.gun);
    }
    if (!this.dressing) {
      if (id === DEFAULT_FINISH_ID || this.edges.size === 0) return Promise.resolve();
      this.uniforms.uFinDetail.value = getDetail();
      this.dressing = this.dress(roots, compile);
    }
    return this.dressing;
  }

  /** Builds the shader before the first finish is picked, so that it shows at once. Nothing changes in the picture. */
  async prepare(
    roots: readonly THREE.Object3D[],
    compile: CompileAhead,
    getDetail: () => THREE.Texture = getFinishDetailTexture,
  ): Promise<void> {
    if (this.changes || this.edges.size === 0) return;
    this.uniforms.uFinDetail.value = getDetail();
    this.changes = this.build(roots, compile);
    await this.changes;
  }

  private async dress(roots: readonly THREE.Object3D[], compile: CompileAhead) {
    this.changes ??= this.build(roots, compile);
    for (const { mesh, material } of await this.changes) mesh.material = material;
  }

  private async build(roots: readonly THREE.Object3D[], compile: CompileAhead) {
    const dressed = new Map<THREE.Material, THREE.Material>();
    const changes: { mesh: THREE.Mesh; material: THREE.Material }[] = [];
    const standIns = new THREE.Group();
    for (const root of roots) {
      root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        const edge = mesh.isMesh ? this.edges.get(mesh.geometry) : undefined;
        if (!edge || Array.isArray(mesh.material)) return;
        let material = dressed.get(mesh.material);
        if (!material) {
          material = this.createMaterial(mesh.material, edge);
          dressed.set(mesh.material, material);
        }
        changes.push({ mesh, material });
        const standIn = new THREE.Mesh(mesh.geometry, material);
        standIn.receiveShadow = mesh.receiveShadow;
        standIns.add(standIn);
      });
    }
    // If this fails the shader compiles on its first draw instead.
    await compile(standIns).catch(() => undefined);
    return changes;
  }

  private createMaterial(source: THREE.Material, edge: THREE.Texture): THREE.Material {
    const material = cloneWithShader(source);
    addFinishShader(material, this.uniforms, edge);
    this.materials.push(material);
    return material;
  }

  /** Dev (behaviour probe): the finish asked for, what the shader gets of it, and how many meshes under `root` show it. */
  probe(root: THREE.Object3D) {
    let worn = 0;
    root.traverse((object) => {
      if (this.materials.includes((object as THREE.Mesh).material as THREE.Material)) worn += 1;
    });
    const { uFinOn, uFinBase, uFinSurface } = this.uniforms;
    return { id: this.current, worn, on: uFinOn.value, base: [...uFinBase.value], surface: [...uFinSurface.value] };
  }

  /**
   * Frees what this made, in the renderer that drew it. For throwaway rigs
   * (menu pictures) only: the geometries share buffers with the cached model.
   */
  dispose() {
    for (const material of this.materials) material.dispose();
    for (const geometry of this.edges.keys()) geometry.dispose();
  }
}
