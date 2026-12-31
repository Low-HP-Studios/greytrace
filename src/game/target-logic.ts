import { useEffect, useLayoutEffect, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { loadGlbAsset } from "./AssetLoader";
import {
  TARGET_CHARACTER_ANIMATION_URL,
  TARGET_CHARACTER_MODEL_URL,
} from "./boot-assets";
import { getFarModelUrls } from "./characters";
import { isPhone } from "./phone/phone-profile";
import { TARGET_HEALTH, type TargetColor, type TargetState } from "./types";
import {
  type CharacterModelOverride,
  normalizeBoneName,
} from "./scene/CharacterModel";
import { type GtClipName, loadCharacterClipSet } from "./scene/character-clip-set";
import { createJoinedTargetLook, createTargetLook, type TargetLook } from "./scene/target-look";
import type { TargetFall } from "./scene/runtime/target-fall";
import type { TargetFlinch } from "./scene/runtime/target-flinch";
import { RANGE_DUMMIES } from "./scene/playground/layout";
import { PRACTICE_TARGET_HEIGHT } from "./scene/scene-constants";
import { HITBOX_DEBUG_ENABLED } from "./scene/hitbox-debug";
import {
  type CharacterMeshLod,
  createCharacterMeshLod,
  registerFarMeshes,
  restoreFullMeshes,
} from "./scene/runtime/character-mesh-lod";
import { DrawnBody } from "./scene/runtime/drawn-body";
import {
  createHitboxHit,
  HitboxRig,
  type HitboxPart,
  type HitboxZone,
} from "./hitboxes";

export type TargetRaycastHit = {
  id: string;
  zone: TargetHitZone;
  /** Body part hit (null only for the mesh fallback on a rig without a humanoid skeleton). */
  part: HitboxPart | null;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
};

export type TargetHitZone = HitboxZone;

export type TargetVisualHandle = {
  targetId: string;
  root: THREE.Group;
  /** Its own triangles as last drawn: what a bullet or a fist meets (runtime/drawn-body.ts). Without it, the hitboxes. */
  drawn?: DrawnBody | null;
  /** Shapes that follow the pose (hitboxes.ts), for its bounds and outline; null if the model has no humanoid skeleton. */
  hitboxes: HitboxRig | null;
  /** Fallback for models without a humanoid skeleton: mesh raycast. */
  shootableMeshes: THREE.Mesh[];
  /** Culling bounds and far meshes (runtime/character-mesh-lod.ts); not on drones. */
  meshLod?: CharacterMeshLod | null;
  /**
   * Own hit test (playground drones: a sphere). When set it replaces the
   * hitboxes and the mesh fallback. Writes `out` and returns true on a hit
   * nearer than maxDistance (the ray direction is unit length).
   */
  raycast?: (ray: THREE.Ray, maxDistance: number, out: TargetRaycastHit) => boolean;
  /**
   * Metres it went in this frame's step; its owner writes it every frame, zero
   * when it was put somewhere else. A flying bullet needs it: the bodies it is
   * tested against are still as last drawn (runtime/bullets.ts). Things that
   * stand still have none.
   */
  moved?: THREE.Vector3;
  /** Gives way when a fist lands (runtime/target-flinch.ts); not on drones. */
  flinch?: TargetFlinch;
  /** How it falls (runtime/target-fall.ts): every hit is told, the last one gives the push; not on drones. */
  fall?: TargetFall | null;
  /** Middle of a target without a standing body (drones), as last drawn. */
  middle?: THREE.Vector3;
  /** Half the width and height of such a target from the side (metres), for the aim assist. */
  halfSize?: Readonly<{ width: number; height: number }>;
  /** Written by the bullets: the first of their steps that found it alive; undefined while it is not. */
  aliveFrom?: number;
};

export type TargetVisualRegistryRef = MutableRefObject<
  Map<string, TargetVisualHandle>
>;

export const T = PRACTICE_TARGET_HEIGHT;
export const TARGET_HP_BAR_Y = 1.32 * T;
export const TARGET_DUMMY_GROUP_SCALE_MIN = 0.82;
export const TARGET_DUMMY_GROUP_SCALE_REVEAL = 0.18;
export function targetDummyGroupScale(reveal: number) {
  return TARGET_DUMMY_GROUP_SCALE_MIN + reveal * TARGET_DUMMY_GROUP_SCALE_REVEAL;
}
const TARGET_COLLISION_RADIUS = 0.35;

function getTrackNodeName(trackName: string) {
  const dotIdx = trackName.lastIndexOf(".");
  return dotIdx <= 0 ? trackName : trackName.slice(0, dotIdx);
}

function getTrackProperty(trackName: string) {
  const dotIdx = trackName.lastIndexOf(".");
  return dotIdx <= 0 ? "" : trackName.slice(dotIdx);
}

export function resolveTargetVisualHandle(
  targetId: string,
  root: THREE.Group,
  characterInstance: THREE.Group,
): TargetVisualHandle | null {
  const shootableMeshes: THREE.Mesh[] = [];

  // The hitboxes are always fitted to the full mesh, never to a far one.
  restoreFullMeshes(characterInstance);
  root.updateWorldMatrix(true, true);
  characterInstance.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
        const skinnedMesh = mesh as THREE.SkinnedMesh;
        skinnedMesh.frustumCulled = false;
        // Box3.setFromObject (prepareTargetCharacterModel) caches a bounding box
        // of the rest (A) pose; SkinnedMesh.raycast rejects rays outside it, so
        // lowered arms and hands could never be hit. Drop it: the sphere below
        // is the only early-out.
        (skinnedMesh as { boundingBox: THREE.Box3 | null }).boundingBox = null;
        // Use geometry AABB diagonal for the bounding sphere radius instead of
        // computeBoundingSphere(), which relies on bone transforms that may not
        // be in their final animated pose when this runs (before useFrame/mixer).
        const geo = skinnedMesh.geometry;
        if (!geo.boundingBox) geo.computeBoundingBox();
        if (geo.boundingBox) {
          if (!skinnedMesh.boundingSphere) skinnedMesh.boundingSphere = new THREE.Sphere();
          geo.boundingBox.getCenter(skinnedMesh.boundingSphere.center);
          const _bboxSize = new THREE.Vector3();
          geo.boundingBox.getSize(_bboxSize);
          skinnedMesh.boundingSphere.radius = _bboxSize.length();
        }
      }
      shootableMeshes.push(mesh);
    }
  });

  if (shootableMeshes.length === 0) {
    console.warn(`[Targets] resolveTargetVisualHandle: no meshes for target ${targetId}`);
    return null;
  }

  const hitboxes = HitboxRig.fromObject(characterInstance);
  if (!hitboxes) {
    console.warn(`[Targets] no humanoid skeleton for target ${targetId}; using mesh hits`);
  }
  const meshLod = hitboxes ? createCharacterMeshLod(characterInstance, hitboxes) : null;
  const drawn = hitboxes && meshLod ? new DrawnBody(meshLod.meshes, hitboxes, meshLod.geometries) : null;
  return { targetId, root, drawn, hitboxes, shootableMeshes, meshLod };
}

export type TargetCharacterAsset = {
  model: THREE.Group | null;
  /** The materials every target of this asset shares (null without a model). */
  look: TargetLook | null;
  idleClip: THREE.AnimationClip | null;
  deathClip: THREE.AnimationClip | null;
  /**
   * More of the body's clips, prepared like the idle: the ones asked for with
   * `extraClipNames` (playground bots), plus moving-target test clips in dev
   * (?hitboxes).
   */
  debugClips: Map<string, THREE.AnimationClip> | null;
  ready: boolean;
};

const DEBUG_CLIP_NAMES: readonly GtClipName[] = [
  "rifleJogLeft",
  "rifleJogRight",
  "rifleWalk",
  "jog",
  "crouchWalk",
  "rifleAimHold",
];
const NO_EXTRA_CLIPS: readonly GtClipName[] = [];

export function createDefaultTargets(): TargetState[] {
  return RANGE_DUMMIES.map(({ position, yaw }, index) => ({
    id: `t${index + 1}`,
    facingYaw: yaw,
    position: [...position],
    radius: TARGET_COLLISION_RADIUS,
    hitUntil: 0,
    disabled: false,
    hp: TARGET_HEALTH,
    maxHp: TARGET_HEALTH,
  }));
}

export { TARGET_COLLISION_RADIUS };

const _ray = new THREE.Ray();
const _bodyHit = createHitboxHit();
const _bounds = new THREE.Sphere();
/** Loose cloth, and on Classic hips that are a frame ahead of the picture (metres). */
const BOUNDS_MARGIN = 0.3;
const _fallbackRaycaster = new THREE.Raycaster();
const _fallbackPointLocal = new THREE.Vector3();
const _fallbackNormalMatrix = new THREE.Matrix3();
const _sharedTargetHit: TargetRaycastHit = {
  id: "",
  zone: "body",
  part: null,
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(0, 1, 0),
  distance: 0,
};

/** Mesh-fallback zone by height in the target's local space (feet at 0, top of head at T). */
function classifyFallbackZone(handle: TargetVisualHandle, pointWorld: THREE.Vector3): TargetHitZone {
  const pointLocal = handle.root.worldToLocal(_fallbackPointLocal.copy(pointWorld));
  if (pointLocal.y > T * 0.84) return "head";
  if (pointLocal.y < T * 0.51) return "leg";
  return "body";
}

function raycastFallbackMeshes(
  handle: TargetVisualHandle,
  ray: THREE.Ray,
  maxDistance: number,
  out: TargetRaycastHit,
): boolean {
  _fallbackRaycaster.near = 0;
  _fallbackRaycaster.far = maxDistance;
  _fallbackRaycaster.ray.copy(ray);
  const intersections = _fallbackRaycaster.intersectObjects(handle.shootableMeshes, false);
  for (const intersection of intersections) {
    if (intersection.distance <= 0 || intersection.distance > maxDistance) continue;
    out.id = handle.targetId;
    out.part = null;
    out.distance = intersection.distance;
    out.point.copy(intersection.point);
    out.zone = classifyFallbackZone(handle, intersection.point);
    if (intersection.face) {
      _fallbackNormalMatrix.getNormalMatrix(intersection.object.matrixWorld);
      out.normal.copy(intersection.face.normal).applyMatrix3(_fallbackNormalMatrix).normalize();
    } else {
      out.normal.set(0, 1, 0);
    }
    return true;
  }
  return false;
}

function isNear({ origin, direction }: THREE.Ray, { center, radius }: THREE.Sphere, maxDistance: number): boolean {
  const x = center.x - origin.x;
  const y = center.y - origin.y;
  const z = center.z - origin.z;
  const along = x * direction.x + y * direction.y + z * direction.z;
  if (along < -radius || along - radius > maxDistance) return false;
  return x * x + y * y + z * z - along * along <= radius * radius;
}

/** One target against a ray with a direction of length 1. Writes `out` only when it is hit within `maxDistance`. */
export function raycastTarget(
  handle: TargetVisualHandle,
  ray: THREE.Ray,
  maxDistance: number,
  out: TargetRaycastHit,
): boolean {
  if (handle.raycast) return handle.raycast(ray, maxDistance, out);
  const { drawn, hitboxes } = handle;
  if (!hitboxes) return raycastFallbackMeshes(handle, ray, maxDistance, out);
  if (drawn) {
    hitboxes.getWorldBounds(_bounds);
    _bounds.radius += BOUNDS_MARGIN;
    if (!isNear(ray, _bounds, maxDistance) || !drawn.raycast(ray, maxDistance, _bodyHit)) return false;
  } else if (!hitboxes.raycast(ray, maxDistance, _bodyHit)) return false;
  out.id = handle.targetId;
  out.zone = _bodyHit.zone;
  out.part = _bodyHit.part;
  out.distance = _bodyHit.distance;
  out.point.copy(_bodyHit.point);
  out.normal.copy(_bodyHit.normal);
  return true;
}

/**
 * Nearest target hit along a ray (live, visible targets only), against each
 * target as it is drawn. Returns `out` (a shared object by default:
 * copy what you keep) or null. World geometry is not tested here; compare the
 * distance with a world raycast for occlusion.
 */
export function raycastVisibleTargets(
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  targets: readonly TargetState[],
  visualRegistry: Map<string, TargetVisualHandle>,
  maxDistance = Number.POSITIVE_INFINITY,
  out: TargetRaycastHit = _sharedTargetHit,
): TargetRaycastHit | null {
  if (maxDistance <= 0) {
    return null;
  }
  _ray.origin.copy(origin);
  _ray.direction.copy(direction).normalize();

  let found = false;
  for (const target of targets) {
    if (target.disabled) continue;
    const handle = visualRegistry.get(target.id);
    if (!handle || !handle.root.visible) continue;
    if (raycastTarget(handle, _ray, found ? out.distance : maxDistance, out)) found = true;
  }
  return found ? out : null;
}

function prepareTargetCharacterModel(model: THREE.Group): void {
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const scale = size.y > 0 ? PRACTICE_TARGET_HEIGHT / size.y : 1;
  model.scale.setScalar(scale);

  const scaledBox = new THREE.Box3().setFromObject(model);
  model.position.y = -scaledBox.min.y;
  model.rotation.y = Math.PI;

  model.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
}

/**
 * A gt_rig clip for a target: in place, in metres and on the body's own bone
 * names, so it plays as authored. Keeps only tracks this body has, and hip
 * positions (the other bones never move in their parent).
 */
function prepareTargetClip(
  clip: THREE.AnimationClip | null | undefined,
  modelBoneNames: Set<string>,
): THREE.AnimationClip | null {
  if (!clip) return null;
  const prepared = clip.clone();
  prepared.tracks = prepared.tracks.filter((track) => {
    const nodeName = getTrackNodeName(track.name);
    if (!modelBoneNames.has(nodeName)) return false;
    return getTrackProperty(track.name) !== ".position" ||
      normalizeBoneName(nodeName).toLowerCase().includes("hips");
  });
  return prepared;
}

export function useTargetCharacterAsset(
  enabled: boolean,
  color: TargetColor,
  characterOverride?: CharacterModelOverride,
  /** Must be a stable array (a module constant). */
  extraClipNames: readonly GtClipName[] = NO_EXTRA_CLIPS,
): TargetCharacterAsset {
  const [asset, setAsset] = useState<TargetCharacterAsset>({
    model: null,
    look: null,
    idleClip: null,
    deathClip: null,
    debugClips: null,
    ready: false,
  });

  const modelUrl = characterOverride?.modelUrl ?? TARGET_CHARACTER_MODEL_URL;
  const animationUrl = characterOverride
    ? characterOverride.animationUrl
    : TARGET_CHARACTER_ANIMATION_URL;

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let disposed = false;
    let look: TargetLook | null = null;

    (async () => {
      try {
        // A body animates only from its own clip set, and stays in its rest
        // pose without one.
        const [source, farModels, clipSet] = await Promise.all([
          loadGlbAsset(modelUrl),
          Promise.all(getFarModelUrls(modelUrl).map((url) => loadGlbAsset(url))),
          animationUrl ? loadCharacterClipSet(animationUrl) : null,
        ]);
        if (disposed) return;
        if (!source) {
          console.warn("[Targets] Character model failed to load:", modelUrl);
          setAsset({ model: null, look: null, idleClip: null, deathClip: null, debugClips: null, ready: true });
          return;
        }

        // Clones share the source's geometry, so this covers every target.
        registerFarMeshes(source, farModels);

        const preparedModel = SkeletonUtils.clone(source) as THREE.Group;
        prepareTargetCharacterModel(preparedModel);

        // The clone shares its materials with the cached GLB (and so with the
        // player body), so targets get their own. Far meshes only swap geometry,
        // so they wear the same suit.
        look = isPhone ? createJoinedTargetLook(preparedModel) : createTargetLook(preparedModel);

        const modelBoneNames = new Set<string>();
        preparedModel.traverse((child) => {
          if (
            (child as THREE.Bone).isBone ||
            (child as THREE.SkinnedMesh).isSkinnedMesh
          ) {
            modelBoneNames.add(child.name);
          }
        });

        // Targets carry no weapon, so they stand in the unarmed idle.
        const idleClip = prepareTargetClip(clipSet?.get("idle"), modelBoneNames);
        const deathClip = prepareTargetClip(clipSet?.get("death"), modelBoneNames);

        let debugClips: Map<string, THREE.AnimationClip> | null = null;
        if ((HITBOX_DEBUG_ENABLED || extraClipNames.length > 0) && clipSet) {
          debugClips = new Map();
          const names = HITBOX_DEBUG_ENABLED
            ? [...DEBUG_CLIP_NAMES, ...extraClipNames]
            : extraClipNames;
          for (const name of names) {
            const clip = prepareTargetClip(clipSet.get(name), modelBoneNames);
            if (clip) debugClips.set(name, clip);
          }
        }

        setAsset({
          model: preparedModel,
          look,
          idleClip,
          deathClip,
          debugClips,
          ready: true,
        });
      } catch (error) {
        console.warn("[Targets] Target asset warm-up failed", error);
        if (!disposed) {
          setAsset({ model: null, look: null, idleClip: null, deathClip: null, debugClips: null, ready: true });
        }
      }
    })();

    return () => {
      disposed = true;
      look?.dispose();
    };
  }, [enabled, modelUrl, animationUrl, extraClipNames]);

  // The materials are changed in place: a new colour needs no reload.
  const look = asset.look;
  useLayoutEffect(() => look?.setColor(color), [color, look]);

  return asset;
}

