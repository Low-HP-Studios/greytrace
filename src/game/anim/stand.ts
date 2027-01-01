import * as THREE from "three";
import data from "./stand.json";

/**
 * Standing at ease with empty hands, one picture of it for each body: every bone's
 * own turn and the place of the hips. Made by scripts/blender/make_stand.py.
 */
type Stand = { hips: number[]; turns: Record<string, number[]> };

const STANDS: Record<string, Stand | undefined> = data;
const ARMS = /^(Left|Right)(Shoulder|Arm|ForeArm|Hand)/;

/** How the arms and fingers of a range dummy hang: bone name -> its own turn. The robot has the bones of Base M. */
export function armsAtEase(): Map<string, THREE.Quaternion> {
  return new Map(
    Object.entries(data["m-noedge"].turns)
      .filter(([bone]) => ARMS.test(bone))
      .map(([bone, turn]) => [bone, new THREE.Quaternion().fromArray(turn).normalize()]),
  );
}

/** Puts the body of this character into it. */
export function standAtEase(model: THREE.Object3D, characterId: string): void {
  const stand = STANDS[characterId];
  if (!stand) return;
  model.traverse((bone) => {
    const turn = (bone as THREE.Bone).isBone ? stand.turns[bone.name] : undefined;
    if (!turn) return;
    bone.quaternion.fromArray(turn).normalize();
    if (bone.name === "Hips") bone.position.fromArray(stand.hips);
  });
}
