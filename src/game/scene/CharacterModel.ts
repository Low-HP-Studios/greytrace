import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import { loadGlbAsset } from "../AssetLoader";
import type { CharacterWeaponAttach } from "../characters";
import { afterPicture } from "../phone/picture-first";
import { getSession } from "../session";
import {
  type ClipSetPlan,
  type ForwardGait,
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
  type CharacterAnimState,
} from "./scene-constants";

import { ClipCrossfade } from "./runtime/clip-crossfade";
import { shareCharacterSkeletons } from "./runtime/skeleton-share";

/** Crossfade into and out of a movement action clip (slide, wall kick, landing). */
const MOVEMENT_ACTION_FADE_SECONDS = 0.1;
/** Layers of a gt_rig clip set (runtime/clip-crossfade.ts). */
const LEGS_LAYER = 0;
const UPPER_BODY_LAYER = 1;

export type CharacterFootstepSample = {
  normalizedTime: number;
  /** The playing clip's name and its own foot plants. */
  clip: string;
  markers: readonly GtFootstep[];
};

export type CharacterModelResult = {
  model: THREE.Group | null;
  /** A body is there, or could not be loaded. */
  ready: boolean;
  /** The same for the one asked for now: while another loads, the one before stays. */
  current: boolean;
  setAnimState: (
    state: CharacterAnimState,
    options?: CharacterAnimPlaybackOptions,
  ) => void;
  /** Steps the fades and the mixer; call once per frame after `setAnimState`. */
  updateAnimation: (delta: number) => void;
  /** Stops every clip: something else moves the bones. The next `setAnimState` starts afresh. */
  releaseClips: () => void;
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
  /** Its id in characters.ts: which made grips are its own (weapons/grips). */
  id?: string;
  modelUrl: string;
  /** Animation-only GLB for this body's rig; without it the body stays in rest pose. */
  animationUrl?: string;
  /** Where the weapon sits in the RightHand bone; without it the settings alignment is used. */
  weaponAttach?: CharacterWeaponAttach;
};

export function useCharacterModel(
  override?: CharacterModelOverride,
): CharacterModelResult {
  const [model, setModel] = useState<THREE.Group | null>(null);
  /** The body that has loaded, or could not be: its file. */
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const wantedUrl = override?.modelUrl ?? CHARACTER_MODEL_URL;
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  // Actions are keyed by clip name and shared by the game states that map to
  // the same clip (see character-clip-set.ts).
  const lowerBodyActionsRef = useRef<Map<string, THREE.AnimationAction>>(
    new Map(),
  );
  const upperBodyActionsRef = useRef<Map<string, THREE.AnimationAction>>(
    new Map(),
  );
  // The legs and the upper body are two layers with their own fades.
  const clipFadeRef = useRef<ClipCrossfade | null>(null);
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
        if (getSession().phase === "menu") await afterPicture();
        if (disposed) return;
        // A body animates only from its own gt_rig clip set; without one it
        // stays in its rest pose.
        const animationUrl = override?.animationUrl;
        const [source, SkeletonUtils, clipSet] = await Promise.all([
          loadGlbAsset(wantedUrl),
          import("three/examples/jsm/utils/SkeletonUtils.js"),
          animationUrl ? loadCharacterClipSet(animationUrl) : null,
        ]);

        if (disposed) return;
        if (!source) return;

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

        // The clone shares its materials with the cached source (and so with
        // the targets).
        ownedMaterials = cloneCharacterMaterials(clone);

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
        const clipFade = new ClipCrossfade(2, isLocomotionGtClip);
        clipFadeRef.current = clipFade;
        baseGaitRef.current.gait = "walk";

        const upperBodyBoneNames = collectUpperBodyBoneNames(clone);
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
        lowerBodyActionsRef.current = lowerBodyActions;
        upperBodyActionsRef.current = upperBodyActions;

        // Players spawn armed, so the body starts in its rifle idle.
        const legs = lowerBodyActions.get("rifleIdle");
        const upper = upperBodyActions.get("rifleIdle");
        if (legs) clipFade.play(LEGS_LAYER, legs, { fade: 0, timeScale: 1 });
        if (upper) clipFade.play(UPPER_BODY_LAYER, upper, { fade: 0, timeScale: 1 });

        setModel(clone);
      } catch (error) {
        console.warn("[Character] Model warm-up failed", error);
      } finally {
        if (!disposed) {
          setLoadedUrl(wantedUrl);
        }
      }
    })();

    return () => {
      disposed = true;
      if (mixerRef.current) {
        mixerRef.current.stopAllAction();
        mixerRef.current.uncacheRoot(mixerRef.current.getRoot());
        mixerRef.current = null;
        clipFadeRef.current = null;
      }
      for (const material of ownedMaterials) material.dispose();
      ownedMaterials = [];
    };
  }, [wantedUrl, override?.animationUrl]);

  const setAnimState = useCallback((
    state: CharacterAnimState,
    options?: CharacterAnimPlaybackOptions,
  ) => {
    const clipFade = clipFadeRef.current;
    if (!clipFade) return;
    const fadeDuration = Math.max(0, options?.fadeDurationSeconds ?? 0.25);
    const lowerOverlayState = options?.lowerBodyState ?? null;
    const upperFadeDuration = Math.max(
      0,
      options?.upperBodyFadeDurationSeconds ?? fadeDuration,
    );

    // The legs and the upper body (spine1 up) are two layers with their own
    // fades. The upper body plays the legs' clip unless it does something else
    // (aim, pistol, reload).
    const plan = resolveClipSetPlan(
      {
        state,
        lowerState: lowerOverlayState,
        upperState: options?.upperBodyState ?? null,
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
    const playClip = (
      layer: number,
      actions: Map<string, THREE.AnimationAction>,
      clipName: string,
      rate: number,
      fade: number,
    ) => {
      const action = actions.get(clipName);
      if (!action) return;
      // Only real one-shots are seeked: a transition state that borrows a loop
      // (crouch enter, run start, ...) just plays the loop.
      const seek = options?.movementAction && isOneShotGtClip(clipName) &&
          clipName === plan.legs
        ? THREE.MathUtils.clamp(options.movementActionProgress ?? 0, 0, 0.999)
        : null;
      clipFade.play(layer, action, { fade, timeScale: rate, seek });
    };
    const legsFade = options?.movementAction
      ? MOVEMENT_ACTION_FADE_SECONDS
      : lowerOverlayState
      ? Math.max(0, options?.lowerBodyFadeDurationSeconds ?? fadeDuration)
      : fadeDuration;
    playClip(LEGS_LAYER, lowerBodyActionsRef.current, plan.legs, plan.legsRate, legsFade);
    // Without an upper-body clip of its own the torso follows the legs clip.
    if (plan.upper) {
      playClip(
        UPPER_BODY_LAYER,
        upperBodyActionsRef.current,
        plan.upper,
        plan.upperRate,
        upperFadeDuration,
      );
    } else {
      playClip(UPPER_BODY_LAYER, upperBodyActionsRef.current, plan.legs, plan.legsRate, legsFade);
    }
  }, []);

  const updateAnimation = useCallback((delta: number) => {
    clipFadeRef.current?.update(delta);
    mixerRef.current?.update(delta);
  }, []);

  const releaseClips = useCallback(() => {
    clipFadeRef.current?.clear(LEGS_LAYER);
    clipFadeRef.current?.clear(UPPER_BODY_LAYER);
    mixerRef.current?.stopAllAction();
  }, []);

  const getFootstepSample = useCallback((): CharacterFootstepSample | null => {
    const action = clipFadeRef.current?.current(LEGS_LAYER);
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

  return { model, ready: loadedUrl !== null, current: loadedUrl === wantedUrl, setAnimState, updateAnimation, releaseClips, getFootstepSample };
}
