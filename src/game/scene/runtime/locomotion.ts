import * as THREE from "three";
import { type SlideState } from "../../PlayerController";
import {
  isSprintInputEligible,
  MOVEMENT_TUNING,
  PHASE1_MOVEMENT_CONFIG,
} from "../../movement";
import { type CharacterFootstepSample } from "../CharacterModel";
import { type CharacterAnimState } from "../scene-constants";

export function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

export function resolveStateDurationSeconds(progress: number, remainingMs: number) {
  const remainingFraction = Math.max(0.001, 1 - clamp01(progress));
  return Math.max(0.1, remainingMs / 1000 / remainingFraction);
}

export function resolveCrouchTransitionTargetPose(
  state: Exclude<CrouchTransitionState, "idle">,
): number {
  return state === "enter" ? 1 : 0;
}

export type RifleRunVisualState = "idle" | "start" | "running" | "stop";
export type UnarmedWalkVisualState = "idle" | "start" | "moving" | "stop";
export type CrouchTransitionState = "idle" | "enter" | "exit";

export const RIFLE_HOLD_DIAGONAL_THRESHOLD = 0.35;
export const WALK_DIAGONAL_THRESHOLD = 0.35;
export const LOCOMOTION_VISUAL_INPUT_DAMP =
  PHASE1_MOVEMENT_CONFIG.locomotionVisualInputDamp;
export const LOCOMOTION_VISUAL_LATERAL_SWITCH_THRESHOLD = 0.42;
export const LOCOMOTION_VISUAL_NEUTRAL_THRESHOLD = 0.18;
export const UNARMED_WALK_START_MS = 220;
export const UNARMED_WALK_STOP_MS = 220;
export const CROUCH_TRANSITION_SPEED_MULTIPLIER = 1.2;
export const CROUCH_ENTER_TRANSITION_MS = 200;
export const CROUCH_ENTER_BLEND_SECONDS = 0.08;
export const CROUCH_TRANSITION_MS = Math.round(
  260 / CROUCH_TRANSITION_SPEED_MULTIPLIER,
);
export const CROUCH_SPRINT_RELEASE_POSE = 0.35;
export const RIFLE_RUN_INPUT_GRACE_MS = 120;
export const RIFLE_NEUTRAL_SPRINT_STOP_SPEED = 1.25;
export const DIRECTION_CHANGE_THRESHOLD_RAD = Math.PI / 2;
export const DIRECTION_CHANGE_PAUSE_MS = 180;
export const DIRECTION_CHANGE_DAMP_RATE = 18;
export const DIRECTION_CHANGE_MIN_INPUT_LENGTH = 0.3;
export const SPRINT_STOP_RECOVERY_MS = 80;
export const SLIDE_ENTRY_VISUAL_SECONDS = 0.12;
export const SLIDE_LOWER_BODY_FADE_SECONDS = 0.08;
export const RIFLE_LOCOMOTION_SCALE_MIN = PHASE1_MOVEMENT_CONFIG.locomotionScaleMin;
export const RIFLE_LOCOMOTION_SCALE_MAX = PHASE1_MOVEMENT_CONFIG.locomotionScaleMax;
// The controller's base speeds (movement.ts), for animation playback rates.
export const PLAYER_WALK_SPEED = MOVEMENT_TUNING.jogSpeed;
export const PLAYER_SPRINT_SPEED = MOVEMENT_TUNING.sprintSpeed;
export const UNARMED_WALK_SPEED_SCALE = 0.68;

export type FootstepPhaseTracker = {
  cycle: number;
  lastNormalizedTime: number;
  /** Animation state, or the clip name for gt_rig clip sets. */
  state: string | null;
};

export type FootstepTrigger = {
  kind: "step";
  foot: "left" | "right";
} | {
  kind: "reset";
};

export type VisualLocomotionUpdateOptions = {
  pauseActive?: boolean;
  pauseDampRate?: number;
  skipSnapFromZero?: boolean;
};

export function getFootstepMarkers(state: CharacterAnimState): readonly number[] {
  if (
    state === "sprint" ||
    state === "rifleRun" ||
    state === "rifleRunStart" ||
    state === "rifleRunStop"
  ) {
    return [0.12, 0.62];
  }
  if (
    state === "crouchForward" ||
    state === "crouchBack" ||
    state === "crouchLeft" ||
    state === "crouchRight" ||
    state === "rifleCrouchWalk"
  ) {
    return [0.18, 0.68];
  }
  return [0.14, 0.64];
}

const LEFT_STEP: FootstepTrigger = { kind: "step", foot: "left" };
const RIGHT_STEP: FootstepTrigger = { kind: "step", foot: "right" };

export function consumeFootstepTrigger(
  tracker: FootstepPhaseTracker,
  sample: CharacterFootstepSample | null,
): FootstepTrigger | null {
  if (!sample) {
    const shouldReset = tracker.state !== null ||
      tracker.cycle !== 0 ||
      tracker.lastNormalizedTime !== 0;
    tracker.state = null;
    tracker.cycle = 0;
    tracker.lastNormalizedTime = 0;
    return shouldReset ? { kind: "reset" } : null;
  }

  const normalizedTime = THREE.MathUtils.clamp(
    sample.normalizedTime,
    0,
    0.9999,
  );
  // Clip sets share one clip between several states: track the clip itself.
  const sampleKey = sample.clip ?? sample.state;
  if (tracker.state !== sampleKey) {
    tracker.state = sampleKey;
    tracker.cycle = 0;
    tracker.lastNormalizedTime = normalizedTime;
    return null;
  }

  let cycle = tracker.cycle;
  if (normalizedTime + 0.001 < tracker.lastNormalizedTime) {
    cycle += 1;
  }

  const previousAbsolute = tracker.cycle + tracker.lastNormalizedTime;
  const currentAbsolute = cycle + normalizedTime;
  tracker.cycle = cycle;
  tracker.lastNormalizedTime = normalizedTime;

  if (sample.markers) {
    // The clip's own foot plants (fractions of the loop).
    for (let i = 0; i < sample.markers.length; i++) {
      const marker = sample.markers[i];
      if (
        previousAbsolute < cycle + marker.t &&
        currentAbsolute >= cycle + marker.t
      ) {
        return marker.foot === "left" ? LEFT_STEP : RIGHT_STEP;
      }
    }
    return null;
  }

  const legacyMarkers = getFootstepMarkers(sample.state);
  for (let i = 0; i < legacyMarkers.length; i++) {
    if (
      previousAbsolute < cycle + legacyMarkers[i] &&
      currentAbsolute >= cycle + legacyMarkers[i]
    ) {
      return i === 0 ? LEFT_STEP : RIGHT_STEP;
    }
  }

  return null;
}

export function isSlideMotionActive(slideState: SlideState) {
  return slideState.phase === "entry" || slideState.phase === "glide";
}

export function resolveSlideLowerBodyState(
  slideState: SlideState,
  weaponEquipped: boolean,
): CharacterAnimState {
  if (weaponEquipped) {
    return slideState.phase === "entry"
      ? "rifleCrouchEnter"
      : "rifleCrouchWalk";
  }
  return slideState.phase === "entry" ? "crouchEnter" : "crouchForward";
}

export function resolveSlidePoseBlend(slideState: SlideState) {
  if (!slideState.active) {
    return 0;
  }
  if (slideState.phase === "entry") {
    return THREE.MathUtils.smoothstep(slideState.progress, 0, 1);
  }
  if (slideState.phase === "glide") {
    return 1;
  }
  if (slideState.phase === "recover") {
    return 1 - THREE.MathUtils.smoothstep(slideState.progress, 0, 1);
  }
  return 0;
}

export function createSometimesStepWindow() {
  return 4 + Math.floor(Math.random() * 5);
}

export function resolveRifleWalkState(
  moveX: number,
  moveY: number,
): CharacterAnimState {
  const absX = Math.abs(moveX);
  const absY = Math.abs(moveY);
  const movingDiagonally = absX > RIFLE_HOLD_DIAGONAL_THRESHOLD &&
    absY > RIFLE_HOLD_DIAGONAL_THRESHOLD;
  const movingForwardDiagonally = moveY > RIFLE_HOLD_DIAGONAL_THRESHOLD &&
    absX > RIFLE_HOLD_DIAGONAL_THRESHOLD;

  if (movingForwardDiagonally) {
    return "rifleWalk";
  }

  if (movingDiagonally) {
    if (moveY >= 0) {
      return moveX >= 0 ? "rifleWalkForwardRight" : "rifleWalkForwardLeft";
    }
    return moveX >= 0 ? "rifleWalkBackwardRight" : "rifleWalkBackwardLeft";
  }

  if (absY >= absX) {
    return moveY >= 0 ? "rifleWalk" : "rifleWalkBack";
  }

  return moveX >= 0 ? "rifleWalkRight" : "rifleWalkLeft";
}

export function resolveRifleAimWalkState(
  moveX: number,
  moveY: number,
): CharacterAnimState {
  const absX = Math.abs(moveX);
  const absY = Math.abs(moveY);

  if (absY >= absX) {
    return moveY >= 0 ? "rifleAimWalk" : "rifleAimWalkBack";
  }

  return moveX >= 0 ? "rifleAimWalkRight" : "rifleAimWalkLeft";
}

export type ForwardDiagonalStateOption = {
  useForwardDiagonalClip?: boolean;
};

export function resolveWalkState(
  moveX: number,
  moveY: number,
  options?: ForwardDiagonalStateOption,
): CharacterAnimState {
  const absX = Math.abs(moveX);
  const absY = Math.abs(moveY);
  const useForwardDiagonalClip = options?.useForwardDiagonalClip ?? true;
  const movingDiagonally = absX > WALK_DIAGONAL_THRESHOLD &&
    absY > WALK_DIAGONAL_THRESHOLD;
  const movingForwardDiagonally = moveY > WALK_DIAGONAL_THRESHOLD &&
    absX > WALK_DIAGONAL_THRESHOLD;

  if (movingForwardDiagonally && !useForwardDiagonalClip) {
    return "walk";
  }

  if (movingDiagonally) {
    if (moveY >= 0) {
      return moveX >= 0 ? "walkForwardRight" : "walkForwardLeft";
    }
    return moveX >= 0 ? "walkBackwardRight" : "walkBackwardLeft";
  }

  if (absY >= absX) {
    return moveY >= 0 ? "walk" : "walkBack";
  }

  return moveX >= 0 ? "walkRight" : "walkLeft";
}

export function resolveRifleJogState(
  moveX: number,
  moveY: number,
): CharacterAnimState {
  const absX = Math.abs(moveX);
  const absY = Math.abs(moveY);
  const movingDiagonally = absX > RIFLE_HOLD_DIAGONAL_THRESHOLD &&
    absY > RIFLE_HOLD_DIAGONAL_THRESHOLD;
  const movingForwardDiagonally = moveY > RIFLE_HOLD_DIAGONAL_THRESHOLD &&
    absX > RIFLE_HOLD_DIAGONAL_THRESHOLD;

  if (movingForwardDiagonally) {
    return "rifleJog";
  }

  if (movingDiagonally) {
    if (moveY >= 0) {
      return moveX >= 0 ? "rifleJogForwardRight" : "rifleJogForwardLeft";
    }
    return moveX >= 0 ? "rifleJogBackwardRight" : "rifleJogBackwardLeft";
  }

  if (absY >= absX) {
    return moveY >= 0 ? "rifleJog" : "rifleJogBack";
  }

  return moveX >= 0 ? "rifleJogRight" : "rifleJogLeft";
}

export function resolveCrouchState(moveX: number, moveY: number): CharacterAnimState {
  if (Math.abs(moveY) >= Math.abs(moveX)) {
    return moveY >= 0 ? "crouchForward" : "crouchBack";
  }
  return moveX >= 0 ? "crouchRight" : "crouchLeft";
}

export function computeInputAngleDelta(
  previous: THREE.Vector2,
  next: THREE.Vector2,
): number {
  const previousLengthSq = previous.lengthSq();
  const nextLengthSq = next.lengthSq();
  if (previousLengthSq <= 0.0001 || nextLengthSq <= 0.0001) {
    return 0;
  }

  const dot = (
    previous.x * next.x + previous.y * next.y
  ) / Math.sqrt(previousLengthSq * nextLengthSq);
  return Math.acos(THREE.MathUtils.clamp(dot, -1, 1));
}

export function updateVisualLocomotionInput(
  current: THREE.Vector2,
  movementActive: boolean,
  moveX: number,
  moveY: number,
  localVelocityX: number,
  localVelocityY: number,
  planarSpeed: number,
  delta: number,
  options?: VisualLocomotionUpdateOptions,
): THREE.Vector2 {
  if (!movementActive) {
    current.set(0, 0);
    return current;
  }

  const pauseActive = options?.pauseActive ?? false;
  const pauseDampRate = options?.pauseDampRate ?? LOCOMOTION_VISUAL_INPUT_DAMP;
  const skipSnapFromZero = options?.skipSnapFromZero ?? false;

  if (pauseActive) {
    current.x = THREE.MathUtils.damp(current.x, 0, pauseDampRate, delta);
    current.y = THREE.MathUtils.damp(current.y, 0, pauseDampRate, delta);
    if (current.lengthSq() <= 0.0001) {
      current.set(0, 0);
    }
    return current;
  }

  let targetX = moveX;
  let targetY = moveY;
  const localVelocityLengthSq =
    localVelocityX * localVelocityX + localVelocityY * localVelocityY;
  if (localVelocityLengthSq > 0.0001) {
    const localVelocityLength = Math.sqrt(localVelocityLengthSq);
    const velocityAuthority = THREE.MathUtils.smoothstep(
      planarSpeed,
      PHASE1_MOVEMENT_CONFIG.visualVelocityAuthorityStartSpeed,
      PHASE1_MOVEMENT_CONFIG.visualVelocityAuthorityFullSpeed,
    );
    targetX = THREE.MathUtils.lerp(
      moveX,
      localVelocityX / localVelocityLength,
      velocityAuthority,
    );
    targetY = THREE.MathUtils.lerp(
      moveY,
      localVelocityY / localVelocityLength,
      velocityAuthority,
    );
  }

  if (current.lengthSq() <= 0.0001) {
    if (skipSnapFromZero) {
      current.x = THREE.MathUtils.damp(
        0,
        targetX,
        LOCOMOTION_VISUAL_INPUT_DAMP,
        delta,
      );
      current.y = THREE.MathUtils.damp(
        0,
        targetY,
        LOCOMOTION_VISUAL_INPUT_DAMP,
        delta,
      );
    } else {
      current.set(targetX, targetY);
    }
    if (current.lengthSq() > 1) {
      current.normalize();
    }
    return current;
  }

  current.x = THREE.MathUtils.damp(
    current.x,
    targetX,
    LOCOMOTION_VISUAL_INPUT_DAMP,
    delta,
  );
  current.y = THREE.MathUtils.damp(
    current.y,
    targetY,
    LOCOMOTION_VISUAL_INPUT_DAMP,
    delta,
  );

  if (current.lengthSq() > 1) {
    current.normalize();
  }

  return current;
}

export function stabilizeLateralTransition(
  nextState: CharacterAnimState,
  previousState: CharacterAnimState,
  rawMoveX: number,
  rawMoveY: number,
  visualMoveX: number,
  visualMoveY: number,
  leftState: CharacterAnimState,
  rightState: CharacterAnimState,
): CharacterAnimState {
  const previousWasLateral = previousState === leftState ||
    previousState === rightState;
  const rawPureLateral = Math.abs(rawMoveX) > 0.55 && Math.abs(rawMoveY) < 0.2;

  if (!previousWasLateral || !rawPureLateral) {
    return nextState;
  }

  const targetState = rawMoveX >= 0 ? rightState : leftState;
  if (targetState === previousState) {
    return nextState;
  }

  const visualCommittedToTarget =
    Math.abs(visualMoveX) >= LOCOMOTION_VISUAL_LATERAL_SWITCH_THRESHOLD &&
    Math.sign(visualMoveX) === Math.sign(rawMoveX);
  const visualStaysNeutral =
    Math.abs(visualMoveY) < LOCOMOTION_VISUAL_NEUTRAL_THRESHOLD;

  if (!visualCommittedToTarget && visualStaysNeutral) {
    return previousState;
  }

  return nextState;
}

export function shouldUseRifleRunInput(
  movementActive: boolean,
  runModifierPressed: boolean,
  moveX: number,
  moveY: number,
): boolean {
  return movementActive &&
    runModifierPressed &&
    isSprintInputEligible(moveX, moveY);
}

export function isStandingRifleDirectionPauseEligible(
  grounded: boolean,
  moving: boolean,
  hasDirectionalInput: boolean,
  meaningfulInput: boolean,
  isWeaponHoldEquipped: boolean,
  adsActive: boolean,
  crouched: boolean,
  crouchTransitionState: CrouchTransitionState,
  firePrepIntent: boolean,
  runState: RifleRunVisualState,
): boolean {
  return grounded &&
    moving &&
    hasDirectionalInput &&
    meaningfulInput &&
    isWeaponHoldEquipped &&
    !adsActive &&
    !crouched &&
    crouchTransitionState === "idle" &&
    !firePrepIntent &&
    runState === "idle";
}

export function normalizeAngle(angleRadians: number): number {
  return Math.atan2(Math.sin(angleRadians), Math.cos(angleRadians));
}

export function resolveMovementHeadingYaw(
  aimYaw: number,
  moveX: number,
  moveY: number,
  fallbackYaw: number,
): number {
  if (Math.abs(moveX) <= 0.001 && Math.abs(moveY) <= 0.001) {
    return fallbackYaw;
  }
  const sinYaw = Math.sin(aimYaw);
  const cosYaw = Math.cos(aimYaw);
  const desiredX = moveX * cosYaw - moveY * sinYaw;
  const desiredZ = -moveX * sinYaw - moveY * cosYaw;
  if (Math.abs(desiredX) <= 0.0001 && Math.abs(desiredZ) <= 0.0001) {
    return fallbackYaw;
  }
  return normalizeAngle(Math.atan2(-desiredX, -desiredZ));
}

export function easeInOutCubic(value: number) {
  return value < 0.5
    ? 4 * value * value * value
    : 1 - Math.pow(-2 * value + 2, 3) / 2;
}
