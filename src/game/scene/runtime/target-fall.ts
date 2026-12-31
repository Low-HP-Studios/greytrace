import * as THREE from "three";
import { PART, PART_JOINT, PARTS, REST_JOINTS, type RestPose, GUN, makeHumanShape, type PartName, type RagdollShape, type TrunkDepth } from "../../../sim/ragdoll/human-shape";
import { createMoveWorld, type MapSource } from "../../../sim/movement/world";
import { type FallWorld, type HitPlace, Ragdoll } from "../../../sim/ragdoll/ragdoll";
import type { TargetHitZone, TargetVisualHandle } from "../../target-logic";
import { getBindMatrices } from "./arm-ik";
import type { TargetAnimLod } from "./target-anim-lod";

/**
 * The fall of a dummy or a bot: joins the ragdoll (src/sim/ragdoll) to the bones of one body, with our
 * own motion and with the clips alike. It starts from the bones as they were last drawn, so the first
 * frame of a fall is the last one of his life, and ends with `rise`, which puts every bone back.
 *
 * As with the motion, the pose goes on the bones just before they are drawn (`lod.pose`). Once he lies
 * still the bones are left alone, and nothing runs until he comes back.
 */

/** Bones that turn with one part, or lie between two of them (`share` of the second). Parents first. */
const DRIVEN: readonly (readonly [bone: string, part: PartName, second?: PartName, share?: number])[] = [
  ["Hips", "pelvis"], ["Spine", "pelvis", "chest", 0.33], ["Spine1", "pelvis", "chest", 0.67], ["Spine2", "chest"],
  ["Neck", "chest", "head", 0.5], ["Head", "head"],
  ["LeftShoulder", "chest"], ["LeftArm", "upperArmL"], ["LeftForeArm", "foreArmL"],
  ["RightShoulder", "chest"], ["RightArm", "upperArmR"], ["RightForeArm", "foreArmR"],
  ["LeftUpLeg", "thighL"], ["LeftLeg", "shinL"], ["LeftFoot", "footL"],
  ["RightUpLeg", "thighR"], ["RightLeg", "shinR"], ["RightFoot", "footR"],
];

type Driven = {
  bone: THREE.Bone;
  part: number;
  second: number;
  share: number;
  /** Of the list, -1: above the hips. */
  parent: number;
  /** Its turn in the world when he fell, and in this frame. */
  found: THREE.Quaternion;
  now: THREE.Quaternion;
};

/** What all bodies of one model share. */
type Measured = { shape: RagdollShape; restTurns: Map<string, THREE.Quaternion> };
const measured = new WeakMap<object, Measured>();

const _p = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _numbers = new Float64Array(4);
const _above = new THREE.Quaternion();

function findBones(character: THREE.Object3D): Map<string, THREE.Bone> {
  const bones = new Map<string, THREE.Bone>();
  character.traverse((node) => {
    if ((node as THREE.Bone).isBone && !bones.has(node.name)) bones.set(node.name, node as THREE.Bone);
  });
  return bones;
}

const TRUNK_BONE = /Hips|Spine|Shoulder|UpLeg/;

/** How deep the drawn trunk is at each height, read once from the mesh in its rest pose. */
function measureTrunk(character: THREE.Object3D): TrunkDepth {
  const spots: number[] = [];
  const scale = character.scale.x;
  character.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (!position || !skinIndex || !skinWeight) return;
    const trunk = mesh.skeleton.bones.map((bone) => TRUNK_BONE.test(bone.name));
    for (let i = 0; i < position.count; i += 1) {
      let most = 0;
      for (let k = 1; k < 4; k += 1) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, most)) most = k;
      if (!trunk[skinIndex.getComponent(i, most)]) continue;
      _p.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix).multiplyScalar(scale);
      if (Math.abs(_p.x) < 0.12) spots.push(_p.y, _p.z);
    }
  });
  return (y) => {
    let front = -Infinity;
    let back = Infinity;
    for (let i = 0; i < spots.length; i += 2) {
      if (Math.abs(spots[i] - y) > 0.03) continue;
      front = Math.max(front, spots[i + 1]);
      back = Math.min(back, spots[i + 1]);
    }
    return front - back > 0.1 ? [front, back] : [0.09, -0.15];
  };
}

/** The body's rest pose in metres of the game; null for a model that is not one of our bodies. */
function measure(character: THREE.Object3D, bones: Map<string, THREE.Bone>): Measured | null {
  let geometry: THREE.BufferGeometry | null = null;
  character.traverse((node) => {
    geometry ??= (node as THREE.SkinnedMesh).isSkinnedMesh ? (node as THREE.SkinnedMesh).geometry : null;
  });
  if (!geometry) return null;
  const known = measured.get(geometry);
  if (known) return known;
  const bind = getBindMatrices(character);
  const rest = {} as Record<string, [number, number, number]>;
  const restTurns = new Map<string, THREE.Quaternion>();
  const scale = character.scale.x;
  for (const name of REST_JOINTS) {
    const bone = bones.get(name);
    const matrix = bone && bind.get(bone);
    if (!matrix) return null;
    matrix.decompose(_p, _q, _s);
    rest[name] = [_p.x * scale, _p.y * scale, _p.z * scale];
    restTurns.set(name, _q.clone());
  }
  // The shoulders say how broad he is.
  const thick = 0.5 + (0.5 * (rest.LeftArm[0] - rest.RightArm[0])) / (0.378 * (1.65 / 1.8));
  const result = { shape: makeHumanShape(rest as unknown as RestPose, thick, measureTrunk(character)), restTurns };
  measured.set(geometry, result);
  return result;
}

/** What killed him: written with every hit, read when he falls. */
class LastHit {
  place: HitPlace = "body";
  readonly point = new THREE.Vector3();
  readonly way = new THREE.Vector3();
  speed = 0;
  reach = 1;
}

export class TargetFall {
  private readonly body: Ragdoll | null = null;
  private readonly restBack: { bone: THREE.Bone; turn: THREE.Quaternion }[] = [];
  private readonly driven: Driven[] = [];
  private readonly all: THREE.Bone[];
  private readonly kept: THREE.Quaternion[];
  private readonly keptHips = new THREE.Vector3();
  private readonly handTips: (THREE.Bone | undefined)[];
  private readonly toHips = new THREE.Matrix4();
  private readonly aboveHips = new THREE.Quaternion();
  private readonly gunScale = new THREE.Vector3();
  private readonly hit = new LastHit();
  private hasGun = false;
  /** He lies or falls. */
  down = false;

  constructor(character: THREE.Object3D, private readonly lod: TargetAnimLod) {
    const bones = findBones(character);
    this.all = [...bones.values()];
    this.kept = this.all.map(() => new THREE.Quaternion());
    this.handTips = [bones.get("LeftHandMiddle2"), bones.get("RightHandMiddle2")];
    const known = measure(character, bones);
    if (!known) return;
    for (const [name, part, second, share] of DRIVEN) {
      const bone = bones.get(name);
      if (!bone) return;
      this.driven.push({
        bone, part: PART[part], second: PART[second ?? part], share: share ?? 0,
        parent: this.driven.findIndex((other) => other.bone === bone.parent),
        found: new THREE.Quaternion(), now: new THREE.Quaternion(),
      });
    }
    for (const part of PARTS) {
      if (part === "gun") continue;
      const joint = PART_JOINT[part];
      this.restBack.push({ bone: bones.get(joint)!, turn: known.restTurns.get(joint)!.clone().invert() });
    }
    this.body = new Ragdoll(known.shape);
  }

  /** This body can fall (it is one of ours). */
  get able(): boolean {
    return this.body !== null;
  }

  /** It still moves. */
  get moves(): boolean {
    return this.down && this.body !== null && !this.body.asleep;
  }

  /** A hit that may be the last one: where, along which way (length 1), and how hard (m/s at the place that was struck). */
  struck(zone: TargetHitZone, point: Readonly<THREE.Vector3>, way: Readonly<THREE.Vector3>, speed: number, reach: number): void {
    const { hit } = this;
    if (this.down) return;
    hit.place = zone;
    hit.point.copy(point);
    hit.way.copy(way);
    hit.speed = speed;
    hit.reach = reach;
  }

  /**
   * He falls, from the bones as they were last drawn. `gun`: the matrix of what is in his hands, or null.
   * `lies`: he fell some time ago, and is found lying.
   */
  start(world: FallWorld, groundY: number, vx: number, vz: number, gun: THREE.Matrix4 | null, lies = false): void {
    const { body, driven, all, kept, lod, hit } = this;
    if (!body || this.down) return;
    this.down = true;
    for (let i = 0; i < all.length; i += 1) kept[i].copy(all[i].quaternion);
    const hips = driven[0].bone;
    this.keptHips.copy(hips.position);

    for (let i = 0; i < this.restBack.length; i += 1) {
      const { bone, turn } = this.restBack[i];
      bone.matrixWorld.decompose(_p, _q, _s);
      _q.multiply(turn);
      body.setPart(i, _p.x, _p.y, _p.z, _q.x, _q.y, _q.z, _q.w);
    }
    body.resetBalls();
    for (let i = 0; i < 2; i += 1) {
      const tip = this.handTips[i];
      if (tip) body.setBall(body.shape.handBalls[i], tip.matrixWorld.elements[12], tip.matrixWorld.elements[13], tip.matrixWorld.elements[14]);
    }
    for (let i = 0; i < driven.length; i += 1) driven[i].bone.matrixWorld.decompose(_p, driven[i].found, _s);
    const above = hips.parent!;
    this.toHips.copy(above.matrixWorld).invert();
    above.matrixWorld.decompose(_p, this.aboveHips, _s);
    this.hasGun = gun !== null;
    if (gun) {
      gun.decompose(_p, _q, this.gunScale);
      body.setPart(GUN, _p.x, _p.y, _p.z, _q.x, _q.y, _q.z, _q.w);
    }

    body.start(world, groundY, vx, 0, vz, this.hasGun);
    const { point, way } = hit;
    if (hit.speed > 0) {
      body.push(hit.place, this.weakSide(), point.x, point.y, point.z, way.x, Math.max(-0.25, way.y), way.z, hit.speed, hit.reach);
    }
    hit.speed = 0;
    if (lies) body.settle();
    lod.frozen = false;
    lod.pose = this.pose;
  }

  /** The leg on the side that was struck gives way first. */
  private weakSide(): number {
    const { bone } = this.driven[0];
    // The model's own left is +X.
    _p.setFromMatrixPosition(bone.matrixWorld);
    _p2.copy(this.hit.point).sub(_p).applyQuaternion(_q.copy(this.aboveHips).invert());
    return _p2.x >= 0 ? 1 : -1;
  }

  /** One frame of game time; in the frame loop, in place of everything that would move the bones. False: he lies still. */
  step(delta: number): boolean {
    const { body, lod } = this;
    if (!this.down || !body) return false;
    if (body.asleep) {
      lod.frozen = lod.still = lod.pose === null;
      return false;
    }
    body.step(delta);
    lod.frozen = false;
    lod.pose = this.pose;
    return true;
  }

  /** The gun where it is now, after the bones have been posed. */
  placeGun(out: THREE.Matrix4): boolean {
    const { body } = this;
    if (!body || !this.hasGun) return false;
    body.turn(GUN, _numbers, 0);
    _q.set(_numbers[0], _numbers[1], _numbers[2], _numbers[3]);
    body.place(GUN, 0, 0, 0, _numbers, 0);
    out.compose(_p.set(_numbers[0], _numbers[1], _numbers[2]), _q, this.gunScale);
    return true;
  }

  /** A new life: every bone as it was before the fall, for whatever moves him then. */
  rise(): void {
    if (!this.down) return;
    this.down = false;
    this.lod.pose = null;
    this.lod.frozen = this.lod.still = false;
    const { all, kept } = this;
    for (let i = 0; i < all.length; i += 1) all[i].quaternion.copy(kept[i]);
    this.driven[0].bone.position.copy(this.keptHips);
  }

  private readonly pose = (): void => {
    const { driven, body } = this;
    if (!body || !this.down) return;
    for (let i = 0; i < driven.length; i += 1) {
      const it = driven[i];
      this.readTurn(it.part, _q);
      if (it.share > 0) _q.slerp(this.readTurn(it.second, _q2), it.share);
      it.now.copy(_q).multiply(it.found);
      _above.copy(it.parent < 0 ? this.aboveHips : driven[it.parent].now).invert();
      it.bone.quaternion.multiplyQuaternions(_above, it.now);
    }
    body.place(PART.pelvis, 0, 0, 0, _numbers, 0);
    driven[0].bone.position.set(_numbers[0], _numbers[1], _numbers[2]).applyMatrix4(this.toHips);
  };

  /** How far a part has turned since he fell. */
  private readTurn(part: number, out: THREE.Quaternion): THREE.Quaternion {
    this.body!.turnSince(part, _numbers, 0);
    return out.set(_numbers[0], _numbers[1], _numbers[2], _numbers[3]);
  }
}

const worlds = new WeakMap<object, FallWorld>();

/** What the bodies of a map fall on: what the player walks on, worked out once per map. */
export function getFallWorld(map: MapSource): FallWorld {
  let world = worlds.get(map);
  if (!world) {
    world = createMoveWorld(map);
    worlds.set(map, world);
  }
  return world;
}

/** Somebody hit this target; if it was the last hit, he falls by it. */
export function strikeTarget(
  handle: TargetVisualHandle | null | undefined, zone: TargetHitZone, point: Readonly<THREE.Vector3>,
  way: Readonly<THREE.Vector3>, push: Readonly<{ speed: number; reach: number }>,
): void {
  handle?.fall?.struck(zone, point, way, push.speed, push.reach);
}
