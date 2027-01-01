import * as THREE from "three";
import type { MovementView } from "../../../sim/movement/movement-sim";
import { createEased, easeTowards, setEased, smoothstep } from "../../anim/ease";
import type { FootPose } from "../../anim/human-pose";
import { createParkourCue, WALL_STEP } from "../../anim/parkour";
import {
  type ArmChain, PALM_CONTACT_ALONG_FINGERS, PALM_CONTACT_OFF_PALM, palmQuaternion, releaseArm, solveArmIK, stepArmTwist,
} from "./arm-ik";
import { HandTurn } from "./hand-turn";
import { goRound, nearest, roundShare } from "./view-change";
import type { GunHandTargets, StanceSkeleton } from "./weapon-stance";

/**
 * The player's body and hands over low cover, up ledges and off walls.
 * MovementSim has the path; this works out from its view what `anim/parkour.ts`
 * needs, and holds the left hand on the edge of the real block: the spot is chosen
 * once and stays where it is in the world until the arm has to let go.
 *
 * `step` runs before the body motion, `placeLeftHand` between the gun and the arm IK.
 */

/** Over a block that takes a hand, the eye passes this far over its top (metres). */
const EYE_OVER_TOP = 0.7;
const EYE_STANDING = 1.55;
/** Lower ones are stepped over: the eye keeps this share of the way up. */
const EYE_RISE_LOW = 0.4;
/** The hand is used from this height on, and the body goes all the way down for it from there (metres). */
const HAND_FROM = 0.62;
const LOW_BODY_FROM = 0.5;
const LOW_BODY_FULL = 0.8;
/** Taken from here on, a block is climbed: pulled up to, not hopped over. */
const PULL_FROM = 1.15;
const PULL_FULL = 1.5;

/** Half the time to get there (seconds). */
const TUCK_IN = 0.04;
const TUCK_OUT = 0.075;
const DROP_SECONDS = 0.04;
/** The body is down for the hand a little before the feet are up. */
const DROP_AHEAD = 1.2;
/** On the way down behind the block the legs reach for the ground from this high (metres). */
const LEGS_OUT = 0.35;
const STAND_UP_SECONDS = 0.1;
const WALL_IN = 0.05;
/** ... and longer for a foot that is further than this from its place on the wall: swung out behind him at the jump (metres; seconds for each). */
const WALL_FAR = 0.8;
const WALL_FAR_PACE = 0.1;
const WALL_OUT = 0.06;
const CLIMB_IN = 0.05;
/** In a corner the foot lets go of the first wall this fast before it goes to the second. */
const WALL_CHANGE = 0.03;
/** Walls that face further apart than this are two (cosine). */
const SAME_WALL = 0.9;
const GUN_UP_IN = 0.063;
const GUN_UP_OUT = 0.075;
/** ... and on the aim at once when he fires. */
const GUN_DOWN_TO_FIRE = 0.025;
/** The push off a ledge lasts this long; half the time into it and out (seconds). */
const THROWN_SECONDS = 0.16;
const THROWN_IN = 0.035;
const THROWN_OUT = 0.14;
/** A kicked wall is under the foot this long, unless the leg is out before (seconds, metres from the hip). */
const PUSH_SECONDS = 0.13;
const PUSH_REACH = 0.8;
const LEAN_AWAY_SECONDS = 0.2;
/** This much of the gun's way up for a wall that is only touched: a short gun has room there. */
const GUN_UP_TOUCH = { short: 0.45, long: 1, from: 0.25, to: 0.65 };
const TOUCH_SECONDS = 0.15;
const FIRST_FOOT_UP = 0.48;
const HIGHEST_FOOT = 0.56;
/** About what it is while a wall comes nearer (m/s²). */
const GRAVITY = 25;
/** A wall more to the side than this is met by the foot on that side. */
const BESIDE = 0.4;
/** The pull is over at this share of the rise: the gun comes back while the body stands up. */
const PULL_DONE = 0.72;

/** The palm is this far to the left of his way, in from the edge, and from the end of the block (metres). */
const HAND_LEFT = 0.22;
const HAND_LEFT_PULL = 0.17;
const HAND_IN = 0.07;
const END_ROOM = 0.07;
/** The hand sets off this long before the arm reaches (seconds): no sooner, no later. */
const REACH_MOST = 0.2;
const REACH_LEAST = 0.09;
/** With empty hands the right one follows, and takes at least this long. */
const RIGHT_REACH_LEAST = 0.14;
/** The arm holds on up to this share of its length (the shoulder gives a little), and takes hold a little before. */
const HOLD_SHARE = 1.11;
const GRAB_SHARE = 1.03;
/** The shoulder passes this far over the top of a block he goes over (metres). */
const SHOULDER_OVER_TOP = 0.46;
/** Back to the gun, and quicker when he aims or reloads (seconds). */
const BACK_SECONDS = 0.17;
const HURRY_BACK_SECONDS = 0.11;
/** An empty hand goes back into the swing of a run, which may be all the way in front by then. */
const FREE_BACK_SECONDS = 0.3;
/** Thrown off a ledge both go straight ahead with him. */
const THROWN_BACK_SECONDS = 0.13;
/** The hand that lets go goes on with the block for a moment (seconds). */
const DRIFT_SECONDS = 0.03;
/** A hand has at least this long for every metre of its way: at its fastest it does about 10 cm in 1/60 s. */
const HAND_PACE = 0.25;
/** A hand that takes over from one hold to another turns at least this long for every radian (seconds). */
const HAND_TURN_PACE = 0.1;
/** On its way out the hand rises over the straight line (metres). */
const REACH_LIFT = 0.06;
/** Emptied hands are out of the view of a camera on its way into the eye for this long, and come back in this time (seconds). */
const EMPTIED_SECONDS = 0.12;
const EMPTIED_FADE = 0.15;
const PALM_AHEAD = 1.7;
const REACH_ROUND = 0.26;
const REACH_UNDER = 0.16;
/** Only an edge between these angles from the aim, + left, has a hand to spare (radians). */
const HAND_FROM_ANGLE = -0.9;
const HAND_TO_ANGLE = 1.9;

/** The gun on the camera: up beside the shoulder, and in one hand (metres, radians). */
const GUN_CARRY = { tilt: 1.3, roll: 0.12, down: 0.05, clear: 0.04, nearest: 0.2, right: 0, dip: 0.015, aloneTilt: 0.1, aloneRoll: 0.12 };

/** The wrist passes the shoulder this far ahead, if it is no further to its side or over it than this (metres). */
const PAST_SHOULDER = { least: 0.11, near: 0.08, far: 0.2 };

const { clamp, lerp } = THREE.MathUtils;

const _shoulder = new THREE.Vector3();
const _plant = new THREE.Vector3();
const _way = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _press = new THREE.Quaternion();
const _hang = new THREE.Quaternion();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _chest = new THREE.Quaternion();
const _contact = new THREE.Vector3();
const _joint = new THREE.Vector3();
const _from = new THREE.Vector3();
const _round = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

type Hand = {
  /** none: on the gun; reach, hold; back: on its way home. */
  phase: "none" | "reach" | "hold" | "back";
  /** 0 on the gun, 1 on the edge, by time. */
  t: number;
  /** How long this way takes (seconds). */
  seconds: number;
  /** Middle of the palm on the top of the block, in the world. */
  spot: THREE.Vector3;
  /** How far off the gun it was when it let go (0-1): a hand sent home early was still on its way. */
  from: number;
  /** Where the wrist was from the shoulder then (body frame), its speed, and the hand's turn. */
  left: THREE.Vector3;
  leftSpeed: THREE.Vector3;
  leftQuat: THREE.Quaternion;
  leftFor: number;
  /** Which way round the hand turns over between what it held and where it goes. */
  readonly over: HandTurn;
  /** This edge had its hand: no second one. */
  spent: boolean;
};

function createHand(): Hand {
  return {
    phase: "none", t: 0, seconds: REACH_MOST, spot: new THREE.Vector3(), from: 1, left: new THREE.Vector3(),
    leftSpeed: new THREE.Vector3(), leftQuat: new THREE.Quaternion(), leftFor: 0, over: new HandTurn(), spent: false,
  };
}

/** A hand on its way from what it held to what it holds now; `place` is in the body frame. */
type KeptHand = { t: number; seconds: number; turned: number; turnSeconds: number; place: THREE.Vector3; fromFeet: THREE.Vector3; quat: THREE.Quaternion };
const createKeptHand = (): KeptHand => ({
  t: 1, seconds: 0, turned: 1, turnSeconds: 0, place: new THREE.Vector3(), fromFeet: new THREE.Vector3(), quat: new THREE.Quaternion(),
});

export class Parkour {
  readonly cue = createParkourCue();
  /** The left hand is off the gun by this much, 0-1, and how much its fingers hook over the edge. */
  handShare = 0;
  hook = 0;
  /** Where the wrist was sent in the last frame (world), for tests. */
  readonly wrist = new THREE.Vector3();
  readonly hand = createHand();
  /**
   * With empty hands the right one pulls too, beside the left (its `spot` is not used).
   * It follows the left hand's phase on a way of its own, so it never changes place at once.
   */
  readonly right = createHand();
  /** The edge's pull when the right hand set off: this much of the way it goes. */
  private rightPull = 0;
  /** The arms were free in the last frame. */
  private armsFree = false;
  private dt = 1 / 60;
  private readonly tuck = createEased();
  private readonly drop = createEased();
  private readonly climb = createEased();
  private readonly wallFoot = createEased();
  /** Half the time the foot takes to the wall (seconds). */
  private wallIn = WALL_IN;
  private readonly away = createEased();
  private readonly gunUp = createEased();
  private readonly thrown = createEased();
  /** How much of the gun is on the aim, as `gunBusy` asks (0-1). */
  private readonly onAim = createEased();
  private view: MovementView | null = null;
  private touchUp = GUN_UP_TOUCH.long;
  private readonly at = new THREE.Vector3();
  private yaw = 0;
  private sin = 0;
  private cos = 1;
  /** The edge of the last obstacle: a place on it, the way out of the face, how the move goes. */
  private readonly edge = { x: 0, y: 0, z: 0, nx: 0, nz: 1, left: 0, right: 0, depth: 0, onto: false, pull: 0, from: 0, wayX: 0, wayZ: -1 };
  private wasOver = false;
  /** Off the far side, until the ground is there. */
  private falling = false;
  /** The wall of the last touch: a place on it, and the height the first foot met it at. */
  private readonly wall = { x: 0, z: 0, nx: 0, nz: 1, y: 0 };
  private wasAtWall = false;
  /** The wall the feet are on. It becomes `wall` once they have let go of the one before. */
  private readonly footWall = { x: 0, z: 0, nx: 0, nz: 1, y: 0 };
  /** Out of the wall he leans off (world). */
  private readonly awayX = createEased();
  private readonly awayZ = createEased();
  private lastAge = 1e9;
  /** Seconds since anything of this was on the body. */
  private quiet = 1;
  private wasCarried = false;
  /** Where the left one was drawn after `keepHands`, if something took it from there (`leftTaken`). */
  private readonly taken = { on: false, fromFeet: new THREE.Vector3(), quat: new THREE.Quaternion() };
  /** What the hands were solved to in the last frame, and where they were (`keepHands`). */
  private held: object | null = null;
  private solved = false;
  private wasSolved = false;
  /** Seconds since the hands were emptied, and how far the gun stood up at a wall then (0-1). */
  private emptiedFor = 1;
  private emptiedUp = 0;
  /** The hands were seen from the eye then, not from the shoulders. */
  private keptFromEye = false;
  private readonly kept = { left: createKeptHand(), right: createKeptHand() };

  /** The body is in one of these moves, or on its way out of one. */
  get active(): boolean {
    return this.quiet < 0.05;
  }

  /** How far the empty right hand is on its way to the edge, 0-1. */
  get rightShare(): number {
    const { right } = this;
    return smoothstep(right.t) * (right.phase === "back" ? right.from : this.rightPull);
  }

  /**
   * 0-1: hands that let go of a gun standing up at a wall come down beside the head. A camera that
   * still comes into the eye from behind has them close before it, and leaves them out by this much.
   * Anywhere else they go down well ahead of it and are seen.
   */
  get emptied(): number {
    if (this.held !== null) return 0;
    return this.emptiedUp * (1 - smoothstep((this.emptiedFor - EMPTIED_SECONDS) / EMPTIED_FADE)) * (1 - Math.max(this.handShare, this.rightShare));
  }

  /** What the left hand's fingers do, or null on the gun. */
  get fingers(): "open" | "hook" | null {
    if (this.handShare < 0.12) return null;
    return this.hook > 0.5 ? "hook" : "open";
  }

  reset(): void {
    for (const one of [this.tuck, this.drop, this.climb, this.wallFoot, this.away, this.gunUp, this.thrown, this.onAim]) setEased(one, 0);
    const { cue, hand } = this;
    cue.tuck = cue.drop = cue.climb = cue.wallFoot = cue.away = cue.gunUp = cue.thrown = 0;
    hand.phase = "none";
    hand.t = 0;
    hand.spent = false;
    this.right.phase = "none";
    this.right.t = 0;
    this.armsFree = false;
    this.handShare = this.hook = 0;
    this.wasOver = this.falling = this.wasAtWall = false;
    this.lastAge = 1e9;
    this.quiet = 1;
    this.solved = this.wasSolved = false;
    this.emptiedFor = 1;
  }

  /**
   * Once per frame, before the body. `lead`: the foot in front, 0 left. `gunBusy` 0-1:
   * he aims or fires, so the gun stays on the aim. `handBusy`: the left hand has other work.
   * `feet`: where they were in the last frame (body frame).
   */
  step(
    view: MovementView, at: THREE.Vector3, yaw: number, lead: 0 | 1, gunBusy: number, handBusy: boolean, dt: number,
    feet: readonly FootPose[] | null = null,
  ): void {
    this.view = view;
    this.dt = dt;
    this.wasSolved = this.solved;
    this.solved = false;
    this.at.copy(at);
    this.yaw = yaw;
    this.sin = Math.sin(yaw);
    this.cos = Math.cos(yaw);
    const { cue } = this;
    this.stepEdge(view, lead, dt);
    this.stepWall(view, lead, dt, feet);
    const { over } = view;
    const pulls = over.active && over.rise < PULL_DONE ? this.edge.pull : 0;
    const touch = view.wall.touching || (view.wall.comingS >= 0 && view.wall.comingS < TOUCH_SECONDS) ? this.touchUp : 0;
    const up = Math.max(pulls, view.wall.climbing ? 1 : 0, this.facing(view.wall.nx, view.wall.nz) * touch) * (1 - gunBusy);
    const seconds = up > this.gunUp.value ? GUN_UP_IN : lerp(GUN_UP_OUT, GUN_DOWN_TO_FIRE, gunBusy);
    cue.gunUp = easeTowards(this.gunUp, up, seconds, dt);
    easeTowards(this.onAim, gunBusy, gunBusy > this.onAim.value ? GUN_DOWN_TO_FIRE : GUN_UP_IN, dt);
    const thrown = view.thrownS < THROWN_SECONDS;
    cue.thrown = easeTowards(this.thrown, thrown ? 1 : 0, thrown ? THROWN_IN : THROWN_OUT, dt);
    this.planHand(view, handBusy, dt);
    this.stepRight(dt);
    const moving = cue.tuck + cue.drop + cue.climb + cue.wallFoot + cue.away + cue.gunUp + cue.thrown + this.hand.t + this.right.t;
    this.quiet = over.active || moving > 0.02 ? 0 : this.quiet + dt;
  }

  /** How much he looks at a face with this normal, 0-1. */
  private facing(nx: number, nz: number): number {
    return smoothstep((nx * this.sin + nz * this.cos - 0.2) / 0.5);
  }

  private stepEdge(view: MovementView, lead: 0 | 1, dt: number): void {
    const { over } = view;
    const { edge, cue, at } = this;
    if (over.active) {
      if (!this.wasOver) {
        edge.from = Math.min(over.floorY, at.y);
        edge.pull = smoothstep((over.handY - at.y - PULL_FROM) / (PULL_FULL - PULL_FROM));
        // Up from a wall he hangs on it already, however little is left.
        if (view.wall.touching || this.wasAtWall) edge.pull = 1;
        this.hand.spent = this.hand.phase === "reach" || this.hand.phase === "hold";
        if (cue.wallFoot + cue.climb < 0.05) cue.foot = lead;
        this.falling = false;
      }
      edge.x = over.handX;
      edge.y = over.handY;
      edge.z = over.handZ;
      edge.nx = over.nx;
      edge.nz = over.nz;
      edge.left = over.edge.left;
      edge.right = over.edge.right;
      edge.depth = over.edge.depth;
      edge.onto = over.onto;
      edge.wayX = -Math.sin(over.yaw);
      edge.wayZ = -Math.cos(over.yaw);
      if (!edge.onto) edge.from = Math.min(edge.from, over.floorY);
    } else if (this.wasOver) this.falling = !edge.onto && !view.grounded;
    if (view.grounded || view.wall.touching) this.falling = false;
    this.wasOver = over.active;

    const { x, z } = at;
    const wayAhead = -(edge.nx * edge.wayX + edge.nz * edge.wayZ);
    cue.ahead = ((x - edge.x) * edge.nx + (z - edge.z) * edge.nz) / Math.max(0.3, wayAhead);
    cue.above = edge.y - at.y;
    cue.wayX = this.toLeft(edge.wayX, edge.wayZ);
    cue.wayZ = this.toFront(edge.wayX, edge.wayZ);
    cue.onto = edge.onto ? 1 : 0;

    const floor = this.falling ? over.floorY : edge.from;
    const height = edge.y - edge.from;
    const low = smoothstep((height - LOW_BODY_FROM) / (LOW_BODY_FULL - LOW_BODY_FROM));
    const atTop = lerp(height * (1 - EYE_RISE_LOW), EYE_STANDING - EYE_OVER_TOP, low);
    let drop = 0;
    if (over.active || this.falling) {
      // The legs are out again before the ground is there.
      const risen = edge.onto || !this.falling
        ? over.rise * DROP_AHEAD
        : (at.y - floor - LEGS_OUT) / Math.max(0.1, edge.y - floor - LEGS_OUT);
      drop = atTop * clamp(risen, 0, 1);
      if (edge.onto && over.rise > 0.97) drop = 0;
    }
    cue.drop = easeTowards(this.drop, drop, edge.onto && drop < this.drop.value ? STAND_UP_SECONDS : DROP_SECONDS, dt);
    // He pushes off first.
    const tuck = over.active ? smoothstep((over.rise - 0.05) / 0.4)
      : this.falling ? smoothstep((at.y - floor - LEGS_OUT) / Math.max(0.1, (edge.y - floor - LEGS_OUT) * 0.7)) : 0;
    cue.tuck = easeTowards(this.tuck, tuck, over.active ? TUCK_IN : TUCK_OUT, dt);
  }

  private stepWall(view: MovementView, lead: 0 | 1, dt: number, feet: readonly FootPose[] | null): void {
    const { cue, wall, at } = this;
    const { kick } = view;
    const seen = view.wall;
    const coming = seen.comingS >= 0;
    const kicked = kick.ageS < this.lastAge;
    this.lastAge = kick.ageS;
    const near = seen.touching || coming;
    if (near || kicked) {
      const begins = !this.wasAtWall;
      wall.nx = kicked && !near ? kick.nx : seen.nx;
      wall.nz = kicked && !near ? kick.nz : seen.nz;
      if (begins || coming || !seen.climbing) {
        wall.x = kicked && !near ? kick.x : seen.x;
        wall.z = kicked && !near ? kick.z : seen.z;
      }
      if (begins || coming) {
        wall.y = at.y + (coming ? (view.vy - (GRAVITY / 2) * seen.comingS) * seen.comingS : 0) + FIRST_FOOT_UP;
      }
    }
    this.wasAtWall = near;

    const { footWall } = this;
    const off = cue.wallFoot < 0.05 && cue.climb < 0.05;
    const changes = !off && footWall.nx * wall.nx + footWall.nz * wall.nz < SAME_WALL;
    if (!changes) {
      if (off && near) {
        const side = -this.toLeft(wall.nx, wall.nz);
        cue.foot = side > BESIDE ? 0 : side < -BESIDE ? 1 : lead;
      }
      Object.assign(footWall, wall);
    }
    if (cue.away < 0.05 && cue.climb < 0.05) {
      setEased(this.awayX, wall.nx);
      setEased(this.awayZ, wall.nz);
    }
    const awayX = easeTowards(this.awayX, wall.nx, WALL_OUT, dt);
    const awayZ = easeTowards(this.awayZ, wall.nz, WALL_OUT, dt);
    cue.awayX = this.toLeft(awayX, awayZ);
    cue.awayZ = this.toFront(awayX, awayZ);

    const intoX = this.toLeft(-footWall.nx, -footWall.nz);
    const intoZ = this.toFront(-footWall.nx, -footWall.nz);
    cue.wallYaw = Math.atan2(intoX, intoZ);
    cue.wallGap = (at.x - footWall.x) * footWall.nx + (at.z - footWall.z) * footWall.nz;
    cue.footX = this.toLeft(footWall.x - at.x, footWall.z - at.z);
    cue.footZ = this.toFront(footWall.x - at.x, footWall.z - at.z);
    // Sinking on the wall he takes the foot down with him.
    if (!seen.climbing) wall.y = Math.min(wall.y, at.y + HIGHEST_FOOT);
    if (!seen.climbing || changes) footWall.y = Math.min(footWall.y, at.y + HIGHEST_FOOT);
    cue.footY = footWall.y - at.y;
    if (off) this.wallIn = WALL_IN + WALL_FAR_PACE * Math.max(0, feet && near ? this.footWay(feet[cue.foot], view) - WALL_FAR : 0);
    // The steps go on from the foot that is on the wall.
    cue.stride = ((WALL_STEP.top - cue.footY) * WALL_STEP.contact) / WALL_STEP.length;

    const out = Math.hypot(cue.footX, cue.footY - 0.8, cue.footZ);
    const pushes = kick.ageS < PUSH_SECONDS && out < PUSH_REACH;
    const foot = !changes && (pushes || (near && !seen.climbing)) ? 1 : 0;
    const climbs = seen.climbing && !changes;
    cue.climb = easeTowards(this.climb, climbs ? 1 : 0, climbs ? CLIMB_IN : changes ? WALL_CHANGE : WALL_OUT, dt);
    cue.wallFoot = easeTowards(this.wallFoot, foot, foot ? this.wallIn : changes ? WALL_CHANGE : WALL_OUT, dt);
    cue.away = easeTowards(this.away, kick.ageS < LEAN_AWAY_SECONDS || (near && !seen.climbing) ? 1 : 0, WALL_OUT, dt);
  }

  /** How far `foot` has to go to the wall, which comes nearer until he touches it (metres). */
  private footWay(foot: FootPose, view: MovementView): number {
    const { cue } = this;
    const seconds = Math.max(0, view.wall.comingS);
    return Math.hypot(
      cue.footX - this.toLeft(view.drawnVx, view.drawnVz) * seconds - foot.x, cue.footY - foot.y,
      cue.footZ - this.toFront(view.drawnVx, view.drawnVz) * seconds - foot.z,
    );
  }

  // ── The gun and the left hand ──

  /** How far the gun has to come back for the wall in front of the camera (metres). */
  private backFromWall(gun: THREE.Object3D, camera: THREE.Camera, length: number, up: number): number {
    const { edge, wall, view } = this;
    const over = view!.over.active;
    // With all of the gun over the top there is nothing in front of it any more.
    const under = over ? smoothstep((this.cue.above - EYE_STANDING + this.cue.drop + 0.64) / 0.14) : 1;
    if (under === 0) return 0;
    const { nx, nz, x, z } = over ? edge : wall;
    const { position } = camera;
    const facing = -(_way.x * nx + _way.z * nz);
    if (facing > -0.3) return 0;
    const gap = ((position.x - x) * nx + (position.z - z) * nz) / -facing;
    const grip = -((gun.position.x - position.x) * _way.x + (gun.position.y - position.y) * _way.y + (gun.position.z - position.z) * _way.z);
    const muzzle = grip + length * Math.cos(GUN_CARRY.tilt * up);
    return under * clamp(muzzle - gap + GUN_CARRY.clear, 0, Math.max(0, grip - GUN_CARRY.nearest));
  }

  /**
   * First person, where the gun is held on the camera: its muzzle goes up beside the
   * shoulder at a wall, back until it is clear of it, and it dips while one hand has it
   * alone. `length`: from the grip to the muzzle (metres). `aim` 0-1: none of it.
   */
  carryGun(gun: THREE.Object3D, camera: THREE.Camera, length: number, aim: number): void {
    const { quaternion: view } = camera;
    const { short, long, from, to } = GUN_UP_TOUCH;
    this.touchUp = lerp(short, long, clamp((length - from) / (to - from), 0, 1));
    const up = this.cue.gunUp * (1 - aim);
    const alone = this.handShare * (1 - up) * (1 - aim);
    if (up + alone < 1e-3) return;
    const dropped = alone * (1 - this.onAim.value);
    _way.set(0, 1, 0).applyQuaternion(view);
    gun.position.addScaledVector(_way, -GUN_CARRY.down * up - GUN_CARRY.dip * alone);
    _way.set(0, 0, 1).applyQuaternion(view);
    gun.position.addScaledVector(_way, this.backFromWall(gun, camera, length, up) * up);
    _quat.setFromAxisAngle(_way, GUN_CARRY.roll * up - GUN_CARRY.aloneRoll * dropped);
    gun.quaternion.premultiply(_quat);
    _way.set(1, 0, 0).applyQuaternion(view);
    gun.position.addScaledVector(_way, GUN_CARRY.right * up);
    _quat.setFromAxisAngle(_way, GUN_CARRY.tilt * up - GUN_CARRY.aloneTilt * dropped);
    gun.quaternion.premultiply(_quat);
  }

  /**
   * First person: how much of the pull that brings the gun within both arms' reach is left.
   * Upright beside the shoulder at a wall it needs none.
   * One on its way down to be put away (`lowered` 0-1) is out of the picture: over a block,
   * where his shoulders are low and behind him, it would only fly back past his ribs.
   */
  reachPull(lowered: number): number {
    const { gunUp, tuck, climb } = this.cue;
    const low = smoothstep(lowered);
    return (1 - this.handShare) * (1 - gunUp * (1 - low)) * (1 - low * Math.min(1, Math.max(tuck, climb)));
  }

  /**
   * From outside, in a climb the gun beside the shoulder would take the right wrist through the
   * joint, and the arm would fold up and come out on the other side at once. This brings the gun
   * so far ahead that the wrist passes in front of it. Returns whether it moved.
   */
  clearShoulder(gun: THREE.Object3D, arm: ArmChain | null, wrist: THREE.Vector3): boolean {
    const { gunUp, tuck, climb } = this.cue;
    const share = smoothstep(Math.max(gunUp, tuck, climb) * 2);
    if (share === 0 || !arm) return false;
    _d.subVectors(wrist, _shoulder.setFromMatrixPosition(arm.upper.matrixWorld));
    _way.set(-this.sin, 0, -this.cos);
    const ahead = _d.dot(_way);
    const beside = Math.sqrt(Math.max(0, _d.lengthSq() - ahead * ahead));
    const { least, near, far } = PAST_SHOULDER;
    const move = share * (1 - smoothstep((beside - near) / (far - near))) * Math.max(0, least - ahead);
    if (move === 0) return false;
    gun.position.addScaledVector(_way, move);
    return true;
  }

  /**
   * And how much of the slide for all that a reload does on the gun: the magazine of one that
   * points up is far ahead, and pulled back for it the gun would go out behind the eye.
   */
  get reloadRoom(): number {
    return (1 - this.cue.gunUp) ** 3;
  }

  private get freeBackSeconds(): number {
    return this.view!.thrownS < THROWN_SECONDS ? THROWN_BACK_SECONDS : FREE_BACK_SECONDS;
  }

  /** Decides what the hand does; where it is comes with `placeLeftHand`. */
  private planHand(view: MovementView, busy: boolean, dt: number): void {
    const { hand, edge } = this;
    const { over, wall } = view;
    const climbs = wall.touching && wall.canClimb && (wall.climbing || wall.ageS > 0.06);
    if (climbs && !over.active) {
      // The edge he is on his way up to: MovementSim takes it over from here with the same one.
      edge.x = wall.x;
      edge.y = wall.y;
      edge.z = wall.z;
      edge.nx = wall.nx;
      edge.nz = wall.nz;
      edge.left = wall.edge.left;
      edge.right = wall.edge.right;
      edge.depth = wall.edge.depth;
      edge.pull = 1;
    }
    if (hand.phase === "none") {
      const wants = !busy && !hand.spent && (over.active ? edge.y - edge.from > HAND_FROM || edge.pull > 0 : climbs);
      if (wants && this.handFits()) this.chooseSpot();
    }
    if (hand.phase === "none") {
      if (!over.active && !climbs) hand.spent = false;
      return;
    }
    if (hand.phase === "back") {
      hand.leftFor += dt;
      hand.t = Math.max(0, hand.t - dt / hand.seconds);
      if (hand.t === 0) hand.phase = "none";
      return;
    }
    const on = over.active || climbs;
    if (busy || !(on || (this.reaching && (this.falling || view.grounded)))) {
      this.letGo(hand, this.handShare, busy ? HURRY_BACK_SECONDS : BACK_SECONDS);
      return;
    }
    if (hand.phase === "reach" && this.reaching) hand.t = Math.min(1, hand.t + dt / hand.seconds);
  }

  /** The arm has been told to go: it was close enough to. */
  private reaching = false;

  private handFits(): boolean {
    const { edge } = this;
    const angle = Math.atan2(this.toLeft(-edge.nx, -edge.nz), this.toFront(-edge.nx, -edge.nz));
    return angle > HAND_FROM_ANGLE && angle < HAND_TO_ANGLE;
  }

  private chooseSpot(): void {
    const { hand, edge } = this;
    const wide = this.view!.over.active ? lerp(HAND_LEFT, HAND_LEFT_PULL, edge.pull) : HAND_LEFT_PULL;
    const left = clamp(wide, -edge.right + END_ROOM, Math.max(-edge.right + END_ROOM, edge.left - END_ROOM));
    const inside = Math.min(HAND_IN, edge.depth / 2);
    // Seen by who comes at the face, his left is (-nz, nx).
    hand.spot.set(edge.x - edge.nz * left - edge.nx * inside, edge.y, edge.z + edge.nx * left - edge.nz * inside);
    hand.phase = "reach";
    hand.t = 0;
    hand.over.begin();
    hand.spent = true;
    this.reaching = false;
  }

  /** `share`: how far off the gun (or off its place at the ribs) the hand is now. */
  private letGo(hand: Hand, share: number, seconds: number): void {
    hand.from = share;
    if (hand.t === 0 || hand.from === 0) {
      hand.phase = "none";
      hand.t = 0;
      return;
    }
    hand.phase = "back";
    hand.t = 1;
    hand.over.begin();
    hand.seconds = Math.max(HURRY_BACK_SECONDS / 2, seconds * hand.from);
    // Its last place is a frame old: it goes on from there without a stop.
    hand.leftFor = this.dt;
  }

  /**
   * Takes the left hand off the gun and onto the edge: `targets` has where the gun wants
   * it and leaves with where it goes. Before the arms are solved, with their matrices current.
   */
  placeLeftHand(skeleton: StanceSkeleton, targets: GunHandTargets, scale: number): void {
    const { hand, view } = this;
    const chain = skeleton.left;
    if (hand.phase === "none" || !chain || !view) {
      this.handShare = this.hook = 0;
      return;
    }
    _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
    if (hand.phase !== "back") {
      const reach = (chain.foreOffset + chain.handOffset) * chain.upper.matrixWorld.getMaxScaleOnAxis();
      const hook = this.handOnEdge(chain, _shoulder, scale, _plant, _quat);
      if (hand.phase === "reach" && !this.reaching) this.setOff(_plant, _shoulder, reach, view, targets.leftWrist, hook);
      const far = _plant.distanceTo(_shoulder) / reach;
      const nears = (_plant.x - _shoulder.x) * view.drawnVx + (_plant.y - _shoulder.y) * view.vy + (_plant.z - _shoulder.z) * view.drawnVz;
      if (hand.t === 1 && far <= HOLD_SHARE) hand.phase = "hold";
      // Held once, it lets go when the arm runs out; on the way there only when the edge goes away again.
      if (hand.t === 1 && far > HOLD_SHARE && (hand.phase === "hold" || nears <= 0)) {
        this.letGo(hand, this.handShare, BACK_SECONDS);
      } else {
        this.hook = hook;
        if (far > HOLD_SHARE) _plant.sub(_shoulder).multiplyScalar(HOLD_SHARE / far).add(_shoulder);
        hand.leftSpeed.set(-this.toLeft(view.drawnVx, view.drawnVz), -view.vy, -this.toFront(view.drawnVx, view.drawnVz));
      }
    }
    const gone = smoothstep(hand.t);
    // Up to an edge over him it goes round his face first, and along the line later.
    const share = hand.phase === "reach" ? gone ** (1 + this.hook) : gone;
    if (hand.phase === "back") {
      this.whereLeft(hand, _shoulder, _plant, _quat);
      this.hook *= share;
    }
    this.handShare = hand.phase === "back" ? share * hand.from : share;
    if (!targets.hasLeft) {
      targets.leftWrist.copy(_plant);
      targets.leftQuat.copy(_quat);
    }
    if (hand.phase === "back" && hand.t === 1) {
      const least = this.armsFree ? this.freeBackSeconds * hand.from : 0;
      hand.seconds = Math.max(hand.seconds, least, targets.leftWrist.distanceTo(_plant) * HAND_PACE * 1.2);
    }
    const bow = hand.phase === "reach" ? Math.sin(Math.PI * gone) : 0;
    targets.leftWrist.lerp(_plant, share);
    // Up to an edge over him it leaves the gun low and goes round his face, not through the view.
    targets.leftWrist.y += lerp(REACH_LIFT, -REACH_UNDER * (1 - share), this.hook) * bow;
    targets.leftWrist.x -= this.cos * REACH_ROUND * bow * this.hook;
    targets.leftWrist.z += this.sin * REACH_ROUND * bow * this.hook;
    // The palm turns down early.
    hand.over.turn(targets.leftQuat, _quat, hand.phase === "reach" ? smoothstep(hand.t * PALM_AHEAD) : share);
    targets.leftPivot.copy(targets.leftWrist);
    if (share > 0.02) targets.leftComfort = false;
    targets.hasLeft = true;
    this.wrist.copy(targets.leftWrist);
    if (hand.phase !== "back") {
      this.toBody(targets.leftWrist, _shoulder, hand.left);
      hand.leftQuat.copy(this.unturned(targets.leftQuat));
    }
  }

  /** Where a hand on its way home let go, seen from the shoulder now, and a little on with the block. */
  private whereLeft(hand: Hand, shoulder: THREE.Vector3, wrist: THREE.Vector3, quat: THREE.Quaternion): void {
    const drift = hand.from * DRIFT_SECONDS * (1 - Math.exp(-hand.leftFor / DRIFT_SECONDS));
    _way.copy(hand.left).addScaledVector(hand.leftSpeed, drift);
    this.toWorldWay(_way.x, _way.y, _way.z, wrist);
    wrist.add(shoulder);
    quat.setFromAxisAngle(_n.set(0, 1, 0), this.yaw).multiply(hand.leftQuat);
  }

  /**
   * Whether it is time to go, and how long the way from `from` takes: the hand is to be there when
   * the arm is long enough, or as soon after as a hand can.
   */
  private setOff(
    plant: THREE.Vector3, shoulder: THREE.Vector3, reach: number, view: MovementView, from: THREE.Vector3, hook: number,
  ): void {
    const x = plant.x - shoulder.x;
    const y = plant.y - shoulder.y;
    const z = plant.z - shoulder.z;
    const grab = reach * GRAB_SHARE;
    let gap = Math.sqrt(x * x + y * y + z * z) - grab;
    let wait = 0;
    if (gap > 0) {
      let speed = (x * view.drawnVx + y * view.vy + z * view.drawnVz) / (gap + grab);
      const { over } = view;
      if (over.active && this.edge.pull < 0.5) {
        // Run past from above: only the way along the ground is left when he is up there.
        const flat = Math.hypot(x, z);
        gap = flat - Math.sqrt(Math.max(0, grab * grab - SHOULDER_OVER_TOP * SHOULDER_OVER_TOP));
        speed = (x * view.drawnVx + z * view.drawnVz) / Math.max(1e-3, flat);
      }
      if (speed <= 0.2) return;
      wait = gap / speed;
      if (wait > REACH_MOST) return;
    }
    let seconds = Math.max(REACH_LEAST, wait);
    const hold = reach * HOLD_SHARE;
    // Pulled up to, the edge comes down to his shoulder and he hardly nearer; else it goes by as he moves.
    const pulls = view.over.active && this.edge.pull >= 0.5;
    for (let pass = 0; pass < 2; pass += 1) {
      // Where the edge is, seen from the shoulder, when the hand gets there.
      if (pulls) _way.set(x, Math.min(y, 0), z);
      else _way.set(x - view.drawnVx * seconds, y - view.vy * seconds, z - view.drawnVz * seconds);
      const far = _way.length();
      // Too late for an edge he runs over: the hand stays on the gun.
      if (far > hold && view.over.active && !pulls) return;
      if (far > hold) _way.multiplyScalar(hold / far);
      const way = _way.add(shoulder).distanceTo(from) + hook * REACH_ROUND * 1.4;
      seconds = Math.max(seconds, way * HAND_PACE);
    }
    this.hand.seconds = seconds;
    this.reaching = true;
  }

  /**
   * The hand on its spot: flat on the top while the shoulder is over it, hooked over the
   * edge while he hangs below. Returns how much it hooks (0-1).
   */
  private handOnEdge(chain: ArmChain, shoulder: THREE.Vector3, scale: number, wrist: THREE.Vector3, quat: THREE.Quaternion, shift = 0): number {
    const { edge } = this;
    const spot = _spot.copy(this.hand.spot);
    // Along the edge to the left.
    spot.x -= edge.nz * shift;
    spot.z += edge.nx * shift;
    const hook = smoothstep((spot.y - shoulder.y + 0.3) / 0.4);
    // Fingers ahead over the block and a little out to the left.
    const out = chain.sign * 0.38;
    _d.set(-edge.nx * 0.92 - edge.nz * out, 0, -edge.nz * 0.92 + edge.nx * out).normalize();
    palmQuaternion(chain, _d, DOWN, _press);
    const along = PALM_CONTACT_ALONG_FINGERS * scale;
    const off = PALM_CONTACT_OFF_PALM * scale;
    wrist.copy(spot).addScaledVector(_d, -along * 0.6);
    wrist.y += off + 0.012;
    quat.copy(_press);
    if (hook > 0) {
      // Fingers up over the edge, the palm on the face.
      _d.set(-edge.nx * 0.2, 1, -edge.nz * 0.2).normalize();
      _n.set(-edge.nx, -0.1, -edge.nz).normalize();
      palmQuaternion(chain, _d, _n, _hang);
      const inside = Math.min(HAND_IN, edge.depth / 2);
      _contact.set(spot.x + edge.nx * (inside + off + 0.012), spot.y - along * 1.1, spot.z + edge.nz * (inside + off + 0.012));
      wrist.lerp(_contact, hook);
      quat.slerp(_hang, hook);
    }
    return hook;
  }

  // ── Empty hands ──

  /**
   * With nothing in the hands the body motion has the arms; this takes the left hand to the
   * edge as above, and both when he pulls himself up. The arms' matrices have to be current.
   */
  placeFreeArms(skeleton: StanceSkeleton, targets: GunHandTargets, scale: number, rightHolds = false): void {
    const { left, right } = skeleton;
    if (!left || !right || !this.view) return;
    // An arm that is where the body motion has it sets off from there, not from the turn its forearm had last.
    if (!this.wasSolved || (this.handShare === 0 && this.kept.left.turned >= 1 && this.held === null)) releaseArm(left);
    else stepArmTwist(left, this.dt);
    if (!this.wasSolved || (this.right.t === 0 && this.kept.right.turned >= 1 && this.held === null)) releaseArm(right);
    else stepArmTwist(right, this.dt);
    left.hand.matrixWorld.decompose(targets.leftWrist, targets.leftQuat, _way);
    right.hand.matrixWorld.decompose(targets.rightWrist, targets.rightQuat, _way);
    targets.hasLeft = true;
    this.armsFree = true;
    this.placeLeftHand(skeleton, targets, scale);
    // With a knife in it, it does no work on an edge, as with a gun.
    if (!rightHolds || this.right.t > 0) this.placeRightHand(right, targets, scale, rightHolds);
    if (this.handShare > 0) {
      this.toWorldWay(0.5, -0.75, -0.45, _pole);
      solveArmIK(left, targets.leftWrist, targets.leftQuat, _pole, 1, 1 - this.handShare);
    }
    if (this.right.t > 0) {
      this.toWorldWay(-0.5, -0.75, -0.45, _pole);
      solveArmIK(right, targets.rightWrist, targets.rightQuat, _pole, 1, 1 - smoothstep(this.right.t));
    }
  }

  /**
   * After the arms are solved, to `held`: a gun, or null for the free arms above. When that
   * changes, both hands go there from where they were. First person, they are seen from `eye`, and
   * the shoulders turn to a gun at once; from outside they stay with the shoulders (null).
   * `carried`: the hands bring or fetch a gun (gun-draw.ts) and have their own way. Cut short by V, they go on from there.
   */
  keepHands(skeleton: StanceSkeleton, held: object | null, eye: THREE.Vector3 | null, carried = false): void {
    const swapped = this.wasSolved && (held !== this.held || this.wasCarried) && !carried;
    this.wasCarried = carried;
    if (carried) {
      const { left, right } = this.kept;
      left.t = left.turned = right.t = right.turned = 1;
    }
    this.held = held;
    this.solved = true;
    if (swapped && held === null) {
      this.emptiedFor = 0;
      this.emptiedUp = smoothstep(this.cue.gunUp * 2.5 - 0.5);
    } else this.emptiedFor += this.dt;
    const letGo = this.taken.on && eye !== null && !this.keptFromEye;
    this.taken.on = false;
    if (letGo) {
      this.kept.left.fromFeet.copy(this.taken.fromFeet);
      this.kept.left.quat.copy(this.taken.quat);
    }
    // (On the edge the left one stays where it is, whatever the other holds.)
    this.keepHand(skeleton.left, this.kept.left, (swapped || letGo) && this.hand.phase !== "hold", eye);
    this.keepHand(skeleton.right, this.kept.right, swapped, eye);
    this.keptFromEye = eye !== null;
  }

  /** After `keepHands`: the left hand was at the knife's sheath instead. On V it goes on from there. */
  leftTaken(skeleton: StanceSkeleton): void {
    if (!skeleton.left) return;
    skeleton.left.hand.matrixWorld.decompose(_plant, _quat, _way);
    this.toBody(_plant, this.at, this.taken.fromFeet);
    this.taken.quat.copy(this.unturned(_quat));
    this.taken.on = true;
  }

  private keepHand(chain: ArmChain | null, kept: KeptHand, swapped: boolean, eye: THREE.Vector3 | null): void {
    if (!chain) return;
    if (eye) _shoulder.copy(eye);
    else _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
    chain.hand.matrixWorld.decompose(_plant, _quat, _way);
    this.toWorldWay(kept.place.x, kept.place.y, kept.place.z, _spot);
    _spot.add(_shoulder);
    if (this.keptFromEye !== (eye !== null)) {
      // V on the way: from where it was, seen from the player.
      this.toWorldWay(kept.fromFeet.x, kept.fromFeet.y, kept.fromFeet.z, _spot);
      _spot.add(this.at);
    }
    if (swapped) {
      kept.t = kept.turned = 0;
      kept.seconds = _spot.distanceTo(_plant) * HAND_PACE;
      _press.setFromAxisAngle(_n.set(0, 1, 0), this.yaw).multiply(kept.quat);
      kept.turnSeconds = Math.max(kept.seconds, _press.angleTo(_quat) * HAND_TURN_PACE);
    }
    if (Math.min(kept.t, kept.turned) < 1 && this.wasSolved) {
      // This frame's part of what was left of the way.
      const goes = this.partOfWay(kept.t, kept.seconds);
      const part = this.partOfWay(kept.turned, kept.turnSeconds);
      kept.t = this.onWay(kept.t, kept.seconds);
      kept.turned = this.onWay(kept.turned, kept.turnSeconds);
      // Not through its own shoulder: near the joint a few centimetres would throw the whole arm round.
      _joint.setFromMatrixPosition(chain.upper.matrixWorld);
      _from.subVectors(_spot, _joint);
      _way.subVectors(_plant, _joint);
      const round = roundShare(nearest(_from, _way));
      _plant.lerpVectors(_spot, _plant, goes);
      if (round > 0) _plant.lerp(goRound(_from, _way, goes, _round).add(_joint), round);
      _press.setFromAxisAngle(_n.set(0, 1, 0), this.yaw).multiply(kept.quat);
      // (Not `slerpQuaternions` into `_quat`: it writes the start over the end first.)
      _quat.slerp(_press, 1 - part);
      if (Math.min(goes, part) < 1) solveArmIK(chain, _plant, _quat, DOWN, 1, 1);
    } else kept.t = kept.turned = 1;
    this.toBody(_plant, _shoulder, kept.place);
    this.toBody(_plant, this.at, kept.fromFeet);
    kept.quat.copy(this.unturned(_quat));
  }

  /** Where a way of `seconds` that is at `t` (0-1) is after this frame ... */
  private onWay(t: number, seconds: number): number {
    return Math.min(1, t + this.dt / Math.max(1e-4, seconds));
  }

  /** ... and how much of what was left of it that is (0-1). */
  private partOfWay(t: number, seconds: number): number {
    return t < 1 ? 1 - (1 - smoothstep(this.onWay(t, seconds))) / (1 - smoothstep(t)) : 1;
  }

  /** The right hand's time; with a gun in it, it has no way of its own. */
  private stepRight(dt: number): void {
    const { right } = this;
    if (!this.armsFree) {
      right.phase = "none";
      right.t = 0;
    }
    this.armsFree = false;
    if (right.phase === "back") {
      right.leftFor += dt;
      right.t = Math.max(0, right.t - dt / right.seconds);
      if (right.t === 0) right.phase = "none";
    } else if (right.phase !== "none") {
      right.t = Math.min(1, right.t + dt / right.seconds);
      if (right.t === 1) right.phase = "hold";
    }
  }

  /** The right hand beside the left while he pulls himself up. `targets` has its place at the ribs and leaves with where it goes. */
  private placeRightHand(chain: ArmChain, targets: GunHandTargets, scale: number, holds: boolean): void {
    const { hand, right, edge } = this;
    const { rightWrist, rightQuat } = targets;
    _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
    const pulls = !holds && (hand.phase === "hold" || (hand.phase === "reach" && this.reaching)) && edge.pull > 0;
    if (right.phase === "none") {
      if (!pulls) return;
      right.phase = "reach";
      right.over.begin();
      right.seconds = Math.max(RIGHT_REACH_LEAST, hand.seconds);
      this.rightPull = edge.pull;
      this.toBody(rightWrist, _shoulder, right.left);
    } else if (right.phase !== "back" && !pulls) {
      this.letGo(right, smoothstep(right.t) * this.rightPull, this.freeBackSeconds);
    }
    if (right.t === 0) return;
    const share = smoothstep(right.t);
    if (right.phase === "back") {
      this.whereLeft(right, _shoulder, _plant, _quat);
      rightWrist.lerp(_plant, share);
      right.over.turn(rightQuat, _quat, share);
      return;
    }
    const hook = this.handOnEdge(chain, _shoulder, scale, _plant, _quat, Math.max(-HAND_LEFT_PULL * 2, -edge.right + END_ROOM - HAND_LEFT_PULL));
    rightWrist.lerp(_plant, share * this.rightPull);
    right.over.turn(rightQuat, _quat, share * this.rightPull);
    // Round his face, as the left one.
    const bow = Math.sin(Math.PI * share) * hook * this.rightPull * REACH_ROUND;
    rightWrist.x += this.cos * bow;
    rightWrist.z -= this.sin * bow;
    _way.copy(right.left);
    this.toBody(rightWrist, _shoulder, right.left);
    if (this.dt > 0) right.leftSpeed.subVectors(right.left, _way).divideScalar(this.dt);
    right.leftQuat.copy(this.unturned(rightQuat));
  }

  // ── World and body frame ──

  private toLeft(x: number, z: number): number {
    return z * this.sin - x * this.cos;
  }

  private toFront(x: number, z: number): number {
    return -x * this.sin - z * this.cos;
  }

  /** A direction of the body frame (left, up, front) in the world. */
  private toWorldWay(left: number, up: number, front: number, out: THREE.Vector3): void {
    const { sin, cos } = this;
    out.set(-left * cos - front * sin, up, left * sin - front * cos);
  }

  /** From a place in the world, in the body frame. */
  private toBody(world: THREE.Vector3, from: THREE.Vector3, out: THREE.Vector3): void {
    const x = world.x - from.x;
    const z = world.z - from.z;
    out.set(this.toLeft(x, z), world.y - from.y, this.toFront(x, z));
  }

  /** A turn in the world as it is from the way he looks. */
  private unturned(quat: THREE.Quaternion): THREE.Quaternion {
    return _chest.setFromAxisAngle(_n.set(0, 1, 0), -this.yaw).multiply(quat);
  }
}
