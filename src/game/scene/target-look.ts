import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { gameNow } from "../game-clock";
import { TARGET_PALETTES } from "../settings/target-colors";
import type { TargetColor } from "../types";
import { cloneCharacterMaterials } from "./CharacterModel";
import { createJoinedMaterial, joinBody, type PartLook } from "./runtime/joined-body";
import { TARGET_FLASH_MS } from "./scene-constants";

/**
 * What the range dummies and bots wear: the player's body, drawn as a training
 * suit in the target colour with dark shoes. The arms, legs and feet of the
 * body are skin; here they become sleeves, leggings and shoes, because a target
 * 60 m away is only about 30 pixels tall and must read as one colour.
 */

type SuitPart = "top" | "bottom" | "shoes";

/** By GLB material name; the head and hands keep their skin. */
const SUIT_PARTS: Record<string, SuitPart> = {
  cloth_base_top: "top",
  skin_arms: "top",
  cloth_base_bottom: "bottom",
  skin_legs: "bottom",
  skin_feet: "shoes",
};
const SHOE_COLOR = "#1c1c20";
const FABRIC_ROUGHNESS = 0.88;
/** The skin's own relief (veins, toes) is softened under fabric. */
const COVERED_SKIN_RELIEF = 0.35;
/** Peak glow of the hit flash (in the palette's own bright shade): weak, so that the spray shows where it was hit. */
const FLASH_GLOW = 0.22;

export type TargetLook = {
  /** Each material's twin that glows; a hit target wears these for the flash. */
  flash: ReadonlyMap<THREE.Material, THREE.MeshStandardMaterial>;
  /** Glow of the twins, 0 to 1. */
  setFlash: (level: number) => void;
  setColor: (color: TargetColor) => void;
  dispose: () => void;
};

/**
 * Gives a prepared target model its own materials. Every dummy cloned from the
 * model shares them, and the player's body (same GLB) is never touched.
 */
export function createTargetLook(model: THREE.Object3D): TargetLook {
  const materials = cloneCharacterMaterials(model);
  const suit: Array<{ part: SuitPart; material: THREE.MeshStandardMaterial }> = [];
  for (const material of materials) {
    const part = SUIT_PARTS[material.name];
    if (!part || !(material instanceof THREE.MeshStandardMaterial)) continue;
    // Plain dyed fabric: only the relief of the original surface is kept.
    material.map = null;
    material.roughnessMap = null;
    material.metalnessMap = null;
    material.roughness = FABRIC_ROUGHNESS;
    material.metalness = 0;
    if (material.name.startsWith("skin_")) material.normalScale.multiplyScalar(COVERED_SKIN_RELIEF);
    if (part === "shoes") material.color.set(SHOE_COLOR);
    suit.push({ part, material });
  }

  // Same shader as the originals, so the first hit compiles nothing.
  const flash = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  for (const material of materials) {
    if (!(material instanceof THREE.MeshStandardMaterial)) continue;
    flash.set(material, material.clone());
  }

  return {
    flash,
    setFlash(level) {
      for (const twin of flash.values()) twin.emissiveIntensity = FLASH_GLOW * level;
    },
    setColor(color) {
      const palette = TARGET_PALETTES[color];
      for (const twin of flash.values()) twin.emissive.set(palette.flash);
      for (const { part, material } of suit) {
        if (part === "shoes") continue;
        material.color.set(palette[part]);
        flash.get(material)?.color.copy(material.color);
      }
    },
    dispose() {
      for (const material of materials) material.dispose();
      for (const twin of flash.values()) twin.dispose();
    },
  };
}

/**
 * The same as one mesh with one material, for a phone (runtime/joined-body.ts).
 * A body that is not made like ours keeps its parts.
 */
export function createJoinedTargetLook(model: THREE.Object3D): TargetLook {
  const parts: THREE.MeshStandardMaterial[] = [];
  model.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh && mesh.material instanceof THREE.MeshStandardMaterial) parts.push(mesh.material);
  });
  const skin = parts.find(({ name, map, normalMap, roughnessMap, metalnessMap, aoMap }) =>
    !SUIT_PARTS[name] && map && normalMap && roughnessMap && metalnessMap && aoMap);
  const cloth = parts.find(({ name, normalMap }) => name.startsWith("cloth_") && normalMap)?.normalMap;
  // One set of pictures for the skin, one for the cloth.
  const isOurs = skin && cloth && parts.every(({ name, normalMap, map }) =>
    normalMap === (name.startsWith("cloth_") ? cloth : skin.normalMap) && (SUIT_PARTS[name] || map === skin.map));
  if (!isOurs) return createTargetLook(model);

  const looks = parts.map(({ name, color }): PartLook => {
    const part = SUIT_PARTS[name];
    const isCloth = name.startsWith("cloth_");
    return {
      color: part === "shoes" ? new THREE.Color(SHOE_COLOR) : color.clone(),
      isSkin: !part, isCloth, roughness: FABRIC_ROUGHNESS, relief: part && !isCloth ? COVERED_SKIN_RELIEF : 1,
    };
  });
  const base = createJoinedMaterial(skin, cloth, looks);
  if (!joinBody(model, base)) {
    base.dispose();
    return createTargetLook(model);
  }
  const twin = createJoinedMaterial(skin, cloth, looks);
  return {
    flash: new Map([[base, twin]]),
    setFlash(level) {
      twin.emissiveIntensity = FLASH_GLOW * level;
    },
    setColor(color) {
      const palette = TARGET_PALETTES[color];
      twin.emissive.set(palette.flash);
      parts.forEach(({ name }, index) => {
        const part = SUIT_PARTS[name];
        if (part && part !== "shoes") looks[index].color.set(palette[part]);
      });
    },
    dispose() {
      base.dispose();
      twin.dispose();
    },
  };
}

type FlashMesh = { mesh: THREE.Mesh; base: THREE.Material; twin: THREE.Material };

/**
 * Plays the hit flash of one target until `hitUntil` (game time).
 * The twins are shared, so two targets hit within one flash glow alike.
 */
export function useTargetHitFlash(
  character: THREE.Object3D | null,
  look: TargetLook | null,
  hitUntil: number,
): void {
  const litRef = useRef(false);
  const meshes = useMemo(() => {
    const found: FlashMesh[] = [];
    character?.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const twin = look?.flash.get(mesh.material);
      if (twin) found.push({ mesh, base: mesh.material, twin });
    });
    return found;
  }, [character, look]);

  useEffect(() => () => {
    for (const { mesh, base } of meshes) mesh.material = base;
    litRef.current = false;
  }, [meshes]);

  useFrame(() => {
    const remaining = hitUntil > 0 ? hitUntil - gameNow() : 0;
    const lit = remaining > 0;
    if (lit !== litRef.current) {
      litRef.current = lit;
      for (const { mesh, base, twin } of meshes) mesh.material = lit ? twin : base;
    }
    if (lit) look?.setFlash(Math.min(1, remaining / TARGET_FLASH_MS) ** 2);
  });
}
