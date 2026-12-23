import * as THREE from "three";
import type { BlockingVolume } from "./map-layout";

// ─────────────────────────────────────────────────────────────────────────────
// Movement tuning: every number that shapes how the player moves, in one place.
// Speeds in m/s, accelerations in m/s², times in seconds, heights in metres
// (measured from the feet). PlayerController reads these; the functions below
// are pure (no allocations, results written into caller-owned objects).
// ─────────────────────────────────────────────────────────────────────────────
export const MOVEMENT_TUNING = {
  // ── Ground speeds (before the per-gun / settings movement profile scales) ──
  /** Jog base. With the default rifle jog scale (1.08) the jog is ~5.6 m/s. */
  jogSpeed: 5.2,
  /** Sprint base. With the default rifle run scale (1.13) the sprint is ~8.6 m/s. */
  sprintSpeed: 7.6,
  /** Bases of the walk (settings scale 0.2) and of the crouched speed (0.52): ~1.0 and ~2.7 m/s. */
  walkSpeed: 5.2,
  crouchSpeed: 5.2,
  /** Speed for a way to go, against straight ahead (motion New): 5.0 and 4.5 m/s where the jog is 5.6. */
  sidewaysShare: 0.893,
  backwardShare: 0.804,
  /** Down the sights the player goes no faster than this share of the jog (motion New). */
  aimShare: 0.6,

  // ── Sprint build-up (off: a sprint is at its full speed at once) ──
  /** The speed over the jog comes in over this long; 0 switches the build-up off. */
  sprintRunUpS: 0,
  /** It begins at this share of the jog. */
  sprintRunUpFrom: 0.8,
  /** Sprint or forward may slip this long without a loss; then the build-up is gone in `sprintRunUpLossS`. */
  sprintRunUpGraceS: 0.25,
  sprintRunUpLossS: 0.15,

  // ── Ground acceleration (linear "move towards": no slow exponential tail) ──
  /** Speeding up: 0 -> jog in ~0.13 s, 0 -> sprint in ~0.2 s. */
  groundAccel: 42,
  /** No input: sprint -> 0 in ~0.15 s, jog -> 0 in ~0.1 s (a bit quicker than starting). */
  groundDecel: 56,
  /** Input against the current velocity (A-D strafe flicks, reversing). */
  groundReverseDecel: 64,
  /** Still pushing, but the target is slower (sprint released, crouched, ADS): no jolt. */
  groundSlowdown: 20,

  // ── Air ──
  /** Air control: velocity change per second toward the input direction. Limited on purpose. */
  airAccel: 6,
  /** Air speed cap is max(take-off speed, this): a standing jump can still drift a little. */
  airSpeedFloor: 3.2,
  /** Jump buffer: a jump pressed this long before landing still fires on landing. */
  jumpBufferS: 0.12,
  /** Coyote time: walking off a ledge, a jump still works for this long. */
  coyoteS: 0.1,
  /** Upward speed of a jump: 1.11 m high. */
  jumpSpeed: 7.8,
  /** Pull on the way up, near the top (slower than `peakVelocity`, m/s) and on the way down. */
  gravityUp: 28,
  gravityPeak: 16,
  gravityDown: 48,
  peakVelocity: 1.4,
  /** Share of the jump speed each further jump in a row loses, and the most; all back after this long on the ground. */
  jumpPenaltyPerJump: 0.12,
  jumpPenaltyMax: 0.4,
  jumpRecoverS: 0.8,

  // ── Slide ──
  /** Ground speed needed to start a slide (a sprint, or the speed carried from one). */
  slideMinStartSpeed: 6.4,
  /** Speed added at the start of a slide (full charge). */
  slideBoost: 3.0,
  /** The boost recharges linearly from 0 to full over this long after each slide start. */
  slideBoostRechargeS: 2.4,
  /** Share of the recharged part that a slide gets before the boost is full (0: all or nothing). */
  slideEarlyPush: 1,
  /** After such an early slide the full boost is at least this far away. */
  slideEarlyWaitS: 2.4,
  /** Minimum time between two slides (stops crouch-tap spam). */
  slideCooldownS: 0.3,
  /** Hard cap on slide speed (downhill included). */
  slideMaxSpeed: 14,
  /** Flat-ground friction: decel = base + drag x speed. ~1.2 s from a boosted sprint to the exit speed. */
  slideFrictionBase: 3.6,
  slideFrictionDrag: 0.34,
  /**
   * Early-slide grace: for the first `slideEarlyS` of a slide the friction is
   * only `slideEarlyFrictionScale` of the full value, then it ramps to full
   * over `slideEarlyBlendS`. A jump in that window carries nearly all of the
   * boosted entry speed, so a slide-jump at a normal human timing (anywhere
   * in the first ~0.4 s) beats a sprint jump; the friction bites after that.
   */
  slideEarlyS: 0.4,
  slideEarlyBlendS: 0.25,
  slideEarlyFrictionScale: 0.1,
  /** Downhill pull = this x sin(slope). Above ~8 degrees a slide speeds up. */
  slideSlopeAccel: 21,
  /** Friction falls off downhill: at this grade (rise/run) it is at its minimum. */
  slideSlopeReliefGrade: 0.22,
  /** ... which is this share of flat friction. */
  slideSlopeMinFriction: 0.25,
  /** The slide ends (into a crouch) below this speed. */
  slideExitSpeed: 3.4,
  /** Hard cap on one slide's length. */
  slideMaxS: 3.0,
  /** How fast the slide heading follows the move input (rad/s). */
  slideSteerRate: 1.1,
  /** Share of slide speed a slide-jump carries into the air. */
  slideJumpCarry: 1,
  /** Jump height of a slide-jump relative to a normal jump. */
  slideJumpHeightScale: 1,

  // ── Crouching view (motion New): time to about halfway ──
  crouchDownS: 0.13,
  crouchUpS: 0.16,

  // ── Mantle (climb onto a ledge) ──
  /** Ledge heights (top - feet) a grounded jump + forward climbs. Waist to head-plus. */
  mantleMinHeight: 0.5,
  mantleMaxHeight: 2.2,
  /** In the air the hands reach this far above the feet. */
  mantleAirMaxHeight: 1.6,
  /** Smallest ledge an airborne mantle bothers with (below it the landing handles it). */
  mantleAirMinHeight: 0.04,
  /** How far ahead of the body (beyond the radius) a ledge is looked for. */
  mantleReach: 0.55,
  /** Climb time = base + perMetre x height. 1.0 m ~0.42 s, 1.6 m ~0.5 s. */
  mantleBaseS: 0.28,
  mantlePerMetreS: 0.14,
  /** Share of the climb spent rising (the rest moves onto the ledge). */
  mantleRiseShare: 0.62,
  /** How far past the edge the player ends up (beyond the radius). */
  mantleLandInset: 0.12,
  /** Forward speed after a mantle while forward is held. */
  mantleExitSpeed: 3.6,

  // ── Vault (hop over a low obstacle while sprinting) ──
  /** Obstacle heights that are vaulted (waist height or lower). */
  vaultMinHeight: 0.3,
  vaultMaxHeight: 1.1,
  /** Obstacles deeper than this (along the run) are climbed onto instead. */
  vaultMaxDepth: 1.3,
  /** Planar speed needed to vault automatically. */
  vaultMinSpeed: 6.0,
  /** Feet clear the top by this much. */
  vaultClearance: 0.14,
  /** Vault time = path length / speed, clamped. */
  vaultMinS: 0.26,
  vaultMaxS: 0.5,
  /** Share of planar speed kept through a vault. */
  vaultSpeedKeep: 0.94,
  /** The camera rises only this share of the feet's arc (legs tuck, head stays level-ish). */
  vaultCameraRise: 0.35,

  // ── Wall jump ──
  /** Wall must be within this gap of the body (beyond the radius). */
  wallJumpReach: 0.32,
  /** Kick: speed away from the wall, and upward speed. */
  wallJumpPush: 5.6,
  wallJumpUp: 7.0,
  /** Share of the velocity along the wall that is kept. */
  wallJumpTangentKeep: 0.85,
  /** Wall jumps per airtime (reset on landing), and the gap between two. */
  wallJumpMaxPerAir: 2,
  wallJumpCooldownS: 0.28,
  /** No wall jump this soon after leaving the ground (a plain jump next to a wall). */
  wallJumpMinAirS: 0.12,

  // ── Camera feedback (first person) ──
  /** Landing dip: metres per m/s of impact speed, capped. Dips and recovers in ~0.3 s. */
  landDipPerMps: 0.011,
  landDipMax: 0.085,
  landDipPeakS: 0.07,
  /** Impacts slower than this give no dip (small steps). */
  landDipMinImpact: 2.5,
  /**
   * Slide: extra camera drop (on top of the crouch height) and a small roll.
   * The drop puts the eye where the rifleSlide clip's head is (about 0.8 m),
   * so the first-person body is not lifted off the ground to meet the camera.
   */
  slideCameraDrop: 0.27,
  slideCameraRollDeg: 3.2,
  /** Slide FOV bump (degrees), off while aiming. */
  slideFovBump: 2,
  /**
   * First-person gun during a mantle or vault: dips this far (barrel down,
   * degrees) and drops this much (metres) at the hardest part of the climb,
   * both hands staying on it, then comes back up. Off while aiming.
   */
  traversalGunDipDeg: 6,
  traversalGunDropM: 0.015,
} as const;

export type MovementTuning = typeof MOVEMENT_TUNING;

/** A blocking volume's top can be stood on only if it is at least this wide both ways. */
export const STANDABLE_TOP_MIN_WIDTH = 1.1;

export const SPRINT_FORWARD_THRESHOLD = 0.25;
export const SPRINT_LATERAL_RATIO = 0.8;

/** Animation-side tuning (character locomotion playback); not gameplay. */
export type Phase1MovementConfig = {
  locomotionVisualInputDamp: number;
  locomotionScaleMin: number;
  locomotionScaleMax: number;
  visualVelocityAuthorityStartSpeed: number;
  visualVelocityAuthorityFullSpeed: number;
  velocitySnapThreshold: number;
  airSteerTurnRate: number;
};

export type PlanarMovementIntent = {
  moveX: number;
  moveY: number;
  aimYaw: number;
  desiredSpeed: number;
};

export type AirborneMomentumStepState = {
  hasDirectionalInput: boolean;
  desiredHeadingYaw: number;
  momentumSpeed: number;
};

export const PHASE1_MOVEMENT_CONFIG: Phase1MovementConfig = {
  locomotionVisualInputDamp: 8,
  locomotionScaleMin: 0.55,
  locomotionScaleMax: 1.25,
  visualVelocityAuthorityStartSpeed: 0.12,
  visualVelocityAuthorityFullSpeed: 0.9,
  velocitySnapThreshold: 0.08,
  airSteerTurnRate: 1.6,
};

export const AIR_STEER_TURN_RATE = PHASE1_MOVEMENT_CONFIG.airSteerTurnRate;

const PLANAR_EPSILON = 1e-4;

export function isSprintInputEligible(moveX: number, moveY: number): boolean {
  return moveY > SPRINT_FORWARD_THRESHOLD &&
    moveY >= Math.abs(moveX) * SPRINT_LATERAL_RATIO;
}

export function resolveDesiredPlanarVelocity(
  out: THREE.Vector2,
  intent: PlanarMovementIntent,
): THREE.Vector2 {
  const { moveX, moveY, aimYaw, desiredSpeed } = intent;
  if (
    desiredSpeed <= PLANAR_EPSILON ||
    (Math.abs(moveX) <= PLANAR_EPSILON && Math.abs(moveY) <= PLANAR_EPSILON)
  ) {
    out.set(0, 0);
    return out;
  }

  const sinYaw = Math.sin(aimYaw);
  const cosYaw = Math.cos(aimYaw);
  out.set(
    (moveX * cosYaw - moveY * sinYaw) * desiredSpeed,
    (-moveX * sinYaw - moveY * cosYaw) * desiredSpeed,
  );
  return out;
}

export function resolveLocalPlanarVector(
  out: THREE.Vector2,
  worldX: number,
  worldZ: number,
  aimYaw: number,
): THREE.Vector2 {
  const sinYaw = Math.sin(aimYaw);
  const cosYaw = Math.cos(aimYaw);
  out.set(
    worldX * cosYaw - worldZ * sinYaw,
    -(worldX * sinYaw + worldZ * cosYaw),
  );
  return out;
}

// ── Ground ─────────────────────────────────────────────────────────────────

export type GroundStepResponse = "accelerate" | "slowdown" | "reverse" | "stop" | "hold";

/**
 * Moves the planar velocity toward the desired one at a constant rate (no
 * exponential tail): full speed in ~0.13-0.2 s, a stop in ~0.1-0.15 s.
 */
export function stepGroundPlanarVelocity(
  velocity: THREE.Vector2,
  desired: THREE.Vector2,
  hasInput: boolean,
  delta: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): GroundStepResponse {
  const desiredSq = hasInput ? desired.lengthSq() : 0;
  const tx = desiredSq > PLANAR_EPSILON ? desired.x : 0;
  const ty = desiredSq > PLANAR_EPSILON ? desired.y : 0;
  const dx = tx - velocity.x;
  const dy = ty - velocity.y;
  const gap = Math.sqrt(dx * dx + dy * dy);
  if (gap <= PLANAR_EPSILON) {
    velocity.set(tx, ty);
    return "hold";
  }
  let rate: number;
  let response: GroundStepResponse;
  if (desiredSq <= PLANAR_EPSILON) {
    rate = tuning.groundDecel;
    response = "stop";
  } else if (velocity.x * tx + velocity.y * ty < 0) {
    rate = tuning.groundReverseDecel;
    response = "reverse";
  } else if (desiredSq < velocity.lengthSq()) {
    rate = tuning.groundSlowdown;
    response = "slowdown";
  } else {
    rate = tuning.groundAccel;
    response = "accelerate";
  }
  const step = Math.min(gap, rate * delta);
  velocity.x += (dx / gap) * step;
  velocity.y += (dy / gap) * step;
  return response;
}

/** How far a sprint has built up. Caller-owned; stepped by `stepSprintRunUp`. */
export type SprintRunUp = { share: number; lostS: number };

/** One step on the ground. Aiming drops the build-up at once, everything else after a short grace. */
export function stepSprintRunUp(
  runUp: SprintRunUp,
  sprinting: boolean,
  aiming: boolean,
  planarSpeed: number,
  jogSpeed: number,
  delta: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): void {
  if (tuning.sprintRunUpS <= 0) {
    runUp.share = 1;
    runUp.lostS = 0;
  } else if (sprinting) {
    runUp.lostS = 0;
    if (planarSpeed >= jogSpeed * tuning.sprintRunUpFrom) {
      runUp.share = Math.min(1, runUp.share + delta / tuning.sprintRunUpS);
    }
  } else {
    runUp.lostS += delta;
    if (aiming) runUp.share = 0;
    else if (runUp.lostS > tuning.sprintRunUpGraceS) {
      runUp.share = Math.max(0, runUp.share - delta / tuning.sprintRunUpLossS);
    }
  }
}

/** Sprint speed at a share of the build-up: quick at first, then the last bit slowly. */
export function resolveSprintSpeed(jogSpeed: number, sprintSpeed: number, share: number): number {
  if (share >= 1) return sprintSpeed;
  return jogSpeed + (sprintSpeed - jogSpeed) * (1 - (1 - share) * (1 - share));
}

// ── Air ────────────────────────────────────────────────────────────────────

/**
 * Limited air control: the velocity bends toward the input direction at
 * `airAccel`, and the planar speed never exceeds `speedCap` (the take-off
 * speed, or the air floor). No input keeps the momentum as is.
 */
export function stepAirPlanarVelocity(
  velocity: THREE.Vector2,
  wishX: number,
  wishY: number,
  speedCap: number,
  delta: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): void {
  const wishSq = wishX * wishX + wishY * wishY;
  if (wishSq <= PLANAR_EPSILON) return;
  const inv = 1 / Math.sqrt(wishSq);
  velocity.x += wishX * inv * tuning.airAccel * delta;
  velocity.y += wishY * inv * tuning.airAccel * delta;
  const cap = Math.max(speedCap, tuning.airSpeedFloor);
  const speedSq = velocity.lengthSq();
  if (speedSq > cap * cap) velocity.multiplyScalar(cap / Math.sqrt(speedSq));
}

/** The air speed cap for a take-off at `planarSpeed`. */
export function resolveAirSpeedCap(
  planarSpeed: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): number {
  return Math.max(planarSpeed, tuning.airSpeedFloor);
}

/**
 * Jump-pad flight steering (kept from the original air model): turns the
 * heading toward the input at a fixed rate, at constant speed.
 */
export function stepAirbornePlanarVelocity(
  velocity: THREE.Vector2,
  delta: number,
  state: AirborneMomentumStepState,
  config: Phase1MovementConfig = PHASE1_MOVEMENT_CONFIG,
): void {
  if (state.hasDirectionalInput) {
    if (velocity.lengthSq() <= PLANAR_EPSILON) {
      velocity.set(
        -Math.sin(state.desiredHeadingYaw),
        -Math.cos(state.desiredHeadingYaw),
      );
    } else {
      rotatePlanarVelocityTowards(
        velocity,
        state.desiredHeadingYaw,
        config.airSteerTurnRate * delta,
      );
    }
  }

  if (state.momentumSpeed <= config.velocitySnapThreshold) {
    velocity.set(0, 0);
    return;
  }

  if (velocity.lengthSq() <= PLANAR_EPSILON) {
    return;
  }

  velocity.setLength(state.momentumSpeed);
}

export function snapPlanarVelocity(
  velocity: THREE.Vector2,
  threshold: number = PHASE1_MOVEMENT_CONFIG.velocitySnapThreshold,
): void {
  if (velocity.lengthSq() <= threshold * threshold) {
    velocity.set(0, 0);
  }
}

export function rotatePlanarVelocityTowards(
  velocity: THREE.Vector2,
  desiredYaw: number,
  maxTurnRadians: number,
): void {
  const speed = velocity.length();
  if (speed <= PLANAR_EPSILON) {
    return;
  }
  const currentYaw = Math.atan2(-velocity.x, -velocity.y);
  const deltaYaw = Math.atan2(
    Math.sin(desiredYaw - currentYaw),
    Math.cos(desiredYaw - currentYaw),
  );
  const nextYaw = currentYaw + THREE.MathUtils.clamp(
    deltaYaw,
    -maxTurnRadians,
    maxTurnRadians,
  );
  velocity.set(-Math.sin(nextYaw) * speed, -Math.cos(nextYaw) * speed);
}

/** Turns `yaw` toward `targetYaw` by at most `maxStep` radians. */
export function stepYawTowards(yaw: number, targetYaw: number, maxStep: number): number {
  const d = Math.atan2(Math.sin(targetYaw - yaw), Math.cos(targetYaw - yaw));
  return yaw + THREE.MathUtils.clamp(d, -maxStep, maxStep);
}

// ── Slide ──────────────────────────────────────────────────────────────────

/** Slide entry speed: the current speed plus the (partly recharged) boost, capped. */
export function resolveSlideEntrySpeed(
  currentSpeed: number,
  boostCharge: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): number {
  const charge = boostCharge >= 1 ? 1 : Math.max(0, boostCharge) * tuning.slideEarlyPush;
  return Math.min(tuning.slideMaxSpeed, currentSpeed + tuning.slideBoost * charge);
}

/** Boost charge once a slide has started: empty, or after an early slide at most `slideEarlyWaitS` short of full. */
export function resolveSlideChargeAfterStart(
  charge: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): number {
  if (charge >= 1) return 0;
  return Math.max(0, Math.min(charge, 1 - tuning.slideEarlyWaitS / tuning.slideBoostRechargeS));
}

/** Boost charge after `delta` seconds of recharge (0 right after a slide starts). */
export function rechargeSlideBoost(
  charge: number,
  delta: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): number {
  return Math.min(1, charge + delta / tuning.slideBoostRechargeS);
}

/**
 * Downhill grade along the slide heading from two ground heights `span`
 * metres apart: > 0 downhill, < 0 uphill (rise over run).
 */
export function resolveSlopeGrade(heightBehind: number, heightAhead: number, span: number): number {
  return span > PLANAR_EPSILON ? (heightBehind - heightAhead) / span : 0;
}

/** Share of the full slide friction `elapsedS` into a slide (the early-slide grace). */
export function resolveSlideFrictionScale(
  elapsedS: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): number {
  if (elapsedS <= tuning.slideEarlyS) return tuning.slideEarlyFrictionScale;
  const t = tuning.slideEarlyBlendS > 0
    ? THREE.MathUtils.clamp((elapsedS - tuning.slideEarlyS) / tuning.slideEarlyBlendS, 0, 1)
    : 1;
  return tuning.slideEarlyFrictionScale + (1 - tuning.slideEarlyFrictionScale) * t;
}

/**
 * One slide step: friction (base + drag x speed, eased off downhill and
 * during the early-slide grace) against the slope's pull. `elapsedS` is the
 * time since the slide started. Returns the new speed.
 */
export function stepSlideSpeed(
  speed: number,
  downhillGrade: number,
  delta: number,
  elapsedS = Number.POSITIVE_INFINITY,
  tuning: MovementTuning = MOVEMENT_TUNING,
): number {
  const sinSlope = downhillGrade / Math.sqrt(1 + downhillGrade * downhillGrade);
  const relief = downhillGrade > 0
    ? THREE.MathUtils.clamp(downhillGrade / tuning.slideSlopeReliefGrade, 0, 1)
    : 0;
  const frictionScale = (1 - relief * (1 - tuning.slideSlopeMinFriction)) *
    resolveSlideFrictionScale(elapsedS, tuning);
  const friction = (tuning.slideFrictionBase + tuning.slideFrictionDrag * speed) * frictionScale;
  const next = speed + (tuning.slideSlopeAccel * sinSlope - friction) * delta;
  return THREE.MathUtils.clamp(next, 0, tuning.slideMaxSpeed);
}

// ── Landing camera dip ───────────────────────────────────────────────────────

/** Dip depth (m) for a landing at `impactSpeed` m/s (downward, positive). */
export function resolveLandingDip(
  impactSpeed: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): number {
  if (impactSpeed < tuning.landDipMinImpact) return 0;
  return Math.min(tuning.landDipMax, impactSpeed * tuning.landDipPerMps);
}

/**
 * Camera dip offset `t` seconds after landing: a smooth dip (x·e^(1-x)) that
 * peaks at `landDipPeakS` and settles back by ~6x that. No snapping.
 */
export function sampleLandingDip(
  depth: number,
  t: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): number {
  if (depth <= 0 || t < 0) return 0;
  const x = t / tuning.landDipPeakS;
  if (x > 7) return 0;
  return depth * x * Math.exp(1 - x);
}

// ── Ledges, vaults and walls ─────────────────────────────────────────────────

export type TraversalKind = "none" | "mantle" | "vault";

/** What a ledge probe found. Caller-owned; written by `probeLedge`. */
export type LedgeProbe = {
  kind: TraversalKind;
  /** Ledge top (world Y) and its height above the feet. */
  topY: number;
  height: number;
  /** Where the body touches the obstacle (player centre). */
  edgeX: number;
  edgeZ: number;
  /** Where the move ends (player centre, feet height). */
  endX: number;
  endY: number;
  endZ: number;
  /** Planar path length start -> end. */
  distance: number;
  /** Path fraction at which the body is over the middle of the obstacle (vaults). */
  overFraction: number;
};

export function createLedgeProbe(): LedgeProbe {
  return {
    kind: "none",
    topY: 0,
    height: 0,
    edgeX: 0,
    edgeZ: 0,
    endX: 0,
    endY: 0,
    endZ: 0,
    distance: 0,
    overFraction: 0.5,
  };
}

export type LedgeProbeOptions = {
  radius: number;
  standHeight: number;
  /** Look this far beyond the radius. */
  reach: number;
  minHeight: number;
  maxHeight: number;
  /** Allow a vault over thin, low obstacles. */
  allowVault: boolean;
  /** Allow climbing onto a standable top. */
  allowMantle: boolean;
};

function volumeMinY(v: BlockingVolume) {
  return v.center[1] - v.size[1] / 2;
}

function volumeMaxY(v: BlockingVolume) {
  return v.center[1] + v.size[1] / 2;
}

/** True if any volume blocks a body of `radius` standing at (x, footY, z) up to `height`. */
export function isBodySpaceBlocked(
  volumes: readonly BlockingVolume[],
  x: number,
  z: number,
  footY: number,
  height: number,
  radius: number,
  ignore: BlockingVolume | null = null,
): boolean {
  for (const v of volumes) {
    if (v === ignore) continue;
    if (volumeMinY(v) >= footY + height - 1e-3 || volumeMaxY(v) <= footY + 1e-3) continue;
    const hx = v.size[0] / 2;
    const hz = v.size[2] / 2;
    const cx = THREE.MathUtils.clamp(x, v.center[0] - hx, v.center[0] + hx);
    const cz = THREE.MathUtils.clamp(z, v.center[2] - hz, v.center[2] + hz);
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz < radius * radius) return true;
  }
  return false;
}

/**
 * Looks along (dirX, dirZ) (unit) from a body at (x, footY, z) for the first
 * obstacle it would run into within `reach`, and decides whether it can be
 * climbed onto (mantle: standable top, clear space above it) or hopped over
 * (vault: low and thin, clear on the far side). Writes `out`; returns true if
 * a traversal was found.
 */
export function probeLedge(
  volumes: readonly BlockingVolume[],
  x: number,
  z: number,
  footY: number,
  dirX: number,
  dirZ: number,
  options: LedgeProbeOptions,
  out: LedgeProbe,
  tuning: MovementTuning = MOVEMENT_TUNING,
): boolean {
  out.kind = "none";
  const r = options.radius;
  const invX = Math.abs(dirX) > 1e-8 ? 1 / dirX : Infinity;
  const invZ = Math.abs(dirZ) > 1e-8 ? 1 / dirZ : Infinity;
  let best: BlockingVolume | null = null;
  let bestEnter = Infinity;
  let bestExit = 0;
  for (const v of volumes) {
    const minY = volumeMinY(v);
    const maxY = volumeMaxY(v);
    // Only obstacles in the way of the body (not overhead, not underfoot).
    if (maxY <= footY + 0.02 || minY >= footY + options.standHeight * 0.6) continue;
    const minX = v.center[0] - v.size[0] / 2 - r;
    const maxX = v.center[0] + v.size[0] / 2 + r;
    const minZ = v.center[2] - v.size[2] / 2 - r;
    const maxZ = v.center[2] + v.size[2] / 2 + r;
    let t0x: number;
    let t1x: number;
    if (invX === Infinity) {
      if (x < minX || x > maxX) continue;
      t0x = -Infinity;
      t1x = Infinity;
    } else {
      t0x = (minX - x) * invX;
      t1x = (maxX - x) * invX;
      if (t0x > t1x) {
        const s = t0x;
        t0x = t1x;
        t1x = s;
      }
    }
    let t0z: number;
    let t1z: number;
    if (invZ === Infinity) {
      if (z < minZ || z > maxZ) continue;
      t0z = -Infinity;
      t1z = Infinity;
    } else {
      t0z = (minZ - z) * invZ;
      t1z = (maxZ - z) * invZ;
      if (t0z > t1z) {
        const s = t0z;
        t0z = t1z;
        t1z = s;
      }
    }
    const tEnter = Math.max(t0x, t0z);
    const tExit = Math.min(t1x, t1z);
    if (tExit <= tEnter || tExit <= 0) continue;
    // Already pressed into it (collision keeps us a hair outside) counts as touching.
    if (tEnter < -r * 0.5 || tEnter > options.reach) continue;
    if (tEnter < bestEnter) {
      bestEnter = tEnter;
      bestExit = tExit;
      best = v;
    }
  }
  if (!best) return false;

  const topY = volumeMaxY(best);
  const height = topY - footY;
  if (height < options.minHeight || height > options.maxHeight) return false;

  const tEnter = Math.max(0, bestEnter);
  const edgeX = x + dirX * tEnter;
  const edgeZ = z + dirZ * tEnter;
  const depth = bestExit - bestEnter - 2 * r;
  const standable = best.size[0] >= STANDABLE_TOP_MIN_WIDTH &&
    best.size[2] >= STANDABLE_TOP_MIN_WIDTH;

  // Vault: low, thin, room to land on the far side, nothing over the top.
  if (
    options.allowVault &&
    height >= tuning.vaultMinHeight &&
    height <= tuning.vaultMaxHeight &&
    depth <= tuning.vaultMaxDepth
  ) {
    const tEnd = bestExit + 0.06;
    const endX = x + dirX * tEnd;
    const endZ = z + dirZ * tEnd;
    const midT = (bestEnter + bestExit) / 2;
    const midX = x + dirX * midT;
    const midZ = z + dirZ * midT;
    if (
      !isBodySpaceBlocked(volumes, endX, endZ, footY, options.standHeight, r) &&
      !isBodySpaceBlocked(volumes, midX, midZ, topY + 0.02, options.standHeight * 0.7, r * 0.8, best)
    ) {
      out.kind = "vault";
      out.topY = topY;
      out.height = height;
      out.edgeX = edgeX;
      out.edgeZ = edgeZ;
      out.endX = endX;
      out.endY = footY;
      out.endZ = endZ;
      out.distance = tEnd;
      out.overFraction = THREE.MathUtils.clamp(midT / tEnd, 0.2, 0.8);
      return true;
    }
  }

  // Mantle: a top wide enough to stand on, with room for the body on it and
  // headroom above the start to climb.
  if (!options.allowMantle || !standable) return false;
  let tEnd = tEnter + 2 * r + tuning.mantleLandInset;
  // Keep the end point on the top when the obstacle is shallow along the path.
  tEnd = Math.min(tEnd, (bestEnter + bestExit) / 2 + Math.max(0, depth / 2 - 0.05));
  const endX = x + dirX * tEnd;
  const endZ = z + dirZ * tEnd;
  if (isBodySpaceBlocked(volumes, endX, endZ, topY + 0.01, options.standHeight, r * 0.9, best)) {
    return false;
  }
  if (
    isBodySpaceBlocked(
      volumes,
      edgeX,
      edgeZ,
      Math.max(footY, topY - options.standHeight) + 0.05,
      options.standHeight,
      r * 0.8,
      best,
    )
  ) {
    return false;
  }
  out.kind = "mantle";
  out.topY = topY;
  out.height = height;
  out.edgeX = edgeX;
  out.edgeZ = edgeZ;
  out.endX = endX;
  out.endY = topY;
  out.endZ = endZ;
  out.distance = tEnd;
  out.overFraction = 1;
  return true;
}

/** Nearest wall beside the body. Caller-owned; written by `probeWall`. */
export type WallProbe = {
  /** Unit normal pointing from the wall to the player (planar). */
  normalX: number;
  normalZ: number;
  /** Gap between the body and the wall. */
  gap: number;
};

export function createWallProbe(): WallProbe {
  return { normalX: 0, normalZ: 0, gap: 0 };
}

/**
 * Finds the nearest volume face within `reach` of a body of `radius`, tall
 * enough to cover the torso (from 0.3 m above the feet to `minTop`).
 */
export function probeWall(
  volumes: readonly BlockingVolume[],
  x: number,
  z: number,
  footY: number,
  radius: number,
  reach: number,
  minTop: number,
  out: WallProbe,
): boolean {
  let bestGap = Infinity;
  for (const v of volumes) {
    if (volumeMinY(v) > footY + 0.3 || volumeMaxY(v) < footY + minTop) continue;
    const hx = v.size[0] / 2;
    const hz = v.size[2] / 2;
    const cx = THREE.MathUtils.clamp(x, v.center[0] - hx, v.center[0] + hx);
    const cz = THREE.MathUtils.clamp(z, v.center[2] - hz, v.center[2] + hz);
    const dx = x - cx;
    const dz = z - cz;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < 1e-4) continue;
    const gap = dist - radius;
    if (gap > reach || gap >= bestGap) continue;
    bestGap = gap;
    out.normalX = dx / dist;
    out.normalZ = dz / dist;
    out.gap = gap;
  }
  return bestGap !== Infinity;
}

/**
 * Wall-jump kick: keeps part of the velocity along the wall, replaces the
 * part into it with a push away. Writes the planar velocity; returns the
 * upward speed.
 */
export function applyWallJumpKick(
  velocity: THREE.Vector2,
  normalX: number,
  normalZ: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): number {
  const into = velocity.x * normalX + velocity.y * normalZ;
  const tx = velocity.x - into * normalX;
  const tz = velocity.y - into * normalZ;
  velocity.set(
    tx * tuning.wallJumpTangentKeep + normalX * tuning.wallJumpPush,
    tz * tuning.wallJumpTangentKeep + normalZ * tuning.wallJumpPush,
  );
  return tuning.wallJumpUp;
}

// ── Traversal paths (mantle / vault), sampled each frame ─────────────────────

export type TraversalPath = {
  kind: TraversalKind;
  startX: number;
  startY: number;
  startZ: number;
  edgeX: number;
  edgeZ: number;
  endX: number;
  endY: number;
  endZ: number;
  topY: number;
  height: number;
  overFraction: number;
  /** Planar path length start -> end. */
  distance: number;
  durationS: number;
  /** Upward speed at the start (m/s): a mantle from a jump keeps rising smoothly. */
  startVy: number;
};

export function createTraversalPath(): TraversalPath {
  return {
    kind: "none",
    startX: 0,
    startY: 0,
    startZ: 0,
    edgeX: 0,
    edgeZ: 0,
    endX: 0,
    endY: 0,
    endZ: 0,
    topY: 0,
    height: 0,
    overFraction: 0.5,
    distance: 0,
    durationS: 0,
    startVy: 0,
  };
}

/** Sets up a mantle or vault path from the body's position and a probe hit. */
export function beginTraversalPath(
  path: TraversalPath,
  probe: LedgeProbe,
  x: number,
  footY: number,
  z: number,
  planarSpeed: number,
  quick: boolean,
  verticalSpeed = 0,
  tuning: MovementTuning = MOVEMENT_TUNING,
): void {
  path.kind = probe.kind;
  path.startVy = Math.max(0, verticalSpeed);
  path.startX = x;
  path.startY = footY;
  path.startZ = z;
  path.edgeX = probe.edgeX;
  path.edgeZ = probe.edgeZ;
  path.endX = probe.endX;
  path.endY = probe.endY;
  path.endZ = probe.endZ;
  path.topY = probe.topY;
  path.height = probe.height;
  path.overFraction = probe.overFraction;
  path.distance = probe.distance;
  if (probe.kind === "vault") {
    const speed = Math.max(planarSpeed, tuning.vaultMinSpeed);
    path.durationS = THREE.MathUtils.clamp(
      probe.distance / speed,
      tuning.vaultMinS,
      tuning.vaultMaxS,
    );
  } else {
    const h = Math.max(0, probe.height);
    path.durationS = (tuning.mantleBaseS + tuning.mantlePerMetreS * h) * (quick ? 0.75 : 1);
  }
}

function smoothstep01(t: number) {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * Feet position along a traversal at progress u (0..1). Mantle: rise to the
 * top while closing on the edge, then move onto the ledge. Vault: constant
 * planar speed with an arc that clears the top. Smooth at both ends.
 */
export function sampleTraversalPath(
  path: TraversalPath,
  u: number,
  out: THREE.Vector3,
  tuning: MovementTuning = MOVEMENT_TUNING,
): THREE.Vector3 {
  const t = THREE.MathUtils.clamp(u, 0, 1);
  if (path.kind === "vault") {
    out.x = THREE.MathUtils.lerp(path.startX, path.endX, t);
    out.z = THREE.MathUtils.lerp(path.startZ, path.endZ, t);
    const peakY = path.topY + tuning.vaultClearance;
    // Up quickly, over, and down to the far side's floor (the start height).
    const k = path.overFraction;
    const shape = t <= k
      ? Math.sin((Math.PI / 2) * (t / k)) ** 0.6
      : Math.sin((Math.PI / 2) * (1 - (t - k) / (1 - k))) ** 0.8;
    out.y = t <= k
      ? THREE.MathUtils.lerp(path.startY, peakY, shape)
      : THREE.MathUtils.lerp(path.endY, peakY, shape);
    return out;
  }
  const rise = tuning.mantleRiseShare;
  if (t <= rise) {
    const a = t / rise;
    const s = smoothstep01(a);
    out.x = THREE.MathUtils.lerp(path.startX, path.edgeX, s);
    out.z = THREE.MathUtils.lerp(path.startZ, path.edgeZ, s);
    // Cubic Hermite: starts at the body's own upward speed (0 from the
    // ground), arrives at the top with none, never overshoots.
    const lift = path.endY - path.startY;
    const startSlope = THREE.MathUtils.clamp(
      path.startVy * path.durationS * rise,
      0,
      Math.max(0, 2 * lift),
    );
    const a2 = a * a;
    const a3 = a2 * a;
    out.y = path.startY +
      startSlope * (a3 - 2 * a2 + a) +
      lift * (-2 * a3 + 3 * a2);
  } else {
    const b = smoothstep01((t - rise) / (1 - rise));
    out.x = THREE.MathUtils.lerp(path.edgeX, path.endX, b);
    out.z = THREE.MathUtils.lerp(path.edgeZ, path.endZ, b);
    out.y = path.endY;
  }
  return out;
}

/**
 * How far the first-person camera sits below the feet's path during a
 * traversal: a vault's arc is mostly the legs tucking, so the head rises
 * only part of it.
 */
export function resolveTraversalCameraDrop(
  path: TraversalPath,
  feetY: number,
  tuning: MovementTuning = MOVEMENT_TUNING,
): number {
  if (path.kind !== "vault") return 0;
  const floorY = Math.min(path.startY, path.endY);
  return Math.max(0, feetY - floorY) * (1 - tuning.vaultCameraRise);
}

/**
 * How much the left hand is off the gun and planted on the obstacle during a
 * mantle or vault (0..1, by the move's progress); matches the plant in the
 * rifleMantle / rifleVault clips, so the arm IK lets go of the gun for it.
 */
export function resolveTraversalHandPlant(
  kind: string,
  progress: number,
): number {
  if (kind === "mantle") return plateau(progress, 0.06, 0.16, 0.62, 0.8);
  if (kind === "vault") return plateau(progress, 0.04, 0.16, 0.5, 0.7);
  return 0;
}

function plateau(t: number, a: number, b: number, c: number, d: number) {
  if (t <= a || t >= d) return 0;
  if (t < b) return smoothstep01((t - a) / (b - a));
  if (t > c) return 1 - smoothstep01((t - c) / (d - c));
  return 1;
}

/**
 * First-person gun dip during a mantle or vault (0..1 by the move's progress):
 * eases down through the pull-up and back up before the move ends.
 */
export function resolveTraversalGunDip(kind: string, progress: number): number {
  if (kind === "mantle") return plateau(progress, 0.0, 0.3, 0.55, 0.95);
  if (kind === "vault") return plateau(progress, 0.0, 0.35, 0.5, 0.95);
  return 0;
}
