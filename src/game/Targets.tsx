import {
  memo,
  type MutableRefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import {
  isGlbUrl,
  loadCharacterAsset as loadCharacterModel,
  loadFbxAnimation,
} from "./AssetLoader";
import {
  TARGET_CHARACTER_ANIMATION_URL,
  TARGET_CHARACTER_MODEL_URL,
  TARGET_DEATH_ANIMATION_URL,
  TARGET_IDLE_ANIMATION_URL,
} from "./boot-assets";
import type { TargetState } from "./types";
import {
  type CharacterModelOverride,
  applyCharacterTextures,
  cloneCharacterMaterials,
  normalizeBoneName,
  remapAnimationClip,
  removeRootMotion,
} from "./scene/CharacterModel";
import { type GtClipName, loadCharacterClipSet } from "./scene/character-clip-set";
import { PRACTICE_TARGET_HEIGHT } from "./scene/scene-constants";
import { HitboxDebugOverlay } from "./scene/HitboxDebug";
import { HITBOX_DEBUG_ENABLED, hitboxDebugMotion } from "./scene/hitbox-debug";
import {
  createHitboxHit,
  HitboxRig,
  type HitboxPart,
  type HitboxZone,
} from "./hitboxes";
import {
  attachTargetAnimLod,
  beginTargetAnimLodFrame,
  createTargetAnimLod,
  stepTargetAnimLod,
} from "./scene/runtime/target-anim-lod";

type TargetsProps = {
  targets: TargetState[];
  shadows: boolean;
  reveal: number;
  loadCharacterAsset?: boolean;
  onReadyChange?: (ready: boolean) => void;
  characterOverride?: CharacterModelOverride;
  visualRegistryRef?: TargetVisualRegistryRef;
};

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
  /** Pose-following hitboxes (hitboxes.ts); null if the model has no humanoid skeleton. */
  hitboxes: HitboxRig | null;
  /** Fallback for models without a humanoid skeleton: mesh raycast. */
  shootableMeshes: THREE.Mesh[];
  /**
   * Own hit test (playground drones: a sphere). When set it replaces the
   * hitboxes and the mesh fallback. Writes `out` and returns true on a hit
   * nearer than maxDistance (the ray direction is unit length).
   */
  raycast?: (ray: THREE.Ray, maxDistance: number, out: TargetRaycastHit) => boolean;
};

export type TargetVisualRegistryRef = MutableRefObject<
  Map<string, TargetVisualHandle>
>;

const RESPAWN_DELAY_MS = 2000;
const T = PRACTICE_TARGET_HEIGHT;
const TARGET_HP_BAR_Y = 1.32 * T;
export const TARGET_DUMMY_GROUP_SCALE_MIN = 0.82;
export const TARGET_DUMMY_GROUP_SCALE_REVEAL = 0.18;
export function targetDummyGroupScale(reveal: number) {
  return TARGET_DUMMY_GROUP_SCALE_MIN + reveal * TARGET_DUMMY_GROUP_SCALE_REVEAL;
}
const TARGET_COLLISION_RADIUS = 0.35;

function resolveTargetFacingYaw(id: string) {
  const hash = id.split("").reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return ((hash % 12) / 12) * Math.PI * 2;
}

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
  return { targetId, root, hitboxes, shootableMeshes };
}

export type TargetCharacterAsset = {
  model: THREE.Group | null;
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
  const layout: Array<[number, number]> = [
    [-54, -22],
    [-36, -20],
    [-18, -24],
    [0, -22],
    [18, -24],
    [36, -20],
    [54, -22],
    [-48, -34],
    [-30, -36],
    [-12, -34],
    [6, -36],
    [24, -34],
    [42, -36],
    [-52, -48],
    [-34, -50],
    [-16, -52],
    [2, -50],
    [20, -52],
    [38, -50],
    [56, -48],
    [-44, -64],
    [-22, -68],
    [0, -66],
    [22, -68],
    [44, -64],
  ];

  return layout.map(([x, z], index) => {
    const id = `t${index + 1}`;
    return {
      id,
      facingYaw: resolveTargetFacingYaw(id),
      position: [x, 0, z],
      radius: TARGET_COLLISION_RADIUS,
      hitUntil: 0,
      disabled: false,
      hp: 100,
      maxHp: 100,
    };
  });
}

export function resetTargets(targets: TargetState[]): TargetState[] {
  return targets.map((target) => ({
    ...target,
    hitUntil: 0,
    disabled: false,
    hp: target.maxHp,
  }));
}

export { RESPAWN_DELAY_MS, TARGET_COLLISION_RADIUS };

const _ray = new THREE.Ray();
const _rigHit = createHitboxHit();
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
  maxDistance: number,
  out: TargetRaycastHit,
): boolean {
  _fallbackRaycaster.near = 0;
  _fallbackRaycaster.far = maxDistance;
  _fallbackRaycaster.ray.copy(_ray);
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

/**
 * Nearest target hit along a ray (live, visible targets only), against each
 * target's pose-following hitboxes. Returns `out` (a shared object by default:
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

  let bestDistance = maxDistance;
  let found = false;
  for (const target of targets) {
    if (target.disabled) continue;
    const handle = visualRegistry.get(target.id);
    if (!handle || !handle.root.visible) continue;

    if (handle.raycast) {
      if (handle.raycast(_ray, bestDistance, out)) {
        bestDistance = out.distance;
        found = true;
      }
    } else if (handle.hitboxes) {
      if (handle.hitboxes.raycast(_ray, bestDistance, _rigHit)) {
        bestDistance = _rigHit.distance;
        found = true;
        out.id = handle.targetId;
        out.zone = _rigHit.zone;
        out.part = _rigHit.part;
        out.distance = _rigHit.distance;
        out.point.copy(_rigHit.point);
        out.normal.copy(_rigHit.normal);
      }
    } else if (raycastFallbackMeshes(handle, bestDistance, out)) {
      bestDistance = out.distance;
      found = true;
    }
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

function sanitizeTargetAnimationClip(
  clip: THREE.AnimationClip | null,
  modelBoneNames: Set<string>,
  options?: {
    preserveHipsPosition?: boolean;
    /** gt_rig clip: in place and in metres, so the hips track is used as authored. */
    inPlace?: boolean;
  },
): THREE.AnimationClip | null {
  if (!clip) {
    return null;
  }

  const remappedClip = remapAnimationClip(clip, modelBoneNames).clone();
  if (!options?.inPlace) {
    removeRootMotion(remappedClip);
  }
  remappedClip.tracks = remappedClip.tracks.filter((track) => {
    const nodeName = getTrackNodeName(track.name);
    if (!modelBoneNames.has(nodeName)) {
      return false;
    }

    const property = getTrackProperty(track.name);
    if (property !== ".position") {
      return true;
    }

    if (!options?.preserveHipsPosition) {
      return false;
    }

    return normalizeBoneName(nodeName).toLowerCase().includes("hips");
  });
  return remappedClip;
}

export function useTargetCharacterAsset(
  enabled: boolean,
  characterOverride?: CharacterModelOverride,
  /** Must be a stable array (a module constant). */
  extraClipNames: readonly GtClipName[] = NO_EXTRA_CLIPS,
): TargetCharacterAsset {
  const [asset, setAsset] = useState<TargetCharacterAsset>({
    model: null,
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
    let ownedMaterials: THREE.Material[] = [];

    (async () => {
      try {
        // A GLB body animates only from its own clip set (and stays in rest
        // pose without one); the FBX clips are for an FBX model only.
        const glb = isGlbUrl(modelUrl);
        const [fbxModel, clipSet, fbxIdleClip, fbxDeathClip] = await Promise.all([
          loadCharacterModel(modelUrl),
          glb && animationUrl ? loadCharacterClipSet(animationUrl) : null,
          glb ? null : loadFbxAnimation(TARGET_IDLE_ANIMATION_URL, "idle"),
          glb ? null : loadFbxAnimation(TARGET_DEATH_ANIMATION_URL, "death"),
        ]);
        // Targets carry no weapon, so they stand in the unarmed idle.
        const idleClip = clipSet?.get("idle") ?? fbxIdleClip;
        const deathClip = clipSet?.get("death") ?? fbxDeathClip;
        const inPlace = Boolean(clipSet);
        if (disposed) return;
        if (!fbxModel) {
          console.warn("[Targets] FBX model is null for URL:", modelUrl);
          setAsset({ model: null, idleClip: null, deathClip: null, debugClips: null, ready: true });
          return;
        }

        const preparedModel = SkeletonUtils.clone(fbxModel) as THREE.Group;
        prepareTargetCharacterModel(preparedModel);

        // The clone shares its materials with the cached GLB (and so with the
        // player body); the target reveal fade must not touch those.
        if (glb) {
          ownedMaterials = cloneCharacterMaterials(preparedModel);
        } else {
          await applyCharacterTextures(
            preparedModel,
            characterOverride?.textureBasePath,
            characterOverride?.textures,
          );
        }
        if (disposed) {
          for (const material of ownedMaterials) material.dispose();
          return;
        }

        const modelBoneNames = new Set<string>();
        preparedModel.traverse((child) => {
          if (
            (child as THREE.Bone).isBone ||
            (child as THREE.SkinnedMesh).isSkinnedMesh
          ) {
            modelBoneNames.add(child.name);
          }
        });

        const remappedIdle = sanitizeTargetAnimationClip(
          idleClip,
          modelBoneNames,
          { preserveHipsPosition: inPlace, inPlace },
        );
        const remappedDeath = sanitizeTargetAnimationClip(
          deathClip,
          modelBoneNames,
          { preserveHipsPosition: true, inPlace },
        );

        let debugClips: Map<string, THREE.AnimationClip> | null = null;
        if ((HITBOX_DEBUG_ENABLED || extraClipNames.length > 0) && clipSet) {
          debugClips = new Map();
          const names = HITBOX_DEBUG_ENABLED
            ? [...DEBUG_CLIP_NAMES, ...extraClipNames]
            : extraClipNames;
          for (const name of names) {
            const clip = sanitizeTargetAnimationClip(clipSet.get(name) ?? null, modelBoneNames, {
              preserveHipsPosition: true,
              inPlace,
            });
            if (clip) debugClips.set(name, clip);
          }
        }

        if (!disposed) {
          setAsset({
            model: preparedModel,
            idleClip: remappedIdle,
            deathClip: remappedDeath,
            debugClips,
            ready: true,
          });
        }
      } catch (error) {
        console.warn("[Targets] Target asset warm-up failed", error);
        if (!disposed) {
          setAsset({ model: null, idleClip: null, deathClip: null, debugClips: null, ready: true });
        }
      }
    })();

    return () => {
      disposed = true;
      for (const material of ownedMaterials) material.dispose();
      ownedMaterials = [];
    };
  }, [
    enabled,
    modelUrl,
    animationUrl,
    characterOverride?.textureBasePath,
    characterOverride?.textures,
    extraClipNames,
  ]);

  return asset;
}

const _hpBarParentQuat = new THREE.Quaternion();

export const HPBar = memo(
  function HPBar({ hp, maxHp }: { hp: number; maxHp: number }) {
    const camera = useThree((state) => state.camera);
    const groupRef = useRef<THREE.Group>(null);

    useFrame(() => {
      const group = groupRef.current;
      if (!group || !group.parent) return;
      // Compensate for parent rotation so the bar always truly faces the camera
      // localQuat = inverse(parentWorldQuat) * cameraQuat
      group.parent.getWorldQuaternion(_hpBarParentQuat);
      _hpBarParentQuat.invert();
      group.quaternion.copy(camera.quaternion).premultiply(_hpBarParentQuat);
    });

    const ratio = Math.max(0, hp / maxHp);
    const barWidth = 1.0;
    const barHeight = 0.12;
    const fillWidth = barWidth * ratio;
    const fillColor = ratio > 0.5
      ? "#4ade80"
      : ratio > 0.25
      ? "#facc15"
      : "#ef4444";

    return (
      <group ref={groupRef} position={[0, TARGET_HP_BAR_Y, 0]}>
        <mesh position={[0, 0, -0.005]}>
          <planeGeometry args={[barWidth + 0.06, barHeight + 0.06]} />
          <meshBasicMaterial color="#000000" opacity={0.6} transparent />
        </mesh>
        <mesh position={[0, 0, -0.003]}>
          <planeGeometry args={[barWidth, barHeight]} />
          <meshBasicMaterial color="#1a1a1a" />
        </mesh>
        {fillWidth > 0.001
          ? (
            <mesh position={[(fillWidth - barWidth) / 2, 0, 0]}>
              <planeGeometry args={[fillWidth, barHeight]} />
              <meshBasicMaterial color={fillColor} />
            </mesh>
          )
          : null}
      </group>
    );
  },
);

const TargetDummy = memo(function TargetDummy({
  target,
  shadows,
  reveal,
  characterAsset,
  visualRegistryRef,
}: {
  target: TargetState;
  shadows: boolean;
  reveal: number;
  characterAsset: TargetCharacterAsset;
  visualRegistryRef?: TargetVisualRegistryRef;
}) {
  const [x, baseY, z] = target.position;
  const characterMixerRef = useRef<THREE.AnimationMixer | null>(null);
  const idleActionRef = useRef<THREE.AnimationAction | null>(null);
  const deathActionRef = useRef<THREE.AnimationAction | null>(null);
  const groupRef = useRef<THREE.Group>(null);
  const previousDisabledRef = useRef(target.disabled);
  const [showDeathPose, setShowDeathPose] = useState(false);
  const characterInstance = useMemo(
    () => (characterAsset.model
      ? (SkeletonUtils.clone(characterAsset.model) as THREE.Group)
      : null),
    [characterAsset.model],
  );
  // Perf: far and off-screen targets animate at a lower rate (target-anim-lod.ts).
  const camera = useThree((state) => state.camera);
  const animLodRef = useRef(createTargetAnimLod());
  useEffect(() => {
    if (characterInstance) attachTargetAnimLod(animLodRef.current, characterInstance);
  }, [characterInstance]);

  useEffect(() => {
    if (!characterInstance) return;

    if (characterAsset.idleClip) {
      const mixer = new THREE.AnimationMixer(characterInstance);
      const idleAction = mixer.clipAction(characterAsset.idleClip);
      idleAction.setLoop(THREE.LoopRepeat, Infinity);
      idleAction.play();
      idleActionRef.current = idleAction;

      if (characterAsset.deathClip) {
        const deathAction = mixer.clipAction(characterAsset.deathClip);
        deathAction.setLoop(THREE.LoopOnce, 1);
        deathAction.clampWhenFinished = true;
        deathAction.enabled = true;
        deathActionRef.current = deathAction;
      }

      characterMixerRef.current = mixer;

      return () => {
        mixer.stopAllAction();
        characterMixerRef.current = null;
        idleActionRef.current = null;
        deathActionRef.current = null;
      };
    }

    return undefined;
  }, [characterAsset.deathClip, characterAsset.idleClip, characterInstance]);

  useEffect(() => {
    const wasDisabled = previousDisabledRef.current;
    previousDisabledRef.current = target.disabled;

    if (target.disabled) {
      if (!wasDisabled) {
        const deathAction = deathActionRef.current;
        if (deathAction) {
          idleActionRef.current?.fadeOut(0.08);
          deathAction.reset();
          deathAction.paused = false;
          deathAction.timeScale = 1;
          deathAction.play();
          setShowDeathPose(true);
        }
      }
      return;
    }

    if (wasDisabled) {
      const deathAction = deathActionRef.current;
      if (deathAction) {
        deathAction.stop();
      }
      const idleAction = idleActionRef.current;
      if (idleAction) {
        idleAction.reset();
        idleAction.enabled = true;
        idleAction.setEffectiveTimeScale(1);
        idleAction.setEffectiveWeight(1);
        idleAction.fadeIn(0.08);
        idleAction.play();
      }
      setShowDeathPose(false);
    }
  }, [target.disabled]);

  useEffect(() => {
    if (!characterInstance) return;
    characterInstance.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      for (const material of materials) {
        const litMaterial = material as THREE.MeshStandardMaterial;
        litMaterial.transparent = reveal < 0.999;
        litMaterial.opacity = reveal;
        if ("emissive" in litMaterial) {
          litMaterial.emissive.set("#000000");
          litMaterial.emissiveIntensity = 0;
        }
      }
    });
  }, [characterInstance, reveal, shadows]);

  useEffect(() => {
    const registry = visualRegistryRef?.current;
    const root = groupRef.current;
    if (!registry) {
      return;
    }

    if (!root || !characterInstance) {
      registry.delete(target.id);
      return;
    }

    const handle = resolveTargetVisualHandle(target.id, root, characterInstance);
    if (handle) {
      registry.set(target.id, handle);
    } else {
      registry.delete(target.id);
    }

    return () => {
      const current = registry.get(target.id);
      if (current?.root === root) {
        registry.delete(target.id);
      }
    };
  }, [characterInstance, target.id, visualRegistryRef]);

  const debugActionRef = useRef<{ name: string; action: THREE.AnimationAction } | null>(null);
  const debugStrafeTimeRef = useRef(0);

  useFrame((state, delta) => {
    if (reveal <= 0.01 || (target.disabled && !showDeathPose)) return;
    if (HITBOX_DEBUG_ENABLED) {
      // Dev hitbox checks need every frame posed, so skip the animation LOD.
      applyDebugMotion(delta);
      characterMixerRef.current?.update(delta);
      return;
    }
    const mixer = characterMixerRef.current;
    const root = groupRef.current;
    if (!mixer || !root) return;
    beginTargetAnimLodFrame(camera, state.clock.elapsedTime);
    const step = stepTargetAnimLod(
      animLodRef.current,
      root,
      camera,
      delta,
      target.disabled || reveal < 0.999,
    );
    if (step > 0) mixer.update(step);
  });

  /** Dev only (?hitboxes): plays a moving clip and strafes the target. */
  function applyDebugMotion(delta: number) {
    const motion = hitboxDebugMotion.get(target.id);
    const mixer = characterMixerRef.current;
    const group = groupRef.current;
    const current = debugActionRef.current;
    const clipName = motion && !target.disabled ? motion.clip ?? null : null;
    if (current && current.name !== clipName) {
      current.action.stop();
      debugActionRef.current = null;
      if (!target.disabled) idleActionRef.current?.reset().play();
    }
    if (clipName && !debugActionRef.current && mixer) {
      const clip = characterAsset.debugClips?.get(clipName);
      if (clip) {
        idleActionRef.current?.stop();
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.reset().play();
        debugActionRef.current = { name: clipName, action };
      }
    }
    if (!group) return;
    const strafe = motion?.strafe ?? 0;
    if (strafe > 0 && !target.disabled) {
      debugStrafeTimeRef.current += delta;
      const speed = motion?.speed ?? 3;
      const period = (4 * strafe) / Math.max(0.01, speed);
      const phase = (debugStrafeTimeRef.current % period) / period;
      const offset = strafe * (phase < 0.5 ? phase * 4 - 1 : 3 - phase * 4);
      group.position.set(
        x + Math.cos(target.facingYaw) * offset,
        baseY,
        z - Math.sin(target.facingYaw) * offset,
      );
    } else {
      group.position.set(x, baseY, z);
    }
  }

  const scale = targetDummyGroupScale(reveal);
  const visible = reveal > 0.01 && (!target.disabled || showDeathPose);

  return (
    <group
      ref={groupRef}
      position={[x, baseY, z]}
      rotation={[0, target.facingYaw, 0]}
      scale={scale}
      visible={visible}
    >
      {characterInstance
        ? <primitive object={characterInstance} renderOrder={0} />
        : (
          <mesh
            position={[0, 0.95 * T, 0]}
            castShadow={shadows}
            receiveShadow={shadows}
            renderOrder={0}
          >
            <sphereGeometry args={[0.085 * T, 12, 12]} />
            <meshStandardMaterial
              color="#e8d5b7"
              transparent={reveal < 0.999}
              opacity={reveal}
            />
          </mesh>
        )}
      {!target.disabled && reveal >= 0.55 && target.hp < target.maxHp
        ? <HPBar hp={target.hp} maxHp={target.maxHp} />
        : null}
    </group>
  );
});

/** Static range dummies; playground bots and drones are drawn by their own systems. */
function isDummyTarget(target: TargetState) {
  return !target.kind || target.kind === "dummy";
}

export function Targets({
  targets,
  shadows,
  reveal,
  loadCharacterAsset = true,
  onReadyChange,
  characterOverride,
  visualRegistryRef,
}: TargetsProps) {
  const characterAsset = useTargetCharacterAsset(loadCharacterAsset, characterOverride);
  const assetReady = characterAsset.ready;

  useEffect(() => {
    onReadyChange?.(assetReady);
  }, [assetReady, onReadyChange]);

  return (
    <group>
      {HITBOX_DEBUG_ENABLED
        ? <HitboxDebugOverlay registryRef={visualRegistryRef} targets={targets} />
        : null}
      {targets.filter(isDummyTarget).map((target) => (
        <TargetDummy
          key={target.id}
          target={target}
          shadows={shadows}
          reveal={reveal}
          characterAsset={characterAsset}
          visualRegistryRef={visualRegistryRef}
        />
      ))}
    </group>
  );
}
