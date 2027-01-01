import * as THREE from "three";
import { MELEE } from "../../melee/melee-data";
import { raycastTarget, type TargetRaycastHit, type TargetVisualHandle } from "../../target-logic";
import type { TargetState } from "../../types";
import type { WorldRaycastHit } from "../scene-constants";

/**
 * Whom or what a fist meets at one moment. A ball as large as the fist, and a little
 * larger for what is forgiven, goes from the shoulder's side of the player's own eye to
 * the end of the reach on the line of his aim. The one it touches first is hit, unless a
 * wall is in the way; where he is hit is what the middle of the aim meets on him, or else
 * the place that was touched.
 *
 * The ball is a fixed bundle of rays side by side, so it needs nothing of a target but the
 * test a bullet uses. As with bullets (bullets.ts) the bodies are still as they were last
 * drawn, so a moving one is tested where it is by now (`moved`), and the answer is moved on
 * to where it is drawn next. No objects are made, apart from what three's raycaster makes
 * for the map. Whoever stands further away than the reach is left out before the first ray.
 */

export type MeleeHitHost = {
  castWorld: (origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number) => WorldRaycastHit | null;
  getTargets: () => readonly TargetState[];
  /** The body of a target that can be hit now, or null. */
  getStanding: (target: TargetState) => TargetVisualHandle | null;
};

/** The rays of the ball: how far out (share of its radius) and how many. The middle comes first. */
const RINGS = [[0, 1], [0.4, 6], [0.75, 10], [1, 14]] as const;
const RAYS = RINGS.flatMap(([out, count]) =>
  Array.from({ length: count }, (_, i) => {
    const angle = ((i + out) / count) * Math.PI * 2;
    // Right, up, and how far the front of the ball is ahead of its middle there.
    return [Math.cos(angle) * out, Math.sin(angle) * out, Math.sqrt(1 - out * out)] as const;
  }));
/** The ball sets off so far to the side of the hand (metres). */
const HAND_SIDE = 0.08;
/** Nothing behind that counts: it is inside his own head (metres). */
const LEAST_WAY = 0.01;
/** A wall this near to the place that is hit does not cover it (metres). */
const COVER_MARGIN = 0.02;
const UP = new THREE.Vector3(0, 1, 0);
const AHEAD = new THREE.Vector3(1, 0, 0);

const createHit = (): TargetRaycastHit =>
  ({ id: "", zone: "body", part: null, point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), distance: 0 });

const _start = new THREE.Vector3();
const _way = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _to = new THREE.Vector3();
const _ray = new THREE.Ray();
const _tested = createHit();
const _lower = new THREE.Vector3();

export class MeleeHit {
  /** The target, after `find` has said "target". `distance` is from the player's own eye. */
  readonly target = createHit();
  /** The wall, after "wall". */
  readonly wall: WorldRaycastHit = {
    point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), distance: 0, object: undefined, face: null,
  };

  constructor(private readonly host: MeleeHitHost) {}

  /**
   * `way` (length 1): the player's aim from his own eye. `side`: +1 for the right hand, -1 for the
   * left one. `share`: how much of this frame's step the targets have done by this moment, 0 to 1.
   * `targets`: false looks for walls only. `below`: with nobody on his aim, somebody so far under the end of it counts, too.
   * `beside`: and somebody so far to either side of it, for a blade that goes all the way across (radians).
   */
  find(
    eye: THREE.Vector3, way: THREE.Vector3, side: number, reach: number, share: number, targets = true, below = 0, beside = 0,
  ): "target" | "wall" | null {
    const met = this.findOn(eye, way, side, reach, share, targets);
    if (met === "target" || !targets || (below <= 0 && beside <= 0)) return met;
    // In two steps, each less than the ball is wide: first those nearer to his aim.
    for (let step = 1; beside > 0 && step <= 2; step += 1) {
      for (let to = 1; to >= -1; to -= 2) {
        _lower.copy(way).applyAxisAngle(UP, (to * beside * step) / 2);
        if (this.findOn(eye, _lower, side, reach, share, true) === "target") return "target";
      }
    }
    // In two steps, each less than the ball is wide, so nobody is missed between them.
    for (let step = 1; below > 0 && step <= 2; step += 1) {
      _lower.copy(way).multiplyScalar(reach);
      _lower.y -= (below * step) / 2;
      _lower.normalize();
      if (this.findOn(eye, _lower, side, reach, share, true) === "target") return "target";
    }
    // The wall is the one on his aim, not one further down.
    return met === "wall" ? this.findOn(eye, way, side, reach, share, false) : null;
  }

  private findOn(eye: THREE.Vector3, way: THREE.Vector3, side: number, reach: number, share: number, targets: boolean): "target" | "wall" | null {
    const radius = MELEE.fist + MELEE.forgives;
    const wall = this.host.castWorld(eye, way, reach);
    if (wall) this.keepWall(wall);
    else {
      this.wall.object = undefined;
      this.wall.face = null;
    }
    // No further than the wall, and no further ahead than the front of the fist.
    const far = wall ? Math.min(reach, wall.distance) : reach;
    if (targets && far > radius) {
      _right.crossVectors(way, Math.abs(way.y) > 0.99 ? AHEAD : UP).normalize();
      _start.copy(eye).addScaledVector(_right, side * HAND_SIDE);
      _to.copy(eye).addScaledVector(way, far - radius);
      const length = _way.subVectors(_to, _start).length();
      _way.multiplyScalar(1 / length);
      _right.crossVectors(_way, Math.abs(_way.y) > 0.99 ? AHEAD : UP).normalize();
      _up.crossVectors(_right, _way);
      if (this.touchFirst(eye, length, radius, share)) {
        this.lookStraight(eye, way, far, share);
        return "target";
      }
    }
    return wall ? "wall" : null;
  }

  /**
   * Seen from outside, the crosshair is on a line beside him. Turns `way`, the line of the camera
   * from `from`, into the one from his own eye to what is on it within his reach, or to its end there.
   */
  aimFromEye(from: THREE.Vector3, way: THREE.Vector3, eye: THREE.Vector3, reach: number, share: number): void {
    const before = _to.subVectors(eye, from).dot(way);
    _start.copy(from).addScaledVector(way, before);
    const beside = _start.distanceTo(eye);
    let far = Math.sqrt(Math.max(0.01, reach ** 2 - beside ** 2));
    const wall = this.host.castWorld(_start, way, far);
    if (wall) far = wall.distance;
    const list = this.host.getTargets();
    for (let n = 0; n < list.length; n += 1) {
      const handle = this.host.getStanding(list[n]);
      if (!handle || isOutOfReach(handle, _start, far)) continue;
      _ray.direction.copy(way);
      this.setOrigin(_start, handle, share);
      if (raycastTarget(handle, _ray, far, _tested)) far = Math.max(LEAST_WAY, _tested.distance);
    }
    way.multiplyScalar(far).add(_start).sub(eye).normalize();
  }

  /** Into `target`: whom the ball touches first on its way, that is not behind something. */
  private touchFirst(eye: THREE.Vector3, length: number, radius: number, share: number): boolean {
    const list = this.host.getTargets();
    let nearest = Number.POSITIVE_INFINITY;
    for (let n = 0; n < list.length; n += 1) {
      const handle = this.host.getStanding(list[n]);
      // No ray sets off further than one radius from the start, and none is longer than this.
      if (!handle || isOutOfReach(handle, _start, length + 2 * radius)) continue;
      for (let i = 0; i < RAYS.length; i += 1) {
        const ray = RAYS[i];
        const ahead = ray[2] * radius;
        _to.copy(_start).addScaledVector(_right, ray[0] * radius).addScaledVector(_up, ray[1] * radius);
        _ray.direction.copy(_way);
        this.setOrigin(_to, handle, share);
        if (!raycastTarget(handle, _ray, length + ahead, _tested)) continue;
        const at = Math.max(0, _tested.distance - ahead);
        if (at >= nearest) continue;
        this.place(handle, share);
        if (this.isCovered(eye, _tested.point)) continue;
        nearest = at;
        copyHit(_tested, this.target);
        this.finish(eye, handle, share);
      }
    }
    return nearest < Number.POSITIVE_INFINITY;
  }

  /** The part of him that is right under the aim, if any is within reach. */
  private lookStraight(eye: THREE.Vector3, way: THREE.Vector3, far: number, share: number): void {
    const list = this.host.getTargets();
    for (let n = 0; n < list.length; n += 1) {
      if (list[n].id !== this.target.id) continue;
      const handle = this.host.getStanding(list[n]);
      if (!handle) return;
      _ray.direction.copy(way);
      this.setOrigin(eye, handle, share);
      if (!raycastTarget(handle, _ray, far, _tested)) return;
      this.place(handle, share);
      copyHit(_tested, this.target);
      this.finish(eye, handle, share);
      return;
    }
  }

  /** A ray at the body as it was last drawn, for a place in the world of this moment. */
  private setOrigin(from: THREE.Vector3, { moved }: TargetVisualHandle, share: number): void {
    _ray.origin.copy(from);
    if (moved) _ray.origin.addScaledVector(moved, -share);
  }

  /** The place that was hit, in the world of this moment. */
  private place({ moved }: TargetVisualHandle, share: number): void {
    if (moved) _tested.point.addScaledVector(moved, share);
  }

  /** The distance as it was at this moment, the place on the body as it is drawn next. */
  private finish(eye: THREE.Vector3, { moved }: TargetVisualHandle, share: number): void {
    this.target.distance = this.target.point.distanceTo(eye);
    if (moved) this.target.point.addScaledVector(moved, 1 - share);
  }

  private isCovered(eye: THREE.Vector3, point: THREE.Vector3): boolean {
    const metres = _to.subVectors(point, eye).length();
    return metres > COVER_MARGIN &&
      this.host.castWorld(eye, _to.multiplyScalar(1 / metres), metres - COVER_MARGIN) !== null;
  }

  private keepWall({ point, normal, distance, object, face }: WorldRaycastHit): void {
    const { wall } = this;
    wall.point.copy(point);
    wall.normal.copy(normal);
    wall.distance = distance;
    wall.object = object;
    wall.face = face;
  }
}

const _round = new THREE.Sphere();
/** How far the shapes of a drone reach past the size one sees (metres). */
const DRONE_MARGIN = 0.5;

/** A ball round all of him, as he was last drawn (of a drone what one sees of it). False: he has none. */
export function roundOf({ hitboxes, raycast, middle, halfSize }: TargetVisualHandle, out: THREE.Sphere): boolean {
  if (raycast) {
    if (!middle || !halfSize) return false;
    out.center.copy(middle);
    out.radius = halfSize.width + halfSize.height;
  } else if (hitboxes) hitboxes.getWorldBounds(out);
  else return false;
  return true;
}

/** Whether no part of him can be within `reach` metres of `from`. In doubt: no. */
export function isOutOfReach(handle: TargetVisualHandle, from: THREE.Vector3, reach: number): boolean {
  if (!roundOf(handle, _round)) return false;
  const { raycast, moved } = handle;
  return from.distanceTo(_round.center) > reach + _round.radius + (raycast ? DRONE_MARGIN : 0) + (moved ? moved.length() : 0);
}

function copyHit(from: TargetRaycastHit, to: TargetRaycastHit): void {
  to.id = from.id;
  to.zone = from.zone;
  to.part = from.part;
  to.distance = from.distance;
  to.point.copy(from.point);
  to.normal.copy(from.normal);
}
