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

const MALE = CHARACTER_REGISTRY[0];

/**
 * What dummies and bots are, whatever body the player has: a robot on the skeleton of the male body, so his clips and
 * his hold on the bots' rifle are its own (scripts/blender/make_robot.py). Nobody can play it.
 */
export const ROBOT = {
  modelUrl: `${CHARACTER_BASE}/robot/gt_robot.glb`,
  /** Lighter ones for those that are small on screen, finest first (runtime/character-mesh-lod.ts). */
  farModelUrls: [`${CHARACTER_BASE}/robot/gt_robot_lod1.glb`, `${CHARACTER_BASE}/robot/gt_robot_lod2.glb`],
  animationUrl: MALE.animationUrl!,
  weaponAttach: MALE.weaponAttach!,
  /** The body whose made grips are its own (weapons/grips). */
  gripsOf: MALE.id,
};

export function getCharacterById(id: string): CharacterDefinition {
  return (
    CHARACTER_REGISTRY.find((c) => c.id === id) ??
    CHARACTER_REGISTRY.find((c) => c.id === DEFAULT_CHARACTER_ID)!
  );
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
