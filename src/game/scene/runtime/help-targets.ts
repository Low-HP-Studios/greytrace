import * as THREE from "three";
import type { HelpTarget } from "../../../sim/aim/aim-help";
import type { BodyOutline } from "../../hitboxes";
import type { AssistInput, AssistWorld } from "../../input/aim-assist";
import type { TargetVisualHandle } from "../../target-logic";
import { raycastBulletWorld } from "./ballistics";

/**
 * Whom the aim assist may know of: alive, switched on, part of the challenge,
 * near the crosshair, within the gun's reach, and in sight. Their places are
 * those last drawn, as for the bullets; nothing here may bring a bone up to date.
 */

/** Only who is so near the crosshair is looked at at all (radians), with the body's own size on top. */
const CONE = 8 * THREE.MathUtils.DEG2RAD;
const BODY_REACH = 0.75;
/** At most so many rays a frame, and so long an answer holds (ms). */
const MOST_RAYS = 2;
const SIGHT_HOLDS_MS = 50;
/** The ones nearest to the crosshair. */
const MOST = 8;
/** Middle of a standing body over its feet, for the first look. */
const MIDDLE = 1;

/** What is remembered of a target from frame to frame. */
type Known = HelpTarget & BodyOutline & {
  /** `aliveFrom` of its life, and when that was first seen: the bones stand up one frame later. */
  life: number;
  lifeAtMs: number;
  /** Whether it was in sight, and when that was asked. */
  isSeen: boolean;
  askedAtMs: number;
  /** The head is hidden, the ray to the chest is still to come. */
  headHidden: boolean;
  handle: TargetVisualHandle;
  angle: number;
};

const _middle = new THREE.Vector3();
const _way = new THREE.Vector3();

export class HelpTargets {
  /** The first `count` are the ones; written anew by `find`. */
  readonly list: HelpTarget[] = [];
  count = 0;
  /** Of the last `find`, for measuring. */
  rays = 0;
  private readonly known = new Map<string, Known>();
  private readonly near: Known[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly normal = new THREE.Vector3();
  private readonly normalMatrix = new THREE.Matrix3();

  reset() {
    this.known.clear();
    this.list.length = this.near.length = 0;
    this.count = 0;
  }

  /** Within `reach` metres of the eye. Nearest to the crosshair first. */
  find(world: AssistWorld, input: Readonly<AssistInput>, reach: number) {
    this.count = this.rays = 0;
    const { eye, yaw, nowMs } = input;
    const near = this.sortByAngle(world, input, reach);
    // To the player's right: how wide a body looks from there.
    const sideX = Math.cos(yaw);
    const sideZ = -Math.sin(yaw);
    for (let i = 0; i < near; i += 1) {
      const target = this.near[i];
      if (!this.place(target, sideX, sideZ)) continue;
      if (nowMs - target.askedAtMs >= SIGHT_HOLDS_MS && !this.ask(world, target, eye, nowMs)) continue;
      if (!target.isSeen) continue;
      const { moved } = target.handle;
      target.vx = moved ? moved.x / input.dt : 0;
      target.vy = moved ? moved.y / input.dt : 0;
      target.vz = moved ? moved.z / input.dt : 0;
      this.list[this.count] = target;
      this.count += 1;
    }
  }

  /** How many are near, the first of `near`. */
  private sortByAngle(world: AssistWorld, { eye, yaw, pitch, nowMs }: Readonly<AssistInput>, reach: number): number {
    const flat = Math.cos(pitch);
    const lookX = -Math.sin(yaw) * flat;
    const lookY = Math.sin(pitch);
    const lookZ = -Math.cos(yaw) * flat;
    const targets = world.getStore().getShootable();
    const handles = world.getHandles();
    let count = 0;
    for (let i = 0; i < targets.length; i += 1) {
      const { id, disabled } = targets[i];
      if (disabled) continue;
      const handle = handles.get(id);
      if (!handle?.root.visible || handle.aliveFrom === undefined) continue;
      const known = this.known.get(id) ?? this.meet(id, handle);
      if (known.handle !== handle || known.life !== handle.aliveFrom) {
        known.handle = handle;
        known.life = handle.aliveFrom;
        known.lifeAtMs = nowMs;
        known.askedAtMs = Number.NEGATIVE_INFINITY;
        known.headHidden = false;
      }
      // Its bones lie there dead until they are drawn once more, as in `BulletPool`.
      if (nowMs <= known.lifeAtMs) continue;
      if (handle.middle) {
        _middle.copy(handle.middle);
      } else {
        _middle.setFromMatrixPosition(handle.root.matrixWorld);
        _middle.y += MIDDLE;
      }
      const metres = _way.subVectors(_middle, eye).length();
      if (metres > reach || metres < 1e-3) continue;
      known.angle = Math.acos(THREE.MathUtils.clamp((_way.x * lookX + _way.y * lookY + _way.z * lookZ) / metres, -1, 1));
      if (known.angle > CONE + Math.atan(BODY_REACH / metres)) continue;
      // The list is short: in at its place, the last one falls out.
      let at = Math.min(count, MOST);
      while (at > 0 && this.near[at - 1].angle > known.angle) {
        if (at < MOST) this.near[at] = this.near[at - 1];
        at -= 1;
      }
      if (at >= MOST) continue;
      this.near[at] = known;
      count = Math.min(MOST, count + 1);
    }
    return count;
  }

  private meet(id: string, handle: TargetVisualHandle): Known {
    const known: Known = {
      id, x: 0, y: 0, z: 0, halfWidth: 0, halfHeight: 0, headX: 0, headY: 0, headZ: 0, headRadius: 0, vx: 0, vy: 0, vz: 0,
      life: -1, lifeAtMs: 0, isSeen: false, askedAtMs: Number.NEGATIVE_INFINITY, headHidden: false, handle, angle: 0,
    };
    this.known.set(id, known);
    return known;
  }

  /** Where it was last drawn; false when it has no outline. */
  private place(target: Known, sideX: number, sideZ: number): boolean {
    const { hitboxes, middle, halfSize, ball } = target.handle;
    if (hitboxes) return hitboxes.getOutline(sideX, sideZ, target);
    if (!middle || !halfSize) return false;
    const head = ball?.middle ?? middle;
    target.x = middle.x;
    target.y = middle.y;
    target.z = middle.z;
    target.headX = head.x;
    target.headY = head.y;
    target.headZ = head.z;
    target.halfWidth = halfSize.width;
    target.halfHeight = halfSize.height;
    target.headRadius = ball?.radius ?? 0;
    return true;
  }

  /** Eye to head, else to the chest. False when there is no ray left in this frame to tell. */
  private ask(world: AssistWorld, target: Known, eye: THREE.Vector3, nowMs: number): boolean {
    if (target.headRadius > 0 && !target.headHidden) {
      if (this.rays >= MOST_RAYS) return false;
      if (this.isClear(world, eye, target.headX, target.headY, target.headZ)) return this.answer(target, true, nowMs);
      target.headHidden = true;
    }
    if (this.rays >= MOST_RAYS) return false;
    // The box goes down to the hips: its upper half is the chest.
    const isSeen = this.isClear(world, eye, target.x, target.y + target.halfHeight * 0.4 * Math.sign(target.headRadius), target.z);
    return this.answer(target, isSeen, nowMs);
  }

  private answer(target: Known, isSeen: boolean, nowMs: number): true {
    target.isSeen = isSeen;
    target.askedAtMs = nowMs;
    target.headHidden = false;
    return true;
  }

  private isClear(world: AssistWorld, eye: THREE.Vector3, x: number, y: number, z: number): boolean {
    this.rays += 1;
    const metres = _way.set(x, y, z).sub(eye).length();
    if (metres < 1e-3) return true;
    _way.multiplyScalar(1 / metres);
    return raycastBulletWorld(
      world.getMeshes(), eye, _way, this.raycaster, this.normal, this.normalMatrix, metres,
    ) === null;
  }
}
