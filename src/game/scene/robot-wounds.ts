import * as THREE from "three";

/**
 * What a robot shows of the hits it has taken in this life: a dent of bare metal with a leak of coolant where each of
 * the last eight struck, and, the worse it is hurt, a chest line that flickers and goes out, a dead light on one
 * shoulder and a belly plate that is gone. It is for the picture only: health is the target store's.
 *
 * Every place is one of the resting body, so it goes along with the bones, and it is the same on the far meshes. All of
 * it is a short list of numbers (`list`) which `robot-look.ts` hands to the shader with the bones of that robot: a hit
 * makes no objects, no meshes and no shaders. All times are the game clock's, so a leak waits through a pause.
 *
 * The wounds are kept here by the target's id, outside the canvas, so a rebuilt one shows them again. A target at full
 * health is whole: `useTargetSignals` clears them.
 */

/** What struck. A slash and the slash back lie across each other. */
export type Blow = "bullet" | "fist" | "stab" | "slash" | "back";

/** As the shader has them (robot-look.ts). */
const KIND: Readonly<Record<Blow, number>> = { bullet: 0, fist: 1, stab: 2, slash: 3, back: 4 };

export const WOUNDS = {
  /** The last ones that stay. */
  most: 8,
  /** Three times four numbers each: place and size, way out and kind, way down and length of the leak. */
  numbers: 12,
  /** Share of its health it has lost from which on ... */
  shoulderOut: 0.4,
  chestFlickers: 0.4,
  chestOut: 0.55,
  plateOff: 0.7,
  /** The chest line goes in this time, with a flicker. */
  chestDiesMs: 900,
  /** A leak has run its way by now, fast at first. */
  leakRunsMs: 1800,
  /** Metres, on an upright place: the shortest and the longest. */
  leak: [0.05, 0.13],
} as const;

/** Radius of the bare place of a bullet, by what it did (metres). A pellet makes a small one, a sniper's round a large one. */
const bulletSize = (damage: number) => Math.min(0.02, 0.0055 + 0.0014 * Math.sqrt(damage));
const SIZE: Readonly<Record<Exclude<Blow, "bullet">, number>> = { fist: 0.034, stab: 0.0075, slash: 0.0052, back: 0.0052 };
/** A fist only cracks the paint. */
const LEAKS: Readonly<Record<Blow, number>> = { bullet: 1, fist: 0.45, stab: 1.1, slash: 0.8, back: 0.8 };
/** Flickers this often (ms). */
const FLICKER_MS = 45;
/** On a level place a leak still spreads a little: this share of its length. */
const LEVEL = 0.22;

/** A place of the resting body (runtime/drawn-body.ts). */
export type RestPlace = {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  /** The world's down, as the resting body sees it. */
  down: THREE.Vector3;
};
export const createRestPlace = (): RestPlace =>
  ({ point: new THREE.Vector3(), normal: new THREE.Vector3(), down: new THREE.Vector3() });

/** 0 to 1, the same for the same number: the game's own random numbers belong to its rules. */
const chance = (n: number) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

const _run = new THREE.Vector3();

export class RobotWounds {
  readonly list = new Float32Array(WOUNDS.most * WOUNDS.numbers);
  /** How many of the list count. */
  count = 0;
  /** Goes up whenever the list has changed. */
  version = 0;
  /** Light of the chest line and of the shoulders (left, right), 1 is whole. */
  chest = 1;
  readonly shoulders: [number, number] = [1, 1];
  isPlateOff = false;

  private struck = 0;
  private readonly atMs = new Float64Array(WOUNDS.most);
  private readonly length = new Float32Array(WOUNDS.most);
  private lastMs = Number.NEGATIVE_INFINITY;
  private chestOutMs = Number.POSITIVE_INFINITY;
  private flickers = false;

  /** `lost`: the share of its health it has lost with this hit. */
  add({ point, normal, down }: Readonly<RestPlace>, blow: Blow, damage: number, lost: number, isHead: boolean, nowMs: number): void {
    const slot = this.struck % WOUNDS.most;
    this.struck += 1;
    this.count = Math.min(this.struck, WOUNDS.most);
    this.version += 1;
    const { list } = this;
    const at = slot * WOUNDS.numbers;
    const size = blow === "bullet" ? bulletSize(damage) : SIZE[blow];
    point.toArray(list, at);
    list[at + 3] = size * (0.9 + 0.2 * chance(this.struck + 0.5));
    normal.toArray(list, at + 4);
    list[at + 7] = KIND[blow];
    // Down along the surface.
    _run.copy(down).addScaledVector(normal, -down.dot(normal));
    const steep = _run.length();
    if (steep < 0.05) _run.set(normal.y, normal.z, normal.x).cross(normal);
    _run.normalize().toArray(list, at + 8);
    list[at + 11] = 0;
    const [shortest, longest] = WOUNDS.leak;
    this.length[slot] = (shortest + (longest - shortest) * chance(this.struck)) * LEAKS[blow] *
      Math.max(LEVEL, steep) * (0.8 + 20 * Math.min(0.02, size));
    this.atMs[slot] = nowMs;
    this.lastMs = nowMs;

    if (lost >= WOUNDS.shoulderOut && this.shoulders[0] + this.shoulders[1] === 2) this.shoulders[point.x >= 0 ? 0 : 1] = 0;
    this.flickers ||= lost >= WOUNDS.chestFlickers;
    if (lost >= WOUNDS.chestOut) this.chestOutMs = Math.min(this.chestOutMs, nowMs + WOUNDS.chestDiesMs);
    // A shot at the head does not take the belly along.
    if (lost >= WOUNDS.plateOff && !isHead) this.isPlateOff = true;
  }

  /** Once per frame: runs the leaks and the flicker on. */
  step(nowMs: number): void {
    if (nowMs - this.lastMs < WOUNDS.leakRunsMs + 100) {
      for (let slot = 0; slot < this.count; slot += 1) {
        const left = 1 - Math.min(1, Math.max(0, nowMs - this.atMs[slot]) / WOUNDS.leakRunsMs);
        const length = Math.fround(this.length[slot] * (1 - left ** 3));
        const at = slot * WOUNDS.numbers + 11;
        if (this.list[at] === length) continue;
        this.list[at] = length;
        this.version += 1;
      }
    }
    if (nowMs >= this.chestOutMs) this.chest = 0;
    else if (this.flickers) {
      const dying = this.chestOutMs < Number.POSITIVE_INFINITY;
      const now = chance(Math.floor(nowMs / FLICKER_MS) % 4093);
      // Mostly on and now and then a gap; on its way out the other way round.
      this.chest = dying ? (now > 0.62 ? 0.9 : 0.06) : now > 0.8 ? 0.15 : now > 0.65 ? 0.55 : 0.85;
    }
  }

  /** A new life. */
  clear(): void {
    if (this.struck === 0) return;
    this.struck = this.count = 0;
    this.version += 1;
    this.chest = this.shoulders[0] = this.shoulders[1] = 1;
    this.isPlateOff = this.flickers = false;
    this.chestOutMs = Number.POSITIVE_INFINITY;
    this.lastMs = Number.NEGATIVE_INFINITY;
  }
}

const wounds = new Map<string, RobotWounds>();

export function getWounds(targetId: string): RobotWounds {
  let found = wounds.get(targetId);
  if (!found) wounds.set(targetId, found = new RobotWounds());
  return found;
}
