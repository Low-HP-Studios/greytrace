import * as THREE from "three";
import { MELEE, WAIT_AIM_DEG } from "../../melee/melee-data";
import { isOutOfReach, type MeleeHitHost, roundOf } from "./melee-hit";

/**
 * Whom the player strikes at: the nearest one close to his aim that no wall hides, how far his front is away and how fast
 * the two come together. The fist waits by that (melee.ts) and he steps toward him by that (sim/movement/step-in.ts).
 * It looks only: who is hit says melee-hit.ts. No objects are made.
 */

/** From the middle of a body to its front, and how much of its half height counts (metres, share). */
const FRONT = 0.1;
const OF_ITS_HEIGHT = 0.8;
/** Nobody further away than this is looked at (metres). */
const LOOKS_UP_TO = 5;
/** Slower than this he does not close in: he stands about, or somebody sways (m/s). */
export const CLOSES_IN_FROM = 0.5;

export const WAIT_SPREAD = Math.tan((WAIT_AIM_DEG * Math.PI) / 180);
/** Right before him the angle says little: somebody no further beside the line of his aim than this counts, too (metres). */
const BESIDE = 0.6;

const _round = new THREE.Sphere();
const _to = new THREE.Vector3();

export class MeleeApproach {
  /** From his own eye to the front of the one found (metres). */
  gap = 0;
  /** How fast the two come together, without a step (m/s), and the player's own part of it. */
  closing = 0;
  own = 0;
  /** How fast they pass each other, in any direction and also as he comes down on somebody (m/s). */
  passing = 0;
  /** Over the ground toward him, length 1. */
  dx = 0;
  dz = -1;
  /** How far beside his aim: the tangent of the angle. */
  off = 0;
  drone = false;

  constructor(private readonly host: MeleeHitHost) {}

  /**
   * `vx`, `vy`, `vz`: his own speed. `share` of `frameS`: how much of this frame's step the targets have done by this moment.
   * `below`: so far under the aim somebody still counts as on it (metres).
   */
  find(eye: THREE.Vector3, way: THREE.Vector3, vx: number, vy: number, vz: number, share: number, frameS: number, below: number): boolean {
    const flat = Math.hypot(way.x, way.z);
    // Straight up or down there is no way over the ground.
    if (flat < 0.2) return false;
    const list = this.host.getTargets();
    this.gap = LOOKS_UP_TO;
    let found = false;
    for (let n = 0; n < list.length; n += 1) {
      const handle = this.host.getStanding(list[n]);
      if (!handle || isOutOfReach(handle, eye, LOOKS_UP_TO) || !roundOf(handle, _round)) continue;
      const { moved, raycast } = handle;
      const { center, radius } = _round;
      if (moved) center.addScaledVector(moved, share);
      const tx = center.x - eye.x;
      const tz = center.z - eye.z;
      const far = Math.hypot(tx, tz);
      if (far < 1e-3) continue;
      const ahead = (tx * way.x + tz * way.z) / flat;
      if (ahead <= 0) continue;
      const aside = Math.abs(tx * way.z - tz * way.x) / flat;
      const half = radius * OF_ITS_HEIGHT;
      const aimed = eye.y + (way.y / flat) * ahead;
      const y = Math.max(center.y - half, Math.min(center.y + half, aimed));
      const off = aimed > y ? Math.max(0, aimed - y - below) : y - aimed;
      const beside = Math.hypot(aside, off);
      if (beside > Math.max(BESIDE, ahead * WAIT_SPREAD)) continue;
      const gap = Math.max(0, Math.hypot(far, y - eye.y) - (raycast ? radius * 0.5 : FRONT));
      if (gap >= this.gap) continue;
      _to.set(center.x, y, center.z).sub(eye).normalize();
      if (gap > 0.05 && this.host.castWorld(eye, _to, gap)) continue;
      found = true;
      this.gap = gap;
      this.off = beside / ahead;
      this.dx = tx / far;
      this.dz = tz / far;
      this.own = vx * this.dx + vz * this.dz;
      const hisX = moved && frameS > 0 ? moved.x / frameS : 0;
      const hisZ = moved && frameS > 0 ? moved.z / frameS : 0;
      this.closing = this.own - hisX * this.dx - hisZ * this.dz;
      this.passing = Math.hypot(vx - hisX, vz - hisZ, Math.min(0, vy));
      this.drone = raycast !== undefined;
    }
    return found;
  }
}

/** So far a punch in the air looks for somebody under the aim. */
export const belowOf = (flying: boolean) => (flying ? MELEE.below : 0);
