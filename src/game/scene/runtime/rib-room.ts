import * as THREE from "three";
import type { ArmChain } from "./arm-ik";
import { getBindMatrices } from "./arm-ik";
import { plainBoneName } from "../../suits/rest-pose";
import { smoothDamp } from "./smooth";

/** The trunk is measured in bands of this height, from here up, as seen from Spine2 (bind metres). */
const BAND = 0.04;
const LOWEST = -0.32;
const BANDS = 13;
/** Over the shoulders there is no trunk. */
const TOP = 0.2;
/** A vertex the arms hold more than this belongs to a sleeve. */
const SLEEVE = 0.1;

/**
 * Where on the arm the room is looked at (share of the upper arm, or 1 + share of
 * the forearm) and how far the bone has to stay off the ribs there (metres). Near
 * the shoulder an arm always lies on them.
 */
const ROOM = [[0.5, 0.012], [0.7, 0.03], [0.85, 0.042], [1, 0.048], [1.25, 0.042], [1.5, 0.034]] as const;
/** One centimetre too deep is worth a turn of this many radians, and so on by the square. */
const TURN_FOR_A_CM = 0.55;
/** An elbow higher than this over the line from shoulder to hand (a sine) looks like a wing. */
const HIGHEST = 0.35;
const WING = 3;
/** A wrist bent further than this (radians) costs as much for every WRIST_FOR_A_CM as a centimetre of arm in the ribs. */
const WRIST_BEND = THREE.MathUtils.degToRad(52);
const WRIST_FOR_A_CM = THREE.MathUtils.degToRad(12);
/** The elbow is looked for this far to each side, in steps (radians). */
const FURTHEST = 2.4;
const STEPS = 32;
/** It gets there with about this lag (seconds). */
const TURN_SECONDS = 0.055;
/** ... and starts and ends this gently: with the hands still on the gun the elbow would jump aside (seconds). */
const COMES_IN = 0.24;

/**
 * Seen from outside, the hands of a reload come so close to the chest that an elbow
 * hanging down would lie inside the ribs. This turns the elbow round the line from
 * the shoulder to the hand until the arm is clear of them: neither hand nor gun move.
 */
export class RibRoom {
  /** Half the width, the back and the front of each band. */
  private readonly half = new Float32Array(BANDS);
  private readonly back = new Float32Array(BANDS);
  private readonly front = new Float32Array(BANDS);
  /** The turn of each elbow as it is now and how fast it changes: right, left. */
  private readonly turn = new Float32Array(2);
  private readonly speed = new Float32Array(2);
  /** How much of the turn is asked for, 0 to 1. */
  private readonly share = new Float32Array(2);
  private readonly inverse = new THREE.Quaternion();
  private readonly shoulder = new THREE.Vector3();
  private readonly toHand = new THREE.Vector3();
  private readonly down = new THREE.Vector3();
  private readonly out = new THREE.Vector3();
  private readonly middle = new THREE.Vector3();
  /** Where the hand points, from the wrist to the knuckles. */
  private readonly fingers = new THREE.Vector3();
  private radius = 0;
  private fore = 0;

  constructor(model: THREE.Object3D) {
    this.measure(model);
  }

  reset(): void {
    this.turn.fill(0);
    this.speed.fill(0);
    this.share.fill(0);
  }

  /**
   * Turns `pole` (where the elbow points, world) for this frame. `wanted` is false
   * when nothing has to be kept clear: the elbow then goes back to its own place.
   */
  apply(chain: ArmChain, wrist: THREE.Vector3, hand: THREE.Quaternion, chest: THREE.Matrix4, chestQuat: THREE.Quaternion, wanted: boolean, dt: number, pole: THREE.Vector3): void {
    const i = chain.side === "Right" ? 0 : 1;
    this.share[i] = THREE.MathUtils.clamp(this.share[i] + (wanted ? dt : -dt) / COMES_IN, 0, 1);
    const share = THREE.MathUtils.smoothstep(this.share[i], 0, 1);
    if (!wanted && share === 0 && Math.abs(this.turn[i]) < 1e-3) {
      this.turn[i] = this.speed[i] = 0;
      return;
    }
    // Everything in the frame of the chest, in the metres of the bind pose.
    const e = chest.elements;
    const scale = Math.hypot(e[0], e[1], e[2]) || 1;
    this.inverse.copy(chestQuat).invert();
    const { shoulder, toHand, down, out, middle } = this;
    shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
    toHand.subVectors(wrist, shoulder).applyQuaternion(this.inverse).divideScalar(scale);
    shoulder.x -= e[12];
    shoulder.y -= e[13];
    shoulder.z -= e[14];
    shoulder.applyQuaternion(this.inverse).divideScalar(scale);
    const upper = chain.foreOffset;
    const fore = chain.handOffset;
    this.fingers.copy(chain.palmD).applyQuaternion(hand).applyQuaternion(this.inverse);
    this.fore = fore;
    const reach = toHand.length();
    if (reach < 1e-4) return;
    toHand.divideScalar(reach);
    const far = THREE.MathUtils.clamp(reach, Math.abs(upper - fore) + 1e-3, (upper + fore) * 0.998);
    const along = (upper * upper + far * far - fore * fore) / (2 * far);
    this.radius = Math.sqrt(Math.max(0, upper * upper - along * along));
    middle.copy(shoulder).addScaledVector(toHand, along);
    down.copy(pole).applyQuaternion(this.inverse);
    down.addScaledVector(toHand, -down.dot(toHand));
    if (down.lengthSq() < 1e-8) return;
    down.normalize();
    out.crossVectors(toHand, down);

    const want = share > 0 ? share * this.look(far) : 0;
    this.turn[i] = smoothDamp(this.turn[i], want, this.speed, i, TURN_SECONDS, dt);
    const turn = this.turn[i];
    pole.copy(down).multiplyScalar(Math.cos(turn)).addScaledVector(out, Math.sin(turn)).applyQuaternion(chestQuat);
  }

  /** The best turn: the one with the least of arm in the ribs, of turning and of a wing. */
  private look(far: number): number {
    const step = (2 * FURTHEST) / STEPS;
    let best = 0;
    let least = Infinity;
    for (let n = 0; n <= STEPS; n += 1) {
      const cost = this.cost(-FURTHEST + n * step, far);
      if (cost < least) {
        least = cost;
        best = -FURTHEST + n * step;
      }
    }
    // Between the steps: the lowest point of a parabola through three of them.
    const before = this.cost(best - step, far);
    const after = this.cost(best + step, far);
    const bend = before + after - 2 * least;
    return bend > 1e-6 ? best + THREE.MathUtils.clamp((before - after) / (2 * bend), -0.5, 0.5) * step : best;
  }

  private cost(turn: number, far: number): number {
    const { shoulder, middle, toHand, down, out, radius } = this;
    const c = Math.cos(turn) * radius;
    const s = Math.sin(turn) * radius;
    const ex = middle.x + down.x * c + out.x * s;
    const ey = middle.y + down.y * c + out.y * s;
    const ez = middle.z + down.z * c + out.z * s;
    const hx = shoulder.x + toHand.x * far;
    const hy = shoulder.y + toHand.y * far;
    const hz = shoulder.z + toHand.z * far;
    let cost = (turn / TURN_FOR_A_CM) ** 2;
    const { fingers, fore } = this;
    const straight = ((hx - ex) * fingers.x + (hy - ey) * fingers.y + (hz - ez) * fingers.z) / fore;
    const bend = Math.acos(THREE.MathUtils.clamp(straight, -1, 1)) - WRIST_BEND;
    if (bend > 0) cost += (bend / WRIST_FOR_A_CM) ** 2;
    const wing = down.y * Math.cos(turn) + out.y * Math.sin(turn) - HIGHEST;
    if (wing > 0) cost += (wing * WING * 10) ** 2;
    for (let i = 0; i < ROOM.length; i += 1) {
      const at = ROOM[i][0];
      const t = at <= 1 ? at : at - 1;
      const ax = at <= 1 ? shoulder.x : ex;
      const ay = at <= 1 ? shoulder.y : ey;
      const az = at <= 1 ? shoulder.z : ez;
      const bx = at <= 1 ? ex : hx;
      const by = at <= 1 ? ey : hy;
      const bz = at <= 1 ? ez : hz;
      const short = ROOM[i][1] - this.off(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t);
      if (short > 0) cost += (short * 100) ** 2;
    }
    return cost;
  }

  /** How far a point is off the trunk (metres, negative inside). */
  private off(x: number, y: number, z: number): number {
    const at = THREE.MathUtils.clamp((y - LOWEST) / BAND, 0, BANDS - 1.001);
    const i = Math.floor(at);
    const t = at - i;
    const half = this.half[i] + (this.half[i + 1] - this.half[i]) * t;
    const back = this.back[i] + (this.back[i + 1] - this.back[i]) * t;
    const front = this.front[i] + (this.front[i + 1] - this.front[i]) * t;
    const deep = (front - back) / 2;
    if (half < 0.01 || deep < 0.01) return 1;
    // A chest is between an ellipse and a box: the third power is about right.
    const dz = z - (front + back) / 2;
    const share = Math.cbrt(Math.abs(x / half) ** 3 + Math.abs(dz / deep) ** 3);
    const side = share < 0.05 ? -Math.min(half, deep) : Math.hypot(x, dz) * (1 - 1 / share);
    return Math.max(side, y - TOP);
  }

  private measure(model: THREE.Object3D): void {
    this.back.fill(Infinity);
    this.front.fill(-Infinity);
    const chest = new THREE.Vector3();
    for (const [bone, bind] of getBindMatrices(model)) {
      if (plainBoneName(bone.name) === "spine2") chest.setFromMatrixPosition(bind);
    }
    const p = new THREE.Vector3();
    model.traverse((child) => {
      const mesh = child as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      const arm = mesh.skeleton.bones.map(({ name }) => /arm|hand/.test(plainBoneName(name)));
      for (let i = 0; i < position.count; i += 1) {
        p.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix).sub(chest);
        const band = Math.round((p.y - LOWEST) / BAND);
        if (band < 0 || band >= BANDS) continue;
        let sleeve = 0;
        for (let c = 0; c < 4; c += 1) if (arm[skinIndex.getComponent(i, c)]) sleeve += skinWeight.getComponent(i, c);
        if (sleeve > SLEEVE) continue;
        this.half[band] = Math.max(this.half[band], Math.abs(p.x));
        this.back[band] = Math.min(this.back[band], p.z);
        this.front[band] = Math.max(this.front[band], p.z);
      }
    });
    // A band without a point has no ribs.
    for (let i = 0; i < BANDS; i += 1) if (this.half[i] === 0) this.back[i] = this.front[i] = 0;
  }
}
