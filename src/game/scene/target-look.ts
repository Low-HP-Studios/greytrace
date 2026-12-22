import * as THREE from "three";
import { TARGET_PALETTES } from "../settings/target-colors";
import type { TargetColor } from "../types";
import { cloneCharacterMaterials } from "./CharacterModel";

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

export type TargetLook = {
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

  return {
    setColor(color) {
      const palette = TARGET_PALETTES[color];
      for (const { part, material } of suit) {
        if (part !== "shoes") material.color.set(palette[part]);
      }
    },
    dispose() {
      for (const material of materials) material.dispose();
    },
  };
}
