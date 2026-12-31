import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import type { KnifeStance } from "../../melee/knife-stance";
import type { KnifeView } from "../../melee/knife-state";
import type { MeleeRest, Place } from "../../weapons/melee-looks";
import { type Flowing, KnifeFlow } from "./knife-flow";
import { type KnifePose, turnTo } from "./knife-pose";
import type { StanceSkeleton } from "./weapon-stance";

/**
 * How both hands are while the knife is only carried: at rest, in a run, in a crouch, in a slide and in the air, each a pose of
 * its own that is alive. Between two of them the hands go fast and then stand: down out of his picture and up again on the
 * other side where they cross. In a run the fist turns over and is low and ready, the claw ahead. While he plays with the knife
 * only the left hand is carried on, and `moving` tells the tricks what his feet do.
 *
 * Whatever takes over from whatever goes on from its place and at its pace (`KnifeFlow`), and all the rest is worked out from
 * the time: the same at every frame rate, and cut anywhere.
 */
const { clamp, lerp } = THREE.MathUtils;
const TURN = Math.PI * 2;

/** The right hand, told by the knife in its fist: [right, up, back] from his eye, metres. */
type Fist = {
  /** The middle of the grip. */
  at: Place;
  /** Along the grip, from the ring to the claw; and where the knuckles look, which is where the claw bends to. */
  grip: Place;
  knuckles: Place;
  /** Which way the elbow goes and how much of that; before his own eyes, by `arm`, the forearm comes from exactly `fore`. */
  elbow: Place;
  pulls: number;
  fore: Place;
  arm: number;
  /** 0-1: the shoulder comes ahead for it. */
  lead: number;
};
/** The left one: [out to his left, up, ahead], as `KnifePose.left`. */
type Palm = { at: Place; knuckles: Place; palm: Place; elbow: Place; weight: number; spread: number; shut: number; lead: number };
type Hands = { right: Fist; left: Palm };
/** Before his own eyes, and as others see it. */
type Pose = { own: Hands; seen: Hands };
export type Station = "stand" | "run" | "crouch" | "slide" | "air";

const fist = (at: Place, grip: Place, knuckles: Place, more: Partial<Fist> = {}): Fist =>
  ({ at, grip, knuckles, elbow: [0.35, -0.9, 0.1], pulls: 0, fore: [0.4, -0.7, 0.6], arm: 0, lead: 0, ...more });
const palm = (at: Place, knuckles: Place, looks: Place, more: Partial<Palm> = {}): Palm =>
  ({ at, knuckles, palm: looks, elbow: [0.5, -0.86, -0.1], weight: 1, spread: 1, shut: 0, lead: 0, ...more });

export const CARRY = {
  poses: {
    // (Before his own eyes the right hand's place at rest is the look's own.)
    stand: {
      own: { right: fist([0.1, -0.102, -0.29], [0.83, 0.47, -0.31], [-0.55, 0.56, -0.62]), left: palm([0.15, -0.165, 0.3], [-0.25, 0.42, 0.87], [-0.3, -0.92, 0.25]) },
      seen: { right: fist([0.18, -0.235, -0.235], [0.82, 0.46, -0.33], [-0.52, 0.37, -0.77]), left: palm([0.17, -0.37, 0.2], [-0.35, 0.42, 0.84], [-0.75, -0.62, 0.1], { elbow: [0.45, -0.75, -0.5] }) },
    },
    // (Low and ready: tipped over ahead, the claw under the fist looks ahead and to the left.)
    run: {
      own: { right: fist([0.16, -0.11, -0.35], [-0.5, -0.65, -0.57], [-0.64, 0.73, -0.25]), left: palm([0.17, -0.24, 0.4], [-0.15, 0.78, 0.6], [-0.25, -0.5, 0.8]) },
      seen: { right: fist([0.27, -0.28, -0.1], [-0.6, -0.7, -0.4], [-0.3, 0.6, -0.7]), left: palm([0.17, -0.3, 0.3], [-0.15, 0.78, 0.6], [-0.25, -0.5, 0.8], { weight: 0 }) },
    },
    crouch: {
      own: {
        right: fist([-0.085, -0.094, -0.285], [0.72, 0.58, -0.38], [-0.58, 0.6, -0.55], { fore: [0.8, -0.42, 0.45], arm: 1, lead: 1 }),
        left: palm([-0.055, -0.2, 0.34], [-0.42, 0.78, 0.45], [-0.35, -0.6, 0.7], { lead: 1 }),
      },
      seen: {
        right: fist([-0.03, -0.24, -0.235], [0.75, 0.53, -0.4], [-0.47, 0.51, -0.72], { lead: 1 }),
        left: palm([-0.08, -0.37, 0.28], [-0.42, 0.78, 0.45], [-0.35, -0.6, 0.7], { lead: 1 }),
      },
    },
    slide: {
      own: {
        // (Crossed as in a crouch. The others see the left hand on the ground.)
        right: fist([-0.1, -0.1, -0.285], [0.7, 0.62, -0.36], [-0.6, 0.57, -0.56], { fore: [0.8, -0.42, 0.45], arm: 1, lead: 1 }),
        left: palm([-0.075, -0.18, 0.35], [-0.5, 0.76, 0.42], [-0.3, -0.58, 0.76], { lead: 1 }),
      },
      seen: {
        right: fist([0.03, -0.19, -0.2], [0.81, 0.01, -0.59], [-0.34, 0.61, -0.7], { lead: 1 }),
        left: palm([0.4, -0.5, -0.1], [0.75, -0.1, -0.6], [0, -1, 0], { elbow: [0.6, 0.2, -0.8] }),
      },
    },
    air: {
      own: { right: fist([0.165, -0.095, -0.36], [0.65, 0.65, -0.38], [-0.56, 0.52, -0.64]), left: palm([0.21, -0.2, 0.4], [-0.05, 0.72, 0.68], [-0.35, -0.66, 0.6]) },
      seen: { right: fist([0.3, -0.1, -0.2], [0.7, 0.6, -0.37], [-0.49, 0.5, -0.71]), left: palm([0.42, -0.14, 0.14], [0.45, 0.6, 0.6], [-0.2, -0.8, 0.5]) },
    },
  } satisfies Record<Station, Pose>,
  /** How fast the hands take the next one (gone after about 5 / so many seconds), and how deep they go on the way: right, left (metres), and for how long (seconds). */
  ways: {
    cross: { pace: 24, dips: [0.17, 0.2], takes: 0.25, low: 0.4 },
    turn: { pace: 26, dips: [-0.02, 0], takes: 0.2, low: 0.4 },
    push: { pace: 24, dips: [0.17, 0.2], takes: 0.27, low: 0.4 },
    settle: { pace: 18, dips: [0, 0], takes: 0.2, low: 0.4 },
    rise: { pace: 20, dips: [0, 0], takes: 0.2, low: 0.4 },
    land: { pace: 20, dips: [0, 0], takes: 0.2, low: 0.4 },
  },
  /** The breath and the drift of the wrist, metres and radians. */
  calm: { breath: 0.0035, sway: 0.0025, roll: 0.026, tip: 0.018 },
  /** Two steps: up and down, to the side, ahead and back (metres), and how the fist rolls (radians). `left`: how the other one swings. */
  jog: { up: 0.007, side: 0.006, ahead: 0.008, roll: 0.06, left: { up: 0.016, ahead: 0.02 } },
  run: { up: 0.014, side: 0.01, ahead: 0.018, roll: 0.07, left: { up: 0.125, ahead: 0.09, in: 0.05 } },
  /** From outside the arm goes along more. */
  runSeen: { up: 0.05, side: 0.012, ahead: 0.12, roll: 0.1 },
  /** Both hands ahead as he goes down into a slide, and together and low as his feet come down (metres, seconds). */
  push: { ahead: 0.09, takes: 0.28, low: 0.35 },
  land: { down: 0.085, in: 0.045, ahead: 0.02, takes: 0.34, low: 0.3, at: 7 },
  /** Along the ground the fist trembles and the claw comes over to the front (metres, radians, seconds). */
  rides: { trembles: 0.0028, roll: 0.012, over: 0.16, comes: 0.5 },
  /** From outside there is no edge of a picture to go under: so much of the way down between two poses, the left hand under the right one. */
  seenDips: [0.2, 0.5],
  /** They hang back in a jump and a fall (metres for each m/s, at most). */
  hangs: { share: 0.007, most: 0.045 },
};
type Way = keyof typeof CARRY.ways;

/** As others see him: how much of a look up or down his hands go along with, about his neck; and nearer to him at a wall and over an edge. */
const SEEN = { tilts: 0.5, neck: [0.1, -0.2, 0.05], atWall: [0.03, -0.05, 0.13], tuck: [0.03, 0.04, 0.1] } as const;
/** In a slide, from his left shoulder: out and back, and the wrist over the ground (metres). Up to `bends` of its length the arm goes there as it likes. */
const GROUND = { out: 0.15, back: 0.12, up: 0.085, bends: 0.8 };
/** Off the ground for longer than this, or going up, he is in the air (seconds, m/s). */
const AIR = { after: 0.09, rises: 1.2 };
/** On Classic nobody counts his steps: two of them (seconds). */
const CLASSIC_STRIDE = 0.68;
/** Steps count from here to there (m/s), and how fast they come and go (seconds). */
const STEPS = { from: 0.6, to: 4.2, seconds: 0.09 };

/** What the carrying has to know of him. */
export type Carrying = {
  readonly turn: THREE.Quaternion;
  readonly eye: THREE.Vector3;
  own: number;
  nowMs: number;
  dt: number;
  softView: boolean;
  tuck: number;
  atWall: number;
  scale: number;
  stance: KnifeStance;
  doing: KnifeView;
};

/** What his feet do to a hand: right, up, back (metres), and how it rolls and tips (radians). */
type Moved = { readonly at: THREE.Vector3; roll: number; tip: number };
const createMoved = (): Moved => ({ at: new THREE.Vector3(), roll: 0, tip: 0 });
/** The same going over softly from one way he goes to the next, and which one that is. */
export type Moving = Moved & { goes: Station };
/** How fast it goes over (as `ways`). */
const MOVES_ON = 26;
/** Of him, and of each hand: the station it is at, the way it came there, and since when (seconds). */
type Stage = { station: Station; way: Way; since: number };
const createStage = (): Stage => ({ station: "stand", way: "rise", since: 1 });

const OF_RIGHT = ["pulls", "arm", "lead"] as const;
const OF_PALM = ["weight", "spread", "shut"] as const;
const OF_LEFT = [...OF_PALM, "leftLead"] as const;
type Numbers = Record<(typeof OF_RIGHT)[number] | (typeof OF_LEFT)[number], number>;
const noNumbers = (): Numbers => ({ pulls: 0, arm: 0, lead: 0, weight: 0, spread: 0, shut: 0, leftLead: 0 });
const createFlowing = (): Flowing => ({ wrist: new THREE.Vector3(), quat: new THREE.Quaternion(), inHand: new THREE.Vector3(), inHandTurn: new THREE.Quaternion() });

const RIGHT = new THREE.Vector3(1, 0, 0);
const BACK = new THREE.Vector3(0, 0, 1);
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _tilt = new THREE.Quaternion();
const _basis = new THREE.Matrix4();

/** 0, up to 1 at the share `low` of its time and down to 0 again, without a corner anywhere. */
const swell = (s: number, takes: number, low: number) => {
  const t = s / takes;
  if (t <= 0 || t >= 1) return 0;
  return t < low ? Math.sin((Math.PI / 2) * (t / low)) ** 2 : Math.cos((Math.PI / 2) * ((t - low) / (1 - low))) ** 2;
};

export class KnifeCarry {
  /** For whoever plays with the knife meanwhile. */
  readonly moving: Moving = { ...createMoved(), goes: "stand" };
  private readonly moved = createMoved();
  private readonly movedOff = createMoved();
  private readonly he = createStage();
  private readonly fist = createStage();
  private readonly other = createStage();
  private readonly right = createFlowing();
  private readonly left = createFlowing();
  private readonly hands = [this.right, this.left] as const;
  private readonly rightFlow = new KnifeFlow();
  private readonly leftFlow = new KnifeFlow();
  /** The elbows, and how all of it was in the last frame. */
  private readonly poles = createFlowing();
  private readonly poleFlow = new KnifeFlow();
  private readonly numbers = noNumbers();
  private readonly off = noNumbers();
  private readonly last = noNumbers();
  private fresh = true;
  private walks = 0;
  private stride = 0;

  reset(): void {
    this.fresh = true;
  }

  /** Writes how both hands are into `out`. `rest`: the look's own place at rest; `down` in the frame of his aim. */
  pose(body: Readonly<Carrying>, rest: Readonly<MeleeRest>, down: Readonly<THREE.Vector3>, skeleton: StanceSkeleton, out: KnifePose): void {
    const { stance, own, dt, doing } = body;
    const { he, fist, other } = this;
    // The tricks and the draw are told from the rest. The left hand does not wait for a knife that is only looked at.
    const plays = doing.doing === "looking";
    const goes = this.choose(stance);
    const rests = plays || doing.doing === "coming";
    this.moving.goes = goes;
    const begins = this.goTo(he, goes, dt) > 0;
    const right = this.goTo(fist, rests ? "stand" : goes, dt);
    // (It would lie crossed under the hand that plays.)
    const left = this.goTo(other, rests && !(plays && (goes === "run" || goes === "air" || (goes === "slide" && own < 0.5))) ? "stand" : goes, dt);
    if (this.fresh) {
      this.rightFlow.stop();
      this.leftFlow.stop();
      this.poleFlow.stop();
      this.walks = 0;
    }
    this.steps(body);

    this.aim(body, rest);
    this.enliven(body);
    this.moveOn(begins);
    if (own < 1) this.asSeen(body, down, skeleton);

    this.settle(OF_RIGHT, fist, right);
    this.settle(OF_LEFT, other, left);
    this.rightFlow.step(this.right, right, dt);
    this.leftFlow.step(this.left, left, dt);
    this.poleFlow.step(this.poles, right, dt);
    this.fresh = false;
    this.write(out);
  }

  /** How he goes. */
  private choose(stance: Readonly<KnifeStance>): Station {
    const { station } = this.he;
    if (stance.sliding) return "slide";
    if (stance.inAir && (station === "air" || stance.since.air > AIR.after || stance.verticalSpeed > AIR.rises)) return "air";
    if (stance.crouched) return "crouch";
    if (stance.inAir) return station;
    return stance.sprinting ? "run" : "stand";
  }

  /** The pace of the way there where one begins in this frame, else 0. */
  private goTo(stage: Stage, station: Station, dt: number): number {
    if (this.fresh) {
      stage.station = station;
      stage.since = 10;
      return 0;
    }
    if (dt <= 0) return 0;
    stage.since += dt;
    if (station === stage.station) return 0;
    stage.way = wayOf(stage.station, station);
    stage.since = 0;
    stage.station = station;
    return CARRY.ways[stage.way].pace;
  }

  /** Shares go over as softly as the hand they belong to. */
  private settle(keys: readonly (keyof Numbers)[], { way, since }: Readonly<Stage>, begins: number): void {
    const { off, last, numbers } = this;
    const gone = CARRY.ways[way].pace * since;
    const stays = gone > 12 ? 0 : (1 + gone) * Math.exp(-gone);
    for (const key of keys) {
      if (begins > 0) off[key] = last[key] - numbers[key];
      else if (this.fresh) off[key] = 0;
      last[key] = clamp(numbers[key] + off[key] * stays, 0, 1);
    }
  }

  private steps({ stance, softView, dt }: Readonly<Carrying>): void {
    this.stride = softView ? stance.stride : (this.stride + (stance.speed > STEPS.from ? dt / CLASSIC_STRIDE : 0)) % 1;
    const wants = stance.inAir || stance.sliding ? 0 : smoothstep((stance.speed - STEPS.from) / (STEPS.to - STEPS.from));
    this.walks += (wants - this.walks) * (this.fresh ? 1 : 1 - Math.exp(-dt / STEPS.seconds));
  }

  /** The pose itself. */
  private aim({ own }: Readonly<Carrying>, rest: Readonly<MeleeRest>): void {
    const { right, left, poles, numbers, fist: { station } } = this;
    const poses: Record<Station, Pose> = CARRY.poses;
    const his = poses[station].own.right;
    const theirs = poses[station].seen.right;
    const hisPalm = poses[this.other.station].own.left;
    const theirPalm = poses[this.other.station].seen.left;
    readFist(his, right, station === "stand" ? rest : null);
    if (own < 1) mixFist(right, theirs, 1 - own);
    left.wrist.fromArray(theirPalm.at).lerp(_v.fromArray(hisPalm.at), own);
    _x.fromArray(theirPalm.knuckles).lerp(_v.fromArray(hisPalm.knuckles), own);
    _y.fromArray(theirPalm.palm).lerp(_v.fromArray(hisPalm.palm), own);
    // (To his left, up, ahead: from here on both hands are told right, up, back.)
    left.wrist.set(-left.wrist.x, left.wrist.y, -left.wrist.z);
    turnPalm(_x.set(-_x.x, _x.y, -_x.z), _y.set(-_y.x, _y.y, -_y.z), left.quat);
    right.inHand.fromArray(theirs.fore).lerp(_v.fromArray(his.fore), own);
    poles.wrist.fromArray(theirs.elbow).lerp(_v.fromArray(his.elbow), own);
    left.inHand.fromArray(theirPalm.elbow).lerp(_v.fromArray(hisPalm.elbow), own);
    for (const key of OF_RIGHT) numbers[key] = lerp(theirs[key], his[key], own);
    for (const key of OF_PALM) numbers[key] = lerp(theirPalm[key], hisPalm[key], own);
    numbers.leftLead = lerp(theirPalm.lead, hisPalm.lead, own);
  }

  /** What his feet do to his hands, whatever these do: steps, the push into a slide and its shaking, a fall and the landing. */
  private move({ stance, own, nowMs }: Readonly<Carrying>): void {
    const { moved, he: { station, way, since }, walks } = this;
    const { jog, run, runSeen, push, land, rides } = CARRY;
    const { at } = moved;
    const s = nowMs / 1000;
    const runs = station === "run";
    const beat = Math.sin(TURN * this.stride);
    const swing = Math.cos(TURN * this.stride);
    const bob = Math.cos(2 * TURN * this.stride);
    // The right one is ahead as the left foot comes down, both are lowest with every foot.
    const seen = runs ? runSeen : jog;
    const his = runs ? run : jog;
    at.set(lerp(seen.side, his.side, own) * beat, lerp(seen.up, his.up, own) * (0.4 * swing - 0.6 * bob), -lerp(seen.ahead, his.ahead, own) * swing).multiplyScalar(walks);
    moved.roll = walks * lerp(seen.roll, his.roll, own) * beat;
    moved.tip = -walks * (runs ? 0.05 : 0.03) * bob;
    if (station === "slide") {
      if (way === "push") at.z -= push.ahead * swell(since, push.takes, push.low);
      const rough = 1 - Math.exp(-since / 0.1);
      at.y += rides.trembles * rough * (Math.sin(s * 47) + 0.6 * Math.sin(s * 71 + 1));
      at.x += rides.trembles * 0.6 * rough * Math.sin(s * 59 + 2);
      moved.roll += rides.roll * rough * Math.sin(s * 53) + rides.over * (1 - smoothstep(since / rides.comes));
    }
    if (station === "air") {
      const hung = hangsBack(stance);
      at.y += hung;
      moved.tip -= hung * 2.5;
    }
    const landed = lands(stance);
    at.x -= land.in * landed;
    at.y -= land.down * landed;
    at.z -= land.ahead * landed;
    moved.roll += 0.22 * landed;
  }

  /** The hand that is carried goes over from one to the next with its pose. For one that plays it has to be soft by itself. */
  private moveOn(begins: boolean): void {
    const { moving, moved, movedOff: off, he: { since } } = this;
    if (begins) {
      off.at.subVectors(moving.at, moved.at);
      off.roll = moving.roll - moved.roll;
      off.tip = moving.tip - moved.tip;
    }
    const gone = MOVES_ON * since;
    const stays = gone > 12 ? 0 : (1 + gone) * Math.exp(-gone);
    moving.at.copy(moved.at).addScaledVector(off.at, stays);
    moving.roll = moved.roll + off.roll * stays;
    moving.tip = moved.tip + off.tip * stays;
  }

  /** Breath, what his feet do, and the way down between two poses. */
  private enliven(body: Readonly<Carrying>): void {
    const { right, left, walks, moved, he, fist, other } = this;
    const { stance, own, nowMs } = body;
    const { calm, jog, run, push, land } = CARRY;
    this.move(body);
    const s = nowMs / 1000;
    const still = 1 - walks * 0.8;

    // Never frozen: three slow waves that do not meet.
    const breath = Math.sin(s * 1.75) * calm.breath * still;
    right.wrist.add(moved.at);
    right.wrist.y += breath;
    right.wrist.x += Math.sin(s * 1.13 + 1) * calm.sway * still;
    left.wrist.y += breath * 1.4 + Math.sin(s * 1.31 + 2) * calm.sway * still;
    left.wrist.x += Math.sin(s * 0.97) * calm.sway * still;
    const roll = moved.roll + Math.sin(s * 1.37) * calm.roll * still;
    const tip = moved.tip + Math.sin(s * 1.05 + 0.6) * calm.tip * still;

    const swing = Math.cos(TURN * this.stride);
    if (other.station === "run") {
      left.wrist.y -= walks * run.left.up * (0.42 + 0.58 * swing);
      left.wrist.z += walks * run.left.ahead * swing;
      left.wrist.x -= walks * run.left.in * swing;
    } else {
      left.wrist.y -= walks * (jog.left.up * (0.5 + 0.5 * swing) + jog.up * Math.cos(2 * TURN * this.stride) * 0.5);
      left.wrist.z += walks * jog.left.ahead * swing;
    }

    right.wrist.y -= dipOf(fist, 0, own);
    left.wrist.y -= dipOf(other, 1, own);
    if (he.station === "slide" && he.way === "push") left.wrist.z -= push.ahead * swell(he.since, push.takes, push.low);
    if (he.station === "air") left.wrist.y += hangsBack(stance) * 1.3;
    const landed = lands(stance);
    left.wrist.y -= land.down * 0.6 * landed;
    left.wrist.x += land.in * landed;

    right.quat.premultiply(_q.setFromAxisAngle(BACK, roll)).premultiply(_q.setFromAxisAngle(RIGHT, tip));
    left.quat.premultiply(_q.setFromAxisAngle(BACK, -roll * 0.7)).premultiply(_q.setFromAxisAngle(RIGHT, tip * 0.8));
  }

  /** From outside: by a share of his look up or down about his neck, nearer to him where something is in the way, and in a slide the left hand is on the ground. */
  private asSeen({ own, tuck, atWall, scale, turn, eye }: Readonly<Carrying>, down: Readonly<THREE.Vector3>, skeleton: StanceSkeleton): void {
    const { left, other: { station } } = this;
    const seen = 1 - own;
    _tilt.setFromAxisAngle(RIGHT, Math.atan2(-down.z, -down.y) * (1 - SEEN.tilts) * seen);
    _w.fromArray(SEEN.neck);
    for (const hand of this.hands) {
      hand.wrist.addScaledVector(_v.fromArray(SEEN.tuck), seen * tuck);
      hand.wrist.addScaledVector(_v.fromArray(SEEN.atWall), seen * atWall);
      hand.wrist.sub(_w).applyQuaternion(_tilt).add(_w).multiplyScalar(lerp(1, scale, seen));
      hand.quat.premultiply(_tilt);
    }
    const arm = skeleton.left;
    if (station !== "slide" || !arm) return;
    skeleton.model.getWorldPosition(_v);
    const ground = _v.y;
    const { matrixWorld } = arm.upper;
    const long = (arm.foreOffset + arm.handOffset) * _w.setFromMatrixScale(matrixWorld).x;
    _v.setFromMatrixPosition(matrixWorld);
    // Level, and with his aim.
    _x.copy(RIGHT).applyQuaternion(turn).setY(0).normalize();
    _z.set(-_x.z, 0, _x.x);
    _v.addScaledVector(_x, -GROUND.out * scale).addScaledVector(_z, GROUND.back * scale);
    _v.y = ground + GROUND.up * scale;
    // As far as the arm goes, and softly up to there: straight all at once, it would stop dead.
    _w.setFromMatrixPosition(matrixWorld);
    const far = _v.sub(_w).length() / long;
    const { bends } = GROUND;
    if (far > bends) _v.multiplyScalar((bends + (1 - bends) * (1 - Math.exp((bends - far) / (1 - bends)))) / far);
    _v.add(_w);
    left.wrist.lerp(_v.sub(eye).applyQuaternion(_q.copy(turn).invert()), seen);
  }

  private write(out: KnifePose): void {
    const { right, left, poles, last } = this;
    out.at.copy(right.wrist);
    out.turn.copy(right.quat);
    out.fore.copy(right.inHand);
    out.elbow.copy(poles.wrist);
    out.elbowShare = last.pulls;
    out.arm = last.arm;
    out.shoulder = last.lead;
    const hand = out.left;
    hand.at.set(-left.wrist.x, left.wrist.y, -left.wrist.z);
    _x.set(1, 0, 0).applyQuaternion(left.quat);
    _y.set(0, 1, 0).applyQuaternion(left.quat);
    hand.knuckles.set(-_x.x, _x.y, -_x.z);
    hand.palm.set(-_y.x, _y.y, -_y.z);
    hand.elbow.copy(left.inHand);
    hand.weight = last.weight;
    hand.spread = last.spread;
    hand.shut = last.shut;
    hand.lead = last.leftLead;
  }
}
/** In a jump and a fall the hands hang back; and how much of a landing there is in them, 0-1. */
const hangsBack = ({ verticalSpeed }: Readonly<KnifeStance>) => clamp(-verticalSpeed * CARRY.hangs.share, -CARRY.hangs.most, CARRY.hangs.most);
const lands = ({ landedS, fell }: Readonly<KnifeStance>) => swell(landedS, CARRY.land.takes, CARRY.land.low) * clamp(fell / CARRY.land.at, 0, 1);
/** So deep is a hand on its way from one pose to the next (metres). */
function dipOf({ way, since }: Readonly<Stage>, i: 0 | 1, own: number): number {
  const { dips, takes, low } = CARRY.ways[way];
  return dips[i] * swell(since, takes, low) * lerp(CARRY.seenDips[i], 1, own);
}

const _fist: { blade: THREE.Vector3Tuple; spine: THREE.Vector3Tuple } = { blade: [0, 0, 0], spine: [0, 0, 0] };

function wayOf(from: Station, to: Station): Way {
  if (to === "air") return "rise";
  if (from === "air") return "land";
  // (They are crossed already.)
  if ((from === "slide" && to === "crouch") || (from === "crouch" && to === "slide")) return "settle";
  if (to === "slide") return "push";
  if (to === "crouch" || from === "crouch" || from === "slide") return "cross";
  return "turn";
}

const copyPlace = (from: Place, to: THREE.Vector3Tuple, by: number) => { for (let i = 0; i < 3; i += 1) to[i] = from[i] * by; };
/** The knife in this fist. `rest`: the look's own place in its stead. */
function readFist({ at, grip, knuckles }: Fist, out: Flowing, rest: Readonly<MeleeRest> | null): void {
  copyPlace(rest?.blade ?? grip, _fist.blade, 1);
  copyPlace(rest?.spine ?? knuckles, _fist.spine, rest ? 1 : -1);
  out.wrist.fromArray(rest?.at ?? at);
  turnTo(_fist.blade, _fist.spine, out.quat);
}
function mixFist(out: Flowing, other: Fist, share: number): void {
  copyPlace(other.grip, _fist.blade, 1);
  copyPlace(other.knuckles, _fist.spine, -1);
  out.wrist.lerp(_v.fromArray(other.at), share);
  out.quat.slerp(turnTo(_fist.blade, _fist.spine, _r), share);
}

/** The turn whose +X are the knuckles and whose +Y is where the palm looks. */
function turnPalm(knuckles: THREE.Vector3, looks: THREE.Vector3, out: THREE.Quaternion): void {
  knuckles.normalize();
  _z.crossVectors(knuckles, looks).normalize();
  _v.crossVectors(_z, knuckles);
  out.setFromRotationMatrix(_basis.makeBasis(knuckles, _v, _z));
}
