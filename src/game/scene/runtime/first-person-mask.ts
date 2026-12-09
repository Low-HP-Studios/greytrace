import * as THREE from "three";

export type CharacterVisibilityCategory = "glove" | "shoe" | "headpart" | "hidden";
export type CharacterVisibilityMaterialEntry = {
  material: THREE.Material;
  category: CharacterVisibilityCategory;
  baseOpacity: number;
  baseTransparent: boolean;
};

export function resolveFirstPersonVisibilityCategory(
  materialName: string,
): CharacterVisibilityCategory {
  const normalized = materialName.trim().toLowerCase();
  if (normalized.includes("glove")) {
    return "glove";
  }
  if (normalized.includes("shoe")) {
    return "shoe";
  }
  // Head and upper-body parts that clip through the camera in FPP — hide them
  if (
    normalized.includes("head") ||
    normalized.includes("eye") ||
    normalized.includes("hair") ||
    normalized.includes("face") ||
    normalized.includes("teeth") ||
    normalized.includes("glass") ||
    normalized.includes("mask") ||
    normalized.includes("neck") ||
    normalized.includes("ear") ||
    normalized.includes("body") ||
    normalized.includes("torso") ||
    normalized.includes("collar") ||
    normalized.includes("chest")
  ) {
    return "headpart";
  }
  return "hidden";
}

export function collectCharacterVisibilityMaterials(
  model: THREE.Group,
): CharacterVisibilityMaterialEntry[] {
  const seen = new Set<THREE.Material>();
  const entries: CharacterVisibilityMaterialEntry[] = [];

  model.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) {
      return;
    }

    const mesh = child as THREE.Mesh;
    const materials = ([] as THREE.Material[]).concat(
      mesh.material as THREE.Material | THREE.Material[],
    );
    for (const material of materials) {
      if (!material || seen.has(material)) {
        continue;
      }
      seen.add(material);
      entries.push({
        material,
        category: resolveFirstPersonVisibilityCategory(material.name ?? ""),
        baseOpacity: material.opacity,
        baseTransparent: material.transparent,
      });
    }
  });

  // If no material was categorized as "glove" or "shoe", this model doesn't
  // use the Trooper naming convention.  Show the entire character in first
  // person by treating all materials as visible ("glove").
  const hasVisibleParts = entries.some(
    (e) => e.category === "glove" || e.category === "shoe",
  );
  if (!hasVisibleParts) {
    for (const entry of entries) {
      entry.category = "glove";
    }
  }

  return entries;
}

export function applyCharacterFirstPersonMask(
  entries: CharacterVisibilityMaterialEntry[],
  maskBlend: number,
  gloveVisibility: number,
  shoeVisibility: number,
  headVisibility: number,
): void {
  const clampedMaskBlend = THREE.MathUtils.clamp(maskBlend, 0, 1);
  if (clampedMaskBlend <= 0.001) {
    for (const entry of entries) {
      const nextTransparent = entry.baseTransparent;
      if (entry.material.transparent !== nextTransparent) {
        entry.material.transparent = nextTransparent;
        entry.material.needsUpdate = true;
      }
      entry.material.visible = true;
      entry.material.opacity = entry.baseOpacity;
    }
    return;
  }

  for (const entry of entries) {
    const categoryVisibility = entry.category === "glove"
      ? gloveVisibility
      : entry.category === "shoe"
      ? shoeVisibility
      : entry.category === "headpart"
      ? headVisibility
      : 0; // "hidden" — any unrecognized material is invisible in FPP
    const nextOpacity = entry.baseOpacity * THREE.MathUtils.clamp(
      categoryVisibility,
      0,
      1,
    );
    const nextVisible = nextOpacity > 0.02;
    const nextTransparent = entry.baseTransparent || nextOpacity < 0.999;
    if (entry.material.transparent !== nextTransparent) {
      entry.material.transparent = nextTransparent;
      entry.material.needsUpdate = true;
    }
    entry.material.visible = nextVisible;
    entry.material.opacity = nextOpacity;
  }
}
