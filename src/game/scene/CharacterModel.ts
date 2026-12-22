import {
  type MutableRefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import {
  isGlbUrl,
  loadCharacterAsset,
  preloadTextureAsset,
} from "../AssetLoader";
import type {
  CharacterTextureEntry,
  CharacterWeaponAttach,
} from "../characters";
import {
  type ClipSetPlan,
  type ForwardGait,
  type GtClipName,
  type GtFootstep,
  type GtMovementActionClip,
  getGtClipFootsteps,
  isLocomotionGtClip,
  isOneShotGtClip,
  loadCharacterClipSet,
  resolveClipSetPlan,
} from "./character-clip-set";
import {
  CHARACTER_MODEL_URL,
  CHARACTER_TARGET_HEIGHT,
  CHARACTER_TEXTURE_BASE,
  CHARACTER_TEXTURE_MAP,
  type CharacterAnimState,
} from "./scene-constants";

import { shareCharacterSkeletons } from "./runtime/skeleton-share";

/** Crossfade into and out of a movement action clip (slide, mantle, ...). */
const MOVEMENT_ACTION_FADE_SECONDS = 0.1;

export type CharacterFootstepSample = {
  normalizedTime: number;
  /** The playing clip's name and its own foot plants. */
  clip: string;
  markers: readonly GtFootstep[];
};

export type CharacterModelResult = {
  model: THREE.Group | null;
  ready: boolean;
  setAnimState: (
    state: CharacterAnimState,
    options?: CharacterAnimPlaybackOptions,
  ) => void;
  getFootstepSample: () => CharacterFootstepSample | null;
};

export type CharacterAnimPlaybackOptions = {
  /** Planar speed in m/s; sets the locomotion playback rates. */
  groundSpeed?: number;
  /** Rifle in hand (defaults to what the state names say). */
  weaponEquipped?: boolean;
  /** ADS or firing, so the upper body holds the aim pose. */
  aiming?: boolean;
  /** A pistol-stance gun in hand (pistol upper-body clips). */
  pistol?: boolean;
  /** The pistol is raised to eye line. */
  pistolRaised?: boolean;
  fadeDurationSeconds?: number;
  lowerBodyState?: CharacterAnimState | null;
  lowerBodyFadeDurationSeconds?: number;
  upperBodyState?: CharacterAnimState | null;
  upperBodySeekNormalizedTime?: number;
  upperBodyDesiredDurationSeconds?: number;
  upperBodyFadeDurationSeconds?: number;
  /**
   * A movement action clip replaces the locomotion legs; one-shots are held
   * at `movementActionProgress` (0..1).
   */
  movementAction?: GtMovementActionClip | null;
  movementActionProgress?: number;
};

function isUnarmedSharedLocomotionState(state: CharacterAnimState): boolean {
  return state === "walk" ||
    state === "walkBack" ||
    state === "walkLeft" ||
    state === "walkRight" ||
    state === "walkForwardLeft" ||
    state === "walkForwardRight" ||
    state === "walkBackwardLeft" ||
    state === "walkBackwardRight";
}

function isScaledLocomotionState(state: CharacterAnimState): boolean {
  return state.startsWith("rifleWalk") ||
    state.startsWith("rifleAimWalk") ||
    state.startsWith("rifleJog") ||
    isUnarmedSharedLocomotionState(state) ||
    state === "rifleRun" ||
    state === "rifleRunStart" ||
    state === "rifleRunStop";
}

/** Playback rate of the footstep sounds for a state at `locomotionScale`. */
export function resolveFootstepPlaybackRate(
  state: CharacterAnimState,
  scale: number,
): number {
  const locomotionScale = THREE.MathUtils.clamp(scale, 0.5, 2);
  let baseRate = 1;
  if (state === "sprint") {
    baseRate = 1.22;
  } else if (
    state === "crouchIdle" ||
    state === "crouchForward" ||
    state === "crouchBack" ||
    state === "crouchLeft" ||
    state === "crouchRight" ||
    state === "rifleCrouchIdle" ||
    state === "rifleCrouchWalk"
  ) {
    baseRate = 0.84;
  } else if (
    state === "walkBack" ||
    state === "rifleWalkBack" ||
    state === "rifleAimWalkBack"
  ) {
    baseRate = 0.92;
  } else if (
    state === "walkLeft" ||
    state === "walkRight" ||
    state === "walkForwardLeft" ||
    state === "walkForwardRight" ||
    state === "rifleAimWalkLeft" ||
    state === "rifleAimWalkRight" ||
    state === "rifleWalkLeft" ||
    state === "rifleWalkRight" ||
    state === "rifleWalkForwardLeft" ||
    state === "rifleWalkForwardRight" ||
    state === "rifleJogLeft" ||
    state === "rifleJogRight" ||
    state === "rifleJogForwardLeft" ||
    state === "rifleJogForwardRight"
  ) {
    baseRate = 1.06;
  } else if (
    state === "walkBackwardLeft" ||
    state === "walkBackwardRight" ||
    state === "rifleWalkBackwardLeft" ||
    state === "rifleWalkBackwardRight" ||
    state === "rifleJogBackwardLeft" ||
    state === "rifleJogBackwardRight"
  ) {
    baseRate = 0.98;
  } else if (state === "rifleAimWalk") {
    baseRate = 1;
  } else if (
    state === "rifleJog" ||
    state === "rifleJogBack" ||
    state === "rifleRun" ||
    state === "rifleRunStart" ||
    state === "rifleRunStop"
  ) {
    baseRate = 1.12;
  }
  return isScaledLocomotionState(state) ? baseRate * locomotionScale : baseRate;
}

export function normalizeBoneName(name: string): string {
  return name
    .replace(/^mixamorig:/, "")
    .replace(/^characters3d\.?com___/, "")
    .replace(/^mixamorig_/, "");
}

export function splitTrackName(trackName: string): { nodeName: string; property: string } {
  const dotIdx = trackName.lastIndexOf(".");
  if (dotIdx <= 0) {
    return { nodeName: trackName, property: "" };
  }
  return {
    nodeName: trackName.substring(0, dotIdx),
    property: trackName.substring(dotIdx),
  };
}

// Lower split point = more bones in the upper body set, so the upper body overlay
// fully masks jog animation shoulder/arm sway. spine1 captures everything from the
// mid-torso up; runtime IK in GameplayRuntime uses its own bone lookup for chest.
function resolveUpperBodyBonePriority(normalizedBoneName: string): number {
  if (
    normalizedBoneName === "spine1" ||
    normalizedBoneName === "spine_01"
  ) {
    return 0;
  }
  if (
    normalizedBoneName === "spine2" ||
    normalizedBoneName === "spine_02"
  ) {
    return 1;
  }
  if (normalizedBoneName === "chest") {
    return 2;
  }
  if (
    normalizedBoneName === "upper_chest" ||
    normalizedBoneName === "upperchest"
  ) {
    return 3;
  }
  if (normalizedBoneName === "spine") {
    return 4;
  }
  return Number.POSITIVE_INFINITY;
}

function collectUpperBodyBoneNames(model: THREE.Group): Set<string> {
  const bones: THREE.Bone[] = [];
  model.traverse((child) => {
    if ((child as THREE.Bone).isBone) {
      bones.push(child as THREE.Bone);
    }
  });

  let upperBodyRoot: THREE.Bone | null = null;
  let upperBodyPriority = Number.POSITIVE_INFINITY;
  for (const bone of bones) {
    const priority = resolveUpperBodyBonePriority(
      normalizeBoneName(bone.name).toLowerCase(),
    );
    if (priority < upperBodyPriority) {
      upperBodyRoot = bone;
      upperBodyPriority = priority;
    }
  }

  if (!upperBodyRoot) {
    return new Set<string>();
  }

  const upperBodyBoneNames = new Set<string>();
  upperBodyRoot.traverse((child: THREE.Object3D) => {
    if ((child as THREE.Bone).isBone) {
      upperBodyBoneNames.add(child.name);
    }
  });
  return upperBodyBoneNames;
}

function cloneFilteredClip(
  clip: THREE.AnimationClip,
  includeBone: (boneName: string) => boolean,
): THREE.AnimationClip | null {
  const filteredTracks = clip.tracks.filter((track) =>
    includeBone(splitTrackName(track.name).nodeName)
  );

  if (filteredTracks.length === 0) {
    return null;
  }

  const filteredClip = clip.clone();
  filteredClip.tracks = filteredTracks.map((track) => track.clone());
  return filteredClip;
}

function setActionOneShot(action: THREE.AnimationAction, oneShot: boolean): void {
  if (oneShot) {
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
  } else {
    action.setLoop(THREE.LoopRepeat, Infinity);
  }
}

export function remapAnimationClip(
  clip: THREE.AnimationClip,
  modelBoneNames: Set<string>,
): THREE.AnimationClip {
  const firstTrack = clip.tracks[0];
  if (!firstTrack) return clip;

  const firstBone = splitTrackName(firstTrack.name).nodeName;
  if (modelBoneNames.has(firstBone)) return clip;

  const normalizedModelMap = new Map<string, string>();
  for (const bone of modelBoneNames) {
    normalizedModelMap.set(normalizeBoneName(bone).toLowerCase(), bone);
  }

  const buildMapping = (): Map<string, string> | null => {
    const mapping = new Map<string, string>();

    const clipBones = new Set<string>();
    for (const track of clip.tracks) {
      clipBones.add(splitTrackName(track.name).nodeName);
    }

    for (const clipBone of clipBones) {
      if (modelBoneNames.has(clipBone)) {
        mapping.set(clipBone, clipBone);
        continue;
      }

      const normalized = normalizeBoneName(clipBone).toLowerCase();
      const normalMatch = normalizedModelMap.get(normalized);
      if (normalMatch) {
        mapping.set(clipBone, normalMatch);
        continue;
      }

      for (const modelBone of modelBoneNames) {
        if (modelBone.toLowerCase() === clipBone.toLowerCase()) {
          mapping.set(clipBone, modelBone);
          break;
        }
      }
    }

    return mapping.size > 0 ? mapping : null;
  };

  const mapping = buildMapping();
  if (!mapping) {
    console.warn("[Character] Could not remap clip:", clip.name);
    return clip;
  }

  const remapped = clip.clone();
  for (const track of remapped.tracks) {
    const { nodeName: boneName, property } = splitTrackName(track.name);
    const mapped = mapping.get(boneName);
    if (mapped && property) {
      track.name = mapped + property;
    }
  }
  return remapped;
}

export function removeRootMotion(clip: THREE.AnimationClip): void {
  for (const track of clip.tracks) {
    const { nodeName, property } = splitTrackName(track.name);
    if (property !== ".position") continue;

    const normalized = normalizeBoneName(nodeName).toLowerCase();
    if (!normalized.includes("hips")) continue;

    const values = track.values;
    if (values.length < 3) continue;

    const baseX = values[0];
    const baseZ = values[2];
    for (let i = 0; i < values.length; i += 3) {
      values[i] = baseX;
      values[i + 2] = baseZ;
    }
  }
}

export async function applyCharacterTextures(
  model: THREE.Group,
  textureBase?: string,
  dynamicTextures?: CharacterTextureEntry[] | null,
): Promise<void> {
  const useBase = textureBase ?? CHARACTER_TEXTURE_BASE;
  const tasks: Promise<void>[] = [];

  model.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    const task = (async () => {
      const newMats = await Promise.all(
        mats.map(async (mat) => {
          const entry = dynamicTextures
            ? findDynamicTextureEntry(mat.name || mesh.name, dynamicTextures)
            : findTextureEntry(mat.name);
          const phong = mat as THREE.MeshPhongMaterial;

          let baseTex: THREE.Texture | null = null;
          let normalTex: THREE.Texture | null = null;
          if (entry) {
            const loads: Promise<THREE.Texture | null>[] = [
              preloadTextureAsset(useBase + entry.base),
            ];
            if (entry.normal) {
              loads.push(preloadTextureAsset(useBase + entry.normal));
            }
            const [b, n] = await Promise.all(loads);
            baseTex = b;
            normalTex = n ?? null;
          }

          const stdMat = new THREE.MeshStandardMaterial({
            name: mat.name,
            color: phong.color ?? new THREE.Color(0xffffff),
            roughness: 0.75,
            metalness: 0.05,
          });

          if (baseTex) {
            baseTex.colorSpace = THREE.SRGBColorSpace;
            stdMat.map = baseTex;
          }
          if (normalTex) {
            stdMat.normalMap = normalTex;
          }

          mat.dispose();
          return stdMat;
        }),
      );
      mesh.material = newMats.length === 1 ? newMats[0] : newMats;
    })();

    tasks.push(task);
  });

  await Promise.all(tasks);
}

function findTextureEntry(
  materialName: string,
): { base: string; normal?: string } | null {
  if (CHARACTER_TEXTURE_MAP[materialName]) return CHARACTER_TEXTURE_MAP[materialName];
  const lower = materialName.toLowerCase();
  for (const [key, value] of Object.entries(CHARACTER_TEXTURE_MAP)) {
    if (key.toLowerCase() === lower) return value;
    if (lower.includes(key.toLowerCase())) return value;
  }
  return null;
}

function findDynamicTextureEntry(
  name: string,
  textures: CharacterTextureEntry[],
): CharacterTextureEntry | null {
  return textures.find((t) => t.match === "" || name.includes(t.match)) ?? null;
}

/**
 * Gives a cloned character its own material instances and returns them.
 * SkeletonUtils.clone shares materials with its source, and GLB sources are
 * cached per URL, so without this the player and every target would fade the
 * same materials (target reveal opacity, first-person mask) and hide each other.
 * Textures stay shared; dispose the returned materials when the clone is dropped.
 */
export function cloneCharacterMaterials(model: THREE.Object3D): THREE.Material[] {
  const clones = new Map<THREE.Material, THREE.Material>();
  const cloneOf = (material: THREE.Material): THREE.Material => {
    let clone = clones.get(material);
    if (!clone) {
      clone = material.clone();
      clones.set(material, clone);
    }
    return clone;
  };
  model.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(cloneOf)
      : cloneOf(mesh.material);
  });
  return [...clones.values()];
}

export type CharacterModelOverride = {
  modelUrl: string;
  /** Animation-only GLB for this body's rig; without it a GLB body stays in rest pose. */
  animationUrl?: string;
  /** Where the weapon sits in the RightHand bone; without it the settings alignment is used. */
  weaponAttach?: CharacterWeaponAttach;
  textureBasePath: string;
  textures: CharacterTextureEntry[] | null;
};

export function useCharacterModel(
  override?: CharacterModelOverride,
): CharacterModelResult {
  const [model, setModel] = useState<THREE.Group | null>(null);
  const [ready, setReady] = useState(false);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  // Actions are keyed by clip name and shared by the game states that map to
  // the same clip (see character-clip-set.ts).
  const fullActionsRef = useRef<Map<string, THREE.AnimationAction>>(new Map());
  const lowerBodyActionsRef = useRef<Map<string, THREE.AnimationAction>>(
    new Map(),
  );
  const upperBodyActionsRef = useRef<Map<string, THREE.AnimationAction>>(
    new Map(),
  );
  const currentBaseActionRef = useRef<THREE.AnimationAction | null>(null);
  const currentUpperBodyActionRef = useRef<THREE.AnimationAction | null>(null);
  const baseGaitRef = useRef<{ gait: ForwardGait }>({ gait: "walk" });
  const footstepSampleRef = useRef<CharacterFootstepSample>({
    normalizedTime: 0,
    clip: "",
    markers: [],
  });
  const clipSetPlanRef = useRef<ClipSetPlan>({
    legs: "rifleIdle",
    legsRate: 1,
    upper: null,
    upperRate: 1,
  });

  useEffect(() => {
    let disposed = false;
    let ownedMaterials: THREE.Material[] = [];

    (async () => {
      try {
        const modelUrl = override?.modelUrl ?? CHARACTER_MODEL_URL;
        // A body animates only from its own gt_rig clip set; without one it
        // stays in its rest pose.
        const glb = isGlbUrl(modelUrl);
        const animationUrl = override?.animationUrl;
        const [source, SkeletonUtils, clipSet] = await Promise.all([
          loadCharacterAsset(modelUrl),
          import("three/examples/jsm/utils/SkeletonUtils.js"),
          animationUrl ? loadCharacterClipSet(animationUrl) : null,
        ]);

        if (disposed) return;
        if (!source) {
          setReady(true);
          return;
        }

        const clone = SkeletonUtils.clone(source) as THREE.Group;
        shareCharacterSkeletons(clone);

        const box = new THREE.Box3().setFromObject(clone);
        const size = new THREE.Vector3();
        box.getSize(size);
        const scale = size.y > 0 ? CHARACTER_TARGET_HEIGHT / size.y : 1;
        clone.scale.setScalar(scale);

        const scaledBox = new THREE.Box3().setFromObject(clone);
        clone.position.y = -scaledBox.min.y;

        clone.traverse((child) => {
          if (!(child as THREE.Mesh).isMesh) return;
          child.castShadow = true;
          child.receiveShadow = true;
          if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
            child.frustumCulled = false;
          }
        });

        // GLB pipeline exports carry their own PBR materials, but the clone
        // still shares them with the cached source (and so with the targets).
        if (glb) {
          ownedMaterials = cloneCharacterMaterials(clone);
        } else {
          await applyCharacterTextures(
            clone,
            override?.textureBasePath,
            override?.textures,
          );
        }
        if (disposed) {
          for (const material of ownedMaterials) material.dispose();
          return;
        }

        const modelBoneNames = new Set<string>();
        clone.traverse((child) => {
          if (
            (child as THREE.Bone).isBone ||
            (child as THREE.SkinnedMesh).isSkinnedMesh
          ) {
            modelBoneNames.add(child.name);
          }
        });

        const mixer = new THREE.AnimationMixer(clone);
        mixerRef.current = mixer;
        clone.userData.__mixer = mixer;
        clone.userData.restPoseOnly = !clipSet;
        baseGaitRef.current.gait = "walk";

        const upperBodyBoneNames = collectUpperBodyBoneNames(clone);
        const fullActions = new Map<string, THREE.AnimationAction>();
        const lowerBodyActions = new Map<string, THREE.AnimationAction>();
        const upperBodyActions = new Map<string, THREE.AnimationAction>();
        const registerActions = (
          key: string,
          sourceClip: THREE.AnimationClip,
          oneShot: boolean,
        ) => {
          sourceClip.tracks = sourceClip.tracks.filter((track) => {
            const boneName = splitTrackName(track.name).nodeName;
            return modelBoneNames.has(boneName);
          });
          const fullAction = mixer.clipAction(sourceClip);
          setActionOneShot(fullAction, oneShot);
          fullActions.set(key, fullAction);

          const lowerBodyClip = cloneFilteredClip(
            sourceClip,
            (boneName) => !upperBodyBoneNames.has(boneName),
          );
          if (lowerBodyClip) {
            const lowerBodyAction = mixer.clipAction(lowerBodyClip);
            setActionOneShot(lowerBodyAction, oneShot);
            lowerBodyActions.set(key, lowerBodyAction);
          }

          const upperBodyClip = cloneFilteredClip(
            sourceClip,
            (boneName) => upperBodyBoneNames.has(boneName),
          );
          if (upperBodyClip) {
            const upperBodyAction = mixer.clipAction(upperBodyClip);
            setActionOneShot(upperBodyAction, oneShot);
            upperBodyActions.set(key, upperBodyAction);
          }
        };

        if (clipSet) {
          // In place and in metres on this body's own bones: used as authored
          // (no remap, no root-motion flattening). "death" is a target clip.
          for (const [clipName, clip] of clipSet) {
            if (clipName === "death") continue;
            registerActions(clipName, clip.clone(), isOneShotGtClip(clipName));
          }
        }
        fullActionsRef.current = fullActions;
        lowerBodyActionsRef.current = lowerBodyActions;
        upperBodyActionsRef.current = upperBodyActions;

        // Players spawn armed, so the body starts in its rifle idle.
        const idleAction = fullActions.get("rifleIdle");
        if (idleAction) {
          idleAction.play();
          currentBaseActionRef.current = idleAction;
        }

        setModel(clone);
      } catch (error) {
        console.warn("[Character] Model warm-up failed", error);
      } finally {
        if (!disposed) {
          setReady(true);
        }
      }
    })();

    return () => {
      disposed = true;
      if (mixerRef.current) {
        mixerRef.current.stopAllAction();
        mixerRef.current.uncacheRoot(mixerRef.current.getRoot());
        mixerRef.current = null;
      }
      for (const material of ownedMaterials) material.dispose();
      ownedMaterials = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [override?.modelUrl, override?.animationUrl]);

  const setAnimState = useCallback((
    state: CharacterAnimState,
    options?: CharacterAnimPlaybackOptions,
  ) => {
    const fadeDuration = Math.max(0, options?.fadeDurationSeconds ?? 0.25);
    const playLayer = (
      currentActionRef: MutableRefObject<THREE.AnimationAction | null>,
      actions: Map<string, THREE.AnimationAction>,
      fallbackActions: Map<string, THREE.AnimationAction> | null,
      clipName: GtClipName | null,
      rate: number,
      layerOptions: {
        desiredDurationSeconds?: number;
        fadeDurationSeconds: number;
        seekNormalizedTime?: number;
      },
    ) => {
      const target = clipName
        ? actions.get(clipName) ?? fallbackActions?.get(clipName) ?? null
        : null;
      const currentAction = currentActionRef.current;
      if (!clipName || !target) {
        if (currentAction) {
          currentAction.fadeOut(layerOptions.fadeDurationSeconds);
          currentActionRef.current = null;
        }
        return;
      }

      // Seek/duration requests drive real one-shots only: a transition state
      // that borrows a loop (crouch enter, run start, ...) just plays the loop.
      const timed = isOneShotGtClip(clipName);
      const seekNormalizedTime = !timed || layerOptions.seekNormalizedTime == null
        ? null
        : THREE.MathUtils.clamp(layerOptions.seekNormalizedTime, 0, 0.999);
      const targetSpeed =
        timed &&
          layerOptions.desiredDurationSeconds &&
          layerOptions.desiredDurationSeconds > 0
          ? target.getClip().duration / layerOptions.desiredDurationSeconds
          : rate;

      if (currentAction && currentAction !== target) {
        // Phase sync: carry over gait cycle position between looping locomotion states
        const shouldPhaseSync = seekNormalizedTime === null &&
          isLocomotionGtClip(currentAction.getClip().name) &&
          isLocomotionGtClip(clipName);

        target.reset();

        if (shouldPhaseSync) {
          const srcDur = currentAction.getClip().duration;
          if (srcDur > 0) {
            const normalizedPhase = (currentAction.time / srcDur) % 1;
            target.time = normalizedPhase * target.getClip().duration;
          }
        } else if (seekNormalizedTime !== null) {
          target.time = target.getClip().duration * seekNormalizedTime;
        }

        target.setEffectiveWeight(1);
        target.setEffectiveTimeScale(targetSpeed);
        target.timeScale = targetSpeed;
        target.play();

        // crossFadeFrom: synchronized weight interpolation (weights sum to 1.0)
        // warp=false: we control timeScale ourselves via the clip's rate
        target.crossFadeFrom(currentAction, layerOptions.fadeDurationSeconds, false);
      } else if (currentAction !== target) {
        // No current action — just fade in from scratch
        target.reset();
        if (seekNormalizedTime !== null) {
          target.time = target.getClip().duration * seekNormalizedTime;
        }
        target.setEffectiveWeight(1);
        target.setEffectiveTimeScale(targetSpeed);
        target.timeScale = targetSpeed;
        target.fadeIn(layerOptions.fadeDurationSeconds).play();
      } else {
        // Same action — just update speed and optionally seek
        target.setEffectiveTimeScale(targetSpeed);
        target.timeScale = targetSpeed;
        if (seekNormalizedTime !== null) {
          target.time = target.getClip().duration * seekNormalizedTime;
          target.play();
        }
      }

      currentActionRef.current = target;
    };

    const lowerOverlayState = options?.lowerBodyState ?? null;
    const upperOverlayState = options?.upperBodyState ?? null;
    const upperFadeDuration = Math.max(
      0,
      options?.upperBodyFadeDurationSeconds ?? fadeDuration,
    );

    // One clip drives the legs (or the whole body) and, when the upper body
    // does something else (aim, reload), a second clip replaces it from spine1
    // up. The base then plays its lower-body-only action so the two never
    // blend on the same bones.
    const plan = resolveClipSetPlan(
      {
        state,
        lowerState: lowerOverlayState,
        upperState: upperOverlayState,
        groundSpeed: options?.groundSpeed ?? 0,
        armed: options?.weaponEquipped,
        aiming: options?.aiming,
        pistol: options?.pistol,
        pistolRaised: options?.pistolRaised,
        movementAction: options?.movementAction,
      },
      baseGaitRef.current,
      clipSetPlanRef.current,
    );
    const legsFadeDuration = lowerOverlayState
      ? Math.max(0, options?.lowerBodyFadeDurationSeconds ?? fadeDuration)
      : fadeDuration;
    playLayer(
      currentBaseActionRef,
      plan.upper ? lowerBodyActionsRef.current : fullActionsRef.current,
      plan.upper ? fullActionsRef.current : null,
      plan.legs,
      plan.legsRate,
      {
        fadeDurationSeconds: options?.movementAction
          ? MOVEMENT_ACTION_FADE_SECONDS
          : legsFadeDuration,
        seekNormalizedTime: options?.movementAction
          ? options.movementActionProgress
          : undefined,
      },
    );
    playLayer(
      currentUpperBodyActionRef,
      upperBodyActionsRef.current,
      null,
      plan.upper,
      plan.upperRate,
      {
        desiredDurationSeconds: options?.upperBodyDesiredDurationSeconds,
        fadeDurationSeconds: upperFadeDuration,
        seekNormalizedTime: options?.upperBodySeekNormalizedTime,
      },
    );
  }, []);

  const getFootstepSample = useCallback((): CharacterFootstepSample | null => {
    const action = currentBaseActionRef.current;
    if (!action) return null;
    const clip = action.getClip();
    if (!isLocomotionGtClip(clip.name) || !(clip.duration > 0)) return null;
    const sample = footstepSampleRef.current;
    sample.normalizedTime =
      THREE.MathUtils.euclideanModulo(action.time, clip.duration) / clip.duration;
    sample.clip = clip.name;
    sample.markers = getGtClipFootsteps(clip.name);
    return sample;
  }, []);

  return { model, ready, setAnimState, getFootstepSample };
}
