import * as THREE from "three";
import type { BlockingVolume } from "../../map-layout";

/**
 * The camera behind the player's shoulder: where it hangs, and how it stays out
 * of the blocks of the map. It is moved in along its line to the player, never
 * sideways, so he keeps his place in the picture. The way he goes and turns in
 * the next moment is looked at too: the camera starts in before a block is
 * between it and him, and goes back out slowly.
 */

const ARM_PITCH_SHORTEN = 0.3;
const MIN_ARM_SCALE = 0.55;
const MIN_Y_ABOVE_FEET = 0.5;
/** Free air round the camera, beyond the corners of the near plane (metres). */
const SPARE = 0.02;
/** Where he is nearer to a wall than that, the camera has this share of the way to it. */
export const LEAST_AIR = 0.95;
/** The head is this far under the point the camera looks past; it should stay in sight. */
const HEAD_BELOW = 0.15;
/** How far ahead in time a block is seen coming (seconds), and in how many looks. */
const LOOK_AHEAD = 0.32;
const LOOKS = 6;
/**
 * A quick turn of the mouse is soon over: no more of it than this is seen coming (radians), or the
 * camera comes in for walls it never gets to. Slow turns are taken as they are.
 */
const MOST_TURN = THREE.MathUtils.degToRad(45);
/** The speed on the ground gets to what the keys want in about this time (seconds). */
const SPEED_CHANGE = 0.1;
/** Back out: a share of the rest each second. */
const EASE_OUT = 4;
/** Fastest way in before a block is really there, as when a key turns him round (metres a second). */
const FASTEST_IN = 13;
/** Less than this is no block coming in, only the slope of a wall (metres). */
const EDGE = 0.08;
/** Less than half the width of the player, who slips round corners (metres). */
const BODY = 0.2;
const WALK_STEPS = 3;
/** A roof lowers the camera at most to this height over the feet. */
const LOWEST_PIVOT = 0.6;
/** For a roof only the camera is under it goes down no more than this. */
const ROOF_BEHIND = 0.35;

export type ThirdView = {
  /** The player's feet. */
  x: number;
  y: number;
  z: number;
  /** The camera stays over this: his feet, but in a jump the ground he left (world height). */
  floorY: number;
  /** World height of the point the camera turns about. */
  pivotY: number;
  yaw: number;
  pitch: number;
  /** Length of the arm looking level, and the way to the right of the player. */
  arm: number;
  shoulder: number;
  /** A peek moves both to the side, + right. */
  side: number;
  /** World x and z, metres a second: as he goes, and as the keys want it. */
  velocityX: number;
  velocityZ: number;
  wishX: number;
  wishZ: number;
  /** 0 on the ground. */
  fallSpeed: number;
  /** Kept free round the camera, see `cameraRoomFor`. */
  room: number;
};

export const createThirdView = (): ThirdView => ({
  x: 0, y: 0, z: 0, floorY: 0, pivotY: 0, yaw: 0, pitch: 0, arm: 0, shoulder: 0, side: 0,
  velocityX: 0, velocityZ: 0, wishX: 0, wishZ: 0, fallSpeed: 0, room: 0.16,
});

/** From the camera's place to the far corners of what it cuts off, or a wall beside it opens (metres). */
export function cameraRoomFor(camera: THREE.Camera): number {
  if (!(camera instanceof THREE.PerspectiveCamera)) return 0.16;
  const up = camera.near * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  return Math.min(0.3, Math.hypot(camera.near, up * camera.aspect, up) + SPARE);
}

const _origin = new THREE.Vector3();
const _feet = new THREE.Vector3();
const _step = new THREE.Vector3();
const _head = new THREE.Vector3();
const _camera = new THREE.Vector3();
const _way = new THREE.Vector3();

const axisGap = (at: number, center: number, size: number) => Math.abs(at - center) - size / 2;

/** How far along from -> from + way (0..1) the first block grown by `room` is; 1 when there is none. */
function freeShare(from: THREE.Vector3, way: THREE.Vector3, volumes: readonly BlockingVolume[], room: number): number {
  let free = 1;
  for (const { center, size } of volumes) {
    const apart = Math.max(
      axisGap(from.x, center[0], size[0]),
      axisGap(from.y, center[1], size[1]),
      axisGap(from.z, center[2], size[2]),
    );
    if (apart <= 0) continue;
    // Never so big that the way would begin inside it.
    const grown = Math.min(room, apart * LEAST_AIR);
    let enter = 0;
    let leave = free;
    for (let axis = 0; axis < 3 && enter <= leave; axis += 1) {
      const start = from.getComponent(axis) - center[axis];
      const step = way.getComponent(axis);
      const half = size[axis] / 2 + grown;
      if (Math.abs(step) < 1e-8) {
        if (Math.abs(start) > half) leave = -1;
        continue;
      }
      const a = (-half - start) / step;
      const b = (half - start) / step;
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    }
    if (enter <= leave) free = Math.min(free, enter);
  }
  return free;
}

/** Goes to `wanted`, but is never under `least`. */
const ease = (was: number, wanted: number, least: number, out: number, dt: number) =>
  Math.max(least, wanted > was ? Math.min(wanted, was + FASTEST_IN * dt) : THREE.MathUtils.damp(was, wanted, out, dt));

export class ThirdCamera {
  /** How far the camera is moved in, and down (metres). */
  private pull = 0;
  private drop = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private turnRate = 0;
  private pitchRate = 0;
  private fresh = true;
  private readonly near: BlockingVolume[] = [];
  /** Those of them that stop him: he goes on under a roof. */
  private readonly walls: BlockingVolume[] = [];
  // What one look found.
  private whole = 0;
  private need = 0;
  private roof = 0;

  /** Starts anew: another place, or a view from the eye. */
  reset() {
    this.fresh = true;
  }

  place(view: ThirdView, volumes: readonly BlockingVolume[], dt: number, out: THREE.Vector3) {
    if (this.fresh) {
      this.turnRate = 0;
      this.pitchRate = 0;
    } else if (dt > 0) {
      const turn = Math.atan2(Math.sin(view.yaw - this.lastYaw), Math.cos(view.yaw - this.lastYaw)) / dt;
      this.turnRate = THREE.MathUtils.damp(this.turnRate, turn, 25, dt);
      this.pitchRate = THREE.MathUtils.damp(this.pitchRate, (view.pitch - this.lastPitch) / dt, 25, dt);
    }
    this.lastYaw = view.yaw;
    this.lastPitch = view.pitch;
    this.findNear(view, volumes);

    this.look(view, 0);
    const needNow = this.need;
    const roofNow = this.roof;
    let pull = needNow;
    let drop = roofNow;
    if (this.near.length > 0 && !this.fresh) {
      let before = needNow;
      let earlier = 0;
      for (let i = 1; i <= LOOKS; i += 1) {
        const ahead = (LOOK_AHEAD * i) / LOOKS;
        this.look(view, ahead);
        const { need, roof } = this;
        let from = ahead;
        // Just when the block comes in, or the camera would go in by steps.
        if (need > before + EDGE || roof > 0) {
          let clear = earlier;
          for (let k = 0; k < 4; k += 1) {
            const middle = (clear + from) / 2;
            this.look(view, middle);
            if (this.need > (before + need) / 2 || (roof > 0 && this.roof > 0)) from = middle;
            else clear = middle;
          }
        }
        const share = 1 - THREE.MathUtils.smoothstep(from, 0, LOOK_AHEAD);
        pull = Math.max(pull, need * share);
        drop = Math.max(drop, roof * share);
        before = need;
        earlier = ahead;
      }
    }
    if (this.fresh) {
      this.pull = pull;
      this.drop = drop;
    } else {
      this.pull = ease(this.pull, pull, needNow, EASE_OUT, dt);
      this.drop = ease(this.drop, drop, roofNow, EASE_OUT * 2, dt);
    }
    this.fresh = false;

    this.aim(view, 0, this.drop);
    const whole = _way.length();
    // The lowered camera may find more, or less, in its way.
    const free = whole * freeShare(_origin, _way, this.near, view.room);
    const length = Math.min(Math.max(0, whole - this.pull), free);
    out.copy(_origin);
    if (whole > 1e-4) out.addScaledVector(_way, length / whole);
  }

  private findNear(view: ThirdView, volumes: readonly BlockingVolume[]) {
    const reach = view.arm + view.shoulder + Math.abs(view.side) + 1 +
      LOOK_AHEAD * Math.max(Math.hypot(view.velocityX, view.velocityZ), Math.hypot(view.wishX, view.wishZ));
    this.near.length = 0;
    this.walls.length = 0;
    for (const volume of volumes) {
      if (axisGap(view.x, volume.center[0], volume.size[0]) < reach && axisGap(view.z, volume.center[2], volume.size[2]) < reach) {
        this.near.push(volume);
        if (volume.center[1] - volume.size[1] / 2 < view.y + LOWEST_PIVOT) this.walls.push(volume);
      }
    }
  }

  /** Sets `_origin`, `_camera` and `_way` for the moment `ahead` seconds from now. */
  private aim(view: ThirdView, ahead: number, drop: number) {
    const yaw = view.yaw + MOST_TURN * Math.tanh((this.turnRate * ahead) / MOST_TURN);
    const pitch = view.pitch + this.pitchRate * ahead;
    // The speed goes over to what the keys want.
    const kept = ahead > 0 ? SPEED_CHANGE * (1 - Math.exp(-ahead / SPEED_CHANGE)) : 0;
    const airborne = view.fallSpeed !== 0;
    const wishShare = airborne ? 0 : ahead - kept;
    const speedShare = airborne ? ahead : kept;
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    this.walk(view, view.velocityX * speedShare + view.wishX * wishShare, view.velocityZ * speedShare + view.wishZ * wishShare);
    const x = _feet.x + rightX * view.side;
    const z = _feet.z + rightZ * view.side;
    const fallen = view.fallSpeed * ahead;
    const arm = view.arm * Math.max(MIN_ARM_SCALE, 1 - Math.abs(pitch) * ARM_PITCH_SHORTEN);
    const back = arm * Math.cos(pitch);
    const pivotY = view.pivotY + fallen - drop;
    _origin.set(x, pivotY, z);
    _camera.set(
      x + back * Math.sin(yaw) + view.shoulder * rightX,
      Math.max(Math.min(view.floorY, view.y + fallen) + MIN_Y_ABOVE_FEET, pivotY - arm * Math.sin(pitch)),
      z + back * Math.cos(yaw) + view.shoulder * rightZ,
    );
    _way.subVectors(_camera, _origin);
  }

  /** Where he gets to: a wall stops him, one direction at a time, so he slides along it. */
  private walk(view: ThirdView, x: number, z: number) {
    _feet.set(view.x, view.pivotY, view.z);
    if (x === 0 && z === 0) return;
    for (let i = 0; i < WALK_STEPS; i += 1) {
      _step.set(x / WALK_STEPS, 0, 0);
      _feet.x += _step.x * freeShare(_feet, _step, this.walls, BODY);
      _step.set(0, 0, z / WALK_STEPS);
      _feet.z += _step.z * freeShare(_feet, _step, this.walls, BODY);
    }
  }

  private look(view: ThirdView, ahead: number) {
    this.aim(view, ahead, 0);
    this.roof = 0;
    const lowest = view.y + LOWEST_PIVOT;
    for (const { center, size } of this.near) {
      const under = center[1] - size[1] / 2;
      if (under < lowest || under > _origin.y + view.room) continue;
      const drop = _origin.y + view.room - Math.max(lowest, under - 0.01);
      const over = (at: THREE.Vector3) =>
        axisGap(at.x, center[0], size[0]) < view.room && axisGap(at.z, center[2], size[2]) < view.room;
      // Coming out from under it the camera is still there.
      if (over(_origin) || (drop < ROOF_BEHIND && over(_camera))) this.roof = Math.max(this.roof, drop);
    }
    if (this.roof > 0) this.aim(view, ahead, this.roof);
    this.whole = _way.length();
    let free = freeShare(_origin, _way, this.near, view.room);
    // A low wall can hide him while the line over his head is still free.
    if (free > 0) {
      _head.copy(_origin);
      _head.y -= HEAD_BELOW;
      _way.subVectors(_camera, _head);
      free = Math.min(free, freeShare(_head, _way, this.near, 0.02));
    }
    this.need = this.whole * (1 - free);
  }
}
