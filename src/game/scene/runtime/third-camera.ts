import * as THREE from "three";
import { FALL_STEP_S } from "../../footing";
import type { BlockingVolume } from "../../map-layout";

/**
 * The camera behind the player's shoulder: where it hangs, and how it stays out
 * of the blocks of the map. It is moved in along its line to the player, never
 * sideways, so he keeps his place in the picture. The way he goes and turns in
 * the next moment is looked at too: the camera starts in before a block is
 * between it and him, and goes back out slowly. In a jump it hangs further back,
 * as far as there is room behind him until he is down again.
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
const LOOKS = 12;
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
/** Fastest way down under a roof he is under too: about as fast as a jump lifts him, so it only stays where it is. */
const FASTEST_DOWN = 7.5;
/** ... under one that is over the camera alone, as the deck he has just fallen off (metres a second, his own way down included). */
const SLOW_DOWN = 2;
/** Less than this is no block coming in, only the slope of a wall (metres). */
const EDGE = 0.08;
/** Less than half the width of the player, who slips round corners (metres). */
const BODY = 0.2;
const WALK_STEPS = 3;
/** A roof lowers the camera at most to this height over the feet. */
const LOWEST_PIVOT = 0.6;
/** For a roof only the camera is under it goes down no more than this, or a little further than it is (metres). */
const ROOF_BEHIND = 0.35;
const ROOF_MORE = 0.15;
/**
 * Going under a slab it was over, as a low table, its edge gets between the camera and him: it goes in to him for that
 * first, and waits this far over the place where the edge would cut the line (metres).
 */
const OVER_EDGE = 0.1;
/** So many lines to him on the way down are looked at for that. */
const WAYS_DOWN = 4;
/** It goes in for all of it as soon as the slab counts with 1 / this. */
const SOON_ENOUGH = 4;

/**
 * In the air it hangs so much further back, on the line of the aim: what is under the crosshair stays there (metres).
 * Not more, and home again slowly: the further it goes, the more he shrinks and grows with every jump.
 */
const FURTHER = 0.5;
/** Half the time it takes to go there, and to come in again (seconds). */
const FURTHER_SECONDS = 0.16;
const HOME_SECONDS = 0.34;

/**
 * A wide view draws whatever is near the lens and off the middle larger: his legs and the hand
 * toward the camera look too long. From further back they do not. This share of what the view is
 * wider than the normal one goes into the way back.
 */
const WIDE_SHARE = 0.5;
const NORMAL_VIEW = Math.tan(THREE.MathUtils.degToRad(50) / 2);
/** How many times as far back the camera hangs with a field of view of `fov` degrees up and down. */
export const wideViewArm = (fov: number): number =>
  1 + WIDE_SHARE * Math.max(0, Math.min(1, Math.tan(THREE.MathUtils.degToRad(fov) / 2) / NORMAL_VIEW - 1));
/** So soon before he is down it goes no further back: it would only have to turn round (seconds). */
const TOO_LATE = 0.25;
/** The room for that is looked at up to so long after he is down, in looks this far apart (seconds). */
const AFTER_LANDING = 0.3;
const FURTHER_LOOK = 0.03;
/** ... with more air the further ahead that is, for what lies between two looks and how he really goes: all of it at this time (metres, seconds). */
const LOOK_SPARE = 0.1;
const LOOK_SPARE_BY = 0.3;
/** For something in the way it comes in so quickly that it is there in time, but never quicker than for one this near (seconds). */
const LEAST_AHEAD = 0.1;
/** The spring has done nearly all of its way after this, divided by its rate. */
const THERE_BY = 4;

const NO_FALL = new Float32Array(1);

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
  /** He is in the air on his own: see FURTHER. */
  away: boolean;
  /** How much higher his feet are after each FALL_STEP_S, and when he is down again (footing.ts). */
  fall: Float32Array;
  landsS: number;
  /** Kept free round the camera, see `cameraRoomFor`. */
  room: number;
};

export const createThirdView = (): ThirdView => ({
  x: 0, y: 0, z: 0, floorY: 0, pivotY: 0, yaw: 0, pitch: 0, arm: 0, shoulder: 0, side: 0,
  velocityX: 0, velocityZ: 0, wishX: 0, wishZ: 0, away: false, fall: NO_FALL, landsS: 0, room: 0.16,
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
/** From there on to where it hangs with all of FURTHER. */
const _beyond = new THREE.Vector3();

const axisGap = (at: number, center: number, size: number) => Math.abs(at - center) - size / 2;

/** How far along from -> from + way (0..1) the first block grown by `room` is; 1 when there is none. */
export function freeShare(from: THREE.Vector3, way: THREE.Vector3, volumes: readonly BlockingVolume[], room: number): number {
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

/** Goes to `wanted`, up by no more than `most`, but is never under `least`. */
const ease = (was: number, wanted: number, least: number, most: number, out: number, dt: number) =>
  Math.max(least, wanted > was ? Math.min(wanted, was + most) : THREE.MathUtils.damp(was, wanted, out, dt));

export class ThirdCamera {
  /** How far the camera is moved in, and down (metres). */
  private pull = 0;
  private drop = 0;
  /** How much further back it hangs in the air, and how fast that changes. */
  private further = 0;
  private furtherSpeed = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private lastPivotY = 0;
  private turnRate = 0;
  private pitchRate = 0;
  private fresh = true;
  private readonly near: BlockingVolume[] = [];
  /** Those of them that stop him: he goes on under a roof. */
  private readonly walls: BlockingVolume[] = [];
  // What one look found.
  private need = 0;
  private roof = 0;
  /** The part of `roof` for what is over him, not only over the camera. */
  private overHim = 0;

  /** Starts anew: another place, or a view from the eye. */
  reset() {
    this.fresh = true;
  }

  /** Goes on from where the other one is, as if it had been that one. */
  goOnFrom(other: ThirdCamera) {
    this.pull = other.pull;
    this.drop = other.drop;
    this.further = other.further;
    this.furtherSpeed = other.furtherSpeed;
    this.lastYaw = other.lastYaw;
    this.lastPitch = other.lastPitch;
    this.lastPivotY = other.lastPivotY;
    this.turnRate = other.turnRate;
    this.pitchRate = other.pitchRate;
    this.fresh = other.fresh;
  }

  /** Before `place`: this much (0-1) of what keeps it from hanging as the other one is taken off. */
  comeTo(other: ThirdCamera, share: number) {
    this.pull += (other.pull - this.pull) * share;
    this.drop += (other.drop - this.drop) * share;
    this.further += (other.further - this.further) * share;
    this.furtherSpeed += (other.furtherSpeed - this.furtherSpeed) * share;
  }

  /** After `place`: a place near it comes in on the line to him, until no block is in between. */
  bringIn(view: ThirdView, at: THREE.Vector3) {
    _origin.set(view.x, view.pivotY - this.drop, view.z);
    _way.subVectors(at, _origin);
    at.copy(_origin).addScaledVector(_way, freeShare(_origin, _way, this.near, view.room));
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
    const overHimNow = this.overHim;
    let pull = needNow;
    let drop = roofNow;
    let ownDrop = overHimNow;
    // The lowest roof he is going under, and how much it counts yet (0-1).
    let lowest = overHimNow;
    let soon = overHimNow > 0 ? 1 : 0;
    if (this.near.length > 0 && !this.fresh) {
      let before = needNow;
      let earlier = 0;
      for (let i = 1; i <= LOOKS; i += 1) {
        const ahead = (LOOK_AHEAD * i) / LOOKS;
        this.look(view, ahead);
        const { need, roof, overHim } = this;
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
        ownDrop = Math.max(ownDrop, overHim * share);
        if (overHim > 0) {
          lowest = Math.max(lowest, overHim);
          soon = Math.max(soon, share);
        }
        before = need;
        earlier = ahead;
      }
    }
    if (this.fresh) {
      this.pull = pull;
      this.drop = drop;
    } else {
      if (lowest > this.drop + EDGE) {
        let cut = 0;
        for (let i = 1; i <= WAYS_DOWN; i += 1) {
          cut = Math.max(cut, this.cutAt(view, THREE.MathUtils.lerp(this.drop, lowest, i / (WAYS_DOWN + 1))));
        }
        pull = Math.max(pull, cut * Math.min(1, SOON_ENOUGH * soon));
      }
      this.pull = ease(this.pull, pull, needNow, FASTEST_IN * dt, EASE_OUT, dt);
      // A roof over the camera alone may come at once, when he lands or falls past its edge. The line to him is cut
      // short there until the camera is down, so nothing opens: only what is over him has to be cleared in time.
      const least = Math.max(overHimNow, Math.min(ownDrop, this.drop + FASTEST_DOWN * dt));
      // His own way up and down counts: while he gets up it may stay where it is, while he falls it goes no lower.
      const most = Math.max(0, SLOW_DOWN * dt + view.pivotY - this.lastPivotY);
      const next = ease(this.drop, drop, least, most, EASE_OUT * 2, dt);
      // In first, then down past the edge: see OVER_EDGE.
      const waits = next > this.drop && this.cutAt(view, next + OVER_EDGE) > this.pull + EDGE;
      this.drop = waits ? Math.max(this.drop, overHimNow) : next;
    }
    this.lastPivotY = view.pivotY;
    this.stepFurther(view, dt);
    this.fresh = false;

    this.aim(view, 0, this.drop);
    const whole = _way.length();
    // The lowered camera may find more, or less, in its way.
    const free = whole * freeShare(_origin, _way, this.near, view.room);
    const length = Math.min(Math.max(0, whole - this.pull), free);
    // Cut short at a roof it is not under yet, it goes back out softly from there, not at once when it is low enough.
    if (this.drop > overHimNow) this.pull = Math.max(this.pull, whole - length);
    out.copy(_origin);
    if (whole > 1e-4) out.addScaledVector(_way, length / whole);
    if (this.further > 0) {
      out.addScaledVector(_beyond, Math.min(this.further / FURTHER, freeShare(out, _beyond, this.near, view.room)));
    }
  }

  private findNear(view: ThirdView, volumes: readonly BlockingVolume[]) {
    const reach = view.arm + FURTHER + Math.abs(view.shoulder) + Math.abs(view.side) + 1 +
      Math.max(LOOK_AHEAD, view.away ? view.landsS + AFTER_LANDING : 0) * Math.max(Math.hypot(view.velocityX, view.velocityZ), Math.hypot(view.wishX, view.wishZ));
    this.near.length = 0;
    this.walls.length = 0;
    for (const volume of volumes) {
      if (axisGap(view.x, volume.center[0], volume.size[0]) < reach && axisGap(view.z, volume.center[2], volume.size[2]) < reach) {
        this.near.push(volume);
        if (volume.center[1] - volume.size[1] / 2 < view.y + LOWEST_PIVOT) this.walls.push(volume);
      }
    }
  }

  /** Goes further back in the air, softly, and only as far as nothing is in the way there before he has landed. */
  private stepFurther(view: ThirdView, dt: number) {
    if (this.fresh) this.further = this.furtherSpeed = 0;
    if (!view.away && this.further < 1e-3) {
      this.further = this.furtherSpeed = 0;
      return;
    }
    let room = FURTHER;
    let soon = Infinity;
    if (this.near.length > 0) {
      const until = view.landsS + AFTER_LANDING;
      for (let ahead = 0; ahead <= until && room > 0; ahead += FURTHER_LOOK) {
        const there = this.roomFurther(view, ahead);
        room = Math.min(room, there);
        if (there < this.further) soon = Math.min(soon, Math.max(ahead, LEAST_AHEAD));
      }
    }
    // A critically damped spring: it starts softly, however short the jump.
    const rate = Math.max(1.678 / (view.away && room > this.further ? FURTHER_SECONDS : HOME_SECONDS), THERE_BY / soon);
    const was = this.further;
    const most = view.landsS < TOO_LATE ? Math.min(room, was) : room;
    const off = was - (view.away ? most : 0);
    const pull = this.furtherSpeed + rate * off;
    const left = Math.exp(-rate * dt);
    this.further = was - off + (off + pull * dt) * left;
    this.furtherSpeed = (this.furtherSpeed - rate * pull * dt) * left;
    if (this.further < 0) this.further = this.furtherSpeed = 0;
  }

  /** How much further back it could hang in that moment (metres). */
  private roomFurther(view: ThirdView, ahead: number): number {
    this.aim(view, ahead, this.drop);
    if (this.clearShare(view.room) < 1) return 0;
    return FURTHER * freeShare(_camera, _beyond, this.near, view.room + LOOK_SPARE * Math.min(1, ahead / LOOK_SPARE_BY));
  }

  /** Sets `_origin`, `_camera`, `_way` and `_beyond` for the moment `ahead` seconds from now. */
  private aim(view: ThirdView, ahead: number, drop: number) {
    const yaw = view.yaw + MOST_TURN * Math.tanh((this.turnRate * ahead) / MOST_TURN);
    const pitch = view.pitch + this.pitchRate * ahead;
    // The speed goes over to what the keys want.
    const kept = ahead > 0 ? SPEED_CHANGE * (1 - Math.exp(-ahead / SPEED_CHANGE)) : 0;
    const airborne = view.landsS > 0;
    const wishShare = airborne ? 0 : ahead - kept;
    const speedShare = airborne ? ahead : kept;
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    this.walk(view, view.velocityX * speedShare + view.wishX * wishShare, view.velocityZ * speedShare + view.wishZ * wishShare);
    const x = _feet.x + rightX * view.side;
    const z = _feet.z + rightZ * view.side;
    const { fall } = view;
    const at = Math.min(fall.length - 1, ahead / FALL_STEP_S);
    const before = fall[Math.floor(at)];
    const fallen = before + (fall[Math.ceil(at)] - before) * (at % 1);
    const arm = view.arm * Math.max(MIN_ARM_SCALE, 1 - Math.abs(pitch) * ARM_PITCH_SHORTEN);
    const back = arm * Math.cos(pitch);
    const pivotY = view.pivotY + fallen - drop;
    const lowest = Math.min(view.floorY, view.y + fallen) + MIN_Y_ABOVE_FEET;
    _origin.set(x, pivotY, z);
    _camera.set(
      x + back * Math.sin(yaw) + view.shoulder * rightX,
      Math.max(lowest, pivotY - arm * Math.sin(pitch)),
      z + back * Math.cos(yaw) + view.shoulder * rightZ,
    );
    _way.subVectors(_camera, _origin);
    const more = FURTHER * Math.cos(pitch);
    _beyond.set(
      more * Math.sin(yaw),
      Math.max(lowest, pivotY - (arm + FURTHER) * Math.sin(pitch)) - _camera.y,
      more * Math.cos(yaw),
    );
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
    this.roof = this.overHim = 0;
    const lowest = view.y + LOWEST_PIVOT;
    // Looking down the camera is higher than the point it turns about: a roof lowers both for that, but not far.
    const higher = Math.min(ROOF_BEHIND, Math.max(0, _camera.y - _origin.y));
    for (const { center, size } of this.near) {
      const under = center[1] - size[1] / 2;
      if (under < lowest || under > _origin.y + higher + view.room) continue;
      const drop = Math.min(_origin.y - lowest, _origin.y + higher + view.room + 0.01 - under);
      const over = (at: THREE.Vector3) =>
        axisGap(at.x, center[0], size[0]) < view.room && axisGap(at.z, center[2], size[2]) < view.room;
      // Coming out from under it the camera is still there, and he may stand up from a slide just then.
      if (over(_origin)) this.overHim = Math.max(this.overHim, drop);
      if (over(_origin) || (drop < Math.max(ROOF_BEHIND, this.drop + ROOF_MORE) && over(_camera))) this.roof = Math.max(this.roof, drop);
    }
    if (this.roof > 0) this.aim(view, ahead, this.roof);
    this.need = this.cut(view.room);
  }

  /** How much of the line to him would be cut off now with the camera `drop` lower (metres). */
  private cutAt(view: ThirdView, drop: number): number {
    this.aim(view, 0, drop);
    return this.cut(view.room);
  }

  /** How much of `_way` is cut off (metres). */
  private cut(room: number): number {
    const whole = _way.length();
    return whole * (1 - this.clearShare(room));
  }

  /** The share of `_way` with nothing in it. */
  private clearShare(room: number): number {
    const free = freeShare(_origin, _way, this.near, room);
    if (free <= 0) return 0;
    // A low wall can hide him while the line over his head is still free.
    _head.copy(_origin);
    _head.y -= HEAD_BELOW;
    _way.subVectors(_camera, _head);
    return Math.min(free, freeShare(_head, _way, this.near, 0.02));
  }
}
