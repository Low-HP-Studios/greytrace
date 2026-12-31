import * as THREE from "three";
import type { HitboxPart, HitboxZone } from "../hitboxes";
import type { WeaponId } from "../weapons/catalog";

/**
 * Dev-only hitbox tools, off unless the dev page is opened with `?hitboxes`.
 *
 * - Draws every live target's hitboxes as wireframes (head red, body yellow,
 *   legs blue), following the pose each frame. A bullet meets the drawn body
 *   (runtime/drawn-body.ts), not these.
 * - `window.__hitboxDebug`:
 *   - `list()`: targets with id, position, hp, disabled.
 *   - `partCenter(id, part)`: world centre [x, y, z] of a part's hitbox.
 *   - `ray(origin, dir)`: what a bullet would meet (no world, no damage).
 *   - `fire(origin, aimPoint, weaponId, agoMs?)`: queues a real shot through the
 *     gameplay shot path (world occlusion, damage, HP, kill, hit marker) from
 *     `origin`, which is also the damage-range origin; the result comes to
 *     `log` when the bullet lands.
 *   - `instant`: set to true, bullets land in the frame of their shot, for
 *     tests that are not about their flight.
 *   - `motion(id, { clip?, strafe?, speed? } | null)`: plays a target clip
 *     (e.g. `rifleJogLeft`) and strafes the target sideways for moving tests.
 *   - `coverage(id, views, cell?, shapes?)`: the drawn body against what a bullet
 *     meets, or with `shapes` against the hitboxes.
 *   - `compare(id, from, samples)`: shoots a grid of rays from `from` over the
 *     target and compares the hitboxes with the visible skinned mesh.
 */
export const HITBOX_DEBUG_ENABLED = import.meta.env.DEV &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("hitboxes");

export type HitboxDebugMotion = {
  clip?: string;
  /** Strafe half-width in metres (0: stand still). */
  strafe?: number;
  /** Strafe speed in metres per second. */
  speed?: number;
};

/** Read by TargetDummy when the debug flag is on. */
export const hitboxDebugMotion = new Map<string, HitboxDebugMotion>();

export type HitboxDebugShot = {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  weaponId: WeaponId;
  /** Fired this long before the end of its frame, as a real click is. */
  agoMs?: number;
  /**
   * Aim resolved on the frame the shot fires (moving targets): the centre of
   * `part` on `target` plus `offset`; the origin is that point minus `from`.
   */
  aim?: { target: string; part: HitboxPart; offset: THREE.Vector3; from: THREE.Vector3 };
};

export type HitboxDebugShotResult = {
  weaponId: WeaponId;
  target: string | null;
  zone: HitboxZone | null;
  part: HitboxPart | null;
  distance: number | null;
  damage: number;
  hpBefore: number | null;
  hpAfter: number | null;
  killed: boolean;
  blockedByWorld: boolean;
};

export type Vec3Like = [number, number, number] | { x: number; y: number; z: number };

export function toVector(value: Vec3Like): THREE.Vector3 {
  return Array.isArray(value)
    ? new THREE.Vector3(value[0], value[1], value[2])
    : new THREE.Vector3(value.x, value.y, value.z);
}

export type DebugApi = {
  queue: HitboxDebugShot[];
  log: HitboxDebugShotResult[];
  [key: string]: unknown;
};

export function hitboxDebugApi(): DebugApi {
  const w = window as unknown as { __hitboxDebug?: DebugApi };
  if (!w.__hitboxDebug) w.__hitboxDebug = { queue: [], log: [] };
  return w.__hitboxDebug;
}

/** Runtime side: pending debug shots (empty unless the flag is on). */
export function takeHitboxDebugShots(): HitboxDebugShot[] | null {
  if (!HITBOX_DEBUG_ENABLED) return null;
  const debug = hitboxDebugApi();
  const queue = debug.queue;
  if (queue.length === 0) return null;
  const shots = queue.splice(0, queue.length);
  const partCenter = debug.partCenter as ((id: string, part: HitboxPart) => number[] | null) | undefined;
  for (const shot of shots) {
    if (!shot.aim || !partCenter) continue;
    const center = partCenter(shot.aim.target, shot.aim.part);
    if (!center) continue;
    const aimPoint = new THREE.Vector3(center[0], center[1], center[2]).add(shot.aim.offset);
    shot.origin.copy(aimPoint).sub(shot.aim.from);
    shot.direction.copy(shot.aim.from).normalize();
  }
  return shots;
}

export function logHitboxDebugShot(result: HitboxDebugShotResult) {
  if (!HITBOX_DEBUG_ENABLED) return;
  hitboxDebugApi().log.push(result);
}

