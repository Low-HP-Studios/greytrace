import * as THREE from "three";

export type CharacterVisibilityCategory = "glove" | "shoe" | "headpart" | "hidden";
export type CharacterVisibilityMaterialEntry = {
  material: THREE.Material;
  category: CharacterVisibilityCategory;
  baseOpacity: number;
  baseTransparent: boolean;
  /** Arm materials only: shader uniform that fades the upper arm out (0..1). */
  upperArmFade?: { value: number };
};

// Bones whose skin is the upper arm, shoulder and torso. In first person these
// sit right under the camera and fill the view when looking down, so the arm
// material fades them out (keeping the forearms and hands) and the look-down
// body silhouette leaves them out (keeping the legs).
const UPPER_ARM_BONES: ReadonlySet<string> = new Set([
  "leftarm",
  "rightarm",
  "leftshoulder",
  "rightshoulder",
  "spine",
  "spine1",
  "spine2",
  "neck",
  "head",
]);
const UPPER_ARM_ATTRIBUTE = "gtUpperArm";

/** Per-vertex share of the skin weights that belongs to UPPER_ARM_BONES. */
export function ensureUpperArmAttribute(mesh: THREE.SkinnedMesh): boolean {
  const geometry = mesh.geometry;
  if (geometry.getAttribute(UPPER_ARM_ATTRIBUTE)) return true;
  const skinIndex = geometry.getAttribute("skinIndex");
  const skinWeight = geometry.getAttribute("skinWeight");
  if (!skinIndex || !skinWeight) return false;
  const upperBone = mesh.skeleton.bones.map((bone) =>
    UPPER_ARM_BONES.has(bone.name.toLowerCase())
  );
  if (!upperBone.some(Boolean)) return false;
  const values = new Float32Array(skinIndex.count);
  for (let i = 0; i < skinIndex.count; i++) {
    let upper = 0;
    let total = 0;
    for (let j = 0; j < 4; j++) {
      const weight = skinWeight.getComponent(i, j);
      total += weight;
      if (upperBone[skinIndex.getComponent(i, j)]) upper += weight;
    }
    values[i] = total > 0 ? upper / total : 0;
  }
  geometry.setAttribute(
    UPPER_ARM_ATTRIBUTE,
    new THREE.BufferAttribute(values, 1),
  );
  return true;
}

export function installUpperArmFade(
  material: THREE.Material,
  initialFade = 0,
): { value: number } {
  const uniform = { value: initialFade };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.gtUpperArmFade = uniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nattribute float ${UPPER_ARM_ATTRIBUTE};\nvarying float vGtUpperArm;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\nvGtUpperArm = ${UPPER_ARM_ATTRIBUTE};`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float gtUpperArmFade;\nvarying float vGtUpperArm;",
      )
      .replace(
        "#include <dithering_fragment>",
        "#include <dithering_fragment>\n" +
          "gl_FragColor.a *= 1.0 - gtUpperArmFade * smoothstep(0.3, 0.6, vGtUpperArm);\n" +
          "if (gl_FragColor.a < 0.02) discard;",
      );
  };
  material.customProgramCacheKey = () => "gt-upper-arm-fade";
  material.needsUpdate = true;
  return uniform;
}

export function resolveFirstPersonVisibilityCategory(
  materialName: string,
): CharacterVisibilityCategory {
  const normalized = materialName.trim().toLowerCase();
  // "skin_hands" / "skin_arms" / "skin_feet" are the gt_rig base bodies' slots.
  if (
    normalized.includes("glove") ||
    normalized.includes("skin_hand") ||
    normalized.includes("skin_arm")
  ) {
    return "glove";
  }
  if (normalized.includes("shoe") || normalized.includes("skin_feet")) {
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
      const entry: CharacterVisibilityMaterialEntry = {
        material,
        category: resolveFirstPersonVisibilityCategory(material.name ?? ""),
        baseOpacity: material.opacity,
        baseTransparent: material.transparent,
      };
      if (
        (material.name ?? "").toLowerCase().includes("skin_arm") &&
        (mesh as THREE.SkinnedMesh).isSkinnedMesh &&
        ensureUpperArmAttribute(mesh as THREE.SkinnedMesh)
      ) {
        entry.upperArmFade = installUpperArmFade(material);
      }
      entries.push(entry);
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
  upperArmFade = 0,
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
      if (entry.upperArmFade) entry.upperArmFade.value = 0;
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
    const armFade = entry.upperArmFade
      ? THREE.MathUtils.clamp(upperArmFade, 0, 1)
      : 0;
    if (entry.upperArmFade) entry.upperArmFade.value = armFade;
    const nextTransparent = entry.baseTransparent ||
      nextOpacity < 0.999 ||
      armFade > 0.001;
    if (entry.material.transparent !== nextTransparent) {
      entry.material.transparent = nextTransparent;
      entry.material.needsUpdate = true;
    }
    entry.material.visible = nextVisible;
    entry.material.opacity = nextOpacity;
  }
}
