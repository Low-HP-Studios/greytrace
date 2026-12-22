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
  /**
   * The same for where the eye will be in a moment, walking on, ducking or
   * coming down: the peek eases in before a corner or the cover's top takes it.
   */
  leftSoon: number;
  rightSoon: number;
};

/**
 * Kept free round the eye (metres). The view is 6 cm ahead of the eye and draws
 * from 5 cm on, in the corners of a wide picture from 8: with less, a wall opens.
 */
const EYE_ROOM = 0.14;
/** The same over a cover's top and under an edge: the picture is less high than wide. */
const EYE_HEADROOM = 0.11;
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
 * `centre`: in the middle of the player at the eye's height; `nextHeight`: the
 * height the eye is on its way to; `velocity`: over the ground, world x and z;
 * `reach`: the whole peek (metres).
 */
export function findPeekRoom(
  centre: THREE.Vector3,
  nextHeight: number,
  yaw: number,
  velocity: THREE.Vector2,
  reach: number,
  volumes: readonly BlockingVolume[],
  out: PeekRoom,
): void {
  const x = Math.cos(yaw);
  const z = -Math.sin(yaw);
  const { y } = centre;
  out.left = roomForEye(centre, y, -x, -z, reach, volumes);
  out.right = roomForEye(centre, y, x, z, reach, volumes);
  const level = Math.abs(nextHeight - y) < 1e-3;
  out.leftSoon = level ? out.left : roomForEye(centre, nextHeight, -x, -z, reach, volumes);
  out.rightSoon = level ? out.right : roomForEye(centre, nextHeight, x, z, reach, volumes);
  const speed = velocity.length();
  if (speed < 0.5) return;
  const aheadX = velocity.x / speed;
  const aheadZ = velocity.y / speed;
  const way = roomForEye(centre, y, aheadX, aheadZ, speed * LOOK_AHEAD + BODY_ROOM, volumes) - BODY_ROOM;
  if (way <= 0) return;
  _ahead.set(centre.x + aheadX * way, y, centre.z + aheadZ * way);
  out.leftSoon = Math.min(out.leftSoon, roomForEye(_ahead, nextHeight, -x, -z, reach, volumes));
  out.rightSoon = Math.min(out.rightSoon, roomForEye(_ahead, nextHeight, x, z, reach, volumes));
}

const _ahead = new THREE.Vector3();

/**
 * From `centre` along the level direction (x, z) until a wall is EYE_ROOM away on
 * any side, at every height from the centre's to `toHeight`.
 */
function roomForEye(
  centre: THREE.Vector3,
  toHeight: number,
  x: number,
  z: number,
  reach: number,
  volumes: readonly BlockingVolume[],
): number {
  const low = Math.min(centre.y, toHeight) - EYE_HEADROOM;
  const high = Math.max(centre.y, toHeight) + EYE_HEADROOM;
  let free = reach;
  for (let i = 0; i < volumes.length; i += 1) {
    const { center, size } = volumes[i];
    if (low >= center[1] + size[1] / 2 || high <= center[1] - size[1] / 2) continue;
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
    if (enter >= Math.min(free, leaveX, leaveZ)) continue;
    // At a corner the grown box is round: walking past one, the peek comes in bit by bit.
    const cornerX = boxX + Math.sign(enter * x - boxX) * size[0] / 2;
    const cornerZ = boxZ + Math.sign(enter * z - boxZ) * size[2] / 2;
    if (Math.abs(enter * x - boxX) > size[0] / 2 && Math.abs(enter * z - boxZ) > size[2] / 2) {
      const along = cornerX * x + cornerZ * z;
      const outside = cornerX * cornerX + cornerZ * cornerZ - EYE_ROOM * EYE_ROOM;
      const under = along * along - outside;
      if (outside > 0 && (along <= 0 || under <= 0)) continue;
      free = Math.min(free, Math.max(0, along - Math.sqrt(under)));
    } else {
      free = enter;
    }
  }
  return free;
}
