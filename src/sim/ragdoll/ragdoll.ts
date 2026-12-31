import { inside, type MoveWorld, rampHeight } from "../movement/world";
import { FALL_HZ, RAGDOLL } from "./ragdoll-data";
import { GUN, PART, PARTS, type RagdollShape } from "./human-shape";

/**
 * A small ragdoll: 13 stiff parts on 12 joints and the gun that falls beside them, for one body.
 * No engine and no random numbers. `start` takes the parts as they were drawn, `push` what killed
 * him, `step` lets game time pass in whole steps of 1 / FALL_HZ, and `place`, `turn` tell where
 * the parts are, `rest` seconds after the last whole step.
 *
 * How: each step moves every part as if it were alone, then puts the joints back together, keeps
 * them inside their limits, takes the parts out of the floor, the blocks and each other, and
 * reads the new speed off the way that was really made. What holds a body up is left in the
 * joints at first and fades, legs first (RAGDOLL.weak): that is what a fall looks like.
 *
 * Every turn is from the rest pose, seen in the body's own frame: +X its left, +Y up, +Z ahead.
 * The world is the one the player walks in (movement/world.ts). Nothing here makes an object.
 */
export type FallWorld = Pick<MoveWorld, "boxes" | "ramps" | "floors">;
export type HitPlace = "head" | "body" | "leg";

const N = PARTS.length;
const H = 1 / FALL_HZ;
const TRUNK = [PART.pelvis, PART.chest, PART.thighL, PART.thighR, PART.upperArmL, PART.upperArmR];
const UPPER = [PART.chest, PART.head];
const MOST_BOXES = 24;
/** Blocks this near to the hips are looked at, and how often (metres, steps). */
const NEAR = 2.4;
const LOOK_EVERY = 24;

/** Results of the small helpers below: no objects. */
let rx = 0;
let ry = 0;
let rz = 0;

export class Ragdoll {
  /** Middle, turn (x, y, z, w), speed and turning speed of each part. */
  private readonly x = new Float64Array(N * 3);
  private readonly q = new Float64Array(N * 4);
  private readonly v = new Float64Array(N * 3);
  private readonly w = new Float64Array(N * 3);
  private readonly x0 = new Float64Array(N * 3);
  private readonly q0 = new Float64Array(N * 4);
  /** The turns he fell from. */
  private readonly first = new Float64Array(N * 4);
  private readonly touches = new Uint8Array(N);

  /** Per joint: the turn it was found in (x, y, z, w), how far that lay outside its limits, its hold's half-life. */
  private readonly found: Float64Array;
  private readonly over: Float64Array;
  private readonly weak: Float64Array;
  /** And how far outside them it was after the last step. */
  private readonly out: Float64Array;
  /** Per ball: how far it is let in at the start, and where it is on its part (the hands' are measured). */
  private readonly slack: Float64Array;
  private readonly balls: Float64Array;
  private readonly pairSlack: Float64Array;
  /** Per joint: its place from the middle of the parent and of the child, where they were drawn. */
  private readonly anchors: Float64Array;
  /** The same for the gun and the right hand. */
  private readonly grip = new Float64Array(6);

  private readonly near = new Int16Array(MOST_BOXES);
  private nearCount = 0;
  private world: FallWorld = { boxes: [], ramps: [], floors: [] };
  private low = 0;
  private hasGun = false;

  private steps = 0;
  private restS = 0;
  private stillFor = 0;
  /** Seconds since the trunk first touched something. */
  private downS = 0;
  /** The way he goes over, level. */
  private overX = 0;
  private overZ = 0;
  /** What he had after the last step, from his height and his speed. */
  private energy = Infinity;
  asleep = true;

  constructor(readonly shape: RagdollShape) {
    this.found = new Float64Array(shape.joints.length * 4);
    this.over = new Float64Array(shape.joints.length * 6);
    this.weak = new Float64Array(shape.joints.length);
    this.out = new Float64Array(shape.joints.length);
    this.slack = new Float64Array(shape.balls.length);
    this.balls = new Float64Array(shape.balls.length * 3);
    this.pairSlack = new Float64Array(shape.pairs.length);
    this.anchors = new Float64Array(shape.joints.length * 6);
    this.resetBalls();
  }

  /** Seconds since the start, in whole steps. */
  get time(): number {
    return this.steps * H;
  }

  /** Puts a part where it was drawn: its joint's place `at` (as in the shape) and its turn from rest. Before `start`. */
  setPart(part: number, atX: number, atY: number, atZ: number, qx: number, qy: number, qz: number, qw: number): void {
    const { q, x, shape } = this;
    const i = part * 4;
    const l = 1 / (Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1);
    q[i] = qx * l;
    q[i + 1] = qy * l;
    q[i + 2] = qz * l;
    q[i + 3] = qw * l;
    const { middle } = shape.parts[part];
    turnBy(q, i, middle[0], middle[1], middle[2]);
    x[part * 3] = atX + rx;
    x[part * 3 + 1] = atY + ry;
    x[part * 3 + 2] = atZ + rz;
  }

  /** Moves a ball of the shape to where it was drawn (world), for hands, whose wrists differ. After `setPart`. */
  setBall(ball: number, wx: number, wy: number, wz: number): void {
    const { part } = this.shape.balls[ball];
    const i = part * 3;
    turnBack(this.q, part * 4, wx - this.x[i], wy - this.x[i + 1], wz - this.x[i + 2]);
    this.balls[ball * 3] = rx;
    this.balls[ball * 3 + 1] = ry;
    this.balls[ball * 3 + 2] = rz;
  }

  /** Balls are where the shape has them until `setBall` says otherwise. */
  resetBalls(): void {
    const { balls } = this.shape;
    for (let b = 0; b < balls.length; b += 1) for (let k = 0; k < 3; k += 1) this.balls[b * 3 + k] = balls[b].at[k];
  }

  /** From here on he falls, with the speed he had. `ground`: where he stood, for a place without a floor. */
  start(world: FallWorld, ground: number, vx: number, vy: number, vz: number, hasGun: boolean): void {
    const { v, w, shape } = this;
    this.world = world;
    this.low = ground;
    this.hasGun = hasGun;
    for (let part = 0; part < N; part += 1) {
      v[part * 3] = vx;
      v[part * 3 + 1] = vy;
      v[part * 3 + 2] = vz;
    }
    w.fill(0);
    this.out.fill(0);
    this.first.set(this.q);
    this.touches.fill(0);
    this.steps = 0;
    this.restS = 0;
    this.stillFor = 0;
    this.downS = 0;
    this.energy = Infinity;
    this.asleep = false;
    this.lookAround();
    for (let j = 0; j < shape.joints.length; j += 1) this.findJoint(j);
    if (hasGun) this.findGrip();
    for (let b = 0; b < shape.balls.length; b += 1) this.slack[b] = this.depthOf(b);
    for (let p = 0; p < shape.pairs.length; p += 1) this.pairSlack[p] = Math.max(0, this.pairDepth(p));
    this.setWeak("body", 0);
    this.setOver(1);
  }

  /**
   * The last hit: at a point, along a direction (length 1), as the speed it gives to the place that
   * was struck (m/s). What is further away gets less, so a hit beside the middle turns him.
   * `side`: whose leg gives way first, 1 the left and -1 the right.
   */
  push(place: HitPlace, side: number, px: number, py: number, pz: number, dx: number, dy: number, dz: number, speed: number, reach: number): void {
    const { x, v, w } = this;
    const pushWhole = RAGDOLL.pushWhole[place];
    for (let part = 0; part < N; part += 1) {
      if (part === GUN) continue;
      const i = part * 3;
      const ox = px - x[i];
      const oy = py - x[i + 1];
      const oz = pz - x[i + 2];
      const share = (1 - pushWhole) * Math.exp(-(ox * ox + oy * oy + oz * oz) / (2 * reach * reach));
      const s = speed * (pushWhole + share);
      v[i] += dx * s;
      v[i + 1] += dy * s;
      v[i + 2] += dz * s;
      // The side of a part nearer to the hit is faster.
      const turn = (speed * share) / (reach * reach);
      w[i] += (oy * dz - oz * dy) * turn;
      w[i + 1] += (oz * dx - ox * dz) * turn;
      w[i + 2] += (ox * dy - oy * dx) * turn;
    }
    this.setOver(side);
    if (place === "leg") this.tip(dx, dz);
    this.setWeak(place, side);
  }

  private setOver(side: number): void {
    turnBy(this.q, PART.pelvis * 4, side < 0 ? -1 : 1, 0, 0);
    const l = Math.sqrt(rx * rx + rz * rz) || 1;
    this.overX = rx / l;
    this.overZ = rz / l;
  }

  /** His leg is shot away under him. */
  private tip(dx: number, dz: number): void {
    const { v, x } = this;
    const { back, side: aside } = RAGDOLL.legTips;
    const sx = this.overX * aside - dx * back;
    const sz = this.overZ * aside - dz * back;
    const low = Math.min(x[PART.footL * 3 + 1], x[PART.footR * 3 + 1]);
    const high = x[PART.head * 3 + 1] - low;
    for (let part = 0; part < N; part += 1) {
      const share = Math.max(0, Math.min(1, (x[part * 3 + 1] - low) / high));
      v[part * 3] += sx * share;
      v[part * 3 + 2] += sz * share;
    }
  }

  private setWeak(place: HitPlace, side: number): void {
    const times = RAGDOLL.weak[place];
    const { joints } = this.shape;
    for (let j = 0; j < joints.length; j += 1) {
      const { group, lasts } = joints[j];
      const first = group === "legs" && side !== 0 && joints[j].side === Math.sign(side);
      this.weak[j] = times[group] * lasts * (first ? RAGDOLL.firstLeg : 1);
    }
  }

  /** Game time passes. */
  step(seconds: number): void {
    if (this.asleep) return;
    this.restS += seconds;
    // (A tab that slept must not hang the page.)
    if (this.restS > 0.25) this.restS = 0.25;
    while (this.restS >= H - 1e-9 && !this.asleep) {
      this.restS -= H;
      this.stepOnce();
    }
    if (this.asleep) this.restS = 0;
  }

  /** To the end at once, for a body that is found lying there. */
  settle(): void {
    while (!this.asleep) this.stepOnce();
    this.restS = 0;
  }

  /** Where a point of a part, given from its joint in the rest pose, is now: `out[at..at+2]`. */
  place(part: number, fx: number, fy: number, fz: number, out: Float64Array, at: number): void {
    const { middle } = this.shape.parts[part];
    this.turn(part, _turn, 0);
    turnBy(_turn, 0, fx - middle[0], fy - middle[1], fz - middle[2]);
    const i = part * 3;
    const { x, v, restS } = this;
    out[at] = x[i] + v[i] * restS + rx;
    out[at + 1] = x[i + 1] + v[i + 1] * restS + ry;
    out[at + 2] = x[i + 2] + v[i + 2] * restS + rz;
  }

  /** The turn of a part from its rest pose: `out[at..at+3]`. */
  turn(part: number, out: Float64Array, at: number): void {
    const i = part * 4;
    const j = part * 3;
    const { q, w, restS } = this;
    out[at] = q[i];
    out[at + 1] = q[i + 1];
    out[at + 2] = q[i + 2];
    out[at + 3] = q[i + 3];
    if (restS > 0) turnOn(out, at, w[j] * restS, w[j + 1] * restS, w[j + 2] * restS);
  }

  /** The turn of a part since the start: nothing at first. */
  turnSince(part: number, out: Float64Array, at: number): void {
    this.turn(part, _turn, 0);
    timesBack(_turn, this.first, part * 4, out, at);
  }

  private stepOnce(): void {
    const { x, q, v, w, x0, q0, shape, touches } = this;
    const t = this.steps * H;
    const parts = this.hasGun ? N : N - 1;
    if (this.steps > 0 && this.steps % LOOK_EVERY === 0) this.lookAround();
    this.steps += 1;
    const holdsGun = this.hasGun && t < RAGDOLL.gunHeldS;
    if (this.hasGun && !holdsGun && t - H < RAGDOLL.gunHeldS) this.dropGun();

    x0.set(x);
    q0.set(q);
    touches.fill(0);
    const fall = RAGDOLL.gravity * H;
    for (let part = 0; part < parts; part += 1) {
      const i = part * 3;
      v[i + 1] -= fall;
      x[i] += v[i] * H;
      x[i + 1] += v[i + 1] * H;
      x[i + 2] += v[i + 2] * H;
      turnOn(q, part * 4, w[i] * H, w[i + 1] * H, w[i + 2] * H);
    }

    this.topple(t);

    const { joints, pairs, balls } = shape;
    for (let j = 0; j < joints.length; j += 1) this.bendJoint(j, t);
    // Half the pairs in every step: they part slowly enough.
    for (let p = this.steps & 1; p < pairs.length; p += 2) if (this.hasGun || !pairs[p].gun) this.partPair(p, t);
    for (let j = 0; j < joints.length; j += 1) this.join(joints[j].parent, joints[j].child, this.anchors, j * 6);
    if (holdsGun) this.join(PART.foreArmR, GUN, this.grip, 0);
    for (let b = 0; b < balls.length; b += 1) {
      if (balls[b].part === GUN && !this.hasGun) continue;
      this.keepOut(b, t);
    }

    // The speed is what way was really made.
    const { jointDrag, jointDragStays, airDrag, touchDrag, calmFromS, calmLatestS, calmGrows, calmInAir, calmInAirS } = RAGDOLL;
    if (this.lies()) this.downS += H;
    // (He slid off something and falls on.)
    else this.downS = Math.max(0, this.downS - H / 2);
    const calm = Math.max(0, this.downS - calmFromS, t - calmLatestS) ** 2 * calmGrows;
    const keepDown = Math.exp(-(airDrag + calm) * H);
    const keepUp = Math.exp(-(airDrag + calm * (calmInAir + (1 - calmInAir) * clamp01(this.downS / calmInAirS - 0.5) ** 2)) * H);
    const keepTouch = Math.exp(-touchDrag * H);
    let fastest = 0;
    for (let part = 0; part < parts; part += 1) {
      const i = part * 3;
      const keep = touches[part] ? keepDown : keepUp;
      for (let k = i; k < i + 3; k += 1) v[k] = ((x[k] - x0[k]) / H) * keep;
      readTurn(q, q0, part * 4);
      const s = (touches[part] ? keep * keepTouch : keep) / H;
      w[i] = rx * s;
      w[i + 1] = ry * s;
      w[i + 2] = rz * s;
      const e = v[i] * v[i] + v[i + 1] * v[i + 1] + v[i + 2] * v[i + 2] +
        0.03 * (w[i] * w[i] + w[i + 1] * w[i + 1] + w[i + 2] * w[i + 2]);
      if (e > fastest) fastest = e;
    }
    const drag = 1 - Math.exp(-(jointDragStays + jointDrag * Math.exp(-t / 0.25)) * H);
    for (let j = 0; j < joints.length; j += 1) {
      const { parent, child, drags } = joints[j];
      const a = parent * 3;
      const b = child * 3;
      const ia = shape.parts[parent].lazy;
      const ib = shape.parts[child].lazy;
      const share = Math.min(0.9, drag * drags) / (ia + ib);
      for (let k = 0; k < 3; k += 1) {
        const d = (w[b + k] - w[a + k]) * share;
        w[a + k] += d * ia;
        w[b + k] -= d * ib;
      }
    }

    this.loseEnergy();

    this.stillFor = fastest < RAGDOLL.stillSpeed ** 2 ? this.stillFor + H : 0;
    if (this.stillFor >= RAGDOLL.stillS || (this.downS >= RAGDOLL.stillAfterS && fastest < RAGDOLL.stillAfterSpeed ** 2) || this.steps * H >= RAGDOLL.longestS) {
      this.asleep = true;
      v.fill(0);
      w.fill(0);
    }
  }

  /** Nobody stays on his knees: what is still up goes over to the side of the hit. */
  private topple(t: number): void {
    const { x, x0 } = this;
    const { topple, toppleS, toppleHigh } = RAGDOLL;
    const c = PART.chest * 3;
    const high = clamp01((x[c + 1] - this.floorAt(x[c], x[c + 2], x[c + 1]) - toppleHigh) / 0.15);
    if (high === 0) return;
    const push = topple * RAGDOLL.gravity * high * (t / toppleS) ** 2;
    for (let i = 0; i < 2; i += 1) {
      const part = UPPER[i] * 3;
      x[part] += this.overX * push * H * H;
      x[part + 2] += this.overZ * push * H * H;
      // What it wins by this is his.
      this.energy += (push * (this.overX * (x[part] - x0[part]) + this.overZ * (x[part + 2] - x0[part + 2]))) / this.shape.parts[UPPER[i]].lightMass;
    }
  }

  /**
   * A body without strength only goes down. Joints that stop at their limits all at once would throw him
   * onto his feet again, and parts that are taken out of each other win a little energy: neither is let through.
   */
  private loseEnergy(): void {
    const { x, q, v, w, shape } = this;
    let up = 0;
    let mass = 0;
    for (let part = 0; part < GUN; part += 1) {
      const m = 1 / shape.parts[part].lightMass;
      up += v[part * 3 + 1] * m;
      mass += m;
    }
    up /= mass;
    if (up > 0) for (let part = 0; part < GUN; part += 1) v[part * 3 + 1] -= up;
    let height = 0;
    let motion = 0;
    for (let part = 0; part < GUN; part += 1) {
      const i = part * 3;
      const { lightMass, light } = shape.parts[part];
      height += x[i + 1] / lightMass;
      motion += (v[i] * v[i] + v[i + 1] * v[i + 1] + v[i + 2] * v[i + 2]) / lightMass;
      turnBack(q, part * 4, w[i], w[i + 1], w[i + 2]);
      motion += (rx * rx) / light[0] + (ry * ry) / light[1] + (rz * rz) / light[2];
    }
    height *= RAGDOLL.gravity;
    motion /= 2;
    const room = Math.max(0, this.energy - height);
    if (motion > room) {
      const s = Math.sqrt(room / motion);
      for (let k = 0; k < GUN * 3; k += 1) {
        v[k] *= s;
        w[k] *= s;
      }
      motion = room;
    }
    this.energy = height + motion;
  }

  /** Down to more than his knees and hands. */
  private lies(): boolean {
    const { touches } = this;
    for (let i = 0; i < TRUNK.length; i += 1) if (touches[TRUNK[i]] === 2) return true;
    return false;
  }

  private dropGun(): void {
    const { q, v } = this;
    turnBy(q, PART.pelvis * 4, -RAGDOLL.gunPush, 0, 0);
    v[GUN * 3] += rx;
    v[GUN * 3 + 2] += rz;
  }

  // ---- joints ----

  /** The turn of a joint in its own frame: `_turn`. */
  private readJoint(j: number): void {
    const { q } = this;
    const { parent, child, parentFrame, childFrame } = this.shape.joints[j];
    times(q, parent * 4, parentFrame, 0, _a);
    times(q, child * 4, childFrame, 0, _b);
    backTimes(_a, _b, _turn);
  }

  /** Splits `_turn` into the twist about Y and the swing: `_way` is swing about X, twist, swing about Z (radians). */
  private split(): void {
    let y = _turn[1];
    let w = _turn[3];
    const n = Math.sqrt(y * y + w * w);
    if (n < 1e-6) {
      y = 0;
      w = 1;
    } else {
      y /= n;
      w /= n;
    }
    // swing = turn * twist^-1
    const x = _turn[0] * w + _turn[2] * y;
    const z = _turn[2] * w - _turn[0] * y;
    const s = Math.sqrt(x * x + z * z);
    const angle = s > 1e-9 ? (2 * Math.atan2(s, n)) / s : 2;
    _way[0] = x * angle;
    _way[1] = 2 * Math.atan2(w < 0 ? -y : y, Math.abs(w));
    _way[2] = z * angle;
  }

  private findJoint(j: number): void {
    const { x, q, anchors } = this;
    const { parent, child, onParent, onChild, least, most } = this.shape.joints[j];
    // The drawn bones bend the back at three places and this at one: the joint is where both parts meet best.
    turnBy(q, parent * 4, onParent[0], onParent[1], onParent[2]);
    const px = x[parent * 3] + rx;
    const py = x[parent * 3 + 1] + ry;
    const pz = x[parent * 3 + 2] + rz;
    turnBy(q, child * 4, onChild[0], onChild[1], onChild[2]);
    const cx = (px + x[child * 3] + rx) / 2;
    const cy = (py + x[child * 3 + 1] + ry) / 2;
    const cz = (pz + x[child * 3 + 2] + rz) / 2;
    for (let end = 0; end < 2; end += 1) {
      const part = end ? child : parent;
      turnBack(q, part * 4, cx - x[part * 3], cy - x[part * 3 + 1], cz - x[part * 3 + 2]);
      anchors[j * 6 + end * 3] = rx;
      anchors[j * 6 + end * 3 + 1] = ry;
      anchors[j * 6 + end * 3 + 2] = rz;
    }

    this.readJoint(j);
    for (let k = 0; k < 4; k += 1) this.found[j * 4 + k] = _turn[k];
    this.split();
    // He may have stood outside the limits: they close in on him slowly.
    for (let k = 0; k < 3; k += 1) {
      this.over[j * 6 + k] = Math.max(0, least[k] - _way[k]);
      this.over[j * 6 + 3 + k] = Math.max(0, _way[k] - most[k]);
    }
  }

  /** The gun is held at its own origin. */
  private findGrip(): void {
    const { x, q, grip, shape } = this;
    const { middle } = shape.parts[GUN];
    const h = PART.foreArmR * 3;
    const g = GUN * 3;
    turnBy(q, GUN * 4, -middle[0], -middle[1], -middle[2]);
    turnBack(q, PART.foreArmR * 4, x[g] + rx - x[h], x[g + 1] + ry - x[h + 1], x[g + 2] + rz - x[h + 2]);
    grip[0] = rx;
    grip[1] = ry;
    grip[2] = rz;
    for (let k = 0; k < 3; k += 1) grip[3 + k] = -middle[k];
  }

  private bendJoint(j: number, t: number): void {
    const joint = this.shape.joints[j];
    this.readJoint(j);
    const tx = _turn[0];
    const ty = _turn[1];
    const tz = _turn[2];
    const tw = _turn[3];
    let moved = false;
    const hold = RAGDOLL.hold * joint.holds * 2 ** (-t / this.weak[j]);
    if (hold > 1e-4) {
      const f = j * 4;
      const { found } = this;
      const s = tx * found[f] + ty * found[f + 1] + tz * found[f + 2] + tw * found[f + 3] < 0 ? -hold : hold;
      for (let k = 0; k < 4; k += 1) _turn[k] = _turn[k] * (1 - hold) + found[f + k] * s;
      normalize(_turn, 0);
      moved = true;
    }
    this.split();
    const { least, most, round } = joint;
    const eased = Math.max(0, 1 - t / 0.35);
    const i = j * 6;
    const { over } = this;
    let sx = _way[0];
    let tt = _way[1];
    let sz = _way[2];
    const lowX = least[0] - over[i] * eased;
    const highX = most[0] + over[i + 3] * eased;
    const lowZ = least[2] - over[i + 2] * eased;
    const highZ = most[2] + over[i + 5] * eased;
    // The nearest it may be.
    let nearX = sx < lowX ? lowX : sx > highX ? highX : sx;
    let nearZ = sz < lowZ ? lowZ : sz > highZ ? highZ : sz;
    if (round) {
      const ax = sx / (sx < 0 ? -lowX : highX);
      const az = sz / (sz < 0 ? -lowZ : highZ);
      const out = Math.max(1, Math.sqrt(ax * ax + az * az));
      nearX = sx / out;
      nearZ = sz / out;
    }
    const lowT = least[1] - over[i + 1] * eased;
    const highT = most[1] + over[i + 4] * eased;
    const nearT = tt < lowT ? lowT : tt > highT ? highT : tt;
    const out = Math.sqrt((nearX - sx) ** 2 + (nearT - tt) ** 2 + (nearZ - sz) ** 2);
    const limited = out > 1e-6;
    if (limited) {
      // It stops there, and what it went too far comes back slowly: a limit is no spring that throws him up again.
      const back = Math.min(1, (Math.max(0, out - this.out[j]) * joint.stops) / out + RAGDOLL.limitBack);
      sx += (nearX - sx) * back;
      tt += (nearT - tt) * back;
      sz += (nearZ - sz) * back;
      this.out[j] = out * (1 - back);
    } else this.out[j] = 0;
    if (!moved && !limited) return;
    if (limited) {
      // turn = swing * twist
      const angle = Math.sqrt(sx * sx + sz * sz);
      const s = angle > 1e-9 ? Math.sin(angle / 2) / angle : 0.5;
      const cw = Math.cos(angle / 2);
      const x = sx * s;
      const z = sz * s;
      const y = Math.sin(tt / 2);
      const w = Math.cos(tt / 2);
      _turn[0] = x * w - z * y;
      _turn[1] = cw * y;
      _turn[2] = z * w + x * y;
      _turn[3] = cw * w;
    }
    // From the turn it has to the one it should have, in the joint's frame, then in the world's.
    let ex = -_turn[3] * tx + _turn[0] * tw - _turn[1] * tz + _turn[2] * ty;
    let ey = -_turn[3] * ty + _turn[1] * tw - _turn[2] * tx + _turn[0] * tz;
    let ez = -_turn[3] * tz + _turn[2] * tw - _turn[0] * ty + _turn[1] * tx;
    const ew = _turn[3] * tw + _turn[0] * tx + _turn[1] * ty + _turn[2] * tz;
    const s = ew < 0 ? -2 : 2;
    ex *= s;
    ey *= s;
    ez *= s;
    turnBy(_a, 0, ex, ey, ez);
    this.twist(joint.parent, joint.child, rx, ry, rz);
  }

  /** Turns two parts against each other by this much, each by how easily it turns. */
  private twist(a: number, b: number, tx: number, ty: number, tz: number): void {
    const l = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (l < 1e-9) return;
    const nx = tx / l;
    const ny = ty / l;
    const nz = tz / l;
    this.lightness(a, nx, ny, nz);
    const ax = rx;
    const ay = ry;
    const az = rz;
    this.lightness(b, nx, ny, nz);
    const p = l / (ax * nx + ay * ny + az * nz + rx * nx + ry * ny + rz * nz);
    turnOn(this.q, b * 4, rx * p, ry * p, rz * p);
    turnOn(this.q, a * 4, -ax * p, -ay * p, -az * p);
  }

  /** How much a part turns for a turning push along this: into rx, ry, rz. */
  private lightness(part: number, nx: number, ny: number, nz: number): void {
    const { q } = this;
    const i = part * 4;
    const { light } = this.shape.parts[part];
    turnBack(q, i, nx, ny, nz);
    turnBy(q, i, rx * light[0], ry * light[1], rz * light[2]);
  }

  /** Brings two parts back together where they meet: `anchors[i..]` from the middle of the one, then of the other. */
  private join(parent: number, child: number, anchors: Float64Array, i: number): void {
    const { x, q } = this;
    const a = parent * 3;
    const b = child * 3;
    turnBy(q, parent * 4, anchors[i], anchors[i + 1], anchors[i + 2]);
    const ax = rx;
    const ay = ry;
    const az = rz;
    turnBy(q, child * 4, anchors[i + 3], anchors[i + 4], anchors[i + 5]);
    const bx = rx;
    const by = ry;
    const bz = rz;
    const dx = x[a] + ax - x[b] - bx;
    const dy = x[a + 1] + ay - x[b + 1] - by;
    const dz = x[a + 2] + az - x[b + 2] - bz;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l < 1e-9) return;
    this.apart(parent, child, ax, ay, az, bx, by, bz, dx / l, dy / l, dz / l, l, Infinity);
  }

  /**
   * Brings a point of `b` along n toward one of `a` by `way` metres, both giving by their mass; the points are
   * given from the middle of their parts. Returns the push it took, which never is more than `most`.
   */
  private apart(
    a: number, b: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    nx: number, ny: number, nz: number, way: number, most: number,
  ): number {
    const { x, q, shape } = this;
    const ma = shape.parts[a].lightMass;
    const mb = shape.parts[b].lightMass;
    const cax = ay * nz - az * ny;
    const cay = az * nx - ax * nz;
    const caz = ax * ny - ay * nx;
    this.lightness(a, cax, cay, caz);
    const tax = rx;
    const tay = ry;
    const taz = rz;
    const cbx = by * nz - bz * ny;
    const cby = bz * nx - bx * nz;
    const cbz = bx * ny - by * nx;
    this.lightness(b, cbx, cby, cbz);
    const sum = ma + mb + tax * cax + tay * cay + taz * caz + rx * cbx + ry * cby + rz * cbz;
    const p = Math.min(most, way / sum);
    let i = a * 3;
    x[i] -= nx * p * ma;
    x[i + 1] -= ny * p * ma;
    x[i + 2] -= nz * p * ma;
    i = b * 3;
    x[i] += nx * p * mb;
    x[i + 1] += ny * p * mb;
    x[i + 2] += nz * p * mb;
    turnOn(q, b * 4, rx * p, ry * p, rz * p);
    turnOn(q, a * 4, -tax * p, -tay * p, -taz * p);
    return p;
  }

  /** The same for a point of one part against the world, which does not give. */
  private pushOut(part: number, bx: number, by: number, bz: number, nx: number, ny: number, nz: number, way: number, most: number): number {
    const { x, q, shape } = this;
    const m = shape.parts[part].lightMass;
    const cx = by * nz - bz * ny;
    const cy = bz * nx - bx * nz;
    const cz = bx * ny - by * nx;
    this.lightness(part, cx, cy, cz);
    const p = Math.min(most, way / (m + rx * cx + ry * cy + rz * cz));
    const i = part * 3;
    x[i] += nx * p * m;
    x[i + 1] += ny * p * m;
    x[i + 2] += nz * p * m;
    turnOn(q, part * 4, rx * p, ry * p, rz * p);
    return p;
  }

  // ---- the parts against each other ----

  /** The nearest points of two bones: into `_points` (from the middles of their parts), `_normal` from a to b; returns how deep they are in each other. */
  private pairDepth(p: number): number {
    const { x, q } = this;
    const { a, b, a0, a1, b0, b1, apart } = this.shape.pairs[p];
    const i = a * 3;
    const j = b * 3;
    turnBy(q, a * 4, a0[0], a0[1], a0[2]);
    const px = rx;
    const py = ry;
    const pz = rz;
    turnBy(q, a * 4, a1[0], a1[1], a1[2]);
    const ux = rx - px;
    const uy = ry - py;
    const uz = rz - pz;
    turnBy(q, b * 4, b0[0], b0[1], b0[2]);
    const sx = rx;
    const sy = ry;
    const sz = rz;
    turnBy(q, b * 4, b1[0], b1[1], b1[2]);
    const vx = rx - sx;
    const vy = ry - sy;
    const vz = rz - sz;
    const wx = x[i] + px - x[j] - sx;
    const wy = x[i + 1] + py - x[j + 1] - sy;
    const wz = x[i + 2] + pz - x[j + 2] - sz;
    const uu = ux * ux + uy * uy + uz * uz;
    const uv = ux * vx + uy * vy + uz * vz;
    const vv = vx * vx + vy * vy + vz * vz;
    const uw = ux * wx + uy * wy + uz * wz;
    const vw = vx * wx + vy * wy + vz * wz;
    const d = uu * vv - uv * uv;
    let s = d > 1e-9 ? clamp01((uv * vw - vv * uw) / d) : 0.5;
    let t = vv > 1e-9 ? (uv * s + vw) / vv : 0;
    if (t < 0 || t > 1) {
      t = t < 0 ? 0 : 1;
      s = uu > 1e-9 ? clamp01((uv * t - uw) / uu) : 0;
    }
    _points[0] = px + ux * s;
    _points[1] = py + uy * s;
    _points[2] = pz + uz * s;
    _points[3] = sx + vx * t;
    _points[4] = sy + vy * t;
    _points[5] = sz + vz * t;
    const nx = x[j] + _points[3] - x[i] - _points[0];
    const ny = x[j + 1] + _points[4] - x[i + 1] - _points[1];
    const nz = x[j + 2] + _points[5] - x[i + 2] - _points[2];
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l < 1e-6) return 0;
    _normal[0] = nx / l;
    _normal[1] = ny / l;
    _normal[2] = nz / l;
    return apart - l;
  }

  private partPair(p: number, t: number): void {
    const depth = this.pairDepth(p) - Math.max(0, this.pairSlack[p] - RAGDOLL.comesOut * t);
    if (depth <= 0) return;
    const { a, b } = this.shape.pairs[p];
    this.apart(
      a, b, _points[0], _points[1], _points[2], _points[3], _points[4], _points[5],
      _normal[0], _normal[1], _normal[2], depth, Infinity,
    );
  }

  // ---- floor, walls, blocks ----

  /** Which blocks can be reached soon. */
  private lookAround(): void {
    const { boxes } = this.world;
    const i = PART.pelvis * 3;
    const px = this.x[i];
    const py = this.x[i + 1];
    const pz = this.x[i + 2];
    this.nearCount = 0;
    for (let b = 0; b < boxes.length && this.nearCount < MOST_BOXES; b += 1) {
      const box = boxes[b];
      if (box.minX > px + NEAR || box.maxX < px - NEAR || box.minZ > pz + NEAR || box.maxZ < pz - NEAR) continue;
      if (box.minY > py + 1.5 || box.maxY < py - NEAR) continue;
      this.near[this.nearCount] = b;
      this.nearCount += 1;
    }
  }

  /** The floor under a place, no higher than `y`. */
  private floorAt(x: number, z: number, y: number): number {
    const { floors, ramps } = this.world;
    let best = -Infinity;
    for (let i = 0; i < floors.length; i += 1) {
      const floor = floors[i];
      if (floor.y > best && floor.y <= y && inside(floor, x, z)) best = floor.y;
    }
    for (let i = 0; i < ramps.length; i += 1) {
      const ramp = ramps[i];
      if (!inside(ramp, x, z)) continue;
      const height = rampHeight(ramp, x, z);
      if (height > best && height <= y) best = height;
    }
    return best === -Infinity ? this.low : best;
  }

  /** How deep a ball is in a block: `_normal` is the way out. */
  private depthInBox(b: number, px: number, py: number, pz: number, radius: number): number {
    const box = this.world.boxes[b];
    if (px <= box.minX - radius || px >= box.maxX + radius || pz <= box.minZ - radius || pz >= box.maxZ + radius ||
      py <= box.minY - radius || py >= box.maxY + radius) return 0;
    const dx = px < box.minX ? px - box.minX : px > box.maxX ? px - box.maxX : 0;
    const dy = py < box.minY ? py - box.minY : py > box.maxY ? py - box.maxY : 0;
    const dz = pz < box.minZ ? pz - box.minZ : pz > box.maxZ ? pz - box.maxZ : 0;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l > 1e-9) {
      if (l >= radius) return 0;
      _normal[0] = dx / l;
      _normal[1] = dy / l;
      _normal[2] = dz / l;
      return radius - l;
    }
    // Its middle is inside: out the shortest way, but never down through the bottom.
    let least = box.maxY - py;
    _normal[0] = 0;
    _normal[1] = 1;
    _normal[2] = 0;
    if (px - box.minX < least) {
      least = px - box.minX;
      _normal[0] = -1;
      _normal[1] = 0;
    }
    if (box.maxX - px < least) {
      least = box.maxX - px;
      _normal[0] = 1;
      _normal[1] = 0;
    }
    if (pz - box.minZ < least) {
      least = pz - box.minZ;
      _normal[0] = 0;
      _normal[1] = 0;
      _normal[2] = -1;
    }
    if (box.maxZ - pz < least) {
      least = box.maxZ - pz;
      _normal[0] = 0;
      _normal[1] = 0;
      _normal[2] = 1;
    }
    return least + radius;
  }

  /** The deepest a ball is in anything, at the start. */
  private depthOf(b: number): number {
    const { part, radius } = this.shape.balls[b];
    const { x, balls } = this;
    turnBy(this.q, part * 4, balls[b * 3], balls[b * 3 + 1], balls[b * 3 + 2]);
    const px = x[part * 3] + rx;
    const py = x[part * 3 + 1] + ry;
    const pz = x[part * 3 + 2] + rz;
    let depth = Math.max(0, this.floorAt(px, pz, py + 0.3) + radius - py);
    for (let n = 0; n < this.nearCount; n += 1) depth = Math.max(depth, this.depthInBox(this.near[n], px, py, pz, radius));
    return depth;
  }

  private keepOut(b: number, t: number): void {
    const { part, radius: full } = this.shape.balls[b];
    const { x, balls } = this;
    turnBy(this.q, part * 4, balls[b * 3], balls[b * 3 + 1], balls[b * 3 + 2]);
    const i = part * 3;
    const px = x[i] + rx;
    const py = x[i + 1] + ry;
    const pz = x[i + 2] + rz;
    const slack = Math.max(0, this.slack[b] - RAGDOLL.comesOut * t);
    const floor = this.floorAt(px, pz, py + 0.3);
    const deep = floor + full - slack - py;
    if (deep > 0) {
      _normal[0] = 0;
      _normal[1] = 1;
      _normal[2] = 0;
      this.touch(b, part, deep);
    }
    for (let n = 0; n < this.nearCount; n += 1) {
      // As it stands now: another block may have moved it.
      const box = this.world.boxes[this.near[n]];
      if (py > box.maxY + full || py < box.minY - full) continue;
      turnBy(this.q, part * 4, balls[b * 3], balls[b * 3 + 1], balls[b * 3 + 2]);
      const depth = this.depthInBox(this.near[n], x[i] + rx, x[i + 1] + ry, x[i + 2] + rz, full) - slack;
      if (depth > 0) this.touch(b, part, depth);
    }
  }

  /** Takes a ball out along `_normal`, and rubs. */
  private touch(b: number, part: number, depth: number): void {
    const { x, q, x0, q0, balls } = this;
    const bx = balls[b * 3];
    const by = balls[b * 3 + 1];
    const bz = balls[b * 3 + 2];
    const nx = _normal[0];
    const ny = _normal[1];
    const nz = _normal[2];
    // 2: it lies on something, 1: it leans on it.
    if (ny > 0.6) this.touches[part] = 2;
    else if (this.touches[part] === 0) this.touches[part] = 1;
    const { radius } = this.shape.balls[b];
    turnBy(q, part * 4, bx, by, bz);
    const p = this.pushOut(part, rx - nx * radius, ry - ny * radius, rz - nz * radius, nx, ny, nz, depth, Infinity);
    // Where it touches has slid by this much since the last step.
    turnBy(q, part * 4, bx, by, bz);
    const cx = rx - nx * radius;
    const cy = ry - ny * radius;
    const cz = rz - nz * radius;
    turnBack(q, part * 4, cx, cy, cz);
    turnBy(q0, part * 4, rx, ry, rz);
    const i = part * 3;
    let sx = x[i] + cx - x0[i] - rx;
    let sy = x[i + 1] + cy - x0[i + 1] - ry;
    let sz = x[i + 2] + cz - x0[i + 2] - rz;
    const along = sx * nx + sy * ny + sz * nz;
    sx -= along * nx;
    sy -= along * ny;
    sz -= along * nz;
    const l = Math.sqrt(sx * sx + sy * sy + sz * sz);
    if (l < 1e-9) return;
    this.pushOut(part, cx, cy, cz, -sx / l, -sy / l, -sz / l, l, p * (part < PART.thighL || part === GUN ? RAGDOLL.friction : part < PART.footL ? RAGDOLL.legFriction : RAGDOLL.footFriction));
  }
}

const _turn = new Float64Array(4);
const _a = new Float64Array(4);
const _b = new Float64Array(4);
const _way = new Float64Array(3);
const _points = new Float64Array(6);
const _normal = new Float64Array(3);

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

type Numbers = Float64Array | readonly number[];

/** A vector turned by q[i..i+3], into rx, ry, rz. */
function turnBy(q: Numbers, i: number, x: number, y: number, z: number): void {
  const qx = q[i];
  const qy = q[i + 1];
  const qz = q[i + 2];
  const qw = q[i + 3];
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  rx = x + qw * tx + qy * tz - qz * ty;
  ry = y + qw * ty + qz * tx - qx * tz;
  rz = z + qw * tz + qx * ty - qy * tx;
}

/** And by the opposite of it. */
function turnBack(q: Numbers, i: number, x: number, y: number, z: number): void {
  const qx = -q[i];
  const qy = -q[i + 1];
  const qz = -q[i + 2];
  const qw = q[i + 3];
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  rx = x + qw * tx + qy * tz - qz * ty;
  ry = y + qw * ty + qz * tx - qx * tz;
  rz = z + qw * tz + qx * ty - qy * tx;
}

/** Turns q[i..] on by a small turn about the world's axes (radians). */
function turnOn(q: Float64Array, i: number, x: number, y: number, z: number): void {
  const qx = q[i];
  const qy = q[i + 1];
  const qz = q[i + 2];
  const qw = q[i + 3];
  const hx = x * 0.5;
  const hy = y * 0.5;
  const hz = z * 0.5;
  q[i] = qx + hx * qw + hy * qz - hz * qy;
  q[i + 1] = qy + hy * qw + hz * qx - hx * qz;
  q[i + 2] = qz + hz * qw + hx * qy - hy * qx;
  q[i + 3] = qw - hx * qx - hy * qy - hz * qz;
  normalize(q, i);
}

function normalize(q: Float64Array, i: number): void {
  const l = 1 / Math.sqrt(q[i] * q[i] + q[i + 1] * q[i + 1] + q[i + 2] * q[i + 2] + q[i + 3] * q[i + 3]);
  q[i] *= l;
  q[i + 1] *= l;
  q[i + 2] *= l;
  q[i + 3] *= l;
}

/** The turn from before[i..] to now[i..] (radians), into rx, ry, rz. */
function readTurn(now: Float64Array, before: Float64Array, i: number): void {
  const ax = now[i];
  const ay = now[i + 1];
  const az = now[i + 2];
  const aw = now[i + 3];
  const bx = -before[i];
  const by = -before[i + 1];
  const bz = -before[i + 2];
  const bw = before[i + 3];
  const s = aw * bw - ax * bx - ay * by - az * bz < 0 ? -2 : 2;
  rx = s * (aw * bx + ax * bw + ay * bz - az * by);
  ry = s * (aw * by + ay * bw + az * bx - ax * bz);
  rz = s * (aw * bz + az * bw + ax * by - ay * bx);
}

/** a[i..] * b[j..] */
function times(a: Numbers, i: number, b: Numbers, j: number, out: Float64Array): void {
  const ax = a[i];
  const ay = a[i + 1];
  const az = a[i + 2];
  const aw = a[i + 3];
  const bx = b[j];
  const by = b[j + 1];
  const bz = b[j + 2];
  const bw = b[j + 3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by + ay * bw + az * bx - ax * bz;
  out[2] = aw * bz + az * bw + ax * by - ay * bx;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** a * b[j..]^-1 */
function timesBack(a: Float64Array, b: Float64Array, j: number, out: Float64Array, at: number): void {
  const ax = a[0];
  const ay = a[1];
  const az = a[2];
  const aw = a[3];
  const bx = -b[j];
  const by = -b[j + 1];
  const bz = -b[j + 2];
  const bw = b[j + 3];
  out[at] = aw * bx + ax * bw + ay * bz - az * by;
  out[at + 1] = aw * by + ay * bw + az * bx - ax * bz;
  out[at + 2] = aw * bz + az * bw + ax * by - ay * bx;
  out[at + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** a^-1 * b */
function backTimes(a: Float64Array, b: Float64Array, out: Float64Array): void {
  const ax = -a[0];
  const ay = -a[1];
  const az = -a[2];
  const aw = a[3];
  const bx = b[0];
  const by = b[1];
  const bz = b[2];
  const bw = b[3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by + ay * bw + az * bx - ax * bz;
  out[2] = aw * bz + az * bw + ax * by - ay * bx;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
}
