import * as THREE from "three";
import type { BlockingVolume } from "../../map-layout";

/**
 * How far a peek can go before a wall, for the motion "New". The eye never comes
 * nearer to a wall than EYE_ROOM, whatever the player does: strafing into it,
 * turning beside it, aiming or crouching.
 */
export type PeekRoom = {
  /** The eye's way out to each side (metres). */
  left: number;
  right: number;
  /** The same for where the player will be in a moment: the peek eases in before a corner takes it. */
  leftSoon: number;
  rightSoon: number;
};

/**
 * Kept free round the eye (metres). The view is 6 cm ahead of the eye and draws
 * from 5 cm on, in the corners of a wide picture from 8: with less, a wall opens.
 */
const EYE_ROOM = 0.14;
/** How far ahead `leftSoon` and `rightSoon` look (seconds). */
const LOOK_AHEAD = 0.2;
/** The player's own radius, less EYE_ROOM: walking on, that much stays free ahead. */
const BODY_ROOM = 0.21;

export function createPeekRoom(reach: number): PeekRoom {
  return { left: reach, right: reach, leftSoon: reach, rightSoon: reach };
}

/** Nothing is in the way. */
export function clearPeekRoom(reach: number, out: PeekRoom): void {
  out.left = reach;
  out.right = reach;
  out.leftSoon = reach;
  out.rightSoon = reach;
}

/**
 * `centre`: in the middle of the player at the eye's height; `velocity`: over
 * the ground, world x and z; `reach`: the whole peek (metres).
 */
export function findPeekRoom(
  centre: THREE.Vector3,
  yaw: number,
  velocity: THREE.Vector2,
  reach: number,
  volumes: readonly BlockingVolume[],
  out: PeekRoom,
): void {
  const x = Math.cos(yaw);
  const z = -Math.sin(yaw);
  out.left = roomForEye(centre, -x, -z, reach, volumes);
  out.right = roomForEye(centre, x, z, reach, volumes);
  out.leftSoon = out.left;
  out.rightSoon = out.right;
  const speed = velocity.length();
  if (speed < 0.5) return;
  const aheadX = velocity.x / speed;
  const aheadZ = velocity.y / speed;
  const way = roomForEye(centre, aheadX, aheadZ, speed * LOOK_AHEAD + BODY_ROOM, volumes) - BODY_ROOM;
  if (way <= 0) return;
  _ahead.set(centre.x + aheadX * way, centre.y, centre.z + aheadZ * way);
  out.leftSoon = Math.min(out.left, roomForEye(_ahead, -x, -z, reach, volumes));
  out.rightSoon = Math.min(out.right, roomForEye(_ahead, x, z, reach, volumes));
}

const _ahead = new THREE.Vector3();

/** From `centre` along the level direction (x, z) until a wall is EYE_ROOM away on any side. */
function roomForEye(centre: THREE.Vector3, x: number, z: number, reach: number, volumes: readonly BlockingVolume[]): number {
  let free = reach;
  for (let i = 0; i < volumes.length; i += 1) {
    const { center, size } = volumes[i];
    if (Math.abs(centre.y - center[1]) >= size[1] / 2 + EYE_ROOM) continue;
    // The box grown by EYE_ROOM, seen from the centre.
    const boxX = center[0] - centre.x;
    const boxZ = center[2] - centre.z;
    const halfX = size[0] / 2 + EYE_ROOM;
    const halfZ = size[2] / 2 + EYE_ROOM;
    if (Math.abs(boxX) - halfX >= free || Math.abs(boxZ) - halfZ >= free) continue;
    const enterX = Math.abs(x) < 1e-6 ? (Math.abs(boxX) < halfX ? -Infinity : Infinity) : (boxX - Math.sign(x) * halfX) / x;
    const leaveX = Math.abs(x) < 1e-6 ? Infinity : (boxX + Math.sign(x) * halfX) / x;
    const enterZ = Math.abs(z) < 1e-6 ? (Math.abs(boxZ) < halfZ ? -Infinity : Infinity) : (boxZ - Math.sign(z) * halfZ) / z;
    const leaveZ = Math.abs(z) < 1e-6 ? Infinity : (boxZ + Math.sign(z) * halfZ) / z;
    const enter = Math.max(0, enterX, enterZ);
    if (enter < Math.min(free, leaveX, leaveZ)) free = enter;
  }
  return free;
}
