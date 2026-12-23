import * as THREE from "three";

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _turn = new THREE.Quaternion();

/** How a clip holds these bones in its first frame: bone name -> local rotation. */
export function firstFrameTurns(clip: THREE.AnimationClip | null | undefined, bones: RegExp): Map<string, THREE.Quaternion> {
  const turns = new Map<string, THREE.Quaternion>();
  for (const track of clip?.tracks ?? []) {
    const [bone, property] = track.name.split(".");
    if (property === "quaternion" && bones.test(bone)) turns.set(bone, new THREE.Quaternion().fromArray(track.values));
  }
  return turns;
}

/**
 * A pose kept or put back: the bones' own rotations, and where the hips (the
 * first bone) are. It carries a body softly from one source of its pose to
 * another, such as from our own motion (src/game/anim) to a clip.
 */
export class KeptPose {
  private readonly turns: THREE.Quaternion[];
  private readonly hips = new THREE.Vector3();

  constructor(private readonly bones: readonly THREE.Bone[]) {
    this.turns = bones.map(() => new THREE.Quaternion());
  }

  keep(): void {
    for (let i = 0; i < this.bones.length; i += 1) this.turns[i].copy(this.bones[i].quaternion);
    this.hips.copy(this.bones[0].position);
  }

  restore(): void {
    for (let i = 0; i < this.bones.length; i += 1) this.bones[i].quaternion.copy(this.turns[i]);
    this.bones[0].position.copy(this.hips);
  }

  /** The character turned by this much under the pose, which stays where it was. */
  turn(yaw: number): void {
    const above = this.bones[0].parent;
    if (!above || Math.abs(yaw) < 1e-5) return;
    // The bones above the hips are not animated: their turn is the rest pose's.
    _q.copy(above.quaternion);
    _turn.copy(_q).invert().multiply(_q2.setFromAxisAngle(UP, yaw)).multiply(_q);
    this.turns[0].premultiply(_turn);
    this.hips.applyQuaternion(_turn);
  }

  /** Lays this pose over the bones: 1 all of it, 0 nothing. */
  lay(share: number): void {
    for (let i = 0; i < this.bones.length; i += 1) this.bones[i].quaternion.slerp(this.turns[i], share);
    this.bones[0].position.lerp(this.hips, share);
  }
}
