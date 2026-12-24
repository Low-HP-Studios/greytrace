import * as THREE from "three";
import { GRIP_FINGERS } from "../../weapons/grips";
import { fingerBends, type FingerShape } from "../../weapons/reloads/finger-shapes";
import { normalizeBoneName } from "../CharacterModel";
import { type ArmSide, getBindMatrices } from "./arm-ik";

/**
 * Turns finger shapes in degrees (weapons/reloads/finger-shapes.ts) into the
 * local rotations of a body's finger bones, for either hand. The joints bend
 * about the same axes as in scripts/blender/grips/hand.py, so "open" and
 * "carry" come out as the made poses have them.
 */

type Joint = {
  rest: THREE.Quaternion;
  /** In the bone's own frame, applied one after the other. */
  axes: THREE.Vector3[];
};

export class FingerShaper {
  private readonly hands: Record<ArmSide, Joint[]>;
  private readonly made: Record<ArmSide, Map<FingerShape, readonly THREE.Quaternion[]>> = { Left: new Map(), Right: new Map() };

  constructor(model: THREE.Object3D) {
    const bind = getBindMatrices(model);
    const bones = new Map<string, THREE.Bone>();
    for (const bone of bind.keys()) bones.set(normalizeBoneName(bone.name).toLowerCase(), bone);
    this.hands = { Left: readHand(bones, bind, "Left"), Right: readHand(bones, bind, "Right") };
  }

  /** Local rotations in the order of GRIP_FINGERS, three joints each; made once per shape. Empty for a body without finger bones. */
  get(side: ArmSide, shape: FingerShape): readonly THREE.Quaternion[] {
    let turns = this.made[side].get(shape);
    if (!turns) {
      const bends = fingerBends(shape);
      turns = this.hands[side].map(({ rest, axes }, i) => {
        const angles: readonly number[] = bends[GRIP_FINGERS[Math.floor(i / 3)]];
        // The first joint takes the first angles, the others one each.
        const from = i % 3 === 0 ? 0 : angles.length - 3 + (i % 3);
        return axes.reduce(
          (turn, axis, a) => turn.multiply(new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(angles[from + a]))),
          rest.clone(),
        );
      });
      this.made[side].set(shape, turns);
    }
    return turns;
  }
}

function readHand(bones: Map<string, THREE.Bone>, bind: Map<THREE.Bone, THREE.Matrix4>, side: ArmSide): Joint[] {
  const boneOf = (name: string) => bones.get(`${side}Hand${name}`.toLowerCase());
  const hand = boneOf("");
  if (!hand || GRIP_FINGERS.some((finger) => ![1, 2, 3].every((joint) => boneOf(`${finger}${joint}`)))) return [];
  const at = (name: string) => new THREE.Vector3().setFromMatrixPosition(bind.get(boneOf(name)!)!);

  // The palm's own axes: along the fingers, towards the index finger, out of the palm.
  const along = at("Middle1").sub(at("")).normalize();
  const across = at("Index1").sub(at("Pinky1"));
  across.addScaledVector(along, -across.dot(along)).normalize();
  const sign = side === "Left" ? 1 : -1;
  const out = new THREE.Vector3().crossVectors(along, across).multiplyScalar(sign);
  const cross = (a: THREE.Vector3, b: THREE.Vector3) => new THREE.Vector3().crossVectors(a, b).normalize();

  return GRIP_FINGERS.flatMap((finger) => {
    const first = at(`${finger}2`).sub(at(`${finger}1`)).normalize();
    const thumb = finger === "Thumb";
    const bend = thumb
      ? cross(first, out.clone().multiplyScalar(0.5).addScaledVector(across, -0.5).addScaledVector(along, 0.3).normalize())
      : cross(first, out);
    return [1, 2, 3].map((joint) => {
      const bone = boneOf(`${finger}${joint}`)!;
      const world = bind.get(bone)!;
      const toBone = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(world)).invert();
      const rest = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().extractRotation(new THREE.Matrix4().copy(bind.get(bone.parent as THREE.Bone)!).invert().multiply(world)),
      );
      const axes = joint > 1
        ? [bend]
        : thumb
        ? [cross(across, out), cross(across, along), first]
        : [out.clone().multiplyScalar(sign), bend];
      return { rest, axes: axes.map((axis) => axis.clone().applyQuaternion(toBone).normalize()) };
    });
  });
}
