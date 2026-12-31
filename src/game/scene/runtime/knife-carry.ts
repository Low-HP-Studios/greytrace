import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import type { KnifeCue } from "../../audio/knife-sounds";
import type { KnifeStance } from "../../melee/knife-stance";
import type { KnifeView } from "../../melee/knife-state";
import type { HandGrip } from "../../weapons/grips";
import type { MeleeHold, MeleeRest, Place } from "../../weapons/melee-looks";
import { type Flowing, KnifeFlow } from "./knife-flow";
import { createSpot, type Spot } from "./knife-moves";
import { type KnifePose, turnTo } from "./knife-pose";
import { handOnKnife } from "./melee-model";
import { onFinger } from "./trick-show";
import type { StanceSkeleton } from "./weapon-stance";

/**
 * How both hands are while the knife is only carried: at rest, in a run, in a crouch, in a slide and in the air, each a pose of
 * its own that is alive. Between two of them the hands go fast and then stand: down out of his picture and up again on the
 * other side where they cross, with a turn of the knife where the fist turns over. In a run the knife goes round the finger
 * again and again.
 *
 * Whatever takes over from whatever goes on from its place and at its pace (`KnifeFlow`), and all the rest is worked out from
 * the time: the same at every frame rate, and cut anywhere.
 */
const { clamp, lerp } = THREE.MathUtils;
const TURN = Math.PI * 2;
/** How fast a spin begins and ends, as a share of its mean. */
const EVEN = 0.55;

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
type Station = "stand" | "run" | "crouch" | "slide" | "air";

const fist = (at: Place, grip: Place, knuckles: Place, more: Partial<Fist> = {}): Fist =>
  ({ at, grip, knuckles, elbow: [0.35, -0.9, 0.1], pulls: 0, fore: [0.4, -0.7, 0.6], arm: 0, lead: 0, ...more });
const palm = (at: Place, knuckles: Place, looks: Place, more: Partial<Palm> = {}): Palm =>
  ({ at, knuckles, palm: looks, elbow: [0.5, -0.86, -0.1], weight: 1, spread: 1, shut: 0, lead: 0, ...more });

export const CARRY = {
  poses: {
    // (Before his own eyes the right hand's place at rest is the look's own.)
    stand: {
      own: { right: fist([0.135, -0.122, -0.36], [0.83, 0.47, -0.31], [-0.55, 0.56, -0.62]), left: palm([0.19, -0.232, 0.4], [-0.25, 0.42, 0.87], [-0.3, -0.92, 0.25]) },
      seen: { right: fist([0.18, -0.235, -0.235], [0.82, 0.46, -0.33], [-0.52, 0.37, -0.77]), left: palm([0.17, -0.37, 0.2], [-0.35, 0.42, 0.84], [-0.75, -0.62, 0.1], { elbow: [0.45, -0.75, -0.5] }) },
    },
    run: {
      own: { right: fist([0.175, -0.078, -0.34], [-0.76, -0.64, -0.12], [-0.64, 0.77, 0.05]), left: palm([0.17, -0.24, 0.4], [-0.15, 0.78, 0.6], [-0.25, -0.5, 0.8]) },
      seen: { right: fist([0.27, -0.15, -0.2], [-0.76, -0.64, -0.12], [-0.64, 0.77, 0.05]), left: palm([0.17, -0.3, 0.3], [-0.15, 0.78, 0.6], [-0.25, -0.5, 0.8], { weight: 0 }) },
    },
    // The fingers off it and up, the first one through the ring.
    spin: {
      own: { right: fist([0.165, -0.085, -0.36], [-0.93, -0.3, -0.2], [-0.3, 0.95, 0.05]), left: palm([0.17, -0.24, 0.4], [-0.15, 0.78, 0.6], [-0.25, -0.5, 0.8]) },
      seen: { right: fist([0.27, -0.09, -0.23], [-0.93, -0.3, -0.2], [-0.3, 0.95, 0.05]), left: palm([0.17, -0.3, 0.3], [-0.15, 0.78, 0.6], [-0.25, -0.5, 0.8], { weight: 0 }) },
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
  } satisfies Record<Station | "spin", Pose>,
  /** How fast the hands take the next one (gone after about 5 / so many seconds), and how deep they go on the way: right, left (metres), and for how long (seconds). */
  ways: {
    cross: { pace: 24, dips: [0.17, 0.2], takes: 0.25, low: 0.4 },
    turn: { pace: 26, dips: [-0.02, 0], takes: 0.2, low: 0.4 },
    push: { pace: 24, dips: [0.17, 0.2], takes: 0.27, low: 0.4 },
    settle: { pace: 18, dips: [0, 0], takes: 0.2, low: 0.4 },
    rise: { pace: 20, dips: [0, 0], takes: 0.2, low: 0.4 },
    land: { pace: 20, dips: [0, 0], takes: 0.2, low: 0.4 },
  },
  /** Round the finger in a run: still for so long, and so much more at most; a turn takes so long (seconds). */
  spins: { still: 0.36, more: 0.26, turn: 0.135, opens: 0.055, shuts: 0.075, raise: 0.09, falls: 0.13, dip: 0.022, dips: 0.17 },
  /** One turn as the fist turns over (seconds). */
  over: { takes: 0.19, back: 0.2 },
  /** The breath and the drift of the wrist, metres and radians. */
  calm: { breath: 0.0035, sway: 0.0025, roll: 0.026, tip: 0.018 },
  /** Two steps: up and down, to the side, ahead and back (metres), and how the fist rolls (radians). `left`: how the other one swings. */
  jog: { up: 0.007, side: 0.006, ahead: 0.008, roll: 0.06, left: { up: 0.016, ahead: 0.02 } },
  run: { up: 0.014, side: 0.01, ahead: 0.018, roll: 0.07, left: { up: 0.125, ahead: 0.09, in: 0.05 } },
  /** From outside the arm goes along more. */
  runSeen: { up: 0.03, side: 0.012, ahead: 0.075, roll: 0.1 },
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
/** Once another motion has let the knife come home it may turn again (ms). */
const HOME_MS = 280;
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

const CUES = { tick: { sound: "tick", level: 0.4 }, catch: { sound: "catch", level: 0.4 } } as const satisfies Record<string, KnifeCue>;
const NUMBERS = ["pulls", "arm", "lead", "weight", "spread", "shut", "leftLead"] as const;
const OF_FIST = ["pulls", "arm", "lead"] as const;
const OF_PALM = ["weight", "spread", "shut"] as const;
type Numbers = Record<(typeof NUMBERS)[number], number>;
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
const _knife: Spot = createSpot();

/** 0, up to 1 at the share `low` of its time and down to 0 again, without a corner anywhere. */
const swell = (s: number, takes: number, low: number) => {
  const t = s / takes;
  if (t <= 0 || t >= 1) return 0;
  return t < low ? Math.sin((Math.PI / 2) * (t / low)) ** 2 : Math.cos((Math.PI / 2) * ((t - low) / (1 - low))) ** 2;
};

export class KnifeCarry {
  /** Round the finger just now: what cuts it has to go on from there. */
  spins = false;
  station: Station = "stand";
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
  private way: Way = "rise";
  /** Since the last change (seconds), and of all time. */
  private since = 1;
  private clock = 0;
  private fresh = true;
  private walks = 0;
  private stride = 0;
  /** The spin under way or the next one: when it begins (`clock`), how many turns, and how long all of them take. */
  private spinAt = Number.POSITIVE_INFINITY;
  private turns = 0;
  private takes = 1;
  private spun = 0;
  private angle = 0;
  /** Radians a second. */
  private angleSpeed = 0;
  /** When the fingers opened for it, and from which angle and how fast it goes on after a change of the way he goes. */
  private opensAt = 0;
  private spinStart = 0;
  private startSpeed = 0;
  private shut = 1;
  private lastSpin = -1;
  private caught = false;

  reset(): void {
    this.fresh = true;
    this.spins = false;
    this.spinAt = Number.POSITIVE_INFINITY;
  }

  /** Writes how both hands are into `out`. `rest`: the look's own place at rest; `down` in the frame of his aim. */
  pose(body: Readonly<Carrying>, rest: Readonly<MeleeRest>, down: Readonly<THREE.Vector3>, skeleton: StanceSkeleton, out: KnifePose): void {
    const { stance, own, dt, doing } = body;
    const next = this.choose(stance, doing);
    let begins: Way | null = null;
    if (this.fresh) {
      this.station = next;
      this.rightFlow.stop();
      this.leftFlow.stop();
      this.poleFlow.stop();
      this.since = 10;
      this.walks = 0;
    } else if (dt > 0) {
      this.since += dt;
      this.clock += dt;
      if (next !== this.station) {
        begins = wayOf(this.station, next);
        this.way = begins;
        this.since = 0;
        // (With room before the first long one.)
        if (this.spins && this.clock - this.spinAt < this.takes) this.spinHome();
        else if (begins === "turn" && doing.doing === "held" && doing.ms > HOME_MS) this.spinFrom(this.clock, 1, next === "run" ? CARRY.over.takes : CARRY.over.back);
        else if (next === "run") this.spinFrom(this.clock + CARRY.spins.still, 2, 2 * CARRY.spins.turn);
        else this.spinAt = Number.POSITIVE_INFINITY;
        this.station = next;
      }
    }
    this.steps(body);
    const raised = this.spin(doing);

    this.aim(body, rest, raised);
    this.enliven(body);
    if (own < 1) this.asSeen(body, down, skeleton);

    const pace = begins ? CARRY.ways[begins].pace : 0;
    if (begins) for (const key of NUMBERS) this.off[key] = this.last[key] - this.numbers[key];
    else if (this.fresh) for (const key of NUMBERS) this.off[key] = 0;
    this.rightFlow.step(this.right, pace, dt);
    this.leftFlow.step(this.left, pace, dt);
    this.poleFlow.step(this.poles, pace, dt);
    const gone = CARRY.ways[this.way].pace * this.since;
    const stays = gone > 12 ? 0 : (1 + gone) * Math.exp(-gone);
    for (const key of NUMBERS) this.last[key] = clamp(this.numbers[key] + this.off[key] * stays, 0, 1);
    this.fresh = false;
    this.write(out);
  }

  /** After whoever has the last word on the fist while the knife is held: the fingers open and it goes round the first one. */
  twirl(holds: Record<MeleeHold, HandGrip>, out: KnifePose): void {
    if (!this.spins) return;
    // (Home for long, nobody has told the hand apart from the knife.)
    if (!out.free) handOnKnife(holds.reverse, out.at, out.turn, out.wrist, out.palm);
    onFinger(holds, this.shut, this.angle, _knife);
    out.at.copy(_knife.at).applyQuaternion(out.palm).add(out.wrist);
    out.turn.copy(out.palm).multiply(_knife.turn);
    out.free = true;
    out.bends = false;
    out.spins = this.angleSpeed;
    out.hold = "axleReverse";
    out.toHold = "reverse";
    out.toShare = smoothstep(this.shut);
    const { turn } = CARRY.spins;
    const ticks = Math.floor(this.angle / TURN + 0.6);
    if (ticks !== this.lastSpin && ticks > 0) out.sounds.push(CUES.tick);
    this.lastSpin = ticks;
    if (!this.caught && this.clock - this.spinAt > this.takes - turn * 0.2) {
      this.caught = true;
      out.claps = true;
      out.sounds.push(CUES.catch);
    }
  }

  private choose(stance: Readonly<KnifeStance>, { doing }: KnifeView): Station {
    // The tricks and the draw are told from the rest.
    if (doing === "looking" || doing === "coming") return "stand";
    if (stance.sliding) return "slide";
    if (stance.inAir && (this.station === "air" || stance.since.air > AIR.after || stance.verticalSpeed > AIR.rises)) return "air";
    if (stance.crouched) return "crouch";
    if (stance.inAir) return this.station;
    return stance.sprinting ? "run" : "stand";
  }

  private spinFrom(at: number, turns: number, takes: number): void {
    this.spinAt = this.opensAt = at;
    this.turns = turns;
    this.takes = takes;
    this.spinStart = 0;
    this.startSpeed = (EVEN * TURN * turns) / takes;
    this.lastSpin = 0;
    this.caught = false;
  }

  /** He stops, jumps or slides with a spin under way: it goes on as fast as it is, to the end of its turn, and is caught there. */
  private spinHome(): void {
    const { angle, angleSpeed } = this;
    if (TURN * this.turns - angle < 0.5 * TURN) return;
    this.turns = Math.ceil(angle / TURN + 0.35);
    this.spinStart = angle;
    this.startSpeed = angleSpeed;
    this.spinAt = this.clock;
    this.takes = clamp((TURN * this.turns - angle) / (0.8 * angleSpeed), 0.08, 0.24);
  }

  /** How far the hand is up for a spin (0-1); and where the knife is in it. */
  private spin({ doing, ms }: KnifeView): number {
    const { still, more, turn, opens, shuts, raise, falls } = CARRY.spins;
    const { station } = this;
    this.spins = false;
    const plays = doing === "held" && ms > HOME_MS;
    let s = this.clock - this.spinAt;
    if (!plays) {
      // Later, once it is home again.
      if (station === "run") this.spinFrom(this.clock + still * 0.5, 2, 2 * turn);
      return 0;
    }
    if (station === "run" && s >= this.takes + falls) {
      this.spun += 1;
      const chance = (this.spun * 0.618) % 1;
      const turns = (this.spun * 0.382) % 1 > 0.45 ? 3 : 2;
      this.spinFrom(this.spinAt + this.takes + still + more * chance, turns, turns * turn);
      s = this.clock - this.spinAt;
    }
    if (s < this.takes && s >= 0) {
      const t = s / this.takes;
      this.spins = true;
      const way = TURN * this.turns - this.spinStart;
      const first = this.startSpeed * this.takes;
      const last = EVEN * way;
      this.angle = this.spinStart + t * (first + t * (3 * way - 2 * first - last + t * (first + last - 2 * way)));
      this.angleSpeed = (first + t * (2 * (3 * way - 2 * first - last) + t * 3 * (first + last - 2 * way))) / this.takes;
      this.shut = 1 - smoothstep((this.clock - this.opensAt) / opens) * (1 - smoothstep((s - this.takes + shuts) / shuts));
    }
    if (this.turns < 2 || station !== "run") return 0;
    return smoothstep((s + raise * 0.6) / raise) * (1 - smoothstep((s - this.takes + raise * 0.3) / falls));
  }

  private steps({ stance, softView, dt }: Readonly<Carrying>): void {
    this.stride = softView ? stance.stride : (this.stride + (stance.speed > STEPS.from ? dt / CLASSIC_STRIDE : 0)) % 1;
    const wants = stance.inAir || stance.sliding ? 0 : smoothstep((stance.speed - STEPS.from) / (STEPS.to - STEPS.from));
    this.walks += (wants - this.walks) * (this.fresh ? 1 : 1 - Math.exp(-dt / STEPS.seconds));
  }

  /** The pose itself. */
  private aim({ own }: Readonly<Carrying>, rest: Readonly<MeleeRest>, raised: number): void {
    const { right, left, poles, numbers, station } = this;
    const poses: Record<Station | "spin", Pose> = CARRY.poses;
    const { own: his, seen: theirs } = poses[station];
    readFist(his.right, right, station === "stand" ? rest : null);
    if (own < 1) mixFist(right, theirs.right, 1 - own);
    if (raised > 0) {
      readFist(poses.spin.own.right, _raised, null);
      if (own < 1) mixFist(_raised, poses.spin.seen.right, 1 - own);
      right.wrist.lerp(_raised.wrist, raised);
      right.quat.slerp(_raised.quat, raised);
    }
    left.wrist.fromArray(theirs.left.at).lerp(_v.fromArray(his.left.at), own);
    _x.fromArray(theirs.left.knuckles).lerp(_v.fromArray(his.left.knuckles), own);
    _y.fromArray(theirs.left.palm).lerp(_v.fromArray(his.left.palm), own);
    // (To his left, up, ahead: from here on both hands are told right, up, back.)
    left.wrist.set(-left.wrist.x, left.wrist.y, -left.wrist.z);
    turnPalm(_x.set(-_x.x, _x.y, -_x.z), _y.set(-_y.x, _y.y, -_y.z), left.quat);
    right.inHand.fromArray(theirs.right.fore).lerp(_v.fromArray(his.right.fore), own);
    poles.wrist.fromArray(theirs.right.elbow).lerp(_v.fromArray(his.right.elbow), own);
    left.inHand.fromArray(theirs.left.elbow).lerp(_v.fromArray(his.left.elbow), own);
    for (const key of OF_FIST) numbers[key] = lerp(theirs.right[key], his.right[key], own);
    for (const key of OF_PALM) numbers[key] = lerp(theirs.left[key], his.left[key], own);
    numbers.leftLead = lerp(theirs.left.lead, his.left.lead, own);
  }

  /** Breath, steps, the way down between two poses, the push into a slide and the landing. */
  private enliven({ stance, own, nowMs }: Readonly<Carrying>): void {
    const { right, left, station, walks } = this;
    const { calm, jog, run, runSeen, push, land, rides, seenDips, hangs, ways, spins } = CARRY;
    const s = nowMs / 1000;
    const runs = station === "run" ? 1 : 0;
    const beat = Math.sin(TURN * this.stride);
    const swing = Math.cos(TURN * this.stride);
    const bob = Math.cos(2 * TURN * this.stride);
    const still = 1 - walks * 0.8;

    // Never frozen: three slow waves that do not meet.
    const breath = Math.sin(s * 1.75) * calm.breath * still;
    right.wrist.y += breath;
    right.wrist.x += Math.sin(s * 1.13 + 1) * calm.sway * still;
    left.wrist.y += breath * 1.4 + Math.sin(s * 1.31 + 2) * calm.sway * still;
    left.wrist.x += Math.sin(s * 0.97) * calm.sway * still;
    let roll = Math.sin(s * 1.37) * calm.roll * still;
    let tip = Math.sin(s * 1.05 + 0.6) * calm.tip * still;

    const seen = 1 - own;
    const up = runs ? lerp(run.up, runSeen.up, seen) : jog.up;
    const side = runs ? lerp(run.side, runSeen.side, seen) : jog.side;
    const ahead = runs ? lerp(run.ahead, runSeen.ahead, seen) : jog.ahead;
    // The right one is ahead as the left foot comes down, both are lowest with every foot.
    right.wrist.y -= walks * (up * bob * 0.6 - up * swing * 0.4);
    right.wrist.x += walks * side * beat;
    right.wrist.z -= walks * ahead * swing;
    roll += walks * (runs ? lerp(run.roll, runSeen.roll, seen) : jog.roll) * beat;
    tip -= walks * (runs ? 0.05 : 0.03) * bob;
    if (runs) {
      left.wrist.y -= walks * run.left.up * (0.42 + 0.58 * swing);
      left.wrist.z += walks * run.left.ahead * swing;
      left.wrist.x -= walks * run.left.in * swing;
    } else {
      left.wrist.y -= walks * (jog.left.up * (0.5 + 0.5 * swing) + jog.up * bob * 0.5);
      left.wrist.z += walks * jog.left.ahead * swing;
    }

    // Caught: a small dip.
    if (this.turns > 1 || runs) right.wrist.y -= spins.dip * swell(this.clock - this.spinAt - this.takes + 0.05, spins.dips, 0.35);

    const way = ways[this.way];
    const dip = swell(this.since, way.takes, way.low);
    right.wrist.y -= way.dips[0] * dip * lerp(seenDips[0], 1, own);
    left.wrist.y -= way.dips[1] * dip * lerp(seenDips[1], 1, own);
    if (this.way === "push" && station === "slide") {
      const goes = push.ahead * swell(this.since, push.takes, push.low);
      right.wrist.z -= goes;
      left.wrist.z -= goes;
    }
    if (station === "slide") {
      const rough = 1 - Math.exp(-this.since / 0.1);
      right.wrist.y += rides.trembles * rough * (Math.sin(s * 47) + 0.6 * Math.sin(s * 71 + 1));
      right.wrist.x += rides.trembles * 0.6 * rough * Math.sin(s * 59 + 2);
      roll += rides.roll * rough * Math.sin(s * 53) + rides.over * (1 - smoothstep(this.since / rides.comes));
    }
    if (station === "air") {
      const hung = clamp(-stance.verticalSpeed * hangs.share, -hangs.most, hangs.most);
      right.wrist.y += hung;
      left.wrist.y += hung * 1.3;
      tip -= hung * 2.5;
    }
    const landed = swell(stance.landedS, land.takes, land.low) * clamp(stance.fell / land.at, 0, 1);
    right.wrist.y -= land.down * landed;
    left.wrist.y -= land.down * 0.6 * landed;
    right.wrist.x -= land.in * landed;
    left.wrist.x += land.in * landed;
    right.wrist.z -= land.ahead * landed;
    roll += 0.22 * landed;

    right.quat.premultiply(_q.setFromAxisAngle(BACK, roll)).premultiply(_q.setFromAxisAngle(RIGHT, tip));
    left.quat.premultiply(_q.setFromAxisAngle(BACK, -roll * 0.7)).premultiply(_q.setFromAxisAngle(RIGHT, tip * 0.8));
  }

  /** From outside: by a share of his look up or down about his neck, nearer to him where something is in the way, and in a slide the left hand is on the ground. */
  private asSeen({ own, tuck, atWall, scale, turn, eye }: Readonly<Carrying>, down: Readonly<THREE.Vector3>, skeleton: StanceSkeleton): void {
    const { left, station } = this;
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
const _raised = createFlowing();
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
