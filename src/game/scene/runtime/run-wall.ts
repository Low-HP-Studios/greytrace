import * as THREE from "three";
import { createEased, easeTowards, setEased, smoothstep } from "../../anim/ease";
import type { BlockingVolume } from "../../map-layout";

/** The muzzle stays this far off the wall (metres), and the wall counts this much sooner as he comes nearer to it (seconds). */
const AIR = 0.05;
const NEARER_SECONDS = 0.07;
/** A wall that begins ahead is seen this long before the muzzle is there, and the barrel turns in half of this (seconds). */
const AHEAD_SECONDS = 0.22;
const TURN_SECONDS = 0.045;
/** The muzzle's height counts up to this far over and under a block (metres). */
const OVER = 0.05;
/** Only for a wall he runs along: this much of his way goes along it (cosine), less from the first on, not at all at the second. */
const ALONG = 0.87;
const NOT_ALONG = 0.77;
const LEAST_SPEED = 1;

const _barrel = new THREE.Vector3();

/**
 * From outside a long gun lies across the body in a run, muzzle to the left. Close along a wall on
 * that side the muzzle would go into it and come out again with every step: the barrel turns back
 * toward the aim as far as it takes. Without a wall there it does nothing.
 */
export class RunWall {
  private readonly turn = createEased();

  reset(): void {
    setEased(this.turn, 0);
  }

  /**
   * How far the barrel turns back (degrees), for a gun that is already in its place in the run.
   * `muzzle`: from its grip, in its own frame; `yaw`: how far it is off the aim to the left (degrees):
   * it never turns back further. `position`: where he is; `velocity`: over the ground, x and z (m/s).
   */
  step(
    gun: THREE.Object3D, muzzle: THREE.Vector3, yaw: number,
    position: THREE.Vector3, velocity: THREE.Vector2, volumes: readonly BlockingVolume[], dt: number,
  ): number {
    const need = yaw > 0 ? this.look(gun, muzzle, position, velocity, volumes) : 0;
    return Math.min(easeTowards(this.turn, THREE.MathUtils.radToDeg(need), TURN_SECONDS, dt), Math.max(0, yaw));
  }

  private look(
    gun: THREE.Object3D, muzzle: THREE.Vector3,
    { x, z }: THREE.Vector3, { x: vx, y: vz }: THREE.Vector2, volumes: readonly BlockingVolume[],
  ): number {
    const speed = Math.hypot(vx, vz);
    if (speed < LEAST_SPEED) return 0;
    const { x: gripX, y: gripY, z: gripZ } = gun.position;
    _barrel.copy(muzzle).applyQuaternion(gun.quaternion);
    const length = Math.hypot(_barrel.x, _barrel.z);
    if (length < 1e-3) return 0;
    // The side of a block that lies along his way.
    const alongX = Math.abs(vx) > Math.abs(vz);
    const beside = smoothstep((Math.max(Math.abs(vx), Math.abs(vz)) / speed - NOT_ALONG) / (ALONG - NOT_ALONG));
    if (beside === 0) return 0;
    const across = alongX ? 2 : 0;
    const along = alongX ? 0 : 2;
    const own = alongX ? z : x;
    const grip = alongX ? gripZ : gripX;
    const reach = alongX ? _barrel.z : _barrel.x;
    // To the right of the barrel, over the ground: that way it turns.
    const right = alongX ? _barrel.x : -_barrel.z;
    const tip = alongX ? gripX + _barrel.x : gripZ + _barrel.z;
    const next = tip + (alongX ? vx : vz) * AHEAD_SECONDS;
    const height = gripY + _barrel.y;
    let need = 0;
    for (let i = 0; i < volumes.length; i += 1) {
      const { center, size } = volumes[i];
      const toward = center[across] > own ? 1 : -1;
      const into = reach * toward;
      const face = center[across] - (toward * size[across]) / 2;
      if (into <= 0 || right * toward >= 0 || (face - own) * toward <= 0) continue;
      const nearer = Math.max(0, (alongX ? vz : vx) * toward) * NEARER_SECONDS;
      const room = Math.max(0, (face - grip) * toward - AIR - nearer);
      if (into <= room || Math.abs(height - center[1]) > size[1] / 2 + OVER) continue;
      if (Math.min(tip, next) > center[along] + size[along] / 2 + AIR || Math.max(tip, next) < center[along] - size[along] / 2 - AIR) continue;
      need = Math.max(need, Math.asin(Math.min(1, into / length)) - Math.asin(room / length));
    }
    return need * beside;
  }
}
