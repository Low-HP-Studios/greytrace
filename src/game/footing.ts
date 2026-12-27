import type { MovementView } from "../sim/movement/movement-sim";
import { MOVE } from "../sim/movement/tuning";
import { ceilingAt, groundAt, inside, type MoveWorld } from "../sim/movement/world";

/**
 * How high the player stands for the view, his own and the one from outside. His feet
 * take a step at once and a jump at full speed; a camera that did the same would shake
 * on every stair, and in a jump it would show the same back as on the ground.
 *
 * Stairs are a ramp here: the height is the mean of the ground a little way before
 * and behind him, so it depends on where he is and not on how fast he goes or how
 * many frames are drawn. In the air the camera from outside stays a bit behind him; how
 * far it goes back there, so that the whole figure is seen, is up to ThirdCamera. His own
 * eye flies with him.
 *
 * For the picture only: how he moves is not decided here.
 */

/** The ground is looked at this far before and behind him, less the further away (metres). */
const REACH = 0.75;
const LOOKS = 6;
const LOOK = REACH / LOOKS;
/** The place of a step's edge between two looks is halved this many times. */
const HALVINGS = 10;
/** The ground changes by no more than this for each metre on a slope; more is a step. */
const STEEPEST = 0.6;
/** Slower than this he has no way to go, the last one stays (m/s). */
const LEAST_SPEED = 0.3;
/** The way the ground is looked at turns with him in about this time (seconds). */
const TURN_SECONDS = 0.08;
/** What is left between two heights, as when he lands on a stair, goes in this over `MOVE.softStep`: about 0.09 s. */
const SETTLE = 2.7;
/** On foot the ramp climbs no more than this for each metre of way, and each second of turning: more is a jolt. */
const STEEPEST_RAMP = 1.1;
const TURN_RISE = 1.2;

/** Crouched the eye is 9 cm under the top of the body: with this under a ceiling 14 cm stay free over a lifted eye (metres). */
const OVER_HEAD = 0.06;
/** Before a ceiling the eye is down again on time: so much lower for each metre. */
const CEILING_SLOPE = 0.6;
/** Out from under it the room for the eye grows by this (metres a second). */
const ROOM_GROWS = 1.2;

/** The body goes with the ramp only as he walks: standing, both feet are on the ground (m/s). */
const BODY_FROM = 0.3;
const BODY_FULL = 1.2;
const BODY_SECONDS = 0.1;
/** Hips over the mean ground would leave the lower leg too short (metres). */
const BODY_DOWN = 0.03;

/** In the air the camera is at most this far under where it would be, and most of it by this height (metres). */
const RISE_LESS = 0.17;
const RISE_OVER = 0.4;
/** On higher ground that goes in about this time (seconds). */
const RISE_SECONDS = 0.16;
/** A drop off a curb is no jump, and neither is the way down from a block he went over: that block is right behind him (seconds). */
const AIR_FROM_S = 0.05;
const AIR_FROM_OVER_S = 0.35;

/** His way down is worked out this far ahead, in steps (seconds). */
export const FALL_STEP_S = 0.05;
const FALL_STEPS = 24;

/** How much of the ground up to `at` metres away counts, on one side: 0 to 0.5. */
const counted = (at: number) => (at / REACH) * (1 - at / (2 * REACH));

/**
 * The ground he can walk onto at (x, z) from a height of `y`. Where he can not, over an edge or
 * against a block, it is `y` itself: the ground is taken to go on. The low steps of a stair reach
 * in under the high ones, and from the side they are no way up.
 */
export function walkOnto(world: MoveWorld, x: number, z: number, y: number): number {
  const ground = groundAt(world, x, z, y, MOVE.stepUp);
  if (ground < y - MOVE.stepUp - 0.01) return y;
  if (ground <= y) return ground;
  const { boxes } = world;
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    if (box.maxY > y + MOVE.stepUp && box.minY < ground + MOVE.low && inside(box, x, z)) return y;
  }
  return ground;
}

/** The mean height of the ground along (dx, dz) on one side of him, half of the whole. */
function meanAhead(world: MoveWorld, x: number, z: number, y: number, dx: number, dz: number): number {
  let sum = 0;
  let height = y;
  for (let i = 1; i <= LOOKS; i += 1) {
    const from = (i - 1) * LOOK;
    const to = i * LOOK;
    const next = walkOnto(world, x + dx * to, z + dz * to, height);
    let edge = (from + to) / 2;
    if (Math.abs(next - height) > STEEPEST * LOOK) {
      let near = from;
      let far = to;
      for (let k = 0; k < HALVINGS; k += 1) {
        edge = (near + far) / 2;
        const there = walkOnto(world, x + dx * edge, z + dz * edge, height);
        if (Math.abs(there - height) < Math.abs(there - next)) near = edge;
        else far = edge;
      }
      edge = (near + far) / 2;
    }
    sum += height * (counted(edge) - counted(from)) + next * (counted(to) - counted(edge));
    height = next;
  }
  return sum;
}

/** How far he could be lifted here without his head in a ceiling, with those a little way before and behind him. */
function roomAbove(world: MoveWorld, x: number, z: number, y: number, height: number, dx: number, dz: number): number {
  let room = REACH;
  for (let i = -LOOKS; i <= LOOKS; i += 1) {
    const at = i * LOOK;
    const over = ceilingAt(world, x + dx * at, z + dz * at, y + height - 0.05) - y - height;
    room = Math.min(room, Math.max(0, over - OVER_HEAD) + Math.abs(at) * CEILING_SLOPE);
  }
  return room;
}

export class Footing {
  /** Add to the height of his feet for his own eyes: the ramp, with room left under a ceiling (metres). */
  eye = 0;
  /** Add to the height of his feet: where the camera takes them to be, on the ground and in the air (metres). */
  camera = 0;
  /** The same for the drawn body, seen from outside: the ramp alone. */
  body = 0;
  /** In the air on his own: the camera may hang further back, so that the whole figure is seen. */
  away = false;
  /** How much higher his feet are after each FALL_STEP_S, the way he flies now (metres); all 0 on the ground. */
  readonly fall = new Float32Array(FALL_STEPS + 1);
  /** When he is down again (seconds from now). */
  landsS = 0;
  /** The camera's floor: add to the height of his feet (metres, at most 0). */
  floor = 0;
  private ramp = 0;
  /** Left over from another height he had, added to the ramp. */
  private rest = 0;
  /** The same for his own eye, which lands with his feet. */
  private eyeRamp = 0;
  private eyeRest = 0;
  /** His feet have come down on the ground: between two ticks they are drawn over it for a moment. */
  private landed = true;
  /** How far they were drawn over it in the last frame. */
  private lastOver = Infinity;
  /** How fast he came down (m/s). */
  private landedAt = 0;
  /** The eye may be lifted this far. */
  private room = REACH;
  private lastX = 0;
  private lastZ = 0;
  private lastVy = 0;
  private bodyShare = 0;
  /** How high he is over the last ground, 0 on it once he has settled. */
  private high = 0;
  /** Seconds in the air on his own, and whether that began over a block. */
  private airFor = 0;
  private fromOver = false;
  private groundY = 0;
  private lastY = 0;
  private wasGrounded = true;
  private dirX = 0;
  private dirZ = -1;
  private fresh = true;

  reset() {
    this.fresh = true;
  }

  /** Once per frame, with the player where this frame shows him. */
  step(world: MoveWorld, view: MovementView, dt: number) {
    const { x, y, z, grounded } = view;
    const { fresh } = this;
    if (fresh) {
      this.rest = this.ramp = this.high = this.bodyShare = this.airFor = 0;
      this.eyeRest = this.eyeRamp = 0;
      this.fromOver = false;
      this.lastOver = Infinity;
      this.landedAt = 0;
      this.landed = this.wasGrounded = grounded;
      this.lastY = this.groundY = y;
      this.lastX = x;
      this.lastZ = z;
      this.room = REACH;
    }
    const speed = Math.hypot(view.vx, view.vz);
    if (speed > LEAST_SPEED) this.turnTo(view.vx / speed, view.vz / speed, fresh ? 1 : 1 - Math.exp(-dt / TURN_SECONDS));

    const { dirX, dirZ } = this;
    let mean = 0;
    let eyeMean = 0;
    /** On the ground now and in the last frame: what the eye does beyond a ramp is a jolt. */
    let walked = this.landed;
    if (!grounded) {
      this.landed = false;
      this.lastOver = Infinity;
      this.landedAt = Math.abs(view.vy);
    } else {
      // Between two ticks he is drawn halfway up a step: the ground there is one of its two heights.
      const under = groundAt(world, x, z, y, MOVE.stepUp);
      // More than that is an edge his middle is not over yet, as when he has just got up on a block.
      const ground = Math.abs(under - y) <= MOVE.stepUp + 0.01 ? under : y;
      mean = meanAhead(world, x, z, ground, dirX, dirZ) + meanAhead(world, x, z, ground, -dirX, -dirZ) - y;
      const over = y - ground;
      if (Math.abs(over) < 1e-4) this.landed = true;
      else if (!this.landed && (over < 0 || over > this.lastOver)) {
        // On to the next step, up or down, before he was drawn on this one.
        this.landed = walked = true;
      }
      this.lastOver = over;
      eyeMean = this.landed ? mean : mean + over;
    }
    if (!fresh) {
      const most = Math.hypot(x - this.lastX, z - this.lastZ) * STEEPEST_RAMP + dt * TURN_RISE;
      const rise = y - this.lastY;
      if (grounded !== this.wasGrounded) {
        // From the ground into the air or back he goes on from the height he was shown at.
        this.rest = this.ramp + this.rest - mean;
        this.eyeRest = this.eyeRamp + this.eyeRest - eyeMean;
        if (Math.abs(rise) > most + Math.max(Math.abs(view.vy), Math.abs(this.lastVy)) * dt) {
          this.rest -= rise;
          this.eyeRest -= rise;
        }
      } else if (grounded) {
        // Down off a high curb, or round the corner of a block, the ground is another one at once: no ramp led there.
        const jolt = rise + mean - this.ramp;
        const eyeJolt = rise + eyeMean - this.eyeRamp;
        // While he still comes down, his own fall is none.
        const falls = walked ? 0 : this.landedAt * dt;
        if (Math.abs(jolt) > most) this.rest -= jolt;
        if (eyeJolt > most || -eyeJolt > most + falls) this.eyeRest -= eyeJolt;
      }
    }
    this.ramp = mean;
    this.eyeRamp = eyeMean;
    const left = Math.exp((-dt * MOVE.softStep) / SETTLE);
    this.rest *= left;
    this.eyeRest *= left;
    const shown = this.ramp + this.rest;
    this.room += dt * ROOM_GROWS;
    const seen = eyeMean + this.eyeRest;
    if (seen > 0) this.room = Math.min(this.room, roomAbove(world, x, z, y, view.bodyHeight, dirX, dirZ));
    this.eye = Math.min(seen, this.room);

    if (grounded) {
      // Up on something: he is as high over his ground as he was, and that goes.
      if (!this.wasGrounded) this.high = Math.max(0, this.high + y - this.lastY);
      this.high *= Math.exp(-dt / RISE_SECONDS);
      this.groundY = y;
    } else {
      // On from what was left of the last jump.
      if (this.wasGrounded) this.groundY = this.lastY - this.high;
      this.high = Math.max(0, y - this.groundY);
    }
    this.camera = shown - RISE_LESS * (1 - Math.exp(-this.high / RISE_OVER));
    this.floor = Math.min(0, shown) - this.high;

    const { mode } = view;
    if (mode === "over") this.fromOver = true;
    else if (grounded || mode === "wall" || view.thrownS < dt + AIR_FROM_S) this.fromOver = false;
    this.airFor = grounded || mode === "over" ? 0 : this.airFor + dt;
    this.away = this.airFor > (this.fromOver ? AIR_FROM_OVER_S : AIR_FROM_S);
    this.lookDown(world, view);

    const walks = Math.min(1, Math.max(0, (speed - BODY_FROM) / (BODY_FULL - BODY_FROM)));
    this.bodyShare += (walks - this.bodyShare) * (fresh ? 1 : 1 - Math.exp(-dt / BODY_SECONDS));
    // On flat ground nothing is taken off.
    this.body = (shown - Math.min(BODY_DOWN, Math.abs(shown))) * this.bodyShare;
    this.lastX = x;
    this.lastY = y;
    this.lastZ = z;
    this.lastVy = view.vy;
    this.wasGrounded = grounded;
    this.fresh = false;
  }

  /** Fills `fall` and `landsS`. */
  private lookDown(world: MoveWorld, { x, y, z, vx, vy, vz, grounded, bodyHeight }: MovementView) {
    const { fall } = this;
    this.landsS = 0;
    if (grounded) {
      fall.fill(0);
      return;
    }
    let speed = vy;
    let height = y;
    for (let i = 1; i <= FALL_STEPS; i += 1) {
      const pull = Math.abs(speed) < MOVE.peakV ? MOVE.gPeak : speed > 0 ? MOVE.gUp : MOVE.gDown;
      let next = Math.max(-MOVE.maxFall, speed + pull * FALL_STEP_S);
      const toX = x + vx * i * FALL_STEP_S;
      const toZ = z + vz * i * FALL_STEP_S;
      let down = height + ((speed + next) / 2) * FALL_STEP_S;
      if (speed > 0) {
        const most = ceilingAt(world, toX, toZ, height + bodyHeight - 0.02) - bodyHeight;
        if (down > most) {
          down = Math.max(height, most);
          next = 0;
        }
      }
      const ground = groundAt(world, toX, toZ, height, 0);
      if (down <= ground) {
        fall.fill(ground - y, i);
        this.landsS = i * FALL_STEP_S;
        return;
      }
      speed = next;
      height = down;
      fall[i] = down - y;
    }
    this.landsS = FALL_STEPS * FALL_STEP_S;
  }

  /** Forward and back are the same line. */
  private turnTo(x: number, z: number, share: number) {
    const same = this.dirX * x + this.dirZ * z < 0 ? -1 : 1;
    const toX = this.dirX + (x * same - this.dirX) * share;
    const toZ = this.dirZ + (z * same - this.dirZ) * share;
    const length = Math.hypot(toX, toZ);
    if (length < 1e-3) return;
    this.dirX = toX / length;
    this.dirZ = toZ / length;
  }
}
