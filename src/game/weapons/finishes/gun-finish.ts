import * as THREE from "three";
import type { GunRig } from "../gun-rig";
import { DEFAULT_FINISH_ID, type FinishId } from "./catalog";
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

let zonesRequest: Promise<Record<string, ModelZones>> | null = null;
const dataRequests = new Map<string, Promise<ModelFinishData | null>>();

async function loadEdgeMap(url: string): Promise<THREE.Texture> {
  const loader = new THREE.ImageBitmapLoader();
  loader.setOptions({ imageOrientation: "none", premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const image = await loader.loadAsync(url);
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
      zonesRequest ??= fetch(`${FINISH_DIR}/zones.json`).then((response) => response.json());
      const [all, edge] = await Promise.all([
        zonesRequest,
        loadEdgeMap(`${FINISH_DIR}/${model.replace(/^gt_/, "gt_fin_")}.webp`),
      ]);
      const zones = all[model];
      return zones ? { ...zones, edge } : null;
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

export class GunFinish {
  private readonly uniforms: FinishUniforms;
  private readonly edges = new Map<THREE.BufferGeometry, THREE.Texture>();
  private readonly materials: THREE.Material[] = [];
  /** Rear and front end of the receiver along the barrel, mm. */
  private receiver: readonly [number, number] = [-Infinity, Infinity];
  private current: FinishId;

  /**
   * Call right after buildGunRig, before the rig is moved or cloned: the
   * parts must be at rest. The first source is the gun itself. `dress` then puts the shader on each instance.
   */
  constructor(
    rig: GunRig,
    sources: readonly FinishSource[],
    detail: THREE.Texture = getFinishDetailTexture(),
  ) {
    this.uniforms = createFinishUniforms(DEFAULT_FINISH_ID, detail);
    this.current = DEFAULT_FINISH_ID;
    // The rig shares its geometry with the cached models: find each mesh's data by it.
    const known = new Map<THREE.BufferGeometry, { runs: number[]; data: ModelFinishData }>();
    for (const { scene, data } of sources) {
      if (!data) continue;
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        const runs = mesh.isMesh ? data.meshes[mesh.name] : undefined;
        if (runs) known.set(mesh.geometry, { runs, data });
      });
    }
    const box = new THREE.Box3();
    const toGun = new THREE.Matrix4();
    const rootInverse = new THREE.Matrix4().copy(rig.root.matrixWorld).invert();
    rig.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      const entry = mesh.isMesh ? known.get(mesh.geometry) : undefined;
      if (!entry) return;
      toGun.multiplyMatrices(rootInverse, mesh.matrixWorld);
      const attribute = buildFinishAttribute(mesh.geometry, toGun, entry.runs);
      if (!attribute) {
        console.warn(`[Finishes] ${mesh.name} does not match its finish data: factory look only`);
        return;
      }
      // A new geometry that shares every buffer with the cached model.
      const source = mesh.geometry;
      const geometry = new THREE.BufferGeometry();
      geometry.setIndex(source.index);
      for (const name of Object.keys(source.attributes)) {
        geometry.setAttribute(name, source.attributes[name]);
      }
      geometry.setAttribute("gtFinish", attribute);
      geometry.boundingBox = source.boundingBox;
      geometry.boundingSphere = source.boundingSphere;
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
        (receiver[0] + receiver[1]) / 2,
      );
    }
  }

  get id() {
    return this.current;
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

  /** Gives the meshes under `root` their own materials with the finish on them. */
  dress(root: THREE.Object3D) {
    const dressed = new Map<THREE.Material, THREE.Material>();
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      const edge = mesh.isMesh ? this.edges.get(mesh.geometry) : undefined;
      if (!edge || Array.isArray(mesh.material)) return;
      let material = dressed.get(mesh.material);
      if (!material) {
        const source = mesh.material;
        material = source.clone();
        // clone() leaves an earlier shader patch (the view model's) behind.
        if (Object.prototype.hasOwnProperty.call(source, "onBeforeCompile")) {
          material.onBeforeCompile = source.onBeforeCompile;
          material.customProgramCacheKey = source.customProgramCacheKey;
        }
        addFinishShader(material, this.uniforms, edge);
        dressed.set(source, material);
        this.materials.push(material);
      }
      mesh.material = material;
    });
  }

  /**
   * Frees what this made, in the renderer that drew it. For throwaway rigs
   * (menu pictures) only: the geometries share buffers with the cached model.
   */
  dispose() {
    for (const material of this.materials) material.dispose();
    for (const geometry of this.edges.keys()) geometry.dispose();
  }

  /** Shows another finish from the next frame on; costs nothing. */
  set(id: FinishId) {
    if (this.current === id) return;
    this.current = id;
    setFinishUniforms(this.uniforms, id);
  }
}
