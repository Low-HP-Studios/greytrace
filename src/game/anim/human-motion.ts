import * as THREE from "three";
import { Air, Landing } from "./air";
import { createEased, easeTowards, setEased, smoothstep } from "./ease";
import { cycleSeconds, type Gait, GaitLegs, gaitTrunk, type Heading, lack } from "./gait";
import { copyGait, createGait, mixGait } from "./gait-presets";
import { applyParkour, type ParkourCue } from "./parkour";
import { flyArms, hangArms, slideArms, type SwingInput, swingArms } from "./free-arms";
import { footDepth, type HumanBody, rollAnkle, softLegReach } from "./human-body";
import { createHumanPose, type HumanPose } from "./human-pose";
import { PoseBlend, type Slip } from "./pose-blend";
import { applyPunch, type PunchCue } from "./punch";
import { slideHand, slideLegs, slideTrunk, slideYawOf } from "./slide";
import { CROUCH, EASY, STAND, stanceFoot } from "./stances";
import { TurnSteps } from "./turn-steps";
import { moveLean, moveLook, PEEK_HEEL, upperBody } from "./upper-body";

/**
 * Our own body motion, made by code: standing and turning on the spot, walking,
 * running and sprinting in every direction, crouched or not, the peek, aiming,
 * jumping, landing and the slide. One request of plain numbers in, one pose out;
 * the same for the first-person body, other players and bots. README.md says how
 * to drive it.
 */
export type HumanMotionInput = {
  /** Velocity over the ground in the aim frame, m/s. */
  velocityRight: number;
  velocityForward: number;
  /** m/s, + up; and whether the player stands on something. */
  verticalSpeed: number;
  grounded: boolean;
  /** In the game's slide. */
  sliding: boolean;
  /** 0 standing, 1 crouched; -1 peeking left, 1 right. Already eased (StanceEasing). */
  crouch: number;
  lean: number;
  /** 0 jog, 1 sprint; 0 at the hip, 1 down the sights. Already eased. */
  sprint: number;
  aim: number;
  /** Radians: + up; and in the world, + left. The body's root has to stand at this yaw. */
  aimPitch: number;
  aimYaw: number;
  /** 0-1, the player's own body: less bounce, because the camera rides on its head. */
  firstPerson: number;
  /** In a slide: how much the ground rises for each metre of the way, downhill less than 0. */
  grade?: number;
  /** 0 a gun with a stock, 1 a pistol. Already eased. */
  pistol: number;
  /** 0..1, eased: 1 nothing in the hands. Its sprint is the run flat out. */
  empty: number;
  /** Over cover, up a ledge, off a wall; its shares are eased by who fills it in. */
  parkour?: ParkourCue | null;
  /** A run with a gun that is off the aim (run-carry.ts): the shoulders run with the legs. */
  run?: RunTrunk | null;
  /** A punch, or fists held up for one; its shares are eased by `PunchMotion`. */
  punch?: PunchCue | null;
};

/** `share` 0-1, eased; the rest in degrees, as in `RUN`. */
export type RunTrunk = { share: number; chest: number; sway: number; faces: number; shoulders: number };

export type HumanMode = "stand" | "move" | "air" | "slide";

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const { lerp, clamp } = THREE.MathUtils;

/** Slower than this for this long is standing (m/s, seconds): a switch from left to right passes through it. */
const STILL_SPEED = 0.3;
const STILL_SECONDS = 0.05;
/** Slower than this there is no direction. */
const STOPPED_SPEED = 0.05;
/** Off the ground for less than this is a step down, unless the player is going up this fast (seconds, m/s). */
const AIR_AFTER = 0.05;
const JUMPED = 2;
/** Thrown up in the air harder than this, as by a jump just after an edge, he does something else than before (m/s²). */
const THROWN_UP = 90;
/** The hips and feet turn towards a new way of travel (half the time, seconds). */
const TURN_SECONDS = 0.1;
const SLIDE_TURN_SECONDS = 0.12;
/** In a slide the body lies as it looks best from outside, or as his own eyes need it: half the time between the two (seconds). */
const SLIDE_SEEN_SECONDS = 0.1;
/** He sits down into it, then lies back and draws out the leg (seconds). */
const SLIDE_LIE_FROM = 0.05;
const SLIDE_LIE_SECONDS = 0.26;
/** Up from there is a longer way: it takes this much more time. */
const SLIDE_LEFT_SLOWER = 0.2;
const SLIDE_LEFT_ARMS_SLOWER = 0.6;
const WAS_LYING_SECONDS = 0.25;
/**
 * Jumping up from there the folded leg swings through under low hips: its foot keeps this far below
 * them (share of the leg), this soon (seconds), or the knee is thrown round.
 */
const SWINGS_THROUGH = 0.42;
const SWINGS_THROUGH_SECONDS = 0.05;
/** The way of the ground under a slide is taken over about this time, and no steeper than this. */
const SLIDE_GRADE_SECONDS = 0.035;
const STEEPEST_GRADE = 0.45;
/** The knee of the long leg in a slide comes up, and goes back to the step's own way (half the time, seconds). */
const SLIDE_KNEE_SECONDS = 0.07;
/** The game is at full speed after 0.13 s: the steps grow a little softer, and start no shorter than for this speed. */
const STRIDE_SECONDS = 0.06;
const FIRST_STRIDE_SPEED = 1.8;
const LEAST_STRIDE_SPEED = 0.5;
/** Settling into a walk, and out of one into a run, which is at full speed as soon (half the time, seconds). */
const WALK_SECONDS = 0.16;
const WALK_OUT_SECONDS = 0.07;
/** A speed that changes faster than this is on its way somewhere: slow, but not a walk (m/s²). */
const PASSING_THROUGH = 12;
/** Slower than this the body walks and does not run (m/s): fully, and from where it begins to. */
const WALK_SPEED = 1.4;
const WALK_FROM = 2.9;
/**
 * A slow run keeps its feet down longer: the share of the cycle a foot is on the
 * ground, and up to which speed. It goes back no further than this under the body (metres).
 */
const LONG_DUTY = 0.6;
const LONG_DUTY_FROM = 4.3;
const LONG_DUTY_FULL = 1.5;
const LONGEST_CONTACT = 0.72;
/**
 * No foot stays down for longer than the leg can follow it (metres of ground, running and walking):
 * at a speed the steps are not made for, out of a slide or from a walk, they fly further instead.
 */
const MOST_CONTACT = 0.85;
const MOST_WALK_CONTACT = 0.7;
/** The head joint sits this far behind the middle of the player. */
const HEAD_Z = -0.012;

/** A breath, and a slow shift of the weight from foot to foot. Whole breaths fit into one shift. */
const IDLE_SECONDS = 8;
const BREATHS = 2;
/** Down the sights the breath and the step move the gun this much less, and the body bounces less. */
const AIM_CALM = 0.85;
const AIM_BOUNCE = 0.35;
/** Turned away from the feet: how much of it the hips and the chest take. A pistol follows the chest, so that takes none. */
const TURN_HIPS = 0.7;
const TURN_CHEST = 0.22;
const PISTOL_TURN_HIPS = 0.45;

/** Hips and feet turn towards the travel by these shares of its angle; walking there is time to step across. */
const HIP_SHARE = 0.68;
const LEG_SHARE = 0.9;
const WALK_HIP_SHARE = 0.48;
const WALK_LEG_SHARE = 0.7;
/** Beyond this angle from straight ahead the body runs backwards. */
const BACKWARD_FROM = 112 * DEG;
/**
 * A planted foot that is left further behind than this hurries the steps on, by this much
 * of the rest a second and by no more than so much. Shares of the contact.
 */
const BEHIND_FROM = 0.1;
const HURRY = 20;
const HURRY_MOST = 5;
/** Travel that swings round faster than this is a new way to go, not a curve (radians a second). */
const NEW_WAY_RATE = 8;
/** ... and this much back again before it runs forwards. */
const BACKWARD_HOLD = 6 * DEG;
/** The first step starts this far into its swing: the other foot stands under the body, not in front of it. */
const FIRST_STEP_AT = 0.45;
/** Travel this far off straight ahead or back is led by the foot on that side. */
const SIDE_LEADS_FROM = 20 * DEG;
/** The rifle keeps the right shoulder back; a run to the right leaves it there, to the left squares it. */
const CHEST_YAW = -20 * DEG;
const CHEST_FOLLOW = 0.1;
/** A pistol points where the chest does, so the chest stays square to the aim. */
const PISTOL_CHEST_YAW = -1 * DEG;
const PISTOL_HIP_YAW = -14 * DEG;
/** Empty hands: the chest goes with the run, and turns this much more against the hips; a walk is upright. */
const EMPTY_CHEST_FOLLOW = 0.3;
const EMPTY_CHEST_ROCK = 1.7;
const EMPTY_WALK_FOLD = 0.35;
/** The run flat out builds up with the speed: from a jog to its full stride (m/s). */
const DASH_FROM = 5.4;
const DASH_FULL = 9;
/** Flat out the head goes up and down with the steps, for the player's own eyes too: more than in a jog. */
const FIRST_PERSON_DASH_BOUNCE = 0.5;
/**
 * With empty hands the body leans into a start, against a stop and into a turn: radians
 * for each m/s² of what the ground gives it, at most so much, and half the time to get there
 * (seconds). A hard stop sits the hips down (metres).
 */
const PUSH_LEAN = 0.32 * DEG;
const MOST_PUSH_LEAN = 13 * DEG;
const PUSH_SECONDS = 0.13;
const STOP_SIT = 0.05;
/**
 * In the air the body leans into every change of its way, with a gun too: radians for each m/s
 * it changes by, which fades in this time (seconds; on the ground sooner), at most so much, and
 * half the time to get there. A key that turns the whole way does it in 0.05 s, the mouse slowly.
 */
const AIR_BANK = 2.6 * DEG;
const AIR_BANK_SECONDS = 0.45;
const GROUND_BANK_SECONDS = 0.08;
const MOST_AIR_BANK = 20 * DEG;
const BANK_IN_SECONDS = 0.07;
/** With a pistol the chest rocks this much less with the step. */
const PISTOL_CHEST_ROCK = 0.3;
/**
 * The most the hips turn away from the chest, before the step's own turning adds
 * its part: a spine manages about 45 to 50 degrees. What is over is shared, the
 * hips giving up this much of it and the chest following with the rest.
 */
const MAX_TWIST = 36 * DEG;
const TWIST_EASE = 8 * DEG;
const TWIST_FROM_HIPS = 0.6;
/** Crouched, the head walks at most this much higher than it waits: cover hides both or neither. */
const CROUCH_WALK_RISE = 0.012;

/** The camera rides on the head: more bounce than this is tiring to look through. */
const FIRST_PERSON_BOUNCE = 0.35;
/** From this speed the steps shake the gun as they do in a run (m/s). */
const RUNNING_SPEED = 4.4;
/** Faster over the ground than for this share of a run, a landing runs on over the leg in front. */
const LANDS_RUNNING = 0.2;
/**
 * The leg in front is about to land, this share of the cycle later: it moved with the
 * body and has to slow down first. Out of a slide the other leg swings through meanwhile.
 */
const LANDS_IN = 0.035;
/** Off the ground again so soon after a landing it is a hop out of it: the legs take turns (seconds). */
const HOPS_WITHIN = 0.12;
/**
 * Seen from outside he sits down for a slide only when he has been on the ground this long (seconds):
 * hopping on with crouch held, every touch is a slide for a moment, and the legs would flick into it.
 */
const SLIDE_AFTER_LANDING = 0.055;
/** Crouched he springs up by this much of the crouch off the ground and before it again, as others see it. */
const CROUCHED_SPRING = 0.5;
/** Hopping to the side hips and chest turn there this much less. */
const ASIDE_HIPS = 0.6;
const SLIDE_ENDS_IN = 0.1;
/** In a running jump the body leans on into the way it goes. */
const AIR_LEAN = 6 * DEG;
const AIR_RUN_SECONDS = 0.06;
const PEEK_FREE = 3 * DEG;
/** With a pistol the chest carries the barrel: it folds less. */
const PISTOL_FOLD = 0.5;
/** The knee follows this much of what the aim turns over a planted foot, which lets go in the air. */
const PIVOT_KNEE = 0.65;
const MOST_PIVOT = 75 * DEG;
const PIVOT_SECONDS = 0.05;
/**
 * A foot in the air that is this far from its place (metres; turned, its toes sweep so far a radian)
 * is held this high over the ground until it is there; half the time to lift it, seconds.
 */
const CATCH_UP_FROM = 0.12;
const FOOT_SWEEP = 0.12;
const CATCH_UP_LIFT = 0.05;
const CATCH_UP_SECONDS = 0.03;
/** More than this in one frame is no easing. */
const SNAP = 0.4;
/** 0-1: he stands at ease. With nothing in his hands, but not behind his fists. */
const easeOf = ({ empty, punch }: HumanMotionInput): number => empty * (1 - (punch?.guard ?? 0));

/** A landing throws empty arms out and up (radians for each metre the knees give). */
const LANDING_ARMS = 1.6;

const wrapAngle = (angle: number) => angle - TAU * Math.round(angle / TAU);
const NOT_PLANTED: readonly [boolean, boolean] = [false, false];
const _hip = new THREE.Vector3();
const _rolled = new THREE.Vector3();
const slipOf = (): Slip => ({ x: 0, z: 0, yaw: 0 });

export class HumanMotion {
  readonly pose = createHumanPose();
  readonly gait: Gait = createGait();
  /** Cycle of the steps, 0 the left foot landing; and of the idle. */
  phase = 0;
  idle = 0;
  mode: HumanMode = "stand";
  /** Left and right: this foot came down in the last update, walking, running or into a stop (not a jump's landing). */
  readonly footfalls: [boolean, boolean] = [false, false];
  /** The beat of the steps, -1 to 1 at a full run: 1 lowest, twice a cycle; and to the left, once. */
  readonly beat = { step: 0, side: 0 };
  /** 0-1: how much of the run flat out is in the steps. */
  dash = 0;
  /** How much lower the head is for a punch, as others see it: his own eye stays (metres). */
  bow = 0;
  /** What the lean into a start, a stop or a turn is now: to the left and ahead (radians). */
  private readonly pushSide = createEased();
  private readonly pushFront = createEased();
  private readonly lastVelocity = { x: 0, z: 0 };
  /** The lean into a turn in the air: in the world, and as it is shown, to the left and ahead (radians). */
  private readonly bank = { x: 0, z: 0 };
  private readonly bankSide = createEased();
  private readonly bankFront = createEased();
  private readonly swing: SwingInput = { phase: 0, way: 1, sideways: 0, walk: 0, dash: 0, crouch: 0, firstPerson: 0 };
  private readonly scratch = createHumanPose();
  private readonly gaitScratch: Gait = createGait();
  private readonly heading: Heading = { x: 0, z: 1, speed: 0, way: 1, legYaw: 0, hipYaw: 0, chestYaw: 0 };
  private readonly legs: GaitLegs;
  private readonly mean: Gait = createGait();
  private readonly turn = new TurnSteps();
  private readonly air = new Air();
  private readonly landing = new Landing();
  private input: HumanMotionInput | null = null;
  private stillFor = 0;
  private airFor = 0;
  /** Since his feet came down (seconds). */
  private downFor = 0;
  /** How long he was on the ground before he left it (seconds). */
  private groundFor = Infinity;
  /** To which side a hop goes: the leg on that side leads it. */
  private asideTo = 0;
  /** In the air by its mode, but on the ground in the last frame. */
  private touched = false;
  private slideFor = 0;
  private fresh = true;
  private lastYaw = 0;
  private lastRight = 0;
  private lastForward = 0;
  /** Speed down in the last frame off the ground. */
  private fall = 0;
  private lastRise = 0;
  private readonly last = { crouch: 0, lean: 0, sprint: 0, aim: 0 };
  private readonly facing = createEased();
  private readonly stride = createEased();
  private readonly walk = createEased();
  private readonly slideYaw = createEased();
  /** 0-1: a slide is seen from outside; and its long leg has its knee on top. */
  private readonly slideSeen = createEased();
  private readonly slideKnee = createEased();
  private readonly slideGrade = createEased();
  /** How far he lay in the slide the last motion came out of (0-1). */
  private wasLying = 0;
  /** How much of a run the body still has in the air (0-1). */
  private readonly airRun = createEased();
  private readonly blend = new PoseBlend();
  private readonly wasPlanted: [boolean, boolean] = [false, false];
  private readonly lifted: [boolean, boolean] = [false, false];
  private readonly wasGround = [new THREE.Vector2(), new THREE.Vector2()] as const;
  private readonly clear = [createEased(), createEased()] as const;
  private readonly roll = [new THREE.Vector2(), new THREE.Vector2()] as const;
  private readonly wasYaw: [number, number] = [0, 0];
  private readonly slip = [slipOf(), slipOf()] as const;
  /** How far the aim has turned over a foot on the ground: its knee follows part of the way. */
  private readonly pivot: [number, number] = [0, 0];
  /** Hips lower for a long step, and higher or lower for the crouched head's height (metres). */
  private sink = 0;
  private rise = 0;

  constructor(private readonly body: HumanBody) {
    this.legs = new GaitLegs(body);
  }

  /** Seconds until the pose repeats while nothing changes. */
  cycleSeconds(): number {
    return this.mode === "move" ? cycleSeconds(this.gait, this.heading.speed) : IDLE_SECONDS;
  }

  /** The foot in front in the last jump or run off an edge, 0 left. */
  get leadFoot(): 0 | 1 {
    return this.air.lead;
  }

  /** Forgets everything: the next update stands in its pose at once. */
  reset(): void {
    this.phase = 0;
    this.idle = 0;
    this.mode = "stand";
    this.fresh = true;
    this.stillFor = this.airFor = this.slideFor = this.downFor = this.asideTo = 0;
    this.groundFor = Infinity;
    this.touched = false;
    this.fall = 0;
    const { heading } = this;
    heading.x = heading.speed = heading.legYaw = heading.hipYaw = heading.chestYaw = 0;
    heading.z = heading.way = 1;
    setEased(this.facing, 0);
    setEased(this.stride, 0);
    setEased(this.walk, 0);
    setEased(this.slideYaw, 0);
    setEased(this.slideKnee, 0);
    setEased(this.pushSide, 0);
    setEased(this.pushFront, 0);
    setEased(this.bankSide, 0);
    setEased(this.bankFront, 0);
    this.bank.x = this.bank.z = 0;
    this.dash = 0;
    this.wasPlanted.fill(false);
    this.lifted.fill(false);
    this.footfalls.fill(false);
    this.pivot.fill(0);
    for (const one of this.clear) setEased(one, 0);
    for (const one of this.roll) one.set(0, 0);
    this.turn.reset();
    this.landing.reset();
    this.wasLying = 0;
    this.blend.reset();
  }

  update(input: HumanMotionInput, dt: number): void {
    if (dt <= 0 && !this.fresh) {
      this.footfalls.fill(false);
      // No time has passed: what changed in the input is taken up by the next frame that has some.
      this.body.apply(this.pose);
      return;
    }
    this.input = input;
    const speed = Math.hypot(input.velocityRight, input.velocityForward);
    const was = this.mode;
    this.mode = this.nextMode(input, speed, dt);
    const { mode, fresh } = this;
    const begins = mode !== was && !fresh;
    const turned = fresh ? 0 : wrapAngle(input.aimYaw - this.lastYaw);
    this.lastYaw = input.aimYaw;
    if (begins && was === "stand") this.turn.reset();
    // (Held back from a slide, the knees give as he comes down, not as he sits.)
    const touches = !fresh && input.grounded && this.downFor <= dt && was === "air";
    if (touches) {
      this.landing.land(this.fall, mode === "move" ? Air.running(speed) : 0, input.crouch, input.firstPerson);
    }
    this.stepPush(input, was === "air" && mode === "air", dt);
    let changed = begins;
    this.beat.step = this.beat.side = 0;
    if (mode === "move") changed = this.goOn(input, speed, begins, was, dt);
    else if (mode === "air") changed = this.fly(input, speed, begins, was, dt);
    else if (mode === "slide") this.slide(input, speed, begins || fresh, dt);
    else {
      this.idle = (this.idle + dt / IDLE_SECONDS) % 1;
      this.turn.update(turned, dt);
      this.stand(input);
    }
    changed = (this.isSnapped(input) || changed) && !fresh;
    this.wasLying *= Math.exp(-dt / WAS_LYING_SECONDS);
    if (begins) {
      // (A jump goes by a step on the ground for a frame.)
      if (was === "slide") this.wasLying = this.lies;
      const { slower } = this.blend;
      slower.feet = 1 + SLIDE_LEFT_SLOWER * this.wasLying;
      slower.trunk = 1 + SLIDE_LEFT_SLOWER * this.wasLying * input.empty;
      slower.arms = 1 + SLIDE_LEFT_ARMS_SLOWER * this.wasLying * input.empty;
    }
    this.measureSlip(input, changed, turned, dt);
    const planted = mode === "stand" ? null : mode === "move" ? this.legs.planted : NOT_PLANTED;
    moveLook(input, this.pose, -1);
    moveLean(input, this.pose, -1);
    this.blend.apply(this.pose, dt, changed, planted, this.slip);
    moveLook(input, this.pose, 1);
    moveLean(input, this.pose, 1);
    for (let i = 0; i < 2; i += 1) {
      const foot = this.pose.feet[i];
      foot.kneeYaw += this.pivot[i] * PIVOT_KNEE;
      // Between two motions height and pitch fade apart: the sole stays out of the ground.
      if (mode !== "air") foot.y = Math.max(foot.y, footDepth(this.body.legs[i], foot.pitch) + this.clearOf(i, planted, dt));
    }
    this.listen(planted, was);
    this.landing.update(dt);
    this.landing.apply(this.pose, lerp(1, PISTOL_FOLD, input.pistol));
    const { dip } = this.landing;
    if (input.empty > 0 && dip > 0) {
      for (const arm of this.pose.arms) {
        arm.out += dip * LANDING_ARMS;
        arm.bend += dip * LANDING_ARMS;
      }
    }
    if (input.parkour) applyParkour(this.body, this.pose, input.parkour, input.pistol, input.firstPerson);
    this.bow = input.punch ? applyPunch(this.body, this.pose, input.punch, input.firstPerson) : 0;
    const { slideKnee } = this;
    if (fresh) setEased(slideKnee, mode === "slide" ? this.lies : 0);
    else easeTowards(slideKnee, mode === "slide" ? this.lies : 0, SLIDE_KNEE_SECONDS, dt);
    this.body.leftKneeUp = slideKnee.value;
    this.keepKneesSoft();
    this.lastRise = input.verticalSpeed;
    this.fresh = false;
    this.body.setPistol(input.pistol > 0.5);
    this.body.free = input.empty;
    this.body.apply(this.pose);
  }

  /** The lean that goes with a push off the ground. */
  private stepPush(input: HumanMotionInput, flies: boolean, dt: number): void {
    const { pushSide, pushFront, lastVelocity, bank } = this;
    const sin = Math.sin(input.aimYaw);
    const cos = Math.cos(input.aimYaw);
    // In the world: a turn of the view alone is no push.
    const x = input.velocityRight * cos - input.velocityForward * sin;
    const z = -input.velocityRight * sin - input.velocityForward * cos;
    let side = 0;
    let front = 0;
    if (!this.fresh && dt > 0 && input.grounded && !input.sliding) {
      const ax = (x - lastVelocity.x) / dt;
      const az = (z - lastVelocity.z) / dt;
      side = -(ax * cos - az * sin);
      front = -ax * sin - az * cos;
      const size = Math.hypot(side, front);
      const lean = size > 0 ? Math.min(MOST_PUSH_LEAN, size * PUSH_LEAN) / size : 0;
      side *= lean;
      front *= lean;
    }
    // What a wall or an edge does to his way has poses of its own.
    const { parkour } = input;
    if (flies && !(parkour && parkour.tuck + parkour.climb + parkour.wallFoot + parkour.away + parkour.thrown > 0.02)) {
      bank.x += (x - lastVelocity.x) * AIR_BANK;
      bank.z += (z - lastVelocity.z) * AIR_BANK;
      const size = Math.hypot(bank.x, bank.z);
      if (size > MOST_AIR_BANK) {
        bank.x *= MOST_AIR_BANK / size;
        bank.z *= MOST_AIR_BANK / size;
      }
    }
    const kept = Math.exp(-dt / (flies ? AIR_BANK_SECONDS : GROUND_BANK_SECONDS));
    bank.x *= kept;
    bank.z *= kept;
    lastVelocity.x = x;
    lastVelocity.z = z;
    if (this.fresh) return;
    easeTowards(pushSide, side, PUSH_SECONDS, dt);
    easeTowards(pushFront, front, PUSH_SECONDS, dt);
    easeTowards(this.bankSide, bank.z * sin - bank.x * cos, BANK_IN_SECONDS, dt);
    easeTowards(this.bankFront, -bank.x * sin - bank.z * cos, BANK_IN_SECONDS, dt);
  }

  /** How far the body leans into a turn, to the left (radians). */
  get sideLean(): number {
    return this.pushSide.value;
  }

  /** The same for a turn in the air. */
  get airLean(): number {
    return this.bankSide.value;
  }

  private leanIntoPush(pose: HumanPose, empty: number, pistol: number): void {
    const airSide = this.bankSide.value;
    const airFront = this.bankFront.value;
    pose.hips.side += airSide * 0.8;
    pose.hips.front += airFront * 0.8;
    pose.chest.side += airSide * lerp(1, PISTOL_FOLD, pistol);
    pose.chest.front += airFront * lerp(1, PISTOL_FOLD, pistol);
    if (empty <= 0) return;
    const side = this.pushSide.value * empty;
    const front = this.pushFront.value * empty;
    pose.hips.side += side * 0.8;
    pose.hips.front += front * 0.8;
    pose.chest.side += side;
    pose.chest.front += front;
    pose.hipHeight -= STOP_SIT * Math.min(1, Math.max(0, -front) / MOST_PUSH_LEAN);
  }

  /** Which feet came down in this update. */
  private listen(planted: readonly [boolean, boolean] | null, was: HumanMode): void {
    const { mode, lifted, footfalls, blend } = this;
    for (let i = 0; i < 2; i += 1) {
      const up = planted ? !planted[i] : blend.stepping(i);
      footfalls[i] = lifted[i] && !up && was !== "air" && was !== "slide";
      lifted[i] = up && mode !== "slide";
    }
  }

  /** A foot left further behind than its leg can reach comes up after it, before the knee locks. */
  private keepKneesSoft(): void {
    const { body, pose } = this;
    body.placeTrunk(pose);
    const rises = this.mode === "air" ? smoothstep(this.input!.verticalSpeed / JUMPED) : 0;
    const least = SWINGS_THROUGH * this.wasLying * this.input!.empty * rises * smoothstep(this.airFor / SWINGS_THROUGH_SECONDS);
    for (let i = 0; i < 2; i += 1) {
      const leg = body.legs[i];
      const foot = pose.feet[i];
      const hip = body.hipJoint(leg, _hip);
      const reach = Math.hypot(foot.x - hip.x, foot.y - hip.y, foot.z - hip.z);
      if (reach < least * leg.length) {
        const beside = Math.hypot(foot.x - hip.x, foot.z - hip.z);
        foot.y = hip.y - Math.sqrt((least * leg.length) ** 2 - beside * beside);
        continue;
      }
      const share = softLegReach(leg, reach) / reach;
      if (share >= 1) continue;
      foot.x = hip.x + (foot.x - hip.x) * share;
      foot.y = hip.y + (foot.y - hip.y) * share;
      foot.z = hip.z + (foot.z - hip.z) * share;
    }
  }

  private nextMode(input: HumanMotionInput, speed: number, dt: number): HumanMode {
    const { mode, fresh } = this;
    this.airFor = input.grounded ? 0 : this.airFor + dt;
    const touched = this.downFor;
    this.downFor = input.grounded ? touched + dt : 0;
    if (input.grounded) this.groundFor = this.downFor;
    this.stillFor = speed < STILL_SPEED ? this.stillFor + dt : 0;
    if (!input.grounded && (fresh || mode === "air" || input.verticalSpeed > JUMPED || this.airFor > AIR_AFTER)) return "air";
    if (input.sliding) return mode === "air" && !fresh && input.firstPerson < 0.5 && touched < SLIDE_AFTER_LANDING ? "air" : "slide";
    if (mode === "move" && !fresh) return this.stillFor < STILL_SECONDS ? "move" : "stand";
    return speed > STILL_SPEED ? "move" : "stand";
  }

  /** A caller that lets one of the eased values jump: the body still goes over softly. */
  private isSnapped(input: HumanMotionInput): boolean {
    const { last } = this;
    const snapped = Math.abs(input.crouch - last.crouch) > SNAP || Math.abs(input.lean - last.lean) > SNAP ||
      Math.abs(input.sprint - last.sprint) > SNAP || Math.abs(input.aim - last.aim) > SNAP;
    last.crouch = input.crouch;
    last.lean = input.lean;
    last.sprint = input.sprint;
    last.aim = input.aim;
    return snapped;
  }

  // ── Which step comes next ──

  /** Steps on; returns whether the steps are other ones than the last frame's. */
  private goOn(input: HumanMotionInput, speed: number, begins: boolean, was: HumanMode, dt: number): boolean {
    const { heading } = this;
    const { way, x, z } = heading;
    const { duty } = this.gait;
    let changed = begins;
    // Passing through a stop there is no direction: the last one holds. In the air it was kept up.
    this.steer(input, speed, this.fresh || (begins && was !== "air"), dt);
    if (begins && was === "air") {
      this.phase = Air.running(speed) > LANDS_RUNNING ? (1 - LANDS_IN + this.air.lead * 0.5) % 1 : this.firstStep();
    } else if (begins && was === "slide") {
      // Turned round in the slide, the leg in front is the one that is left behind now.
      this.phase = heading.way > 0 ? 1 - SLIDE_ENDS_IN : this.gait.duty;
    } else if (begins && was === "stand") {
      this.phase = this.firstStep();
    } else if (!this.fresh) {
      const along = x * heading.x + z * heading.z;
      const swung = Math.atan2(Math.abs(x * heading.z - z * heading.x), along);
      // In a few frames the travel can swing right round. The body does not: what it was doing fades out.
      changed = begins || way !== heading.way || swung > NEW_WAY_RATE * dt;
      if (changed) this.phase = this.phaseOfPlantedFoot(along < 0);
      else this.keepContact(duty, dt);
    }
    this.phase = (this.phase + dt / this.cycleSeconds()) % 1;
    this.move(input);
    return changed;
  }

  /** The phase at which the foot that leads the first step has just left the ground. */
  private firstStep(): number {
    const { x, z } = this.heading;
    const travel = Math.atan2(x, z);
    const side = Math.min(Math.abs(travel), Math.PI - Math.abs(travel)) > SIDE_LEADS_FROM;
    // Straight ahead the foot that stands behind goes first, straight back the one in front.
    const left = side ? travel > 0 : z < 0;
    return (this.gait.duty + FIRST_STEP_AT * (1 - this.gait.duty) + (left ? 0 : 0.5)) % 1;
  }

  /**
   * Speeding up, a foot stays down for a smaller share of the cycle. The one that leaves
   * next stays as far through its contact as it was, or it would skip the start of its swing.
   * One that is further behind the body than that (it came down before a turn) hurries the
   * steps on, before the leg is drawn out straight.
   */
  private keepContact(duty: number, dt: number): void {
    let share = 0;
    let foot = 0;
    for (let i = 0; i < 2; i += 1) {
      const cycle = (this.phase + i * 0.5) % 1;
      // On its way already: a longer contact does not take it back.
      if (!this.wasPlanted[i] && cycle > this.gait.duty / 2 && cycle < this.gait.duty) {
        this.phase = (1 + this.gait.duty - i * 0.5) % 1;
        return;
      }
      const at = cycle / duty;
      if (at >= 1 || at < share) continue;
      share = at;
      foot = i;
    }
    if (share === 0) return;
    const { heading, blend } = this;
    const behind = -(blend.offX(foot) * heading.x + blend.offZ(foot) * heading.z) / this.contactLength() - BEHIND_FROM;
    const hurry = this.wasPlanted[foot] && behind > 0;
    if (!hurry && duty === this.gait.duty) return;
    if (hurry) share = Math.min(1, share + Math.min(behind * HURRY, HURRY_MOST) * dt);
    this.phase = (1 + share * this.gait.duty - foot * 0.5) % 1;
  }

  /** How far through its contact a foot on the ground is, from where it stands. */
  private shareOfFoot(foot: number): number {
    const { heading, gait, blend, wasGround } = this;
    const x = wasGround[foot].x + blend.offX(foot) - Math.sin(heading.legYaw) * gait.ahead;
    const z = wasGround[foot].y + blend.offZ(foot) - Math.cos(heading.legYaw) * gait.ahead;
    return THREE.MathUtils.clamp(0.5 - (x * heading.x + z * heading.z) / this.contactLength(), 0, 1);
  }

  /** How far the body goes while a foot is down (metres). */
  private contactLength(): number {
    return this.heading.speed * this.cycleSeconds() * this.gait.duty;
  }

  /**
   * The phase at which the steps of a new way to go have the foot that is on the ground
   * where it is, so it leaves in time. In flight `back`, the way it came, the steps run back.
   */
  private phaseOfPlantedFoot(back: boolean): number {
    const { duty } = this.gait;
    for (let i = 0; i < 2; i += 1) {
      if (this.wasPlanted[i]) return (1 + this.shareOfFoot(i) * duty - i * 0.5) % 1;
    }
    return back ? (1 + duty - this.phase) % 1 : this.phase;
  }

  /** He came down only just before. */
  private get hopped(): boolean {
    return this.groundFor < HOPS_WITHIN;
  }

  /** The foot that is in front in a jump: not the one that pushes off. */
  private leadingFoot(was: HumanMode): 0 | 1 {
    // Out of a slide he pushes off the long left leg.
    if (was === "slide" && !this.hopped) return 1;
    if (was !== "move" && !this.hopped) return 0;
    const { planted } = this.legs;
    if (was === "move" && planted[0] !== planted[1]) return planted[0] ? 1 : 0;
    if (this.hopped) return this.air.lead === 0 ? 1 : 0;
    return this.phase < 0.5 ? 1 : 0;
  }

  /** A foot with way to make up is lifted for it at once, however slowly the steps go: how high now (metres). */
  private clearOf(foot: number, planted: readonly [boolean, boolean] | null, dt: number): number {
    const { blend } = this;
    const eased = this.clear[foot];
    const away = Math.hypot(blend.offX(foot), blend.offZ(foot)) + Math.abs(blend.offYaw(foot)) * FOOT_SWEEP;
    const wanted = planted && !planted[foot] ? CATCH_UP_LIFT * Math.min(1, away / CATCH_UP_FROM) : 0;
    return easeTowards(eased, wanted, CATCH_UP_SECONDS, dt);
  }

  /** How a foot kept in place on the ground moves against the pose, which knows only steady running. */
  private measureSlip(input: HumanMotionInput, changed: boolean, turned: number, dt: number): void {
    const { legs, slip, wasGround, wasYaw, wasPlanted, blend, pose, mode, pivot } = this;
    const sin = Math.sin(turned);
    const cos = Math.cos(turned);
    for (let i = 0; i < 2; i += 1) {
      const moves = mode === "move";
      const planted = moves ? legs.planted[i] : mode === "stand";
      const groundX = moves ? legs.ground[i].x : pose.feet[i].x;
      const groundZ = moves ? legs.ground[i].y : pose.feet[i].z;
      const one = slip[i];
      one.x = one.z = one.yaw = 0;
      if (changed || (planted && wasPlanted[i])) {
        // Where the foot is: it stays there while the body goes on and turns over it.
        const x = changed ? blend.shownX(i) : wasGround[i].x + blend.offX(i);
        const z = changed ? blend.shownZ(i) : wasGround[i].y + blend.offZ(i);
        one.x = x * cos - z * sin - x + input.velocityRight * dt;
        one.z = x * sin + z * cos - z - input.velocityForward * dt;
        if (!changed) {
          one.x += wasGround[i].x - groundX;
          one.z += wasGround[i].y - groundZ;
        }
        // The standing pose turns its feet itself.
        if (moves || changed) one.yaw = -turned;
        // The legs may turn to a new way meanwhile: this foot has to wait for its step.
        if (moves && !changed) one.yaw += wasYaw[i] - pose.feet[i].yaw;
      }
      this.rollSlip(i, one, moves && planted, changed);
      pivot[i] = moves && planted ? clamp(pivot[i] + one.yaw, -MOST_PIVOT, MOST_PIVOT) : pivot[i] * Math.exp(-dt / PIVOT_SECONDS);
      wasPlanted[i] = planted;
      wasYaw[i] = pose.feet[i].yaw;
      wasGround[i].set(groundX, groundZ);
    }
  }

  /**
   * A foot rolls over its ball the way it points, not the way the legs do: what that is
   * off (metres), kept from frame to frame.
   */
  private rollSlip(i: number, slip: Slip, planted: boolean, changed: boolean): void {
    const { pose, body, blend, roll } = this;
    const leg = body.legs[i];
    const { yaw, pitch } = pose.feet[i];
    const was = roll[i];
    if (!planted) {
      was.set(0, 0);
      return;
    }
    rollAnkle(leg, 0, 0, changed ? blend.shownYaw(i) : yaw + blend.offYaw(i), pitch, _rolled);
    const { x, z } = _rolled;
    rollAnkle(leg, 0, 0, yaw, pitch, _rolled);
    if (!changed && this.wasPlanted[i]) {
      slip.x += x - _rolled.x - was.x;
      slip.z += z - _rolled.z - was.y;
    }
    was.set(x - _rolled.x, z - _rolled.z);
  }

  // ── Standing ──

  /** Hips, chest and head of the standing body. */
  private standTrunk(input: HumanMotionInput, crouch: number, pose: HumanPose): void {
    const down = smoothstep(crouch);
    const { pistol, aim } = input;
    const empty = easeOf(input);
    const breath = Math.sin(TAU * this.idle * BREATHS);
    const shift = Math.sin(TAU * this.idle);
    const drift = Math.sin(TAU * this.idle * 3 + 1.1);
    const calm = 1 - AIM_CALM * aim;
    const turn = this.turn.middle;
    // On the way down the chest dips ahead of the hips, and comes up first.
    const dip = 4 * crouch * (1 - crouch);
    pose.hipHeight = this.hipHeight(lerp(lerp(STAND.hipHeight, EASY.hipHeight, empty), CROUCH.hipHeight, down)) + 0.0016 * breath - 0.002 * shift * shift;
    pose.hips.yaw = lerp(lerp(lerp(STAND.hipYaw, EASY.hipYaw, empty), CROUCH.hipYaw, down), PISTOL_HIP_YAW, pistol) + 0.8 * DEG * shift +
      turn * lerp(TURN_HIPS, PISTOL_TURN_HIPS, pistol);
    pose.hips.side = -0.7 * DEG * shift;
    pose.hips.front = lerp(lerp(STAND.hipLean, EASY.hipLean, empty), CROUCH.hipLean, down) + dip * 4 * DEG;
    pose.chest.yaw = lerp(lerp(lerp(STAND.chestYaw, EASY.chestYaw, empty), lerp(CROUCH.chestYaw, EASY.chestYaw, empty), down) + turn * TURN_CHEST, PISTOL_CHEST_YAW, pistol) +
      0.5 * DEG * drift * calm;
    // The hips go over to the standing foot; the chest leans back over them.
    pose.chest.side = -1.8 * DEG * shift * calm;
    pose.chest.front = lerp(lerp(STAND.chestLean, EASY.chestLean, empty), CROUCH.chestLean, down) - 1.4 * DEG * breath * calm + dip * 5 * DEG;
    pose.head.x = 0.007 * shift * calm;
    pose.head.z = HEAD_Z + 0.0015 * drift;
    this.leanIntoPush(pose, empty, pistol);
    upperBody(input, pose);
    pose.gun.turn.front += 0.25 * DEG * breath * calm;
    pose.gun.turn.yaw += 0.2 * DEG * drift * calm;
    pose.gun.shoulderUp[0] += 2.4 * DEG * breath * calm;
    pose.gun.shoulderUp[1] += 2 * DEG * breath * calm;
    hangArms(pose, crouch, breath);
  }

  private stand(input: HumanMotionInput): void {
    const { pose, body, turn } = this;
    this.standTrunk(input, input.crouch, pose);
    for (let i = 0; i < 2; i += 1) {
      const free = Math.max(0, i === 0 ? input.lean : -input.lean);
      stanceFoot(body, i, input.crouch, turn.yaw[i], free * PEEK_HEEL, pose.feet[i], easeOf(input));
      pose.feet[i].y += turn.lift[i];
    }
  }

  private hipHeight(share: number): number {
    const leg = this.body.legs[0];
    return leg.ankleHeight + leg.length * share;
  }

  // ── Off the ground, and sliding ──

  /** Returns whether the legs do something else than in the last frame. */
  private fly(input: HumanMotionInput, speed: number, begins: boolean, was: HumanMode, dt: number): boolean {
    const { pose, body, air, heading } = this;
    const { way } = heading;
    this.steer(input, speed, this.fresh || (begins && was !== "move"), dt);
    // Off again after a touch that was too short for anything else.
    const again = !begins && !this.fresh && !input.grounded && this.touched;
    this.touched = input.grounded;
    if (begins || this.fresh) air.begin(this.leadingFoot(was), input.verticalSpeed);
    else if (again) air.begin(air.lead === 0 ? 1 : 0, input.verticalSpeed);
    const rise = input.grounded ? -this.fall : input.verticalSpeed;
    air.update(rise);
    const thrownUp = !begins && input.verticalSpeed - this.lastRise > THROWN_UP * dt;
    this.fall = Math.max(0, -rise);
    // A wall takes all of the speed in one frame, the body does not stop its run as fast.
    if (begins || this.fresh) setEased(this.airRun, Air.running(speed));
    const running = easeTowards(this.airRun, Air.running(speed), AIR_RUN_SECONDS, dt);
    const aside = Air.aside(this.facing.value);
    const crouch = input.crouch * (1 - CROUCHED_SPRING * air.spring * running * (1 - input.firstPerson));
    this.standTrunk(input, crouch, pose);
    pose.hips.yaw = lerp(pose.hips.yaw, heading.hipYaw * (1 - ASIDE_HIPS * aside * air.stride) + air.hipTurn * (1 - aside) * heading.way - PEEK_FREE * input.lean, running);
    pose.chest.yaw = lerp(pose.chest.yaw, heading.chestYaw, running);
    const lean = AIR_LEAN * running;
    pose.hips.side += lean * heading.x;
    pose.hips.front += lean * heading.z;
    pose.chest.side += lean * heading.x * lerp(1, PISTOL_FOLD, input.pistol);
    pose.chest.front += lean * heading.z * lerp(1, PISTOL_FOLD, input.pistol);
    air.trunk(pose, rise, input.aim);
    flyArms(pose, 1 - air.reach, air.brace, running, air.lead);
    body.placeTrunk(pose);
    air.legs(body, crouch, input.empty, heading.legYaw, heading.way, running, aside, pose.feet);
    const to = aside > 0 ? Math.sign(heading.legYaw) * heading.way : 0;
    const other = to * this.asideTo < 0;
    this.asideTo = to;
    // Turning the view in the air can swing the travel behind the body, or to its other side.
    return begins || again || thrownUp || other || way !== heading.way;
  }

  /** How far he lies in the slide, as others see it (0-1). */
  private get lies(): number {
    return this.slideSeen.value * smoothstep((this.slideFor - SLIDE_LIE_FROM) / SLIDE_LIE_SECONDS);
  }

  private slide(input: HumanMotionInput, speed: number, begins: boolean, dt: number): void {
    const { pose, body, slideYaw } = this;
    const yaw = speed > STOPPED_SPEED ? slideYawOf(-input.velocityRight, input.velocityForward) : slideYaw.value;
    if (begins) setEased(slideYaw, yaw);
    else easeTowards(slideYaw, yaw, SLIDE_TURN_SECONDS, dt);
    this.slideFor = begins ? 0 : this.slideFor + dt;
    const outside = 1 - input.firstPerson;
    const steep = clamp(input.grade ?? 0, -STEEPEST_GRADE, STEEPEST_GRADE);
    if (begins) {
      setEased(this.slideSeen, outside);
      setEased(this.slideGrade, steep);
    } else {
      easeTowards(this.slideSeen, outside, SLIDE_SEEN_SECONDS, dt);
      easeTowards(this.slideGrade, steep, SLIDE_GRADE_SECONDS, dt);
    }
    const seen = this.lies;
    const laid = seen * input.empty;
    const grade = this.slideGrade.value;
    slideTrunk(body, slideYaw.value, this.slideFor, speed, Math.max(input.pistol, input.empty), laid, pose);
    pose.head.z += HEAD_Z;
    upperBody(input, pose);
    body.placeTrunk(pose);
    slideLegs(body, slideYaw.value, seen, laid, grade, pose.feet);
    slideArms(pose, this.slideFor, laid);
    slideHand(body, slideYaw.value, laid, grade, pose);
  }

  // ── Moving ──

  private steer(input: HumanMotionInput, speed: number, begins: boolean, dt: number): void {
    const { heading } = this;
    if (speed > STOPPED_SPEED) {
      heading.x = -input.velocityRight / speed;
      heading.z = input.velocityForward / speed;
    }
    const slow = clamp((WALK_FROM - speed) / (WALK_FROM - WALK_SPEED), 0, 1);
    const change = Math.hypot(input.velocityRight - this.lastRight, input.velocityForward - this.lastForward);
    this.lastRight = input.velocityRight;
    this.lastForward = input.velocityForward;
    if (this.fresh) setEased(this.walk, slow);
    else if (begins) setEased(this.walk, 0);
    else if (slow < this.walk.value) easeTowards(this.walk, slow, WALK_OUT_SECONDS, dt);
    else easeTowards(this.walk, change > PASSING_THROUGH * dt ? this.walk.value : slow, WALK_SECONDS, dt);
    const walk = this.walk.value;
    if (this.fresh) setEased(this.stride, speed);
    else if (begins) setEased(this.stride, Math.max(speed, FIRST_STRIDE_SPEED));
    else easeTowards(this.stride, Math.max(speed, lerp(FIRST_STRIDE_SPEED, LEAST_STRIDE_SPEED, walk)), STRIDE_SECONDS, dt);
    heading.speed = this.stride.value;
    const travel = Math.atan2(heading.x, heading.z);
    const { way } = heading;
    heading.way = Math.abs(travel) > BACKWARD_FROM + (begins ? 0 : way * BACKWARD_HOLD) ? -1 : 1;
    const target = heading.way > 0 ? travel : travel - Math.sign(travel || 1) * Math.PI;
    if (begins || way !== heading.way) setEased(this.facing, target);
    else easeTowards(this.facing, target, TURN_SECONDS, dt);
    const facing = this.facing.value;
    const upright = walk * (1 - input.crouch);
    heading.legYaw = facing * lerp(LEG_SHARE, WALK_LEG_SHARE, upright);
    heading.hipYaw = facing * lerp(HIP_SHARE, WALK_HIP_SHARE, upright);
    this.dash = input.sprint * input.empty * smoothstep((heading.speed - DASH_FROM) / (DASH_FULL - DASH_FROM));
    // Behind his fists he goes as somebody with a gun does, but flat out he runs like anybody with empty hands.
    const empty = lerp(easeOf(input), input.empty, this.dash);
    heading.chestYaw = lerp(
      lerp(CHEST_YAW + facing * CHEST_FOLLOW, facing * EMPTY_CHEST_FOLLOW, empty), PISTOL_CHEST_YAW, input.pistol,
    );
    if (input.run) heading.chestYaw = lerp(heading.chestYaw, input.run.faces * DEG + facing * EMPTY_CHEST_FOLLOW, input.run.share);
    const twist = heading.hipYaw - heading.chestYaw;
    const over = Math.sign(twist) * lack(Math.abs(twist) - MAX_TWIST, TWIST_EASE);
    const fromHips = lerp(TWIST_FROM_HIPS, 1, input.pistol);
    heading.hipYaw -= over * fromHips;
    heading.chestYaw += over * (1 - fromHips);
    const { gait } = this;
    const sideways = Math.min(1, Math.abs(facing) / (Math.PI / 2));
    mixGait(gait, heading.way, sideways, walk, input.crouch, input.sprint, this.dash, this.gaitScratch);
    const long = clamp((LONG_DUTY_FROM - heading.speed) / (LONG_DUTY_FROM - LONG_DUTY_FULL), 0, 1) * (1 - input.crouch);
    const duty = Math.min(LONG_DUTY, LONGEST_CONTACT / (heading.speed * cycleSeconds(gait, heading.speed)));
    gait.duty += Math.max(0, duty - gait.duty) * long;
    const most = lerp(MOST_CONTACT, MOST_WALK_CONTACT, walk) / (heading.speed * cycleSeconds(gait, heading.speed));
    gait.duty = Math.min(gait.duty, most);
    gait.bounce *= 1 - AIM_BOUNCE * input.aim;
    gait.bounce *= lerp(1, lerp(FIRST_PERSON_BOUNCE, FIRST_PERSON_DASH_BOUNCE, this.dash), input.firstPerson);
    gait.chestYaw *= lerp(1, EMPTY_CHEST_ROCK, empty * (1 - this.dash));
    gait.chestFold *= lerp(1, EMPTY_WALK_FOLD, empty * walk * (1 - input.crouch));
    gait.chestYaw *= lerp(1, PISTOL_CHEST_ROCK, input.pistol);
    gait.chestYaw *= 1 - 0.5 * input.aim;
    if (input.run) {
      const { share, chest, sway } = input.run;
      gait.chestYaw = lerp(gait.chestYaw, chest * DEG, share);
      gait.chestSway = lerp(gait.chestSway, sway * DEG, share);
    }
  }

  private readonly trunk = (phase: number, pose: HumanPose): void => this.trunkOf(this.gait, phase, pose);

  private trunkOf(gait: Gait, phase: number, pose: HumanPose): void {
    gaitTrunk(gait, this.heading, phase, pose);
    pose.hipHeight += this.hipHeight(gait.hipHeight) + this.rise - this.sink;
    pose.head.z += HEAD_Z;
    this.leanIntoPush(pose, this.input!.empty, this.input!.pistol);
    upperBody(this.input!, pose);
  }

  private move(input: HumanMotionInput): void {
    const { pose, gait, mean, heading, body } = this;
    // The middle of the steps: under the hips as they are on average.
    copyGait(gait, mean);
    mean.bounce = mean.sway = mean.chestSway = mean.pelvisYaw = mean.pelvisDrop = mean.chestYaw = mean.leanRock = 0;
    this.sink = 0;
    this.rise = 0;
    if (input.crouch > 0) {
      this.trunkOf(mean, 0, this.scratch);
      body.placeTrunk(this.scratch);
      const walking = body.head.y;
      this.standTrunk(input, 1, this.scratch);
      body.placeTrunk(this.scratch);
      this.rise = input.crouch * (body.head.y + CROUCH_WALK_RISE - walking);
    }
    this.trunkOf(mean, 0, this.scratch);
    body.placeTrunk(this.scratch);
    this.legs.centre();
    this.sink = this.legs.sink(gait, heading, this.scratch, this.trunk);
    this.legs.place(gait, heading, this.phase, this.scratch, this.trunk, pose.feet);
    this.trunk(this.phase, pose);
    const { swing } = this;
    swing.phase = this.phase;
    swing.way = heading.way;
    swing.sideways = Math.min(1, Math.abs(this.facing.value) / (Math.PI / 2));
    swing.walk = this.walk.value;
    swing.dash = this.dash;
    swing.crouch = input.crouch;
    swing.firstPerson = input.firstPerson;
    swingArms(pose, swing);
    // The gun lags the chest a little.
    const step = Math.cos(2 * TAU * (this.phase - gait.bounceLow - 0.06));
    const side = Math.cos(TAU * (this.phase - 0.08));
    const pace = Math.min(1, 0.3 + 0.7 * (heading.speed / RUNNING_SPEED));
    const calm = (1 - 0.5 * input.crouch) * (1 - AIM_CALM * input.aim) * pace;
    // It is felt up and down and to and fro: the barrel hardly turns.
    const firm = calm * (1 + 0.5 * input.sprint);
    pose.gun.turn.front += 0.5 * DEG * step * calm;
    pose.gun.turn.yaw += 0.3 * DEG * side * calm;
    pose.gun.roll += 0.6 * DEG * side * calm;
    pose.gun.pocket[1] -= 0.01 * step * firm;
    pose.gun.pocket[2] -= 0.006 * step * firm;
    this.beat.step = step * calm;
    this.beat.side = side * calm;
    pose.gun.shoulderUp[0] -= (3 * step + 1.5 * side) * DEG * calm;
    pose.gun.shoulderUp[1] -= (3 * step - 1.5 * side) * DEG * calm;
    pose.headTurn.front += 1.2 * DEG * step * calm;
    if (input.run) {
      const reach = input.run.shoulders * DEG * input.run.share * Math.cos(TAU * (this.phase - 0.045)) * heading.way;
      pose.gun.shoulderForward[0] -= reach;
      pose.gun.shoulderForward[1] += reach;
    }
  }
}
