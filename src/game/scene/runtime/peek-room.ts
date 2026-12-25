import * as THREE from "three";
import type { BlockingVolume } from "../../map-layout";
import { LEAST_AIR } from "./third-camera";
import { stepGroundPlanarVelocity } from "../../movement";

/**
 * How far a peek can go before a wall, for the motion "New". The eye never comes
 * nearer to a wall than 14 cm, whatever the player does: strafing into it,
 * turning beside it, aiming or crouching. The way the player is about to go is
 * looked at too, so that the peek comes in on the way to a corner, not at it.
 */
export type PeekRoom = {
  /** The eye's way out to each side (metres). */
  left: number;
  right: number;
  /** The least there will be on the way of the next moment, walking on, turning, ducking or coming down. */
  leftSoon: number;
  rightSoon: number;
  /** No further out than this in this frame, or the eye has to jump when it gets there. */
  leftNow: number;
  rightNow: number;
};

/**
 * The free space round the eye for what `camera` draws: with less, the near corners of the
 * picture get into a wall beside the player, and it opens (metres). `behind` 0-1: how far the
 * camera is behind the shoulder; it hangs from the same place there, and cuts off more.
 */
export function eyeRoomFor(camera: THREE.Camera, behind = 0): number {
  if (!(camera instanceof THREE.PerspectiveCamera)) return EYE_ROOM;
  const up = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const own = Math.max(EYE_ROOM, Math.hypot(VIEW_OFFSET + NEAR, NEAR * up * camera.aspect, NEAR * up) + SPARE);
  if (behind <= 0) return own;
  const corner = NEAR_BEHIND * Math.hypot(1, up * camera.aspect, up);
  const there = corner > EYE_ROOM ? corner / LEAST_AIR : EYE_ROOM;
  return own + (there - own) * Math.min(1, behind);
}

/** What the room is looked for from; one reused object. */
export type PeekView = {
  /** In the middle of the player, at the eye's height; and the feet's height. */
  readonly centre: THREE.Vector3;
  footY: number;
  /** The height the eye is on its way to. */
  nextHeight: number;
  /** Radians, + left and + up; and radians a second. */
  yaw: number;
  pitch: number;
  turnRate: number;
  /** Over the ground, world x and z: as it is, and as the keys want it. */
  readonly velocity: THREE.Vector2;
  readonly wish: THREE.Vector2;
  /** The keys move the player: not in the air, nor in a slide. */
  walking: boolean;
  /** Kept free round the eye (metres). */
  eyeRoom: number;
  /** Where the eye is, + right, and the whole peek (metres). */
  out: number;
  reach: number;
  dt: number;
};

/** Kept free round the eye (metres), and more for a picture wide enough to need it. */
const EYE_ROOM = 0.14;
/** The view is this far ahead of the eye (FIRST_PERSON_CAMERA_FORWARD_OFFSET). */
const VIEW_OFFSET = 0.06;
/** FIRST_PERSON_BODY_NEAR. It comes nearer while aiming, but the room must not jump when it goes back. */
const NEAR = 0.05;
/** `CANVAS_CAMERA.near`, for the camera behind the shoulder. */
const NEAR_BEHIND = 0.1;
/** The corner's distance is the same however the view turns, tilts or looks up: little more is needed. */
const SPARE = 0.0005;
/** The same over a cover's top and under an edge, looking level; up or down the picture dips this much further. */
const EYE_HEADROOM = 0.045;
const VIEW_AHEAD = 0.11;
/**
 * Over that the box counts as smaller and smaller, up to so far from it. The eye rises and
 * sinks with the steps and the peek: at one hard edge the peek would come in and go out again.
 */
const FADE_HEIGHT = 0.12;
/** At the end of it the eye may be this far over the box: further it never gets, the player's own radius is in the way. */
const FADE_OVER = 0.06;
/** How far ahead the way is looked at (seconds), and how much further each look is than the one before. */
const LOOK_AHEAD = 0.2;
const LOOK_GROWTH = 1.5;
/** A turn of the mouse goes on no further than this (radians). */
const MOST_TURN = THREE.MathUtils.degToRad(50);
/** The player's own body: as wide as `MOVE.radius`, up to its knees in a step, up to the crouched head. */
const BODY_RADIUS = 0.35;
const BODY_FROM = 0.3;
const BODY_TO = 1.2;

export function createPeekRoom(reach: number): PeekRoom {
  return { left: reach, right: reach, leftSoon: reach, rightSoon: reach, leftNow: reach, rightNow: reach };
}

export function createPeekView(reach: number): PeekView {
  return {
    centre: new THREE.Vector3(), footY: 0, nextHeight: 0, yaw: 0, pitch: 0, turnRate: 0,
    velocity: new THREE.Vector2(), wish: new THREE.Vector2(), walking: true, eyeRoom: EYE_ROOM, out: 0, reach, dt: 0,
  };
}

/** Nothing is in the way. */
export function clearPeekRoom(reach: number, out: PeekRoom): void {
  out.left = out.right = out.leftSoon = out.rightSoon = out.leftNow = out.rightNow = reach;
}

const _near: BlockingVolume[] = [];
const _at = new THREE.Vector3();
const _velocity = new THREE.Vector2();

export function findPeekRoom(view: PeekView, volumes: readonly BlockingVolume[], out: PeekRoom): void {
  const { centre, velocity, yaw, reach, dt } = view;
  clearPeekRoom(reach, out);
  const speed = Math.max(velocity.length(), view.wish.length());
  gather(centre, reach + view.eyeRoom + BODY_RADIUS + speed * LOOK_AHEAD, volumes);
  if (_near.length === 0) return;
  out.left = roomForEye(view, centre, centre.y, yaw, -1);
  out.right = roomForEye(view, centre, centre.y, yaw, 1);
  out.leftSoon = Math.min(out.left, roomForEye(view, centre, view.nextHeight, yaw, -1));
  out.rightSoon = Math.min(out.right, roomForEye(view, centre, view.nextHeight, yaw, 1));
  out.leftNow = out.left;
  out.rightNow = out.right;
  if (dt <= 0) return;
  // On along the way the player is about to go, round what stands in it.
  _at.copy(centre);
  _velocity.copy(velocity);
  let before = 0;
  for (let time = dt; before < LOOK_AHEAD; time = Math.max(time + dt, time * LOOK_GROWTH)) {
    if (view.walking) stepGroundPlanarVelocity(_velocity, view.wish, time - before);
    walkOn(view.footY, time - before);
    const share = Math.min(1, time / LOOK_AHEAD);
    const height = centre.y + (view.nextHeight - centre.y) * share;
    const turned = yaw + THREE.MathUtils.clamp(view.turnRate * time, -MOST_TURN, MOST_TURN);
    const left = roomForEye(view, _at, height, turned, -1);
    const right = roomForEye(view, _at, height, turned, 1);
    out.leftSoon = Math.min(out.leftSoon, left);
    out.rightSoon = Math.min(out.rightSoon, right);
    // The way there in even steps, this frame's and those until then.
    const part = dt / (before + 2 * dt);
    if (left < -view.out) out.leftNow = Math.min(out.leftNow, left - (left + view.out) * (1 - part));
    if (right < view.out) out.rightNow = Math.min(out.rightNow, right - (right - view.out) * (1 - part));
    before = time;
  }
}

/** The boxes the eye or the body can get to. */
function gather(centre: THREE.Vector3, reach: number, volumes: readonly BlockingVolume[]): void {
  _near.length = 0;
  for (let i = 0; i < volumes.length; i += 1) {
    const { center, size } = volumes[i];
    if (Math.abs(center[0] - centre.x) - size[0] / 2 < reach && Math.abs(center[2] - centre.z) - size[2] / 2 < reach) {
      _near.push(volumes[i]);
    }
  }
}

/** Moves `_at` on by `_velocity` for `time` seconds; a box takes away what goes into it. */
function walkOn(footY: number, time: number): void {
  const { x, z } = _at;
  _at.x += _velocity.x * time;
  _at.z += _velocity.y * time;
  let held = false;
  for (let i = 0; i < _near.length; i += 1) {
    const { center, size } = _near[i];
    if (footY + BODY_TO <= center[1] - size[1] / 2 || footY + BODY_FROM >= center[1] + size[1] / 2) continue;
    const dx = _at.x - center[0];
    const dz = _at.z - center[2];
    const overX = Math.abs(dx) - size[0] / 2;
    const overZ = Math.abs(dz) - size[2] / 2;
    if (overX >= BODY_RADIUS || overZ >= BODY_RADIUS) continue;
    if (overX > 0 && overZ > 0) {
      const away = Math.hypot(overX, overZ);
      if (away >= BODY_RADIUS) continue;
      _at.x += Math.sign(dx) * overX * (BODY_RADIUS / away - 1);
      _at.z += Math.sign(dz) * overZ * (BODY_RADIUS / away - 1);
    } else if (overX > overZ) {
      _at.x += Math.sign(dx) * (BODY_RADIUS - overX);
    } else {
      _at.z += Math.sign(dz) * (BODY_RADIUS - overZ);
    }
    held = true;
  }
  if (held) _velocity.set((_at.x - x) / time, (_at.z - z) / time);
}

/** How wide the free space round a box is that the eye passes `over` it or under it (metres), or -1 for no box at all. */
function widthOver(over: number, dip: number, room: number): number {
  const faded = (over - EYE_HEADROOM - VIEW_AHEAD * Math.max(0, dip)) / FADE_HEIGHT;
  return faded >= 1 ? -1 : room - (room + FADE_OVER) * Math.max(0, faded);
}

/**
 * From `centre` to the side (-1 left, 1 right) until a wall is `eyeRoom` away on any
 * side, at every height from the centre's to `toHeight`.
 */
function roomForEye(view: PeekView, centre: THREE.Vector3, toHeight: number, yaw: number, side: number): number {
  const x = Math.cos(yaw) * side;
  const z = -Math.sin(yaw) * side;
  const low = Math.min(centre.y, toHeight);
  const high = Math.max(centre.y, toHeight);
  const dip = Math.sin(view.pitch);
  let free = view.reach;
  for (let i = 0; i < _near.length; i += 1) {
    const { center, size } = _near[i];
    const over = low - center[1] - size[1] / 2;
    const under = center[1] - size[1] / 2 - high;
    const width = over > under ? widthOver(over, -dip, view.eyeRoom) : widthOver(under, dip, view.eyeRoom);
    if (width === -1) continue;
    // The box grown by that, seen from the centre.
    const boxX = center[0] - centre.x;
    const boxZ = center[2] - centre.z;
    const halfX = Math.max(0, size[0] / 2 + width);
    const halfZ = Math.max(0, size[2] / 2 + width);
    if (Math.abs(boxX) - halfX >= free || Math.abs(boxZ) - halfZ >= free) continue;
    const enterX = Math.abs(x) < 1e-6 ? (Math.abs(boxX) < halfX ? -Infinity : Infinity) : (boxX - Math.sign(x) * halfX) / x;
    const leaveX = Math.abs(x) < 1e-6 ? Infinity : (boxX + Math.sign(x) * halfX) / x;
    const enterZ = Math.abs(z) < 1e-6 ? (Math.abs(boxZ) < halfZ ? -Infinity : Infinity) : (boxZ - Math.sign(z) * halfZ) / z;
    const leaveZ = Math.abs(z) < 1e-6 ? Infinity : (boxZ + Math.sign(z) * halfZ) / z;
    const enter = Math.max(0, enterX, enterZ);
    if (enter >= Math.min(free, leaveX, leaveZ)) continue;
    const outX = Math.abs(enter * x - boxX) > size[0] / 2;
    const outZ = Math.abs(enter * z - boxZ) > size[2] / 2;
    if (width > 0 && outX && outZ) {
      // At a corner the grown box is round: walking past one, the peek comes in bit by bit.
      const cornerX = boxX + Math.sign(enter * x - boxX) * size[0] / 2;
      const cornerZ = boxZ + Math.sign(enter * z - boxZ) * size[2] / 2;
      const along = cornerX * x + cornerZ * z;
      const outside = cornerX * cornerX + cornerZ * cornerZ - width * width;
      const under2 = along * along - outside;
      if (outside > 0 && (along <= 0 || under2 <= 0)) continue;
      free = Math.min(free, Math.max(0, along - Math.sqrt(under2)));
    } else {
      free = enter;
    }
  }
  return free;
}
