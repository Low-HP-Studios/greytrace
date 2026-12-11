import * as THREE from "three";
import { loadGlbWithAnimations } from "../AssetLoader";
import type { CharacterAnimState } from "./scene-constants";

export type GtFootstep = { foot: "left" | "right"; t: number };

type GtClipMeta = {
  /** Ground speed (m/s) the loop covers at 1x playback; null for in-place clips. */
  naturalSpeed: number | null;
  /** Foot plants as fractions of the loop. */
  footsteps: readonly GtFootstep[];
  oneShot?: true;
};

const NO_STEPS: readonly GtFootstep[] = [];
const STEPS_LEFT_FIRST: readonly GtFootstep[] = [
  { foot: "left", t: 0 },
  { foot: "right", t: 0.5 },
];
const STEPS_WALK_BACK: readonly GtFootstep[] = [
  { foot: "left", t: 0.38 },
  { foot: "right", t: 0.88 },
];
const STEPS_JOG_BACK: readonly GtFootstep[] = [
  { foot: "right", t: 0.16 },
  { foot: "left", t: 0.66 },
];
const STEPS_CROUCH_BACK: readonly GtFootstep[] = [
  { foot: "right", t: 0.03 },
  { foot: "left", t: 0.53 },
];

const hold: GtClipMeta = { naturalSpeed: null, footsteps: NO_STEPS };
const oneShot: GtClipMeta = { naturalSpeed: null, footsteps: NO_STEPS, oneShot: true };
const loop = (
  naturalSpeed: number,
  footsteps: readonly GtFootstep[] = STEPS_LEFT_FIRST,
): GtClipMeta => ({ naturalSpeed, footsteps });

const WALK_SPEED = 1.06;
const JOG_SPEED = 5.6;
const RUN_SPEED = 8.6;
const CROUCH_SPEED = 2.73;

/**
 * Clips of a gt_rig animation GLB (scripts/blender/make_anims.py) with the
 * per-clip data from the export reports (gt_*_anims_*.report.json); speeds and
 * foot plants are the same for every body. The clips are in place, in metres,
 * and use the body's own bone names, so they need no retargeting, scaling or
 * root-motion stripping.
 */
const GT_CLIP_META = {
  rifleIdle: hold,
  rifleAimHold: hold,
  rifleWalk: loop(WALK_SPEED),
  rifleWalkBack: loop(WALK_SPEED, STEPS_WALK_BACK),
  rifleWalkLeft: loop(WALK_SPEED),
  rifleWalkRight: loop(WALK_SPEED),
  rifleJog: loop(JOG_SPEED),
  rifleJogBack: loop(4.2, STEPS_JOG_BACK),
  rifleJogLeft: loop(4.5),
  rifleJogRight: loop(4.5),
  rifleRun: loop(RUN_SPEED),
  rifleCrouchIdle: hold,
  rifleCrouchAim: hold,
  // Pistol upper bodies (played over the rifle clips' legs).
  pistolIdle: hold,
  pistolAimHold: hold,
  pistolCrouchIdle: hold,
  pistolCrouchAim: hold,
  rifleCrouchWalk: loop(CROUCH_SPEED),
  rifleCrouchWalkBack: loop(CROUCH_SPEED, STEPS_CROUCH_BACK),
  rifleCrouchWalkLeft: loop(CROUCH_SPEED),
  rifleCrouchWalkRight: loop(CROUCH_SPEED),
  rifleReload: oneShot,
  idle: hold,
  walk: loop(WALK_SPEED),
  walkBack: loop(WALK_SPEED, STEPS_WALK_BACK),
  walkLeft: loop(WALK_SPEED),
  walkRight: loop(WALK_SPEED),
  jog: loop(JOG_SPEED),
  sprint: loop(RUN_SPEED),
  crouchIdle: hold,
  crouchWalk: loop(CROUCH_SPEED),
  crouchWalkBack: loop(CROUCH_SPEED, STEPS_CROUCH_BACK),
  crouchWalkLeft: loop(CROUCH_SPEED),
  crouchWalkRight: loop(CROUCH_SPEED),
  death: oneShot,
  // Movement actions: the slide holds, the rest are seeked by the move's
  // progress (PlayerController's MovementActionState).
  rifleSlide: hold,
  rifleMantle: oneShot,
  rifleVault: oneShot,
  rifleWallKick: oneShot,
  rifleLand: oneShot,
} satisfies Record<string, GtClipMeta>;

export type GtClipName = keyof typeof GT_CLIP_META;
export type CharacterClipSet = Map<GtClipName, THREE.AnimationClip>;

export const GT_CLIP_NAMES = Object.keys(GT_CLIP_META) as GtClipName[];

function clipMeta(name: string): GtClipMeta | undefined {
  return (GT_CLIP_META as Record<string, GtClipMeta>)[name];
}

export function isOneShotGtClip(name: string): boolean {
  return clipMeta(name)?.oneShot === true;
}

/** A loop that travels over the ground (has a stride and foot plants). */
export function isLocomotionGtClip(name: string): boolean {
  return clipMeta(name)?.naturalSpeed != null;
}

export function getGtClipFootsteps(name: string): readonly GtFootstep[] {
  return clipMeta(name)?.footsteps ?? NO_STEPS;
}

const clipSetCache = new Map<string, Promise<CharacterClipSet | null>>();

export function loadCharacterClipSet(
  url: string,
): Promise<CharacterClipSet | null> {
  const cached = clipSetCache.get(url);
  if (cached) return cached;

  const request = (async () => {
    const gltf = await loadGlbWithAnimations(url);
    if (!gltf) {
      console.warn("[Character] Animation GLB failed to load:", url);
      return null;
    }
    const clips: CharacterClipSet = new Map();
    for (const name of GT_CLIP_NAMES) {
      const clip = gltf.animations.find((entry) => entry.name === name);
      if (clip) {
        clips.set(name, clip);
      } else {
        console.warn(`[Character] Clip "${name}" missing in`, url);
      }
    }
    return clips.size > 0 ? clips : null;
  })();

  clipSetCache.set(url, request);
  return request;
}

type Motion =
  | "idle"
  | "forward"
  | "back"
  | "left"
  | "right"
  | "crouchIdle"
  | "crouchForward"
  | "crouchBack"
  | "crouchLeft"
  | "crouchRight"
  | "reload";

// Game state -> what the legs do. The set has no start/stop/enter/exit
// transitions and no diagonals, so those states borrow the nearest loop (the
// game times its transitions itself; nothing waits for a clip to finish).
const STATE_MOTION: Record<CharacterAnimState, Motion> = {
  idle: "idle",
  walkStop: "idle",
  crouchExit: "idle",
  rifleIdle: "idle",
  rifleRunStop: "idle",
  rifleCrouchExit: "idle",
  rifleAimHold: "idle",
  walk: "forward",
  walkStart: "forward",
  walkForwardLeft: "forward",
  walkForwardRight: "forward",
  rifleWalk: "forward",
  rifleWalkForwardLeft: "forward",
  rifleWalkForwardRight: "forward",
  rifleAimWalk: "forward",
  rifleJog: "forward",
  rifleJogForwardLeft: "forward",
  rifleJogForwardRight: "forward",
  sprint: "forward",
  rifleRun: "forward",
  rifleRunStart: "forward",
  walkBack: "back",
  walkBackwardLeft: "back",
  walkBackwardRight: "back",
  rifleWalkBack: "back",
  rifleWalkBackwardLeft: "back",
  rifleWalkBackwardRight: "back",
  rifleAimWalkBack: "back",
  rifleJogBack: "back",
  rifleJogBackwardLeft: "back",
  rifleJogBackwardRight: "back",
  walkLeft: "left",
  rifleWalkLeft: "left",
  rifleAimWalkLeft: "left",
  rifleJogLeft: "left",
  walkRight: "right",
  rifleWalkRight: "right",
  rifleAimWalkRight: "right",
  rifleJogRight: "right",
  crouchEnter: "crouchIdle",
  crouchIdle: "crouchIdle",
  rifleCrouchEnter: "crouchIdle",
  rifleCrouchIdle: "crouchIdle",
  // Only reaches the legs during a slide glide, where the feet stay planted.
  rifleCrouchWalk: "crouchIdle",
  crouchForward: "crouchForward",
  crouchBack: "crouchBack",
  crouchLeft: "crouchLeft",
  crouchRight: "crouchRight",
  rifleReload: "reload",
};

// The gait is picked by the actual ground speed, with a dead band so it does
// not flip at a boundary. Game speeds sit on the clips' natural speeds (rifle
// walk 1.06, jog 5.6, sprint 8.6 m/s), so the rates stay near 1x; the clamps
// only matter while accelerating and for the unarmed speeds in between.
const WALK_TO_JOG_SPEED = 2.4;
const JOG_TO_RUN_SPEED = 7.1;
const GAIT_SWITCH_DEAD_BAND = 0.3;
const RATE_MIN = 0.5;
const RATE_MAX = 1.6;
const WALK_RATE_MAX = 2.4;

export type ForwardGait = "walk" | "jog" | "run";

/** Full-body movement action clips (slide, mantle, vault, wall kick, landing). */
export type GtMovementActionClip =
  | "rifleSlide"
  | "rifleMantle"
  | "rifleVault"
  | "rifleWallKick"
  | "rifleLand";

export type ClipSetRequest = {
  state: CharacterAnimState;
  lowerState: CharacterAnimState | null;
  upperState: CharacterAnimState | null;
  /** Planar speed in m/s. */
  groundSpeed: number;
  /** Rifle in hand. Defaults to what the state names say. */
  armed?: boolean;
  /** ADS or firing: the upper body holds the aim pose over the legs. */
  aiming?: boolean;
  /** A pistol-stance gun in hand: the upper body plays the pistol clips. */
  pistol?: boolean;
  /** Pistol at eye line (aiming, firing or just after a shot); else low ready. */
  pistolRaised?: boolean;
  /**
   * A movement action in progress: its clip drives the legs (and the whole
   * body unless the upper body is aiming, reloading or holding a pistol).
   */
  movementAction?: GtMovementActionClip | null;
};

/**
 * What to play: `legs` is the clip driving the lower body. With `upper` null
 * that clip plays on the whole body; otherwise `upper`'s upper body (spine1
 * and up, arms, fingers, head) replaces the legs clip's.
 */
export type ClipSetPlan = {
  legs: GtClipName;
  legsRate: number;
  upper: GtClipName | null;
  upperRate: number;
};

function resolveGait(speed: number, previous: ForwardGait): ForwardGait {
  if (previous === "walk") {
    if (speed > JOG_TO_RUN_SPEED + GAIT_SWITCH_DEAD_BAND) return "run";
    return speed > WALK_TO_JOG_SPEED + GAIT_SWITCH_DEAD_BAND ? "jog" : "walk";
  }
  if (previous === "jog") {
    if (speed > JOG_TO_RUN_SPEED + GAIT_SWITCH_DEAD_BAND) return "run";
    return speed < WALK_TO_JOG_SPEED - GAIT_SWITCH_DEAD_BAND ? "walk" : "jog";
  }
  if (speed < WALK_TO_JOG_SPEED - GAIT_SWITCH_DEAD_BAND) return "walk";
  return speed < JOG_TO_RUN_SPEED - GAIT_SWITCH_DEAD_BAND ? "jog" : "run";
}

function rateFor(clip: GtClipName, speed: number): number {
  const naturalSpeed = GT_CLIP_META[clip].naturalSpeed;
  if (naturalSpeed == null) return 1;
  return THREE.MathUtils.clamp(
    speed / naturalSpeed,
    RATE_MIN,
    naturalSpeed === WALK_SPEED ? WALK_RATE_MAX : RATE_MAX,
  );
}

function isRifleState(state: CharacterAnimState | null): boolean {
  return state !== null && state.startsWith("rifle");
}

/**
 * Picks the clips and playback rates for the game's animation request.
 * Locomotion rates are ground speed / the clip's natural speed, so the feet
 * match the ground. `gaitMemory.gait` carries the gait between calls. Writes
 * into `out`.
 */
export function resolveClipSetPlan(
  request: ClipSetRequest,
  gaitMemory: { gait: ForwardGait },
  out: ClipSetPlan,
): ClipSetPlan {
  const { state, lowerState, upperState, groundSpeed } = request;
  const armed = request.armed ??
    (isRifleState(state) || isRifleState(upperState));
  const aiming = request.aiming === true;
  const reloading = armed &&
    (upperState === "rifleReload" || state === "rifleReload");
  // A slide keeps an idle base and puts the crouch on the legs.
  const sliding = lowerState !== null &&
    (state === "idle" || state === "rifleIdle");
  const legsMotion = STATE_MOTION[lowerState ?? state];
  const gait = resolveGait(groundSpeed, gaitMemory.gait);
  gaitMemory.gait = gait;

  let legs: GtClipName;
  let upper: GtClipName | null = null;
  const action = request.movementAction ?? null;
  if (action) {
    legs = action;
    // The slide leans the spine back; an overlay's own chest and head
    // rotations would tip it further (head to the sky), so the slide keeps
    // its own upper body (rifle level and forward) and the arm IK puts the
    // hands on the real gun, pistol included.
    if (armed && !request.pistol) {
      if (reloading) upper = "rifleReload";
      else if (aiming) {
        upper = action === "rifleSlide" ? null : "rifleAimHold";
      }
    }
    if (armed && request.pistol) {
      const raised = request.pistolRaised ?? aiming;
      upper = action === "rifleSlide"
        ? null
        : (raised ? "pistolAimHold" : "pistolIdle");
    }
    out.legs = legs;
    out.legsRate = 1;
    out.upper = upper;
    out.upperRate = 1;
    return out;
  }
  switch (legsMotion) {
    case "crouchIdle":
      legs = armed ? "rifleCrouchIdle" : "crouchIdle";
      break;
    case "crouchForward":
      legs = armed ? "rifleCrouchWalk" : "crouchWalk";
      break;
    case "crouchBack":
      legs = armed ? "rifleCrouchWalkBack" : "crouchWalkBack";
      break;
    case "crouchLeft":
      legs = armed ? "rifleCrouchWalkLeft" : "crouchWalkLeft";
      break;
    case "crouchRight":
      legs = armed ? "rifleCrouchWalkRight" : "crouchWalkRight";
      break;
    case "forward":
      legs = gait === "walk"
        ? (armed ? "rifleWalk" : "walk")
        : gait === "jog"
        ? (armed ? "rifleJog" : "jog")
        : (armed ? "rifleRun" : "sprint");
      break;
    case "back":
    case "left":
    case "right": {
      const walking = gait === "walk";
      if (legsMotion === "back") {
        legs = walking ? (armed ? "rifleWalkBack" : "walkBack") : "rifleJogBack";
      } else if (legsMotion === "left") {
        legs = walking ? (armed ? "rifleWalkLeft" : "walkLeft") : "rifleJogLeft";
      } else {
        legs = walking
          ? (armed ? "rifleWalkRight" : "walkRight")
          : "rifleJogRight";
      }
      // There is no unarmed backwards or sideways jog: the rifle jog's legs
      // carry the unarmed jog's upper body.
      if (!armed && !walking) upper = "jog";
      break;
    }
    default:
      // Menu and lobby stand in the rifle idle; in game an armed player
      // stands in the aim pose so the rifle stays on the crosshair.
      legs = !armed ? "idle" : state === "rifleIdle" ? "rifleIdle" : "rifleAimHold";
      break;
  }

  if (armed) {
    const crouching = legsMotion.startsWith("crouch");
    if (reloading) {
      upper = "rifleReload";
    } else if (crouching) {
      if (aiming || sliding) upper = "rifleCrouchAim";
    } else if (
      legs !== "rifleRun" &&
      GT_CLIP_META[legs].naturalSpeed != null &&
      (aiming || state.startsWith("rifleAimWalk"))
    ) {
      upper = "rifleAimHold";
    }
  }
  // Pistols: square chest and level head from the pistol clips, over every
  // gait but the sprint (the sprint carry lowers the pistol by IK).
  if (armed && request.pistol && legs !== "rifleRun") {
    const raised = request.pistolRaised ?? aiming;
    upper = legsMotion.startsWith("crouch")
      ? (raised ? "pistolCrouchAim" : "pistolCrouchIdle")
      : (raised ? "pistolAimHold" : "pistolIdle");
  }
  if (upper === legs) upper = null;

  out.legs = legs;
  out.legsRate = rateFor(legs, groundSpeed);
  out.upper = upper;
  out.upperRate = upper && GT_CLIP_META[upper].naturalSpeed != null
    ? out.legsRate
    : 1;
  return out;
}
