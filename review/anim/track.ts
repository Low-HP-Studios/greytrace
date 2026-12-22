import * as THREE from "three";
import type { LabRig } from "./rig";
import type { LabState, SpeedSet } from "./states";

/**
 * A motion written down: joint positions and local rotations at even steps.
 * The measurements (measure.ts) read only this, so they do not care whether a
 * clip, code or a recording made it.
 */
export type Side = "Left" | "Right";
export const SIDES: readonly Side[] = ["Left", "Right"];

/** Points on the sole, in order. A step rolls from the first to the last. */
export const SOLE_POINTS = ["heel", "ball", "toe"] as const;

export type MotionTrack = {
  /** Seconds between samples. */
  dt: number;
  /** Samples of one cycle, or of the whole scene. The arrays hold two more, past the seam. */
  frames: number;
  /** The state repeats: sample `frames` is sample 0 again. */
  loops: boolean;
  /** Ground velocity, m/s: +X the player's right, -Z forward. A scene's is the one it starts with. */
  velocity: THREE.Vector3;
  /** Way gone over the ground, and height, x, y, z per sample. */
  travelled: Float32Array;
  /** Height of the ground, and the aim's yaw (radians, + left), per sample. */
  ground: Float32Array;
  aimYaw: Float32Array;
  /** Joint name -> x, y, z per sample. Lab world: the player stands over the origin, ground at y 0. */
  positions: Record<string, Float32Array>;
  /** Bone name -> local rotation x, y, z, w per sample (no finger bones). */
  rotations: Record<string, Float32Array>;
  /** x, y, z for each of SOLE_POINTS, per sample. */
  soles: Record<Side, Float32Array>;
  /** The first-person eye, x, y, z per sample. */
  eye: Float32Array;
  /** Barrel direction of the held gun, x, y, z per sample. */
  barrel: Float32Array;
  /** Where the held gun is in the aim frame, from the player's own eye or, seen by others, his place: right, up, back. */
  gun: Float32Array;
  /** Bone name -> rotation of the bone in the player's frame, per sample. */
  worldRotations: Record<string, Float32Array>;
};

/** Even steps near this rate; a cycle always gets a whole number of them. */
export const SAMPLE_HZ = 120;
const EXTRA_SAMPLES = 2;
const LEAD_IN_S = 0.4;
const POSITION_JOINTS = [
  "Hips", "Spine2", "Head", "LeftHand", "RightHand",
  "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
  "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
];
const WORLD_ROTATION_JOINTS = ["Hips", "Spine2", "Head"];
const FINGER = /Hand(Thumb|Index|Middle|Ring|Pinky)/;

type SolePoint = { bone: THREE.Bone; local: THREE.Vector3 };
export type SoleMap = Record<Side, SolePoint[]>;

/**
 * Finds the sole of each foot on the mesh itself: the ankle and toe joints are
 * centimetres above the ground and roll with the foot, so they always seem to
 * slide. Call while the model stands in its rest pose at the origin, facing +Z.
 */
export function findSoles(model: THREE.Object3D): SoleMap {
  model.updateMatrixWorld(true);
  const points: Record<Side, THREE.Vector3[]> = { Left: [], Right: [] };
  const vertex = new THREE.Vector3();
  model.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i += 1) {
      let best = 0;
      for (let j = 1; j < 4; j += 1) {
        if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, best)) best = j;
      }
      const name = mesh.skeleton.bones[skinIndex.getComponent(i, best)].name;
      const side = /^(Left|Right)(Foot|ToeBase)$/.exec(name)?.[1] as Side | undefined;
      if (!side) continue;
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
      if (vertex.y < 0.015) points[side].push(vertex.clone());
    }
  });
  const result = {} as SoleMap;
  for (const side of SIDES) {
    const foot = model.getObjectByName(`${side}Foot`) as THREE.Bone | undefined;
    const toeBase = model.getObjectByName(`${side}ToeBase`) as THREE.Bone | undefined;
    const sole = points[side];
    if (!foot || !toeBase || sole.length < 6) throw new Error(`No sole found for the ${side} foot`);
    const back = Math.min(...sole.map((p) => p.z));
    const front = Math.max(...sole.map((p) => p.z));
    const joint = toeBase.getWorldPosition(new THREE.Vector3()).z;
    const near = (z: number, reach: number) => {
      const close = sole.filter((p) => Math.abs(p.z - z) < reach);
      const chosen = close.length > 0
        ? close
        : [sole.reduce((a, b) => (Math.abs(b.z - z) < Math.abs(a.z - z) ? b : a))];
      const mean = new THREE.Vector3();
      for (const p of chosen) mean.add(p);
      return mean.divideScalar(chosen.length);
    };
    const at = (bone: THREE.Bone, point: THREE.Vector3) => ({ bone, local: bone.worldToLocal(point) });
    // The back of the heel and the tip of the toes curve up: a little inside both ends.
    result[side] = [
      at(foot, near(back + 0.015, 0.02)),
      at(foot, near(joint, 0.02)),
      at(toeBase, near(front - 0.015, 0.02)),
    ];
  }
  return result;
}

/** Plays a state once on the rig, at `hz` steps a second, and writes it down. Leaves the rig at the end of it. */
export function recordTrack(
  rig: LabRig,
  soles: SoleMap,
  state: LabState,
  speeds: SpeedSet,
  hz = SAMPLE_HZ,
): MotionTrack {
  rig.start(state, speeds);
  const period = rig.period();
  const frames = Math.max(8, Math.round(period * hz));
  const dt = period / frames;
  const count = frames + EXTRA_SAMPLES;
  const joints = POSITION_JOINTS.map((name) => rig.model.getObjectByName(name)!);
  const turned = rig.bones.filter((bone) => !FINGER.test(bone.name));
  const channel = (size: number) => new Float32Array(count * size);
  const byName = (names: string[], size: number) =>
    Object.fromEntries(names.map((name) => [name, channel(size)]));
  const track: MotionTrack = {
    dt, frames, loops: state.duration === null, velocity: rig.velocity.clone(), travelled: channel(3), ground: channel(1), aimYaw: channel(1),
    positions: byName(POSITION_JOINTS, 3),
    rotations: byName(turned.map((bone) => bone.name), 4),
    soles: { Left: channel(9), Right: channel(9) },
    eye: channel(3),
    barrel: channel(3),
    gun: channel(3),
    worldRotations: byName(WORLD_ROTATION_JOINTS, 4),
  };
  // A loop is written down in its second round: the game eases the hands on the
  // gun over time, and a first round starts with them settled.
  const lead = track.loops ? Math.min(frames, Math.ceil(LEAD_IN_S / dt)) : 0;
  const origin = track.loops ? period : 0;
  for (let i = -lead; i < 0; i += 1) rig.seek(state, speeds, origin + i * dt, false);
  const point = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  for (let i = 0; i < count; i += 1) {
    // A scene does not wrap: its last samples hold the end.
    const time = track.loops ? origin + i * dt : Math.min(i * dt, period - 1e-4);
    rig.seek(state, speeds, time, false);
    joints.forEach((joint, k) => joint.getWorldPosition(point).toArray(track.positions[POSITION_JOINTS[k]], i * 3));
    for (const bone of turned) bone.quaternion.toArray(track.rotations[bone.name], i * 4);
    for (const name of WORLD_ROTATION_JOINTS) {
      rig.model.getObjectByName(name)!.getWorldQuaternion(quaternion).toArray(track.worldRotations[name], i * 4);
    }
    for (const side of SIDES) {
      soles[side].forEach((sole, k) => {
        sole.bone.localToWorld(point.copy(sole.local)).toArray(track.soles[side], i * 9 + k * 3);
      });
    }
    rig.camera.position.toArray(track.eye, i * 3);
    rig.travelled.toArray(track.travelled, i * 3);
    track.ground[i] = rig.ground;
    track.aimYaw[i] = rig.aimYaw;
    rig.barrel(point).toArray(track.barrel, i * 3);
    rig.gunPlace(point).toArray(track.gun, i * 3);
  }
  return track;
}
