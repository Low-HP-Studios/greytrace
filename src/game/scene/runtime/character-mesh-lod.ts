import * as THREE from "three";
import type { HitboxRig } from "../../hitboxes";
import { PRACTICE_TARGET_HEIGHT } from "../scene-constants";

/**
 * Mesh level of detail and culling bounds for targets and bots.
 *
 * Far meshes: a body can ship lighter copies of itself on the same rig
 * (`farModelUrls` in characters.ts). A target that is small on screen draws
 * one of those by swapping the geometry of its own skinned meshes, so the
 * skeleton, materials, shadow flags and draw order never change. The choice
 * follows the body's height in screen pixels, so a scope that zooms in on a
 * far target brings its full mesh back, and it has hysteresis so a target near
 * a limit does not flip back and forth.
 *
 * Culling: every mesh of a character shares one bounding sphere that follows
 * the posed skeleton, and three.js tests it against the camera for the picture
 * and against the sun's shadow box for the shadow map. A character just out of
 * view is therefore not drawn but still casts its shadow into the view.
 *
 * A shot is tested against the mesh worn at that moment (drawn-body.ts); the
 * hitboxes are fitted to the full mesh and move with the bones (hitboxes.ts).
 */

/** Level 0 is the full mesh. */
type LodLevel = 0 | 1 | 2;

/**
 * Below this standing height in pixels a character drops to level 1, then 2.
 * It goes back up at the height divided by `HYSTERESIS`.
 */
const LEVEL_MAX_PIXELS = [170, 60];
const HYSTERESIS = 0.88;
/** Extra bound radius in metres: loose limbs and one frame of animation. */
const BOUNDS_PAD_M = 0.25;

export type CharacterMeshLod = {
  level: LodLevel;
  /** Standing height in drawing-buffer pixels at the last update. */
  pixels: number;
  meshes: THREE.SkinnedMesh[];
  /** Per mesh: the full geometry, then the far ones. */
  geometries: THREE.BufferGeometry[][];
  /** How many levels every mesh has (1: only the full mesh). */
  levelCount: number;
  /** Shared by the meshes as their `boundingSphere`. */
  bounds: THREE.Sphere;
  rig: HitboxRig;
};

/** Full geometry -> [full, level 1, level 2]. Clones of a model share its geometry. */
const levelsByFull = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry[]>();
const fullByFar = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** The full mesh and its far ones. */
export const getMeshLevels = (full: THREE.BufferGeometry): readonly THREE.BufferGeometry[] => levelsByFull.get(full) ?? [full];

/** The first is the full mesh (joined-body.ts makes its own). */
export function setMeshLevels(levels: THREE.BufferGeometry[]): void {
  levelsByFull.set(levels[0], levels);
  for (const far of levels.slice(1)) fullByFar.set(far, levels[0]);
}

function skinnedMeshesOf(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((child) => {
    if ((child as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(child as THREE.SkinnedMesh);
  });
  return meshes;
}

function materialName(mesh: THREE.SkinnedMesh) {
  return Array.isArray(mesh.material) ? mesh.material[0]?.name ?? "" : mesh.material.name;
}

const BIND_EPSILON = 1e-4;

/** A far mesh can stand in only if its joint numbers and bind pose are the same. */
function sameBinding(a: THREE.SkinnedMesh, b: THREE.SkinnedMesh) {
  const bonesA = a.skeleton.bones;
  const bonesB = b.skeleton.bones;
  if (bonesA.length !== bonesB.length) return false;
  for (let i = 0; i < bonesA.length; i += 1) {
    if (bonesA[i].name !== bonesB[i].name) return false;
    const inverseA = a.skeleton.boneInverses[i].elements;
    const inverseB = b.skeleton.boneInverses[i].elements;
    for (let j = 0; j < 16; j += 1) {
      if (Math.abs(inverseA[j] - inverseB[j]) > BIND_EPSILON) return false;
    }
  }
  return true;
}

/**
 * Pairs a loaded body with its far models, part by part (same material name).
 * A level that does not fit the body is left out with a warning, and the
 * characters then keep the finer mesh.
 */
export function registerFarMeshes(
  full: THREE.Object3D,
  farModels: ReadonlyArray<THREE.Object3D | null>,
): void {
  const fullMeshes = skinnedMeshesOf(full);
  if (farModels.length === 0 || fullMeshes.some((mesh) => levelsByFull.has(mesh.geometry))) return;
  const levels = fullMeshes.map((mesh) => [mesh.geometry]);
  for (const far of farModels) {
    const farMeshes = far ? skinnedMeshesOf(far) : [];
    const parts = fullMeshes.map((mesh) =>
      farMeshes.find((other) => materialName(other) === materialName(mesh) && sameBinding(mesh, other))
    );
    if (parts.some((part) => !part)) {
      console.warn("[MeshLod] A far mesh does not match its body; not used.");
      break;
    }
    parts.forEach((part, index) => levels[index].push(part!.geometry));
  }
  levels.forEach(setMeshLevels);
}

/** Puts the full meshes back on a character (before anything is fitted to them). */
export function restoreFullMeshes(character: THREE.Object3D): void {
  for (const mesh of skinnedMeshesOf(character)) {
    mesh.geometry = fullByFar.get(mesh.geometry) ?? mesh.geometry;
  }
}

/** The character must be showing its full meshes (restoreFullMeshes). */
export function createCharacterMeshLod(
  character: THREE.Object3D,
  rig: HitboxRig,
): CharacterMeshLod {
  const meshes = skinnedMeshesOf(character);
  const geometries = meshes.map((mesh) => [...getMeshLevels(mesh.geometry)]);
  const bounds = rig.getMeshBounds(new THREE.Sphere(), BOUNDS_PAD_M);
  for (const mesh of meshes) {
    mesh.boundingSphere = bounds;
    mesh.frustumCulled = true;
  }
  return {
    level: 0,
    pixels: Number.POSITIVE_INFINITY,
    meshes,
    geometries,
    levelCount: Math.min(...geometries.map((levels) => levels.length)),
    bounds,
    rig,
  };
}

function pickLevel(current: LodLevel, pixels: number, levelCount: number): LodLevel {
  let level = 0;
  for (let i = 0; i < LEVEL_MAX_PIXELS.length && i + 1 < levelCount; i += 1) {
    // Already this far down: stay until the body has clearly outgrown it.
    const limit = current > i ? LEVEL_MAX_PIXELS[i] / HYSTERESIS : LEVEL_MAX_PIXELS[i];
    if (pixels < limit) level = i + 1;
  }
  return level as LodLevel;
}

const _position = new THREE.Vector3();

/**
 * Moves the bounds to the current pose and picks the mesh for this frame.
 * `pixelsPerUnit` is the size in pixels of 1 m at 1 m from the camera.
 * `forced` pins a level (measurements and tests).
 */
export function updateCharacterMeshLod(
  lod: CharacterMeshLod,
  root: THREE.Object3D,
  cameraPosition: THREE.Vector3,
  pixelsPerUnit: number,
  forced: LodLevel | null = null,
): void {
  lod.rig.getMeshBounds(lod.bounds, BOUNDS_PAD_M);
  root.getWorldPosition(_position);
  const distance = Math.max(0.1, _position.distanceTo(cameraPosition));
  lod.pixels = (PRACTICE_TARGET_HEIGHT * root.scale.y * pixelsPerUnit) / distance;
  const level = forced === null
    ? pickLevel(lod.level, lod.pixels, lod.levelCount)
    : Math.min(forced, lod.levelCount - 1) as LodLevel;
  if (level === lod.level) return;
  lod.level = level;
  for (let i = 0; i < lod.meshes.length; i += 1) lod.meshes[i].geometry = lod.geometries[i][level];
}
