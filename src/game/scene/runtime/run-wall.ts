import * as THREE from "three";
import { createEased, easeTowards, setEased, smoothstep } from "../../anim/ease";
import type { BlockingVolume } from "../../map-layout";

/** The muzzle stays this far off the wall (metres), and the wall counts this much sooner as he comes nearer to it (seconds). */
const AIR = 0.05;
const NEARER_SECONDS = 0.07;
/** A wall that begins ahead is seen this long before the muzzle is there, and the barrel turns in half of this (seconds). */
const AHEAD_SECONDS = 0.22;
const TURN_SECONDS = 0.045;
/** A wall can begin to count all at once, at a corner or in a turn: it turns the barrel no faster than this (degrees a second). */
const MOST_TURN = 160;
/** It asks for this much more than back onto the aim, so that the barrel does get there (degrees). */
const PAST_THE_AIM = 8;
/** The muzzle's height counts up to this far over and under a block (metres). */
const OVER = 0.05;
/** Only for a wall he runs along: this much of his way goes along it (cosine), less from the first on, not at all at the second. */
const ALONG = 0.87;
const NOT_ALONG = 0.77;
const LEAST_SPEED = 1;
/**
 * He looks into the wall and slides along it: from the first angle on the barrel turns back less, and
 * not at all from the second (degrees), because on the aim the muzzle would be in the wall as well.
 */
const LOOKS_IN = 25;
const LOOKS_TOO_FAR_IN = 35;

const _barrel = new THREE.Vector3();

/**
 * From outside a long gun lies across the body in a run, muzzle to the left. Close along a wall on
 * that side the muzzle would go into it and come out again with every step: the barrel turns back
 * toward the aim as far as it takes. Without a wall there it does nothing.
 *
 * Whether a wall counts goes by his view and his way, never by the barrel: that swings with the
 * steps, and the answer would change with every one of them.
 */
export class RunWall {
  private readonly turn = createEased();
  private wanted = 0;

  reset(): void {
    setEased(this.turn, 0);
    this.wanted = 0;
  }

  /**
   * How far the barrel turns back (degrees), for a gun that is already in its place in the run.
   * `muzzle`: from its grip, in its own frame; `yaw`: how far it is off the aim to the left (degrees):
   * it never turns back further. `view`: where he looks (radians). `position`: where he is;
   * `velocity`: over the ground, x and z (m/s).
   */
  step(
    gun: THREE.Object3D, muzzle: THREE.Vector3, yaw: number, view: number,
    position: THREE.Vector3, velocity: THREE.Vector2, volumes: readonly BlockingVolume[], dt: number,
  ): number {
    const { x: vx, y: vz } = velocity;
    const speed = Math.hypot(vx, vz);
    // The side of a block that lies along his way.
    const alongX = Math.abs(vx) > Math.abs(vz);
    // The way across it that is on his left, and how far he looks into it from along it (degrees).
    const left = alongX ? Math.sin(view) : -Math.cos(view);
    const toward = left > 0 ? 1 : -1;
    const looksIn = THREE.MathUtils.radToDeg(Math.atan2((alongX ? -Math.cos(view) : -Math.sin(view)) * toward, Math.abs(left)));
    const beside = speed < LEAST_SPEED ? 0 : smoothstep((Math.max(Math.abs(vx), Math.abs(vz)) / speed - NOT_ALONG) / (ALONG - NOT_ALONG));
    const clears = 1 - smoothstep((looksIn - LOOKS_IN) / (LOOKS_TOO_FAR_IN - LOOKS_IN));
    const counts = beside * clears;
    const need = yaw > 0 && counts > 0
      ? Math.min(yaw + PAST_THE_AIM, THREE.MathUtils.radToDeg(this.look(gun, muzzle, position, velocity, volumes, alongX, toward)))
      : 0;
    const most = MOST_TURN * dt;
    this.wanted += THREE.MathUtils.clamp(need * counts - this.wanted, -most, most);
    return Math.min(easeTowards(this.turn, this.wanted, TURN_SECONDS, dt), Math.max(0, yaw));
  }

  /** How far the barrel would have to turn back for the walls on his left (radians). */
  private look(
    gun: THREE.Object3D, muzzle: THREE.Vector3, { x, z }: THREE.Vector3, { x: vx, y: vz }: THREE.Vector2,
    volumes: readonly BlockingVolume[], alongX: boolean, toward: number,
  ): number {
    const { x: gripX, y: gripY, z: gripZ } = gun.position;
    _barrel.copy(muzzle).applyQuaternion(gun.quaternion);
    const length = Math.hypot(_barrel.x, _barrel.z);
    const into = (alongX ? _barrel.z : _barrel.x) * toward;
    if (length < 1e-3 || into <= 0) return 0;
    const across = alongX ? 2 : 0;
    const along = alongX ? 0 : 2;
    const own = alongX ? z : x;
    const grip = alongX ? gripZ : gripX;
    // From along the wall to the barrel. Past the wall's normal it goes on growing.
    const angle = Math.atan2(into, (alongX ? _barrel.x : -_barrel.z) * -toward);
    const tip = alongX ? gripX + _barrel.x : gripZ + _barrel.z;
    const next = tip + (alongX ? vx : vz) * AHEAD_SECONDS;
    const height = gripY + _barrel.y;
    const nearer = Math.max(0, (alongX ? vz : vx) * toward) * NEARER_SECONDS;
    let need = 0;
    for (let i = 0; i < volumes.length; i += 1) {
      const { center, size } = volumes[i];
      const face = center[across] - (toward * size[across]) / 2;
      if ((face - own) * toward <= 0) continue;
      const room = Math.max(0, (face - grip) * toward - AIR - nearer);
      if (into <= room || Math.abs(height - center[1]) > size[1] / 2 + OVER) continue;
      if (Math.min(tip, next) > center[along] + size[along] / 2 + AIR || Math.max(tip, next) < center[along] - size[along] / 2 - AIR) continue;
      need = Math.max(need, angle - Math.asin(room / length));
    }
    return need;
  }
}
