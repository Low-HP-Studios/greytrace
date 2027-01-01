import { useEffect, useState } from "react";
import * as THREE from "three";
import { loadGlbAsset } from "../AssetLoader";
import type { CharacterWeaponAttach } from "../characters";
import { afterPicture } from "../phone/picture-first";
import { getSession } from "../session";
import { CHARACTER_MODEL_URL, CHARACTER_TARGET_HEIGHT } from "./scene-constants";
import { shareCharacterSkeletons } from "./runtime/skeleton-share";

export type CharacterModelResult = {
  model: THREE.Group | null;
  /** A body is there, or could not be loaded. */
  ready: boolean;
  /** The same for the one asked for now: while another loads, the one before stays. */
  current: boolean;
};

export function normalizeBoneName(name: string): string {
  return name
    .replace(/^mixamorig:/, "")
    .replace(/^mixamorig_/, "");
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
  useEffect(() => {
    let disposed = false;
    let ownedMaterials: THREE.Material[] = [];

    (async () => {
      try {
        if (getSession().phase === "menu") await afterPicture();
        if (disposed) return;
        const [source, SkeletonUtils] = await Promise.all([
          loadGlbAsset(wantedUrl),
          import("three/examples/jsm/utils/SkeletonUtils.js"),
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
      for (const material of ownedMaterials) material.dispose();
      ownedMaterials = [];
    };
  }, [wantedUrl]);

  return { model, ready: loadedUrl !== null, current: loadedUrl === wantedUrl };
}
