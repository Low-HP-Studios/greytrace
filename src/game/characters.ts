const CHARACTER_BASE = '/assets/models/character';

/**
 * Where the held weapon sits in the RightHand bone, in that bone's local frame
 * (glTF keeps Blender's bone axes, Y along the bone). Unit directions, metres.
 * Values come from the animation export reports (`right_hand_weapon_frame`):
 * every clip of a body holds this one hand pose relative to the rifle.
 */
export type CharacterWeaponAttach = {
  barrel: [number, number, number];
  up: [number, number, number];
  grip: [number, number, number];
  /** From outside, the heavy at the hip: out to the side and up (metres), so its stock passes this body's ribs. */
  heavyHip?: [number, number];
  /** Metres a gun slung on the back hangs further out over the T-shirt, which falls straight. An outfit with a shape has its own `backRoom`. */
  backRoom?: number;
  /** Metres added to an outfit's own `backRoom` on this body. */
  outfitBackRoom?: number;
};

export type CharacterDefinition = {
  id: string;
  displayName: string;
  modelUrl: string;
  /**
   * Lighter meshes of the same body on the same rig, finest first, for targets
   * and bots that are small on screen (scripts/blender/export_body_lods.py).
   */
  farModelUrls: string[];
  /** Animation-only GLB (armature gt_rig) with this body's clips. */
  animationUrl?: string;
  weaponAttach?: CharacterWeaponAttach;
};

// Base bodies and their clip sets from scripts/blender (see
// scripts/blender/README.md). Each body animates only from its own
// gt_*_anims_*.glb; the bones match by name.
const BODY_BASE = `${CHARACTER_BASE}/base`;

export const DEFAULT_CHARACTER_ID = 'm-noedge';

export const CHARACTER_REGISTRY: CharacterDefinition[] = [
  {
    id: 'm-noedge',
    displayName: 'Male',
    modelUrl: `${BODY_BASE}/gt_m_body_noedge.glb`,
    farModelUrls: [
      `${BODY_BASE}/gt_m_body_noedge_lod1.glb`,
      `${BODY_BASE}/gt_m_body_noedge_lod2.glb`,
    ],
    animationUrl: `${BODY_BASE}/gt_m_anims_noedge.glb`,
    weaponAttach: {
      barrel: [0.0006, 0.8881, 0.4596],
      up: [-0.0635, -0.4586, 0.8863],
      grip: [-0.0265, 0.0838, 0.0167],
      heavyHip: [0.035, 0.03],
      backRoom: 0.045,
    },
  },
  {
    id: 'f-swat',
    displayName: 'Female',
    modelUrl: `${BODY_BASE}/gt_f_body_swat.glb`,
    farModelUrls: [
      `${BODY_BASE}/gt_f_body_swat_lod1.glb`,
      `${BODY_BASE}/gt_f_body_swat_lod2.glb`,
    ],
    animationUrl: `${BODY_BASE}/gt_f_anims_swat.glb`,
    weaponAttach: {
      barrel: [0.0684, 0.8931, 0.4446],
      up: [0.0783, -0.4491, 0.8901],
      grip: [-0.024, 0.0839, 0.0197],
      backRoom: 0.055,
      outfitBackRoom: 0.022,
    },
  },
];

export function getCharacterById(id: string): CharacterDefinition {
  return (
    CHARACTER_REGISTRY.find((c) => c.id === id) ??
    CHARACTER_REGISTRY.find((c) => c.id === DEFAULT_CHARACTER_ID)!
  );
}

const NO_FAR_MODELS: string[] = [];

/** The far meshes of a body model; none for a model without them. */
export function getFarModelUrls(modelUrl: string): string[] {
  return CHARACTER_REGISTRY.find((c) => c.modelUrl === modelUrl)?.farModelUrls ?? NO_FAR_MODELS;
}

export function isCharacterId(id: unknown): id is CharacterDefinition["id"] {
  return typeof id === "string" && CHARACTER_REGISTRY.some((c) => c.id === id);
}

export function isCharacterSelectable(
  id: unknown,
): id is CharacterDefinition["id"] {
  return isCharacterId(id);
}

export function normalizePlayableCharacterId(
  id: unknown,
): CharacterDefinition["id"] {
  return isCharacterSelectable(id) ? id : DEFAULT_CHARACTER_ID;
}
