import * as THREE from "three";
import { createEased, easeTowards, setEased, smoothstep } from "../../anim/ease";
import { pointFoot, raiseFoot } from "../../anim/foot-floor";
import { HumanBody } from "../../anim/human-body";
import { HumanMotion, type HumanMotionInput } from "../../anim/human-motion";
import { GUN_HEAVE } from "../../anim/parkour";
import { type PunchFrame, PunchMotion } from "../../anim/punch";
import { RUN, RunCarry, type RunFrame } from "../../anim/run-carry";
import { StanceEasing, type StanceKeys } from "../../anim/stance-easing";
import { PEEK_TRAVEL } from "../../anim/upper-body";
import type { CharacterDefinition } from "../../characters";
import type { BlockingVolume } from "../../map-layout";
import type { Melee } from "../../melee/melee";
import { VIEW_TUNING } from "../../movement";
import { CHARACTER_YAW_OFFSET } from "../scene-constants";
import { mirrored, mirrorMoves, mirrorPoint } from "./gun-side";
import type { MovementView } from "../../../sim/movement/movement-sim";
import type { MoveWorld } from "../../../sim/movement/world";
import { walkOnto } from "../../footing";
import type { SlidePhase } from "../../PlayerController";
import { Parkour } from "./parkour";
import { clearPeekRoom, createPeekRoom, createPeekView, eyeRoomFor, findPeekRoom, type PeekRoom } from "./peek-room";
import { createStanceSkeleton, type StanceSkeleton } from "./weapon-stance";
import { createWeaponHandAttach } from "./weapon-visuals";

/**
 * The player's side of our own body motion (src/game/anim). The player controller
 * steps it as soon as it knows where the player is and puts the camera on its eye.
 * Outside play, and until his body has loaded, `posing` is false and nobody moves the bones.
 */

/** The eye below the head joint, as fp-body.ts places the body under the camera (metres). */
const EYE_BELOW_HEAD = 0.085;
/** Until there is a body: about where it will have his eye, over the feet (metres). */
const STANDING_EYE = 1.68;
/** The view tilts less than the head does: the eyes keep the horizon. */
const PEEK_ROLL = THREE.MathUtils.degToRad(5);
/** Flat out with empty hands it rocks with the steps, and tilts a touch into a turn: never more than about a degree. */
const DASH_ROLL = THREE.MathUtils.degToRad(0.6);
const DASH_TURN_ROLL = 0.035;
/** ... and this share of the body's lean into a turn in the air, not down the sights: at most about a degree. */
const AIR_TURN_ROLL = 0.06;

/** The lowest the eye gets crouched, over the feet: a step's dip on the crouched walk (metres). */
const LOW_EYE = 1;
/** Falling, the eye is taken to be this many seconds further down, and at least so high over the feet (metres). */
const FALL_AHEAD_SECONDS = 0.2;
const LEAST_EYE = 0.3;
/** The rise of the ground is not taken over less than this (metres). */
const LEAST_WAY = 0.005;
/** Steeper than this in one frame is a step, not a slope (metres of rise for each metre). */
const STEP_GRADE = 0.6;

/** A slide that ends over an obstacle or in the air: its tilt goes in this time (seconds). */
const SLIDE_LEFT_SECONDS = 0.2;

/** The mouse moves in jolts: the speed of a turn is taken over about this time (seconds). */
const TURN_RATE_SECONDS = 0.03;

/** Half the time the body takes from the way others see it to the way he sees it himself, under his eyes (seconds). */
const OWN_VIEW_SECONDS = 0.07;
/** Raising the sights from behind the shoulder brings the body under the eye in this part of the raise. */
const AIM_BRINGS_BODY = [0.68, 0.9] as const;
/** More than gravity, so a fall is followed as it is (m/s²). */
const MOST_VERTICAL_PULL = 70;
/** Half the time from one way to hold a gun to the other (seconds). */
const PISTOL_SECONDS = 0.09;
/** ... and from a gun to empty hands and back. */
const EMPTY_SECONDS = 0.12;
/** The gun held on the camera goes with the steps: right, up and to him, in a jog and more in a sprint (metres). */
const GUN_STEP = { side: 0.003, up: 0.006, back: 0.005, sprint: 1.1 };
/** Half the time it takes to follow them (seconds). */
const GUN_STEP_SECONDS = 0.03;
/** A foot does not come down twice in this time (seconds). */
const LEAST_STEP_SECONDS = 0.13;
/** The landing's own sound covers the feet for this long. */
const AFTER_LANDING_SECONDS = 0.2;

/** A foot is over a step this long before it gets there, and up on it in half this time again (seconds). */
const TOE_AHEAD_SECONDS = 0.05;
const FOOT_STEP_SECONDS = 0.025;

const _ankle = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _toEye = new THREE.Vector3();
const _forward = new THREE.Vector3();
const wrapAngle = (angle: number) => angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2));

/** What the player controller knows in this frame. */
export type PlayerMotionFrame = {
  position: THREE.Vector3;
  /** World velocity over the ground, x and z. */
  velocity: THREE.Vector2;
  /** The same as the keys want it. */
  wish: THREE.Vector2;
  verticalSpeed: number;
  grounded: boolean;
  sliding: boolean;
  crouched: boolean;
  sprinting: boolean;
  aiming: boolean;
  /** The peek the keys ask for, -1 to 1. */
  lean: number;
  readonly room: PeekRoom;
  /** Added to the eye, which goes over stairs as over a ramp (`Footing.eye`, metres). */
  eyeSoft: number;
  /** The same for the drawn body seen from outside: it goes over stairs as over a ramp (`Footing.body`, metres). */
  bodySoft: number;
  aimYaw: number;
  aimPitch: number;
  firstPerson: boolean;
  /** MovementSim's view: the moves over blocks and at walls. Null before the first frame. */
  moves: MovementView | null;
};

const createFrame = (): PlayerMotionFrame => ({
  position: new THREE.Vector3(), velocity: new THREE.Vector2(), wish: new THREE.Vector2(), verticalSpeed: 0, grounded: true, sliding: false,
  crouched: false, sprinting: false, aiming: false, lean: 0, room: createPeekRoom(PEEK_TRAVEL), eyeSoft: 0, bodySoft: 0,
  aimYaw: 0, aimPitch: 0, firstPerson: true, moves: null,
});

/** One character: made anew when the player changes it. */
type Player = {
  model: THREE.Object3D;
  body: HumanBody;
  motion: HumanMotion;
  arms: StanceSkeleton;
};

export class PlayerMotion {
  /** A pistol is in the hands (GameplayRuntime says so). */
  pistol = false;
  /** Nothing is in the hands (as above). */
  empty = false;
  /** ... but for a knife in the right one, held up before his chin like a fist. */
  knife = false;
  /** The motion has the body in this frame: during play, once it has loaded. */
  posing = false;
  readonly frame = createFrame();
  readonly easing = new StanceEasing();
  /** Over cover, up ledges and off walls. */
  readonly parkour = new Parkour();
  /** The gun in a run, off the aim and with the steps. */
  readonly run = new RunCarry();
  /** What the trunk and the legs do in a punch, and the guard; `fists` are the rules it goes by (GameplayRuntime says so). */
  readonly punch = new PunchMotion();
  fists: Melee | null = null;
  private readonly punchFrame: PunchFrame = { far: 0, low: 0, inAir: false, empty: false, knife: false, dash: 0, sliding: false };
  private readonly runFrame: RunFrame = { sprinting: false, hands: false, aiming: false, busy: 0, running: false, speed: 0, verticalSpeed: 0, turnRate: 0, aimPitch: 0 };
  private readonly runTrunk = { share: 0, chest: 0, sway: 0, faces: 0, shoulders: 0 };
  /** He aims or fires, and his left hand has a magazine or another gun to see to (GameplayRuntime says so). */
  gunBusy = 0;
  handBusy = false;
  private readonly keys: StanceKeys = { crouch: 0, lean: 0, sprint: 0, aim: 0 };
  private readonly input: HumanMotionInput = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false, crouch: 0, lean: 0,
    sprint: 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: 0, pistol: 0, empty: 0,
  };
  /** 0-1: the body is the one he sees himself. After V it takes a moment. */
  private readonly ownView = createEased();
  private readonly pistolShare = createEased();
  private readonly emptyShare = createEased();
  private readonly gunBeat = { step: createEased(), side: createEased() };
  private player: Player | null = null;
  private fresh = true;
  private keysFresh = true;
  /** Where his twin is, and how he goes and looks: what the body is posed by (`gun-side.ts`). With the gun in the right hand that is himself. */
  readonly twin = { position: new THREE.Vector3(), velocity: new THREE.Vector2(), yaw: 0 };
  /** Where the camera is in first person, also while it is still on its way there. */
  readonly eyeSpot = new THREE.Vector3();
  private readonly holder = new THREE.Camera();
  /** Where the character stood the frame before. */
  private lastYaw = 0;
  /** Radians a second, + left. */
  private turnRate = 0;
  private readonly view = createPeekView(PEEK_TRAVEL);
  private readonly eye = { right: 0, height: STANDING_EYE };
  /** Where the player stood in the last frame. */
  private readonly feet = new THREE.Vector3();
  private readonly slide = { phase: "none" as SlidePhase, from: 0, shown: 0 };
  /** The height of the ground each foot goes by (in the world), and whether that is of the last frame. */
  private readonly footGround: [number, number] = [0, 0];
  private feetStand = false;
  private sinceStep = 0;
  private sinceAir = 0;

  /** Takes a character over, and says so to `attached`; returns how to let it go. */
  attach(model: THREE.Object3D, { weaponAttach }: Pick<CharacterDefinition, "weaponAttach">, attached?: () => void): () => void {
    if (weaponAttach) {
      const body = new HumanBody(model, createWeaponHandAttach(weaponAttach));
      this.player = { model, body, motion: new HumanMotion(body), arms: createStanceSkeleton(model) };
      attached?.();
    }
    return () => {
      this.player = null;
      this.posing = false;
      // The next body stands in its pose at once; the keys, and with them a crouch or a peek, are where they are.
      this.fresh = true;
    };
  }

  /** A spawn or a teleport: the next frame stands in its pose at once. */
  reset(): void {
    this.fresh = true;
    this.keysFresh = true;
    this.feetStand = false;
  }

  /** One frame of the body, from `frame`. Outside play (`playing`) the bones are left alone. */
  step(playing: boolean, dt: number): void {
    const { player, frame, parkour, twin } = this;
    mirrorPoint(twin.position.copy(frame.position));
    twin.velocity.set(mirrored(frame.velocity.x), frame.velocity.y);
    twin.yaw = mirrored(frame.aimYaw);
    this.stepKeys(dt);
    this.stepPunch(dt);
    if (this.fresh) setEased(this.ownView, frame.firstPerson ? 1 : 0);
    else easeTowards(this.ownView, frame.firstPerson ? 1 : 0, OWN_VIEW_SECONDS, dt);
    if (this.fresh || !frame.moves) parkour.reset();
    else {
      parkour.step(
        mirrorMoves(frame.moves), twin.position, twin.yaw, player?.motion.leadFoot ?? 0, this.gunBusy, this.handBusy, dt,
        this.posing && player ? player.motion.pose.feet : null,
      );
    }
    const was = this.posing;
    this.posing = playing && player !== null;
    if (this.fresh || !this.posing) this.run.reset();
    if (!player) return;
    if (this.posing) {
      this.pose(player, was, dt);
      const { head } = player.body;
      this.eye.right = mirrored(-head.x);
      this.eye.height = head.y + player.motion.bow - EYE_BELOW_HEAD;
    }
    this.lastYaw = frame.aimYaw;
    this.fresh = false;
  }

  private stepPunch(dt: number): void {
    const { punch, fists, punchFrame, frame } = this;
    if (!fists) return;
    const { view, row } = fists;
    _toEye.subVectors(view.aim, this.eyeSpot);
    punchFrame.far = view.active ? Math.hypot(_toEye.x, _toEye.z) : 0;
    punchFrame.low = view.active ? -_toEye.y : 0;
    punchFrame.inAir = !frame.grounded;
    punchFrame.empty = this.empty;
    punchFrame.knife = this.knife;
    punchFrame.dash = this.dash;
    punchFrame.sliding = frame.sliding;
    punch.step(view, row, punchFrame, dt);
  }

  /** In every frame, also without a body. */
  private stepKeys(dt: number): void {
    const { frame, keys, easing } = this;
    const { room } = frame;
    keys.crouch = frame.crouched || frame.sliding ? 1 : 0;
    keys.lean = THREE.MathUtils.clamp(frame.lean, -room.leftSoon / PEEK_TRAVEL, room.rightSoon / PEEK_TRAVEL);
    keys.aim = frame.aiming ? 1 : 0;
    keys.sprint = frame.sprinting && !keys.crouch && !keys.aim ? 1 : 0;
    easing.crouchDownSeconds = VIEW_TUNING.crouchDownS;
    easing.crouchUpSeconds = VIEW_TUNING.crouchUpS;
    if (this.keysFresh) {
      this.keysFresh = false;
      easing.snap(keys);
      setEased(this.pistolShare, this.pistol ? 1 : 0);
      setEased(this.emptyShare, this.empty ? 1 : 0);
      return;
    }
    easing.step(keys, dt, Math.abs(easing.lean) > Math.abs(keys.lean) && keys.lean !== frame.lean);
    easing.limitLean(room.leftNow / PEEK_TRAVEL, room.rightNow / PEEK_TRAVEL, keys.lean, dt);
    easeTowards(this.pistolShare, this.pistol ? 1 : 0, PISTOL_SECONDS, dt);
    easeTowards(this.emptyShare, this.empty ? 1 : 0, EMPTY_SECONDS, dt);
  }

  private pose(player: Player, was: boolean, dt: number): void {
    const { frame, easing, input, twin } = this;
    const { model, motion } = player;
    const root = model.parent;
    if (root) {
      const yaw = twin.yaw + CHARACTER_YAW_OFFSET;
      root.position.copy(twin.position);
      root.position.y += this.bodyRise;
      root.rotation.set(0, yaw, 0);
      root.updateMatrixWorld(true);
    }
    if (!was || this.fresh) motion.reset();
    const sin = Math.sin(twin.yaw);
    const cos = Math.cos(twin.yaw);
    const { x, y } = twin.velocity;
    input.velocityRight = x * cos - y * sin;
    input.velocityForward = -x * sin - y * cos;
    // A climb and a kick change it at once; the body takes a moment, and the eye with it.
    const most = MOST_VERTICAL_PULL * dt;
    input.verticalSpeed = this.parkour.active
      ? THREE.MathUtils.clamp(frame.verticalSpeed, input.verticalSpeed - most, input.verticalSpeed + most)
      : frame.verticalSpeed;
    input.grounded = frame.grounded;
    input.sliding = frame.sliding;
    // How the ground rises on his way: a slide lies along it.
    const { feet } = this;
    const way = Math.hypot(twin.position.x - feet.x, twin.position.z - feet.z);
    const rise = frame.position.y - feet.y;
    if (this.fresh || !frame.grounded) input.grade = 0;
    else if (way > LEAST_WAY && Math.abs(rise) < STEP_GRADE * way) input.grade = rise / way;
    feet.copy(twin.position);
    input.crouch = easing.crouch;
    input.lean = mirrored(easing.lean);
    input.sprint = easing.sprint;
    input.aim = easing.aim;
    input.aimPitch = frame.aimPitch;
    input.aimYaw = twin.yaw;
    input.firstPerson = this.ownView.value;
    input.pistol = this.pistolShare.value;
    input.empty = this.emptyShare.value;
    input.parkour = frame.moves ? this.parkour.cue : null;
    input.run = this.stepRun(motion, dt);
    input.punch = this.punch.idle ? null : this.punch.cue;
    motion.update(input, dt);
    this.run.follow(motion.mode === "move" ? motion.phase : null, motion.cycleSeconds(), dt);
    const { step, side } = this.gunBeat;
    easeTowards(step, motion.beat.step, GUN_STEP_SECONDS, dt);
    easeTowards(side, motion.beat.side, GUN_STEP_SECONDS, dt);
    this.sinceStep += dt;
    this.sinceAir = motion.mode === "air" ? 0 : this.sinceAir + dt;
  }

  /** What the run does to the gun, and the part of it that is the trunk's; null when there is none. */
  private stepRun(motion: HumanMotion, dt: number): HumanMotionInput["run"] {
    const { run, runFrame, runTrunk, frame, keys } = this;
    const { cue, handShare } = this.parkour;
    runFrame.sprinting = keys.sprint > 0;
    runFrame.hands = this.empty || this.handBusy || handShare > 0 || cue.tuck + cue.climb + cue.wallFoot + cue.gunUp + cue.thrown > 0.02;
    runFrame.aiming = keys.aim > 0;
    runFrame.busy = this.gunBusy;
    runFrame.running = motion.mode === "move" && frame.grounded && keys.crouch === 0;
    runFrame.speed = Math.hypot(frame.velocity.x, frame.velocity.y);
    runFrame.verticalSpeed = frame.grounded ? 0 : frame.verticalSpeed;
    runFrame.turnRate = mirrored(this.turnRate);
    runFrame.aimPitch = frame.aimPitch;
    run.step(runFrame, dt);
    if (run.off) return null;
    // Before his own eyes the shoulders do less, or the gun is out of the left hand's reach in every other step.
    const seen = 1 - 0.5 * this.ownViewShare;
    runTrunk.share = run.share;
    runTrunk.chest = RUN.chest * seen;
    runTrunk.sway = RUN.sway * seen;
    runTrunk.faces = RUN.faces;
    runTrunk.shoulders = RUN.shoulders * seen;
    return runTrunk;
  }

  /** How far the drawn body is over the player's feet (metres): on stairs, and only as others see it. */
  get bodyRise(): number {
    return this.frame.bodySoft * (1 - this.ownView.value);
  }

  /**
   * The hips go up a ramp where the feet have stairs: puts each foot on the step under it.
   * `rise`: how far the body is over the player's feet for that (metres). In the end of the
   * frame's work on the legs, before the picture.
   */
  stepFeet(world: MoveWorld, rise: number, dt: number): void {
    const { player, frame, posing, footGround } = this;
    if (!player || !posing) {
      this.feetStand = false;
      return;
    }
    const { position, velocity } = this.twin;
    const at = position.y + rise;
    const { legs } = player.body;
    const stands = frame.grounded && !frame.sliding;
    for (let i = 0; i < 2; i += 1) {
      let ground = at;
      if (stands) {
        // The toes are over the next step before the ankle is.
        const { foot, toe } = legs[i];
        _ankle.setFromMatrixPosition(foot.bone.matrixWorld);
        _toe.setFromMatrixPosition(toe.bone.matrixWorld);
        ground = Math.max(
          walkOnto(world, mirrored(_ankle.x), _ankle.z, position.y),
          walkOnto(world, mirrored(_toe.x + velocity.x * TOE_AHEAD_SECONDS), _toe.z + velocity.y * TOE_AHEAD_SECONDS, position.y),
        );
      }
      const from = this.feetStand ? footGround[i] : at;
      footGround[i] = ground + (from - ground) * 0.5 ** (dt / FOOT_STEP_SECONDS);
      // The legs of a flying punch have no ground under them: in a fast fall `footGround` is still far above.
      const flies = this.punch.cue.legs;
      const by = (footGround[i] - at) * (1 - flies);
      if (Math.abs(by) <= 1e-4) continue;
      const { matrixWorld } = legs[i].foot.bone;
      const wanted = matrixWorld.elements[13] + by;
      raiseFoot(legs[i], by);
      // Under his own eyes the hips stay on the ramp when he stands: where the leg ends too high, on the toes.
      if (by < 0) pointFoot(legs[i], (matrixWorld.elements[13] - wanted) * this.ownView.value, flies > 0);
    }
    this.feetStand = true;
  }

  /** The foot that came down in this frame, for its sound. */
  takeFootstep(): "left" | "right" | null {
    if (!this.posing || !this.player) return null;
    const { footfalls } = this.player.motion;
    if (!footfalls[0] && !footfalls[1]) return null;
    if (this.sinceStep < LEAST_STEP_SECONDS || this.sinceAir < AFTER_LANDING_SECONDS) return null;
    this.sinceStep = 0;
    return footfalls[0] ? "left" : "right";
  }

  /** How far the body is out to the side of the gun with a long one, 0 to 1; 0 with a pistol. */
  get longGunOut(): number {
    return Math.max(0, mirrored(this.easing.lean)) * (1 - Math.max(this.pistolShare.value, this.emptyShare.value));
  }

  /** 0-1: how fast the empty hands swing, for their fingers and the look of the run. */
  get dash(): number {
    return this.posing ? this.player?.motion.dash ?? 0 : 0;
  }

  /** Of two steps, 0-1: at 0 the left foot comes down, at 0.5 the right one. Goes on only in a walk or a run. */
  get stride(): number {
    return this.posing ? this.player?.motion.phase ?? 0 : 0;
  }

  /** The camera's tilt in a peek, in a turn in the air, and with the steps of a run flat out (radians, for rotateZ). */
  get roll(): number {
    const motion = this.posing ? this.player?.motion : null;
    const turn = motion?.sideLean ?? 0;
    const air = (motion?.airLean ?? 0) * AIR_TURN_ROLL * (1 - this.easing.aim);
    return -this.easing.lean * PEEK_ROLL + mirrored(air + this.dash * (DASH_ROLL * this.gunBeat.side.value + DASH_TURN_ROLL * turn));
  }

  /**
   * How much of a slide's tilt the view has (0-1). `blend`: the same for a slide that runs its
   * course, 0 to 1 on the way in and 1 to 0 on the way out. One cut short on the way in, by a
   * jump or an edge, goes out from where it is, and one that follows it in from there. One
   * that ends over an obstacle has no way out of its own.
   */
  slideView(phase: SlidePhase, blend: number, dt: number): number {
    const { slide } = this;
    if (phase !== slide.phase) {
      slide.phase = phase;
      slide.from = this.fresh ? 0 : slide.shown;
    }
    if (phase === "none") slide.shown = this.fresh ? 0 : Math.max(0, slide.shown - dt / SLIDE_LEFT_SECONDS);
    else if (phase === "recover") slide.shown = slide.from * blend;
    else slide.shown = phase === "entry" ? slide.from + (1 - slide.from) * blend : blend;
    return slide.shown;
  }

  /**
   * How far out the eye has room, into `frame.room`. `behind` 0-1: how far the camera
   * is behind the shoulder. Before `step`.
   */
  findRoom(volumes: readonly BlockingVolume[], camera: THREE.Camera, behind: number, dt: number): void {
    const { frame, view } = this;
    const turned = this.fresh || dt <= 0 ? 0 : wrapAngle(frame.aimYaw - this.lastYaw) / dt;
    this.turnRate += (turned - this.turnRate) * (this.fresh ? 1 : 1 - Math.exp(-dt / TURN_RATE_SECONDS));
    if (!this.peeks) {
      clearPeekRoom(PEEK_TRAVEL, frame.room);
      return;
    }
    const now = this.eyeHeight;
    const { x, y, z } = frame.position;
    view.centre.set(x, y + now, z);
    view.footY = y;
    view.nextHeight = y + this.nextEyeHeight(now);
    view.yaw = frame.aimYaw;
    view.pitch = frame.aimPitch;
    view.turnRate = this.turnRate;
    view.velocity.copy(frame.velocity);
    view.wish.copy(frame.wish);
    view.walking = frame.grounded && !frame.sliding;
    view.eyeRoom = eyeRoomFor(camera, behind);
    view.out = this.easing.lean * PEEK_TRAVEL;
    view.dt = dt;
    findPeekRoom(view, volumes, frame.room);
  }

  /** First person: where the steps, or a throw off a ledge, have carried the gun from its place on the camera (right, up, forward, metres). */
  gunStep(out: THREE.Vector3): void {
    if (!this.posing) {
      out.set(0, 0, 0);
      return;
    }
    const { step, side } = this.gunBeat;
    const size = 1 + GUN_STEP.sprint * this.easing.sprint;
    // In a run off the aim the gun has a swing of its own.
    out.set(-GUN_STEP.side * side.value, -GUN_STEP.up * step.value, -GUN_STEP.back * step.value).multiplyScalar(size * (1 - this.run.share));
    const { thrown } = this.parkour.cue;
    out.y -= GUN_HEAVE.down * thrown;
    out.z -= GUN_HEAVE.back * thrown;
  }

  /**
   * The player's eye: what the body stands under and the gun is held in front of in first
   * person. It is where the camera is, but after V that is still on its way from behind the
   * shoulder, and a body or a gun held on it would be thrown back and forth with it.
   */
  ownEye(camera: THREE.Camera): THREE.Camera {
    this.holder.position.copy(this.eyeSpot);
    this.holder.quaternion.copy(camera.quaternion);
    return this.holder;
  }

  /** How far the motion is the one for his own eyes (0-1): after V it comes and goes softly. */
  get ownViewShare(): number {
    return this.ownView.value;
  }

  /** How far the camera still is behind the eye, along the view (metres). */
  eyeAhead(camera: THREE.Camera): number {
    _forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const ahead = _toEye.subVectors(this.eyeSpot, camera.position).dot(_forward);
    return ahead > 1e-3 ? ahead : 0;
  }

  /** How far the body is under the eye (0-1). `aim`: how far the sight is raised. */
  bodyUnderEye(aim: number): number {
    const [from, to] = AIM_BRINGS_BODY;
    return Math.max(this.ownView.value, smoothstep((aim - from) / (to - from)));
  }

  /** The view is out to a side, on its way, or about to go. */
  private get peeks(): boolean {
    return this.frame.lean !== 0 || Math.abs(this.easing.lean) > 1e-3;
  }

  /** The eye over the feet, with `eyeSoft` in it (metres). */
  get eyeHeight(): number {
    return this.eye.height + this.frame.eyeSoft;
  }

  /** The height over the feet the eye is on its way to; `now`: where it is. */
  private nextEyeHeight(now: number): number {
    const { crouched, sliding, grounded, verticalSpeed } = this.frame;
    const next = crouched || sliding ? Math.min(now, LOW_EYE) : now;
    return grounded || verticalSpeed >= 0 ? next : Math.max(LEAST_EYE, next + verticalSpeed * FALL_AHEAD_SECONDS);
  }

  /**
   * Puts the camera on the eye. `centre` becomes the point in the middle of the
   * player from which walls stop the eye.
   */
  placeEye(position: THREE.Vector3, yaw: number, centre: THREE.Vector3, eye: THREE.Vector3): void {
    const { room } = this.frame;
    const right = THREE.MathUtils.clamp(this.eye.right, -room.left, room.right);
    centre.set(position.x, position.y + this.eyeHeight, position.z);
    eye.set(centre.x + Math.cos(yaw) * right, centre.y, centre.z - Math.sin(yaw) * right);
  }
}
