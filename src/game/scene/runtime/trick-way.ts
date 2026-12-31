import * as THREE from "three";
import type { Place } from "../../weapons/melee-looks";
import { type Spot, turnHand } from "./knife-moves";

/**
 * The way of a hand through big turns, for what he does with the knife for himself (trick-moves.ts). A key says where the
 * middle of the hand is, how the hand is turned and what its fingers do. Between two keys it goes over softly, through a key
 * at the pace of both sides, and where it turns back or stays it stands. Worked out from the time alone.
 */
export type Turned = readonly [along: Place, palm: Place];
export type PoseKey = {
  ms: number;
  /** The middle of the hand: right, up, back from his eye. */
  at: Place;
  /** Where the fingers point, and where the palm looks. */
  turn: Turned;
  /** 0-1: the fist is shut on the grip; and the index finger is straight, out of a loose fist. Without both it hooks through the ring of an open hand. */
  shut?: number;
  points?: number;
  /** Before his own eyes the forearm goes this way from the wrist to the elbow. Without it the arm finds its own way. */
  fore?: Place;
};

/** The middle of the hand, from its wrist, in the frame of its bone (metres). */
export const MIDDLE: Readonly<THREE.Vector3> = new THREE.Vector3(0, 0.085, 0);

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const { clamp } = THREE.MathUtils;

/** A turn as an axis times its angle, the short way round, and back. */
export function toWay(q: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
  const half = Math.hypot(q.x, q.y, q.z);
  const size = half < 1e-9 ? 2 : (2 * Math.atan2(half, Math.abs(q.w))) / half;
  return out.set(q.x, q.y, q.z).multiplyScalar(q.w < 0 ? -size : size);
}
export function toTurn(way: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const angle = way.length();
  if (angle < 1e-9) return out.identity();
  const s = Math.sin(angle / 2) / angle;
  return out.set(way.x * s, way.y * s, way.z * s, Math.cos(angle / 2));
}

/** The pace through a key from the paces on both sides of it: none where they go against each other, and it never overshoots. */
const through = (came: number, goes: number) => (came * goes <= 0 ? 0 : (2 * came * goes) / (came + goes));

/** Numbers that change with the time, each softly through its keys: [ms, value]. At both ends they go on at the pace they have there. */
export class NumberWay {
  private readonly slopes: number[];

  constructor(private readonly keys: readonly (readonly [ms: number, value: number])[]) {
    const rate = (i: number) => (keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]);
    const last = keys.length - 1;
    this.slopes = keys.map((_, i) => (last < 1 ? 0 : i === 0 ? rate(0) : i === last ? rate(last - 1) : through(rate(i - 1), rate(i))));
  }

  at(ms: number): number {
    const { keys, slopes } = this;
    const last = keys.length - 1;
    if (ms <= keys[0][0]) return keys[0][1];
    if (ms >= keys[last][0]) return keys[last][1];
    let i = 0;
    while (ms > keys[i + 1][0]) i += 1;
    const span = keys[i + 1][0] - keys[i][0];
    return hermite((ms - keys[i][0]) / span, keys[i][1], keys[i + 1][1], slopes[i] * span, slopes[i + 1] * span);
  }
}

function hermite(t: number, a: number, b: number, leaves: number, comes: number): number {
  const far = t * t * (3 - 2 * t);
  return a + (b - a) * far + leaves * t * (1 - t) * (1 - t) + comes * t * t * (t - 1);
}

/** right, up, back, shut, points, arm, and the way of the forearm */
const NUMBERS = 9;

export type Posed = Spot & { shut: number; points: number; arm: number; readonly fore: THREE.Vector3 };
export const createPosed = (): Posed => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion(), shut: 0, points: 0, arm: 0, fore: new THREE.Vector3(0.4, -0.7, 0.6) });

export class PoseWay {
  private readonly values: Float64Array;
  private readonly slopes: Float64Array;
  private readonly turns: THREE.Quaternion[];
  /** Of each part of the way: three turns one after the other, which have the pace of the keys at its ends. */
  private readonly parts: (readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3])[] = [];

  constructor(private readonly keys: readonly PoseKey[]) {
    const { length } = keys;
    this.values = new Float64Array(length * NUMBERS);
    this.slopes = new Float64Array(length * NUMBERS);
    this.turns = keys.map(({ turn: [along, palm] }) => turnHand(_v.fromArray(along), _w.fromArray(palm), new THREE.Quaternion()));
    keys.forEach(({ at, shut = 0, points = 0, fore }, i) => {
      // Where it is not told, the way of the next key that tells it.
      const way = fore ?? keys.slice(i).find((key) => key.fore)?.fore ?? keys.slice(0, i).reverse().find((key) => key.fore)?.fore ?? [0.4, -0.7, 0.6];
      this.values.set([...at, shut, points, fore ? 1 : 0, ...way], i * NUMBERS);
    });
    for (let i = 1; i < length - 1; i += 1) {
      const [before, after] = [keys[i].ms - keys[i - 1].ms, keys[i + 1].ms - keys[i].ms];
      for (let n = 0; n < NUMBERS; n += 1) {
        const [a, b, c] = [i - 1, i, i + 1].map((key) => this.values[key * NUMBERS + n]);
        this.slopes[i * NUMBERS + n] = through((b - a) / before, (c - b) / after);
      }
    }
    const paces = this.turns.map((turn, i) => {
      const pace = new THREE.Vector3();
      if (i === 0 || i === length - 1) return pace;
      const came = toWay(_q.copy(this.turns[i - 1]).invert().multiply(turn), new THREE.Vector3()).divideScalar(keys[i].ms - keys[i - 1].ms);
      const goes = toWay(_q.copy(turn).invert().multiply(this.turns[i + 1]), new THREE.Vector3()).divideScalar(keys[i + 1].ms - keys[i].ms);
      const [a, b] = [came.length(), goes.length()];
      if (a < 1e-9 || b < 1e-9) return pace;
      // Between both ways, and the more they part the slower.
      const along = Math.max(0, came.dot(goes) / (a * b));
      return pace.copy(came).divideScalar(a).addScaledVector(goes, 1 / b).normalize().multiplyScalar(through(a, b) * along);
    });
    for (let i = 0; i < length - 1; i += 1) {
      const span = keys[i + 1].ms - keys[i].ms;
      const first = paces[i].clone().multiplyScalar(span / 3);
      const last = paces[i + 1].clone().multiplyScalar(span / 3);
      _q.copy(this.turns[i]).multiply(toTurn(first, _r)).invert().multiply(this.turns[i + 1]).multiply(toTurn(last, _r).invert());
      this.parts.push([first, toWay(_q, new THREE.Vector3()), last]);
    }
  }

  /** The wrist and the hand, and what its fingers do. */
  at(ms: number, out: Posed): Posed {
    const { keys, values, slopes } = this;
    let i = 0;
    while (i < keys.length - 2 && ms > keys[i + 1].ms) i += 1;
    const span = keys[i + 1].ms - keys[i].ms;
    const t = clamp((ms - keys[i].ms) / span, 0, 1);
    const [a, b] = [i * NUMBERS, (i + 1) * NUMBERS];
    const read = (n: number) => hermite(t, values[a + n], values[b + n], slopes[a + n] * span, slopes[b + n] * span);
    out.at.set(read(0), read(1), read(2));
    out.shut = clamp(read(3), 0, 1);
    out.points = clamp(read(4), 0, 1);
    out.arm = clamp(read(5), 0, 1);
    out.fore.set(read(6), read(7), read(8));
    const [first, middle, last] = this.parts[i];
    out.turn.copy(this.turns[i])
      .multiply(toTurn(_v.copy(first).multiplyScalar(1 - (1 - t) ** 3), _q))
      .multiply(toTurn(_v.copy(middle).multiplyScalar(t * t * (3 - 2 * t)), _q))
      .multiply(toTurn(_v.copy(last).multiplyScalar(t ** 3), _q));
    out.at.sub(_v.copy(MIDDLE).applyQuaternion(out.turn));
    return out;
  }
}
