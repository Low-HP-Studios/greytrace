import * as THREE from "three";

/**
 * Characters that get sun-shadow handling (SunLight.tsx) and a blob shadow
 * when no real shadow reaches them (BlobShadows.tsx).
 *
 * Targets and bots that register a TargetVisualHandle in the target visual
 * registry are picked up automatically; anything else (the player's own body)
 * registers here with `registerShadowCaster`.
 */

export type ShadowCaster = {
  root: THREE.Object3D;
  /** Blob radius in metres at full size. */
  radius: number;
};

const casters = new Set<ShadowCaster>();

export function registerShadowCaster(
  root: THREE.Object3D,
  radius = 0.42,
): () => void {
  const caster: ShadowCaster = { root, radius };
  casters.add(caster);
  return () => {
    casters.delete(caster);
  };
}

export function getShadowCasters(): ReadonlySet<ShadowCaster> {
  return casters;
}

/** Per-root cache: the meshes under it and its hips bone. */
export type CasterInfo = {
  meshes: THREE.Mesh[];
  hips: THREE.Object3D | null;
  /** The root's first child when cached; recached when the model changes. */
  model: THREE.Object3D | null;
};

const casterInfo = new WeakMap<THREE.Object3D, CasterInfo>();

function isHipsName(name: string): boolean {
  const normalized = name.replace(/^mixamorig[:_]?/i, "").toLowerCase();
  return normalized === "hips" || normalized === "pelvis";
}

function buildCasterInfo(root: THREE.Object3D): CasterInfo {
  const meshes: THREE.Mesh[] = [];
  let hips: THREE.Object3D | null = null;
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh);
    if (!hips && (child as THREE.Bone).isBone && isHipsName(child.name)) {
      hips = child;
    }
  });
  return { meshes, hips, model: root.children[0] ?? null };
}

/**
 * The cached mesh list and hips bone of a caster. Rebuilt only when the
 * root's first child changes (a model loading in or being swapped), so
 * nothing is allocated per frame.
 */
export function getCasterInfo(root: THREE.Object3D): CasterInfo {
  let info = casterInfo.get(root);
  if (!info || info.model !== (root.children[0] ?? null)) {
    info = buildCasterInfo(root);
    casterInfo.set(root, info);
  }
  return info;
}

/**
 * Sets castShadow/receiveShadow on a caster's meshes. Done every frame (a few
 * hundred property writes) so other code resetting the flags cannot leave
 * them stale.
 */
export function applyCasterShadowFlags(
  info: CasterInfo,
  cast: boolean,
  receive: boolean,
): void {
  for (let i = 0; i < info.meshes.length; i++) {
    info.meshes[i].castShadow = cast;
    info.meshes[i].receiveShadow = receive;
  }
}
