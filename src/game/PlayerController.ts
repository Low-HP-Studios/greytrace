import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  sampleWalkableSurfaceHeight,
  type BlockingVolume,
  type JumpPad,
  type WalkableSurface,
} from './map-layout';
import { createMoveWorld } from '../sim/movement/world';
import { gameNow } from './game-clock';
import { MOVE2, MovementDriver } from './movement-driver';
import type { WeaponKind } from './Weapon';
import { stepRaise, stepZoom, zoomedFov } from './weapons/ads';
import type { WeaponDefinition } from './weapons/catalog';
import { GUN_FAMILIES } from './weapons/gun-rules';
import { type RecoilKick, RecoilSpring } from './weapons/recoil-spring';
import type { PlayerMotion } from './scene/runtime/player-motion';
import { releasePointerCapture, requestPointerCapture } from './session-input';
import {
  type AimSensitivitySettings,
  type CollisionCircle,
  type CollisionRect,
  type ControlBindings,
  type CrouchMode,
  DEFAULT_FIRST_PERSON,
  DEFAULT_PLAYER_SNAPSHOT,
  MAX_ADS_MULTIPLIER,
  type MovementTier,
  type PlayerSnapshot,
  type WorldBounds,
} from './types';
import {
  applyWallJumpKick,
  beginTraversalPath,
  createLedgeProbe,
  createTraversalPath,
  createWallProbe,
  isSprintInputEligible,
  MOVEMENT_TUNING as MT,
  probeLedge,
  probeWall,
  rechargeSlideBoost,
  resolveAirSpeedCap,
  resolveDesiredPlanarVelocity,
  resolveLandingDip,
  resolveSlideEntrySpeed,
  resolveSlopeGrade,
  resolveTraversalCameraDrop,
  sampleLandingDip,
  sampleTraversalPath,
  STANDABLE_TOP_MIN_WIDTH,
  stepAirbornePlanarVelocity,
  stepAirPlanarVelocity,
  stepGroundPlanarVelocity,
  stepSlideSpeed,
  stepYawTowards,
  type LedgeProbeOptions,
} from './movement';

type PlayerAction =
  | 'unarm'
  | 'reload'
  | 'reset'
  | 'equipRifle'
  | 'equipSniper';

type MovementProfile = {
  walkScale: number;
  jogScale: number;
  sprintScale: number;
  allowSprint: boolean;
};

type UsePlayerControllerOptions = {
  collisionRects: readonly CollisionRect[];
  collisionCircles: readonly CollisionCircle[];
  blockingVolumes?: readonly BlockingVolume[];
  jumpPads?: readonly JumpPad[];
  worldBounds: WorldBounds;
  spawnPosition: [number, number, number];
  groundLevelY?: number;
  walkableSurfaces?: readonly WalkableSurface[];
  spawnYaw: number;
  spawnPitch: number;
  sensitivity: AimSensitivitySettings;
  keybinds: ControlBindings;
  crouchMode: CrouchMode;
  fov: number;
  inputEnabled: boolean;
  gameplayInputEnabled: boolean;
  cameraEnabled: boolean;
  onAction: (action: PlayerAction) => void;
  onPlayerSnapshot: (snapshot: PlayerSnapshot) => void;
  /** The fire button went down or up; called from the input event itself. */
  onTriggerChange: (firing: boolean) => void;
  /** Held input was dropped (pause, lost pointer): forget clicks not fired yet. */
  onTriggerCancel: () => void;
  onUserGesture: () => void;
  getWeaponEquipped: () => boolean;
  getActiveWeapon: () => WeaponKind;
  /** For its raise time, its speed while aiming and its zoom steps, which the mouse wheel cycles. */
  getActiveGun: () => WeaponDefinition | null;
  /** Reloading or switching: the aim drops until it is over. */
  getIsAimBlocked: () => boolean;
  /** Our own body motion ("Character motion: New"): the camera rides on its eye. */
  motion: PlayerMotion;
};

export type RunFacingPhase = 'off' | 'start' | 'running' | 'stop';

export type SlidePhase = 'none' | 'entry' | 'glide' | 'recover';
export type SlideEndPosture = 'stand' | 'crouch';
export type SlideCancelReason = 'none' | 'input' | 'crouch_release' | 'finished';

export type SlideState = {
  active: boolean;
  phase: SlidePhase;
  progress: number;
  headingYaw: number;
  endPosture: SlideEndPosture;
  cancelReason: SlideCancelReason;
};

/**
 * A movement move the character animates with its own clip: slide, mantle,
 * vault, wall-jump kick, hard landing. `progress` runs 0..1 for the timed
 * ones (the slide holds its pose and reports 1).
 */
export type MovementActionKind = 'none' | 'slide' | 'mantle' | 'vault' | 'wallKick' | 'land';

export type MovementActionState = {
  kind: MovementActionKind;
  progress: number;
  /** Traversals: ledge height above the start (m). */
  height: number;
  /** Facing of the move (yaw, radians). */
  headingYaw: number;
};

export type PlayerControllerApi = {
  addRecoil: (kick: RecoilKick) => void;
  alignBodyToAim: (durationMs?: number) => void;
  getPosition: () => THREE.Vector3;
  getYaw: () => number;
  getAimYaw: () => number;
  getBodyYaw: () => number;
  getHeadYawOffset: () => number;
  getPitch: () => number;
  getLeanValue: () => number;
  getPlanarVelocity: () => THREE.Vector2;
  getPlanarSpeed: () => number;
  getMoveInput: () => THREE.Vector2;
  isFirstPerson: () => boolean;
  getViewModeLerp: () => number;
  isADS: () => boolean;
  getAdsLerp: () => number;
  isSprinting: () => boolean;
  isSprintPressed: () => boolean;
  isWalkPressed: () => boolean;
  /** Walk is switched on, also while something else (a crouch, a slide) sets the pace. */
  isWalkToggled: () => boolean;
  isCrouched: () => boolean;
  isCrouchKeyHeld: () => boolean;
  isMoving: () => boolean;
  isGrounded: () => boolean;
  getMovementTier: () => MovementTier;
  getSlideState: () => SlideState;
  getMovementAction: () => MovementActionState;
  getVerticalVelocity: () => number;
  /** With `?move2`: the new movement, its view and its events of this frame. Null without. */
  getMover: () => MovementDriver | null;
  setRunFacing: (phase: RunFacingPhase, headingYaw?: number) => void;
  setMovementProfile: (profile: Partial<MovementProfile>) => void;
  /** Resolves to whether the canvas holds the pointer (see session-input.ts). */
  requestPointerLock: () => Promise<boolean>;
  releasePointerLock: () => void;
  setPose: (
    position: THREE.Vector3,
    yawRadians: number,
    pitchRadians?: number,
  ) => void;
  /**
   * Moves the player in game (scripts): stops
   * all motion, slides, climbs and wall jumps, but keeps the view mode, the
   * held keys, crouch and ADS, unlike setPose (a full reset for the menu).
   */
  teleport: (position: THREE.Vector3, yawRadians: number, pitchRadians?: number) => void;
};

type KeyState = Record<string, boolean>;

const PLAYER_RADIUS = 0.35;
// Gameplay movement tunables live in movement.ts (MOVEMENT_TUNING).
const WALK_SPEED = MT.jogSpeed;
const SPRINT_SPEED = MT.sprintSpeed;
const LOOK_SENSITIVITY = 0.0022;
const MAX_PITCH = 0.85;
const MIN_PITCH = -1.5;
const GRAVITY_UP = -28;
const GRAVITY_PEAK = -16;
const GRAVITY_DOWN = -48;
const PEAK_VELOCITY_THRESHOLD = 1.4;
const JUMP_SPEED = 7.8;
const JUMP_PENALTY_PER_CONSECUTIVE = 0.12;
const MAX_CONSECUTIVE_JUMP_PENALTY = 0.4;
const CONSECUTIVE_JUMP_RESET_MS = 800;
const PLAYER_STAND_HEIGHT = 1.78;
const PLAYER_CROUCH_HEIGHT = 1.16;
// Steps the feet follow without a jump (ramps, kerbs); anything higher needs a jump or a mantle.
const GROUND_STEP_UP_HEIGHT = 0.5;
const GROUND_STEP_DOWN_HEIGHT = 0.5;
/** Grounded, the body walks onto a box top at most this far above the feet (a ramp's lip). */
const VOLUME_STEP_UP_HEIGHT = 0.3;
const BLOCKING_TOP_EPSILON = 0.001;
const BLOCKING_TOP_MIN_WIDTH = STANDABLE_TOP_MIN_WIDTH;
/** When the browser saw the key, on the game clock. */
const gameTimeOf = (event: Event) => {
  // eslint-disable-next-line no-restricted-properties -- real time: compared with the event's own stamp
  const age = performance.now() - event.timeStamp;
  return age >= 0 && age < 1000 ? gameNow() - age : gameNow();
};
/** How long the wall-jump kick and hard-landing clips play. */
const WALL_KICK_ACTION_S = 0.36;
const LAND_ACTION_S = 0.3;
/** Landings at least this fast (m/s down) play the landing clip when standing still. */
const LAND_ACTION_MIN_IMPACT = 7;
const LAND_ACTION_MAX_PLANAR_SPEED = 2.5;
/** Ground-height samples this far ahead/behind give the slide's slope. */
const SLIDE_SLOPE_SPAN = 0.35;

function getJumpPadAt(
  pads: readonly JumpPad[],
  x: number,
  z: number,
  groundY: number,
): JumpPad | null {
  for (const pad of pads) {
    if (
      x >= pad.minX &&
      x <= pad.maxX &&
      z >= pad.minZ &&
      z <= pad.maxZ &&
      Math.abs(groundY - pad.y) < 0.15
    ) {
      return pad;
    }
  }
  return null;
}

/**
 * Dev-only movement probe: open the dev server with `?movedebug` and
 * `window.__moveDebug` gives `state()` (position, velocities, grounded, slide,
 * traversal) and `teleport(x, y, z, yawDeg)`, for scripted movement tests.
 */
const MOVE_DEBUG_ENABLED = import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).has('movedebug');

const CAMERA_ARM_LENGTH = 2.25;
const CAMERA_ARM_LENGTH_ADS = 0.0;
const CAMERA_ARM_LENGTH_SNIPER_ADS = 0.78;
const CAMERA_HEIGHT_BIAS = 0.55;
const CAMERA_ARM_PITCH_SHORTEN = 0.3;
const CAMERA_MIN_ARM_SCALE = 0.55;
const CAMERA_MIN_Y_ABOVE_FEET = 0.5;
const LOOK_AT_HEIGHT = 1.2;
const SHOULDER_OFFSET = 0.2;
const SHOULDER_OFFSET_ADS = 0.2;
const SHOULDER_OFFSET_SNIPER_ADS = 0.16;
const AIM_LOOK_DISTANCE = 120;
const FIRST_PERSON_CAMERA_HEIGHT = 1.4;
// Keep crouched FPP above the upper torso so recoil does not drive the camera into the rig.
const FIRST_PERSON_CAMERA_HEIGHT_CROUCH = 1.08;
const TPP_CROUCH_LOOK_HEIGHT_OFFSET = -0.3;
const FIRST_PERSON_CAMERA_FORWARD_OFFSET = 0.06;
const VIEW_MODE_TRANSITION_SPEED = 13;
const NO_ZOOM: readonly number[] = [1];
const CROUCH_TRANSITION_SPEED = 14;
const TPP_CROUCH_CAMERA_TRANSITION_SPEED = 12;
const TPP_CROUCH_CAMERA_ACTIVATION_THRESHOLD = 0.98;
const CROUCH_SPRINT_LOCK_THRESHOLD = 0.35;
const SLIDE_TRIGGER_FORWARD_MIN = 0.45;
const SLIDE_ENTRY_MS = 120;
const SLIDE_RECOVER_MS = 140;
const SLIDE_CAMERA_DIP_TPP = 0.12;
const SLIDE_CAMERA_DIP_FPP = MT.slideCameraDrop;
const SLIDE_CAMERA_ROLL = THREE.MathUtils.degToRad(MT.slideCameraRollDeg);
const SLIDE_FOV_BUMP = MT.slideFovBump;
const BODY_YAW_DAMP = 14;
const RUN_BODY_YAW_DAMP = 24;
const RUN_TRANSITION_BODY_YAW_DAMP = 16;
const ADS_BODY_YAW_DAMP = 22;
const SHOOT_BODY_YAW_DAMP = 34;
const SHOOT_ALIGN_WINDOW_MS = 180;
const CAMERA_BLOCKING_MARGIN = 0.38;
const FIRST_PERSON_CAMERA_BLOCKING_MARGIN = 0.08;
const HEAD_TURN_DEAD_ZONE = THREE.MathUtils.degToRad(45);

const cameraClipDir = new THREE.Vector3();
const cameraClipBoxMin = new THREE.Vector3();
const cameraClipBoxMax = new THREE.Vector3();

function rayAabbIntersectEnterDistance(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxT: number,
  boxMin: THREE.Vector3,
  boxMax: THREE.Vector3,
): number | null {
  let tMin = 0;
  let tMax = maxT;
  for (let i = 0; i < 3; i++) {
    const o = origin.getComponent(i);
    const d = dir.getComponent(i);
    const mn = boxMin.getComponent(i);
    const mx = boxMax.getComponent(i);
    if (Math.abs(d) < 1e-8) {
      if (o < mn || o > mx) return null;
      continue;
    }
    const invD = 1 / d;
    let t0 = (mn - o) * invD;
    let t1 = (mx - o) * invD;
    if (t0 > t1) {
      const s = t0;
      t0 = t1;
      t1 = s;
    }
    tMin = Math.max(tMin, t0);
    tMax = Math.min(tMax, t1);
    if (tMin > tMax) return null;
  }
  if (tMin > maxT) return null;
  if (tMin < 0) {
    if (tMax < 0 || tMax > maxT) return null;
    return 0;
  }
  return tMin;
}

function clipThirdPersonCameraToVolumes(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  volumes: readonly BlockingVolume[],
  margin: number,
  out: THREE.Vector3,
): void {
  cameraClipDir.subVectors(target, origin);
  const maxDist = cameraClipDir.length();
  if (maxDist < 1e-4) {
    out.copy(target);
    return;
  }
  cameraClipDir.normalize();
  let minHit = maxDist;
  for (const volume of volumes) {
    const hx = volume.size[0] / 2;
    const hy = volume.size[1] / 2;
    const hz = volume.size[2] / 2;
    cameraClipBoxMin.set(
      volume.center[0] - hx,
      volume.center[1] - hy,
      volume.center[2] - hz,
    );
    cameraClipBoxMax.set(
      volume.center[0] + hx,
      volume.center[1] + hy,
      volume.center[2] + hz,
    );
    const t = rayAabbIntersectEnterDistance(
      origin,
      cameraClipDir,
      maxDist,
      cameraClipBoxMin,
      cameraClipBoxMax,
    );
    if (t !== null && t > 0.02 && t < minHit) {
      minHit = t;
    }
  }
  if (minHit >= maxDist - 1e-3) {
    out.copy(target);
    return;
  }
  const dist = Math.max(0.12, minHit - margin);
  out.copy(origin).addScaledVector(cameraClipDir, Math.min(dist, maxDist));
}
const MAX_FREE_LOOK_YAW_OFFSET = THREE.MathUtils.degToRad(120);
const FORWARD_DIAGONAL_BODY_YAW_THRESHOLD = 0.35;
const DIAGONAL_BODY_YAW_OFFSET = THREE.MathUtils.degToRad(30);
const LEAN_TRANSITION_SPEED = 10;
const LEAN_CAMERA_OFFSET_X = 0.54;
const LEAN_CAMERA_TILT = THREE.MathUtils.degToRad(14.4);
// Hide the character early on FPP enter and show it later on FPP exit to reduce camera/model popping.
const FPP_ENTER_VISUAL_THRESHOLD = 0.35;
const FPP_EXIT_VISUAL_THRESHOLD = 0.75;

export function usePlayerController({
  collisionRects,
  collisionCircles,
  blockingVolumes,
  jumpPads,
  worldBounds,
  spawnPosition,
  groundLevelY,
  walkableSurfaces,
  spawnYaw,
  spawnPitch,
  sensitivity,
  keybinds,
  crouchMode,
  fov,
  inputEnabled,
  gameplayInputEnabled,
  cameraEnabled,
  onAction,
  onPlayerSnapshot,
  onTriggerChange,
  onTriggerCancel,
  onUserGesture,
  getWeaponEquipped,
  getActiveWeapon,
  getActiveGun,
  getIsAimBlocked,
  motion,
}: UsePlayerControllerOptions): PlayerControllerApi {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const initialGroundY = groundLevelY ?? spawnPosition[1];
  const moveWorld = useMemo(
    () => MOVE2
      ? createMoveWorld({ blockingVolumes, walkableSurfaces, collisionRects, jumpPads, bounds: worldBounds, groundLevelY })
      : null,
    [blockingVolumes, walkableSurfaces, collisionRects, jumpPads, worldBounds, groundLevelY],
  );
  /** The new movement (`?move2`), or null: then everything below moves the player as before. */
  const [mover] = useState(() => moveWorld && new MovementDriver(moveWorld));

  const keyStateRef = useRef<KeyState>({});
  const positionRef = useRef(
    new THREE.Vector3(spawnPosition[0], spawnPosition[1], spawnPosition[2]),
  );
  const velocityRef = useRef(new THREE.Vector2(0, 0));
  const desiredPlanarVelocityRef = useRef(new THREE.Vector2(0, 0));
  const moveInputRef = useRef(new THREE.Vector2(0, 0));
  const slideDirectionRef = useRef(new THREE.Vector2(0, 0));
  const crouchPressedRef = useRef(false);
  const sprintPressedRef = useRef(false);
  const walkPressedRef = useRef(false);
  /** Walk is a toggle. It outlives a pause; sprinting or a respawn ends it. */
  const walkToggledRef = useRef(false);
  const crouchedRef = useRef(false);
  const resolvedXZRef = useRef(
    new THREE.Vector2(spawnPosition[0], spawnPosition[2]),
  );
  const pointerLockedRef = useRef(false);
  const triggerHeldRef = useRef(false);
  const mouseTriggerHeldRef = useRef(false);
  const movementProfileRef = useRef<MovementProfile>({
    walkScale: 1,
    jogScale: 1,
    sprintScale: 1,
    allowSprint: true,
  });
  const movingRef = useRef(false);
  const sprintingRef = useRef(false);
  const planarSpeedRef = useRef(0);
  const movementTierRef = useRef<MovementTier>('jog');
  const groundedRef = useRef(true);
  const verticalVelocityRef = useRef(0);
  const airborneMomentumSpeedRef = useRef(0);
  const lastLandedAtRef = useRef(0);
  const lastJumpPadAtRef = useRef(0);
  const jumpPadFlightRef = useRef(false);
  const jumpPadLaunchYawRef = useRef(0);
  const consecutiveJumpsRef = useRef(0);
  const yawRef = useRef(spawnYaw);
  const bodyYawRef = useRef(spawnYaw);
  const pitchRef = useRef(spawnPitch);
  const targetYawRef = useRef(spawnYaw);
  const targetBodyYawRef = useRef(spawnYaw);
  const shootAlignUntilRef = useRef(0);
  const runFacingPhaseRef = useRef<RunFacingPhase>('off');
  const runFacingYawRef = useRef(spawnYaw);
  const headYawOffsetRef = useRef(0);
  const targetPitchRef = useRef(0);
  const pendingMouseRef = useRef(new THREE.Vector2(0, 0));
  const recoilPitchRef = useRef(0);
  const recoilYawRef = useRef(0);
  const firstPersonRef = useRef(DEFAULT_FIRST_PERSON);
  const adsRef = useRef(false);
  /** The aim button is down; survives reloads, bolt cycling and gun switches. */
  const mouseAdsHeldRef = useRef(false);
  const adsLerpRef = useRef(0);
  const crouchLerpRef = useRef(0);
  const crouchCameraLerpRef = useRef(0);
  /** The view that was chosen, 0 behind the shoulder; `viewModeLerpRef` is this and the raise. */
  const chosenViewRef = useRef(0);
  const viewModeLerpRef = useRef(0);
  const crouchModeRef = useRef<CrouchMode>(crouchMode);
  const crouchHoldLatchRef = useRef(false);
  const slidePhaseRef = useRef<SlidePhase>('none');
  const slidePhaseStartedAtRef = useRef(0);
  const slidePhaseDurationMsRef = useRef(0);
  const slideStartedAtRef = useRef(0);
  const slideEntrySpeedRef = useRef(0);
  const slideEntryHeadingYawRef = useRef(spawnYaw);
  const slideForwardYawRef = useRef(spawnYaw);
  const slideHeadingYawRef = useRef(spawnYaw);
  const slideEndPostureRef = useRef<SlideEndPosture>('stand');
  const slideCancelReasonRef = useRef<SlideCancelReason>('none');
  const slideCooldownUntilRef = useRef(0);
  const slideSuppressCrouchUntilReleaseRef = useRef(false);
  const slideSpeedRef = useRef(0);
  const slideBoostChargeRef = useRef(1);
  const slideOnLandingRef = useRef(false);
  // Jump input: buffered presses, coyote time, air state.
  const jumpPressedRef = useRef(false);
  const jumpBufferUntilRef = useRef(0);
  const lastGroundedAtRef = useRef(0);
  const jumpedSinceGroundedRef = useRef(false);
  const airborneSinceRef = useRef(0);
  const airSpeedCapRef = useRef(0);
  // Mantle / vault: a scripted path the feet follow; collisions are off meanwhile.
  const traversalPathRef = useRef(createTraversalPath());
  const traversalStartedAtRef = useRef(0);
  const traversalDirRef = useRef(new THREE.Vector2(0, -1));
  const traversalExitSpeedRef = useRef(0);
  const traversalSampleRef = useRef(new THREE.Vector3());
  const traversalCameraDropRef = useRef(0);
  const ledgeProbeRef = useRef(createLedgeProbe());
  const ledgeProbeOptionsRef = useRef<LedgeProbeOptions>({
    radius: PLAYER_RADIUS,
    standHeight: PLAYER_STAND_HEIGHT,
    reach: MT.mantleReach,
    minHeight: MT.mantleMinHeight,
    maxHeight: MT.mantleMaxHeight,
    allowVault: true,
    allowMantle: true,
  });
  const wallProbeRef = useRef(createWallProbe());
  const wallJumpsUsedRef = useRef(0);
  const wallJumpCooldownUntilRef = useRef(0);
  // Landing camera dip and the timed movement clips (wall kick, landing).
  const landDipDepthRef = useRef(0);
  const landedAtMsRef = useRef(-Infinity);
  const timedActionKindRef = useRef<MovementActionKind>('none');
  const timedActionStartedAtRef = useRef(0);
  const timedActionDurationMsRef = useRef(1);
  const movementActionRef = useRef<MovementActionState>({
    kind: 'none',
    progress: 0,
    height: 0,
    headingYaw: spawnYaw,
  });
  const leanTargetRef = useRef(0);
  const leanLerpRef = useRef(0);
  const adsZoomIndexRef = useRef(0);
  /** Zoom on screen right now (1 from the hip); the mouse slows down with it. */
  /** The sight's own zoom; how much of it is on screen goes by the raise. */
  const sightZoomRef = useRef(1);
  const adsZoomRef = useRef(1);
  /** Eased field of view before any ADS zoom. */
  const hipFovRef = useRef(fov);
  // Recoil the gun added to the aim that has not been recovered or pulled down yet.
  // Smooth shot kick, visual punch and recovery (recoil-spring.ts).
  const recoilSpringRef = useRef<RecoilSpring | null>(null);
  recoilSpringRef.current ??= new RecoilSpring();
  const tempLookAtRef = useRef(new THREE.Vector3());
  const tempAimDirRef = useRef(new THREE.Vector3());
  const tempFirstPersonCameraPosRef = useRef(new THREE.Vector3());
  const tempThirdPersonCameraPosRef = useRef(new THREE.Vector3());
  const cameraClipEyeRef = useRef(new THREE.Vector3());
  const cameraClipOutRef = useRef(new THREE.Vector3());
  const cameraClipFirstPersonOutRef = useRef(new THREE.Vector3());
  const slideSnapshotRef = useRef<SlideState>({
    active: false,
    phase: 'none',
    progress: 0,
    headingYaw: spawnYaw,
    endPosture: 'stand',
    cancelReason: 'none',
  });
  const snapshotAccumulatorRef = useRef(0);
  const snapshotObjectRef = useRef<PlayerSnapshot>({
    ...DEFAULT_PLAYER_SNAPSHOT,
  });
  const actionCallbackRef = useRef(onAction);
  const triggerCallbackRef = useRef(onTriggerChange);
  const triggerCancelCallbackRef = useRef(onTriggerCancel);
  const snapshotCallbackRef = useRef(onPlayerSnapshot);
  const userGestureCallbackRef = useRef(onUserGesture);
  const weaponEquippedGetterRef = useRef(getWeaponEquipped);
  const activeWeaponGetterRef = useRef(getActiveWeapon);
  const activeGunGetterRef = useRef(getActiveGun);
  const aimBlockedGetterRef = useRef(getIsAimBlocked);
  const sensitivityRef = useRef(sensitivity);
  const keybindsRef = useRef(keybinds);
  const crouchModeSettingRef = useRef(crouchMode);
  const fovRef = useRef(fov);
  const inputEnabledRef = useRef(inputEnabled);
  const gameplayInputEnabledRef = useRef(gameplayInputEnabled);
  const cameraEnabledRef = useRef(cameraEnabled);
  const groundLevelYRef = useRef(initialGroundY);
  const walkableSurfacesRef = useRef(walkableSurfaces ?? []);
  const blockingVolumesRef = useRef(blockingVolumes ?? []);
  const jumpPadsRef = useRef(jumpPads ?? []);
  useLayoutEffect(() => {
    if (!mover || !moveWorld) return;
    mover.sim.world = moveWorld;
    const { x, y, z } = positionRef.current;
    mover.place(x, y, z, yawRef.current, false);
  }, [mover, moveWorld]);
  const syncTriggerHeld = useCallback((nextHeld: boolean) => {
    if (triggerHeldRef.current === nextHeld) {
      return;
    }
    triggerHeldRef.current = nextHeld;
    triggerCallbackRef.current(nextHeld);
  }, []);

  const resetSlideState = useCallback((
    headingYaw = bodyYawRef.current,
    options?: { keepCooldown?: boolean; keepSuppressLatch?: boolean },
  ) => {
    slidePhaseRef.current = 'none';
    slidePhaseStartedAtRef.current = 0;
    slidePhaseDurationMsRef.current = 0;
    slideStartedAtRef.current = 0;
    slideEntrySpeedRef.current = 0;
    slideEntryHeadingYawRef.current = headingYaw;
    slideForwardYawRef.current = headingYaw;
    slideHeadingYawRef.current = headingYaw;
    slideEndPostureRef.current = 'stand';
    slideCancelReasonRef.current = 'none';
    if (!options?.keepCooldown) {
      slideCooldownUntilRef.current = 0;
    }
    if (!options?.keepSuppressLatch) {
      slideSuppressCrouchUntilReleaseRef.current = false;
    }
    slideSnapshotRef.current = {
      active: false,
      phase: 'none',
      progress: 0,
      headingYaw,
      endPosture: 'stand',
      cancelReason: 'none',
    };
  }, []);

  const clearHeldCombatInput = useCallback(() => {
    mouseTriggerHeldRef.current = false;
    mouseAdsHeldRef.current = false;
    adsRef.current = false;
    syncTriggerHeld(false);
    triggerCancelCallbackRef.current();
  }, [syncTriggerHeld]);

  const getSlidePhaseProgress = useCallback((nowMs: number) => {
    if (slidePhaseRef.current === 'none' || slidePhaseDurationMsRef.current <= 0) {
      return 0;
    }
    return clamp01(
      (nowMs - slidePhaseStartedAtRef.current) / slidePhaseDurationMsRef.current,
    );
  }, []);

  const getSlideStateSnapshot = useCallback((nowMs = gameNow()): SlideState => {
    if (mover) return mover.slide;
    const phase = slidePhaseRef.current;
    if (phase === 'none') {
      slideSnapshotRef.current = {
        active: false,
        phase: 'none',
        progress: 0,
        headingYaw: slideHeadingYawRef.current,
        endPosture: slideEndPostureRef.current,
        cancelReason: 'none',
      };
      return slideSnapshotRef.current;
    }
    slideSnapshotRef.current = {
      active: true,
      phase,
      progress: getSlidePhaseProgress(nowMs),
      headingYaw: slideHeadingYawRef.current,
      endPosture: slideEndPostureRef.current,
      cancelReason: slideCancelReasonRef.current,
    };
    return slideSnapshotRef.current;
  }, [getSlidePhaseProgress, mover]);

  const beginSlideRecovery = useCallback((
    nowMs: number,
    endPosture: SlideEndPosture,
    reason: SlideCancelReason,
    crouchHeld: boolean,
  ) => {
    if (slidePhaseRef.current === 'recover' || slidePhaseRef.current === 'none') {
      return;
    }
    slidePhaseRef.current = 'recover';
    slidePhaseStartedAtRef.current = nowMs;
    slidePhaseDurationMsRef.current = SLIDE_RECOVER_MS;
    slideEndPostureRef.current = endPosture;
    slideCancelReasonRef.current = reason;
    if (endPosture === 'stand') {
      crouchedRef.current = false;
      if (crouchModeSettingRef.current === 'hold' && crouchHeld) {
        slideSuppressCrouchUntilReleaseRef.current = true;
      }
    } else {
      crouchedRef.current = true;
    }
    getSlideStateSnapshot(nowMs);
  }, [getSlideStateSnapshot]);

  const finishSlide = useCallback((nowMs: number) => {
    const endPosture = slideEndPostureRef.current;
    slideCooldownUntilRef.current = nowMs + MT.slideCooldownS * 1000;
    crouchedRef.current = endPosture === 'crouch';
    resetSlideState(slideHeadingYawRef.current, {
      keepCooldown: true,
      keepSuppressLatch: slideSuppressCrouchUntilReleaseRef.current,
    });
  }, [resetSlideState]);

  const startSlide = useCallback((nowMs: number) => {
    // The slide keeps the way the body is already moving; the input only steers it.
    const velocity = velocityRef.current;
    if (velocity.lengthSq() > 1e-4) {
      slideDirectionRef.current.copy(velocity).normalize();
    } else {
      resolveDesiredPlanarVelocity(slideDirectionRef.current, {
        moveX: moveInputRef.current.x,
        moveY: moveInputRef.current.y,
        aimYaw: yawRef.current,
        desiredSpeed: 1,
      });
    }
    const entryHeadingYaw = Math.atan2(
      -slideDirectionRef.current.x,
      -slideDirectionRef.current.y,
    );
    slidePhaseRef.current = 'entry';
    slidePhaseStartedAtRef.current = nowMs;
    slidePhaseDurationMsRef.current = SLIDE_ENTRY_MS;
    slideStartedAtRef.current = nowMs;
    // Boost on entry, scaled by how far it has recharged since the last slide.
    slideSpeedRef.current = resolveSlideEntrySpeed(
      planarSpeedRef.current,
      slideBoostChargeRef.current,
    );
    slideBoostChargeRef.current = 0;
    slideEntrySpeedRef.current = slideSpeedRef.current;
    slideEntryHeadingYawRef.current = entryHeadingYaw;
    slideForwardYawRef.current = yawRef.current;
    slideHeadingYawRef.current = entryHeadingYaw;
    slideEndPostureRef.current = 'crouch';
    slideCancelReasonRef.current = 'none';
    slideSuppressCrouchUntilReleaseRef.current = false;
    crouchedRef.current = true;
    crouchHoldLatchRef.current = false;
    getSlideStateSnapshot(nowMs);
  }, [getSlideStateSnapshot]);

  const startTimedAction = useCallback((
    kind: MovementActionKind,
    durationS: number,
    nowMs: number,
  ) => {
    timedActionKindRef.current = kind;
    timedActionStartedAtRef.current = nowMs;
    timedActionDurationMsRef.current = Math.max(1, durationS * 1000);
  }, []);

  /**
   * Leaves the ground upward; `heightScale` scales the jump speed (slide-jumps).
   * `penalized: false` skips the consecutive-jump height penalty (slide-jumps:
   * their spam limit is the slide cooldown, start speed and boost recharge),
   * but the jump still counts toward the penalty of the next plain jump.
   */
  const launchJump = useCallback((nowMs: number, heightScale: number, penalized = true) => {
    const jumpPenalty = penalized
      ? Math.min(
        consecutiveJumpsRef.current * JUMP_PENALTY_PER_CONSECUTIVE,
        MAX_CONSECUTIVE_JUMP_PENALTY,
      )
      : 0;
    airSpeedCapRef.current = resolveAirSpeedCap(planarSpeedRef.current);
    airborneMomentumSpeedRef.current = planarSpeedRef.current;
    groundedRef.current = false;
    verticalVelocityRef.current = JUMP_SPEED * (1 - jumpPenalty) * heightScale;
    consecutiveJumpsRef.current += 1;
    jumpedSinceGroundedRef.current = true;
    airborneSinceRef.current = nowMs;
    jumpBufferUntilRef.current = 0;
  }, []);

  /** Starts the mantle or vault the ledge probe just found. */
  const beginTraversal = useCallback((
    nowMs: number,
    dirX: number,
    dirZ: number,
    quick: boolean,
    forwardHeld: boolean,
  ) => {
    const probe = ledgeProbeRef.current;
    const position = positionRef.current;
    const speed = planarSpeedRef.current;
    beginTraversalPath(
      traversalPathRef.current,
      probe,
      position.x,
      position.y,
      position.z,
      speed,
      quick,
      verticalVelocityRef.current,
    );
    traversalStartedAtRef.current = nowMs;
    traversalDirRef.current.set(dirX, dirZ);
    traversalExitSpeedRef.current = probe.kind === 'vault'
      ? Math.max(speed * MT.vaultSpeedKeep, MT.jogSpeed)
      : quick
        ? Math.max(MT.mantleExitSpeed, speed * MT.vaultSpeedKeep)
        : forwardHeld
          ? MT.mantleExitSpeed
          : 0;
    if (slidePhaseRef.current !== 'none') {
      resetSlideState(slideHeadingYawRef.current, { keepCooldown: true });
    }
    crouchedRef.current = false;
    groundedRef.current = false;
    verticalVelocityRef.current = 0;
    jumpBufferUntilRef.current = 0;
    jumpedSinceGroundedRef.current = true;
    jumpPadFlightRef.current = false;
    timedActionKindRef.current = 'none';
  }, [resetSlideState]);

  /** Touch-down: camera dip, air moves reset, slide on landing if crouch is held. */
  const landOnGround = useCallback((
    nowMs: number,
    impactSpeed: number,
    crouchHeld: boolean,
  ) => {
    verticalVelocityRef.current = 0;
    groundedRef.current = true;
    airborneMomentumSpeedRef.current = 0;
    jumpPadFlightRef.current = false;
    lastLandedAtRef.current = nowMs;
    lastGroundedAtRef.current = nowMs;
    jumpedSinceGroundedRef.current = false;
    wallJumpsUsedRef.current = 0;
    const dip = resolveLandingDip(impactSpeed);
    if (dip > 0) {
      landDipDepthRef.current = dip;
      landedAtMsRef.current = nowMs;
    }
    if (impactSpeed >= LAND_ACTION_MIN_IMPACT) {
      startTimedAction('land', LAND_ACTION_S, nowMs);
    }
    const crouchWanted = crouchModeSettingRef.current === 'hold'
      ? crouchHeld
      : crouchedRef.current;
    if (crouchWanted && planarSpeedRef.current >= MT.slideMinStartSpeed) {
      slideOnLandingRef.current = true;
    }
  }, [startTimedAction]);

  /** Walked or slid off an edge (no jump): coyote time starts. */
  const leaveGround = useCallback((nowMs: number) => {
    if (!groundedRef.current) return;
    groundedRef.current = false;
    airborneSinceRef.current = nowMs;
    airSpeedCapRef.current = resolveAirSpeedCap(planarSpeedRef.current);
    airborneMomentumSpeedRef.current = planarSpeedRef.current;
  }, []);

  const focusCanvas = useCallback((element: HTMLElement) => {
    if (element.tabIndex < 0) {
      element.tabIndex = -1;
    }
    element.focus({ preventScroll: true });
  }, []);

  const requestLock = useCallback((element: HTMLElement) => {
    focusCanvas(element);
    return requestPointerCapture(element);
  }, [focusCanvas]);


  useEffect(() => {
    if (!MOVE_DEBUG_ENABLED) return;
    const target = window as unknown as Record<string, unknown>;
    target.__moveDebug = {
      motion,
      state: () => ({
        t: gameNow(),
        x: positionRef.current.x,
        y: positionRef.current.y,
        z: positionRef.current.z,
        vx: velocityRef.current.x,
        vz: velocityRef.current.y,
        vy: verticalVelocityRef.current,
        speed: planarSpeedRef.current,
        grounded: groundedRef.current,
        crouched: crouchedRef.current,
        tier: movementTierRef.current,
        slidePhase: slidePhaseRef.current,
        slideSpeed: slideSpeedRef.current,
        slideBoostCharge: slideBoostChargeRef.current,
        action: movementActionRef.current.kind,
        actionProgress: movementActionRef.current.progress,
        wallJumps: wallJumpsUsedRef.current,
        walkToggled: walkToggledRef.current,
        yaw: yawRef.current,
        punchPitch: recoilPitchRef.current,
        punchYaw: recoilYawRef.current,
        cameraY: camera.position.y,
        firstPerson: firstPersonRef.current,
        ...(mover && {
          mode: mover.view.mode,
          slidePhase: mover.slide.phase,
          slideSpeed: mover.view.slide.speed,
          slideBoostCharge: mover.view.slideReady.ready ? 1 : 0,
          runUp: mover.view.runUp,
        }),
      }),
      sim: mover?.sim ?? null,
      teleport: (x: number, y: number, z: number, yawDeg = 0) => {
        motion.reset();
        const yaw = THREE.MathUtils.degToRad(yawDeg);
        positionRef.current.set(x, y, z);
        resolvedXZRef.current.set(x, z);
        velocityRef.current.set(0, 0);
        verticalVelocityRef.current = 0;
        groundedRef.current = true;
        traversalPathRef.current.kind = 'none';
        // A fresh start for scripted runs: no jump penalty, full slide boost.
        consecutiveJumpsRef.current = 0;
        slideBoostChargeRef.current = 1;
        slideCooldownUntilRef.current = 0;
        yawRef.current = yaw;
        targetYawRef.current = yaw;
        bodyYawRef.current = yaw;
        targetBodyYawRef.current = yaw;
        pitchRef.current = -0.05;
        targetPitchRef.current = -0.05;
        mover?.place(x, y, z, yaw, true);
      },
      setPitch: (pitch: number) => {
        pitchRef.current = pitch;
        targetPitchRef.current = pitch;
      },
    };
    return () => {
      delete target.__moveDebug;
    };
  }, [camera, motion, mover]);

  useEffect(() => {
    const element = gl.domElement;
    const previousTabIndex = element.tabIndex;
    if (element.tabIndex < 0) {
      element.tabIndex = -1;
    }

    return () => {
      element.tabIndex = previousTabIndex;
    };
  }, [gl.domElement]);

  useEffect(() => {
    actionCallbackRef.current = onAction;
  }, [onAction]);

  useEffect(() => {
    triggerCallbackRef.current = onTriggerChange;
    triggerCancelCallbackRef.current = onTriggerCancel;
  }, [onTriggerCancel, onTriggerChange]);

  useEffect(() => {
    snapshotCallbackRef.current = onPlayerSnapshot;
  }, [onPlayerSnapshot]);

  useEffect(() => {
    userGestureCallbackRef.current = onUserGesture;
  }, [onUserGesture]);

  useEffect(() => {
    weaponEquippedGetterRef.current = getWeaponEquipped;
  }, [getWeaponEquipped]);

  useEffect(() => {
    activeWeaponGetterRef.current = getActiveWeapon;
    activeGunGetterRef.current = getActiveGun;
  }, [getActiveWeapon, getActiveGun]);

  useEffect(() => {
    aimBlockedGetterRef.current = getIsAimBlocked;
  }, [getIsAimBlocked]);

  useEffect(() => {
    sensitivityRef.current = sensitivity;
  }, [sensitivity]);

  useEffect(() => {
    keybindsRef.current = keybinds;
  }, [keybinds]);

  useEffect(() => {
    crouchModeSettingRef.current = crouchMode;
    crouchModeRef.current = crouchMode;
    crouchHoldLatchRef.current = false;
    if (crouchMode === 'hold') mover?.sim.releaseButtons();
    if (
      crouchMode === 'hold' &&
      !isBindingDown(keyStateRef.current, keybindsRef.current.crouch)
    ) {
      crouchedRef.current = false;
    }
  }, [crouchMode, mover]);

  useEffect(() => {
    fovRef.current = fov;
  }, [fov]);

  useEffect(() => {
    inputEnabledRef.current = inputEnabled;
    if (!inputEnabled) {
      keyStateRef.current = {};
      mover?.sim.releaseButtons();
      crouchPressedRef.current = false;
      jumpPressedRef.current = false;
      jumpBufferUntilRef.current = 0;
      crouchedRef.current = false;
      crouchHoldLatchRef.current = false;
      sprintPressedRef.current = false;
      walkPressedRef.current = false;
      movementTierRef.current = 'jog';
      shootAlignUntilRef.current = 0;
      runFacingPhaseRef.current = 'off';
      runFacingYawRef.current = bodyYawRef.current;
      headYawOffsetRef.current = 0;
      leanTargetRef.current = 0;
      leanLerpRef.current = 0;
      resetSlideState(bodyYawRef.current);
      clearHeldCombatInput();
    }
  }, [clearHeldCombatInput, inputEnabled, mover, resetSlideState]);

  useEffect(() => {
    gameplayInputEnabledRef.current = gameplayInputEnabled;
    if (!gameplayInputEnabled) {
      keyStateRef.current = {};
      mover?.sim.releaseButtons();
      crouchPressedRef.current = false;
      jumpPressedRef.current = false;
      jumpBufferUntilRef.current = 0;
      crouchedRef.current = false;
      crouchHoldLatchRef.current = false;
      sprintPressedRef.current = false;
      walkPressedRef.current = false;
      movementTierRef.current = 'jog';
      shootAlignUntilRef.current = 0;
      runFacingPhaseRef.current = 'off';
      runFacingYawRef.current = bodyYawRef.current;
      headYawOffsetRef.current = 0;
      leanTargetRef.current = 0;
      leanLerpRef.current = 0;
      resetSlideState(bodyYawRef.current);
      clearHeldCombatInput();
    }
  }, [clearHeldCombatInput, gameplayInputEnabled, mover, resetSlideState]);

  useEffect(() => {
    cameraEnabledRef.current = cameraEnabled;
  }, [cameraEnabled]);

  useEffect(() => {
    groundLevelYRef.current = groundLevelY ?? spawnPosition[1];
  }, [groundLevelY, spawnPosition]);

  useEffect(() => {
    walkableSurfacesRef.current = walkableSurfaces ?? [];
  }, [walkableSurfaces]);

  useEffect(() => {
    blockingVolumesRef.current = blockingVolumes ?? [];
  }, [blockingVolumes]);

  useEffect(() => {
    jumpPadsRef.current = jumpPads ?? [];
  }, [jumpPads]);

  useEffect(() => {
    const element = gl.domElement;

    const onKeyDown = (event: KeyboardEvent) => {
      if (!inputEnabledRef.current) {
        return;
      }

      if (!gameplayInputEnabledRef.current) {
        return;
      }

      // Keep the browser's own shortcuts (save, reload, find, the Alt menu)
      // out of play. Alt+F4 still closes the window. In a window no page can
      // stop Ctrl+W, which is why no default binding uses Ctrl.
      if (
        pointerLockedRef.current &&
        (event.ctrlKey || event.altKey) &&
        event.code !== 'F4'
      ) {
        event.preventDefault();
      }

      // Some media and macro keys have no code. An action without a key is "", so they would match it.
      if (event.code === '') return;

      const bindings = keybindsRef.current;
      const crouchBinding = bindings.crouch;

      keyStateRef.current[event.code] = true;
      if (mover && pointerLockedRef.current) {
        if (event.repeat) mover.hold(event.code, bindings, gameNow());
        else mover.key(event.code, true, bindings, gameTimeOf(event), gameNow());
      }

      if (
        (event.code === bindings.unarmSlot || event.code === bindings.unarm) &&
        !event.repeat
      ) {
        actionCallbackRef.current('unarm');
      }
      if (event.code === bindings.reload && !event.repeat) {
        actionCallbackRef.current('reload');
      }
      if (
        event.code === bindings.reset &&
        !event.repeat &&
        event.code !== bindings.reload
      ) {
        actionCallbackRef.current('reset');
      }
      if (event.code === bindings.equipRifle && !event.repeat) {
        actionCallbackRef.current('equipRifle');
      }
      if (event.code === bindings.equipSniper && !event.repeat) {
        actionCallbackRef.current('equipSniper');
      }
      if (event.code === bindings.toggleView && !event.repeat) {
        firstPersonRef.current = !firstPersonRef.current;
      }
      if (
        event.code === bindings.walkModifier &&
        !event.repeat &&
        pointerLockedRef.current
      ) {
        walkToggledRef.current = !walkToggledRef.current;
      }
      if (
        event.code === crouchBinding &&
        pointerLockedRef.current
      ) {
        if (!event.repeat) {
          crouchPressedRef.current = true;
        }
      }

      if (
        event.code === bindings.jump &&
        !event.repeat &&
        pointerLockedRef.current
      ) {
        // Resolved in the frame: slide-jump, mantle, jump, wall jump or (crouched) stand up.
        jumpPressedRef.current = true;
        jumpBufferUntilRef.current = gameNow() + MT.jumpBufferS * 1000;
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      // Releasing Alt on its own moves focus to the browser's menu.
      if (event.key === 'Alt' && pointerLockedRef.current) {
        event.preventDefault();
      }
      keyStateRef.current[event.code] = false;
      mover?.key(event.code, false, keybindsRef.current, gameTimeOf(event), gameNow());
      if (event.code === keybindsRef.current.crouch) {
        crouchPressedRef.current = false;
        crouchHoldLatchRef.current = false;
        if (crouchModeSettingRef.current === 'hold') {
          crouchedRef.current = false;
        }
      }
    };

    const onMouseDown = (event: MouseEvent) => {
      if (!inputEnabledRef.current || !gameplayInputEnabledRef.current) {
        return;
      }
      if (event.button === 2) {
        mouseAdsHeldRef.current = pointerLockedRef.current;
        return;
      }

      if (event.button !== 0) {
        return;
      }

      userGestureCallbackRef.current();

      if (!pointerLockedRef.current) {
        void requestLock(element);
        return;
      }

      mouseTriggerHeldRef.current = true;
      syncTriggerHeld(true);
    };

    const onMouseUp = (event: MouseEvent) => {
      if (event.button === 2) {
        mouseAdsHeldRef.current = false;
        adsRef.current = false;
        return;
      }

      if (event.button !== 0) {
        return;
      }

      mouseTriggerHeldRef.current = false;
      syncTriggerHeld(false);
    };

    const onContextMenu = (event: Event) => {
      event.preventDefault();
    };

    const onWheel = (event: WheelEvent) => {
      if (
        !pointerLockedRef.current ||
        !inputEnabledRef.current ||
        !gameplayInputEnabledRef.current
      ) return;
      const zoomSteps = activeGunGetterRef.current()?.adsZoom.length ?? 0;
      if (!adsRef.current || zoomSteps <= 1) return;
      event.preventDefault();
      if (event.deltaY < 0) {
        // Scroll up → zoom in
        adsZoomIndexRef.current = Math.min(zoomSteps - 1, adsZoomIndexRef.current + 1);
      } else if (event.deltaY > 0) {
        // Scroll down → zoom out
        adsZoomIndexRef.current = Math.max(0, adsZoomIndexRef.current - 1);
      }
    };

    const onMouseMove = (event: MouseEvent) => {
      if (
        !pointerLockedRef.current ||
        !inputEnabledRef.current ||
        !gameplayInputEnabledRef.current
      ) {
        return;
      }

      pendingMouseRef.current.x += event.movementX;
      pendingMouseRef.current.y += event.movementY;
    };

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === element;
      pointerLockedRef.current = locked;
      if (locked) {
        userGestureCallbackRef.current();
        // Keys that went down after Play, before the mouse was taken. Only the last one repeats.
        for (const code in keyStateRef.current) {
          if (keyStateRef.current[code]) mover?.hold(code, keybindsRef.current, gameNow());
        }
      }
      if (!locked) {
        mouseTriggerHeldRef.current = false;
        mouseAdsHeldRef.current = false;
        clearHeldCombatInput();
      }
      if (!locked) {
        {
          keyStateRef.current = {};
          mover?.sim.releaseButtons();
          crouchPressedRef.current = false;
          jumpPressedRef.current = false;
      jumpBufferUntilRef.current = 0;
          crouchedRef.current = false;
          crouchHoldLatchRef.current = false;
          sprintPressedRef.current = false;
          walkPressedRef.current = false;
          movementTierRef.current = 'jog';
          shootAlignUntilRef.current = 0;
          runFacingPhaseRef.current = 'off';
          runFacingYawRef.current = bodyYawRef.current;
          headYawOffsetRef.current = 0;
          leanTargetRef.current = 0;
          leanLerpRef.current = 0;
          resetSlideState(bodyYawRef.current);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    element.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    element.addEventListener('contextmenu', onContextMenu);
    element.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('pointerlockchange', onPointerLockChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      element.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      element.removeEventListener('contextmenu', onContextMenu);
      element.removeEventListener('wheel', onWheel);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
    };
  }, [
    clearHeldCombatInput,
    gl.domElement,
    mover,
    requestLock,
    resetSlideState,
    syncTriggerHeld,
  ]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 1 / 20);
    const nowMs = gameNow();
    const keys = keyStateRef.current;
    const gameplayInputEnabled = gameplayInputEnabledRef.current;
    const keyboardMovementEnabled =
      gameplayInputEnabled && pointerLockedRef.current;
    const weaponEquipped = weaponEquippedGetterRef.current();
    const activeWeapon = activeWeaponGetterRef.current();

    const movementEnabled = keyboardMovementEnabled;
    const mouseLookEnabled =
      gameplayInputEnabled && pointerLockedRef.current;

    // A held aim button comes back by itself once the gun is free again.
    adsRef.current = pointerLockedRef.current &&
      mouseAdsHeldRef.current &&
      weaponEquipped &&
      !aimBlockedGetterRef.current();

    syncTriggerHeld(
      gameplayInputEnabled &&
        pointerLockedRef.current &&
        mouseTriggerHeldRef.current,
    );

    const activeGun = activeGunGetterRef.current();
    const lookSensitivity = resolveLookSensitivity(
      sensitivityRef.current,
      activeWeapon,
      adsLerpRef.current,
      adsZoomRef.current,
    );
    const mouse = pendingMouseRef.current;
    if (mouseLookEnabled && (mouse.x !== 0 || mouse.y !== 0)) {
      const yawDelta = -mouse.x * lookSensitivity.horizontal;
      const pitchDelta = -mouse.y * lookSensitivity.vertical;
      targetYawRef.current += yawDelta;
      targetPitchRef.current = THREE.MathUtils.clamp(
        targetPitchRef.current + pitchDelta,
        MIN_PITCH,
        MAX_PITCH,
      );
      // Pulling against the kick pays the recoil off, so recovery never overshoots.
      recoilSpringRef.current!.look(pitchDelta, yawDelta);
      mouse.set(0, 0);
    }
    // Each shot's kick eases into the aim over a few frames; after the spray
    // the aim eases back (critically damped, the same at any frame rate).
    const recoilSpring = recoilSpringRef.current!;
    recoilSpring.step(delta, gameNow());
    if (recoilSpring.aimPitch !== 0 || recoilSpring.aimYaw !== 0) {
      targetPitchRef.current = THREE.MathUtils.clamp(
        targetPitchRef.current + recoilSpring.aimPitch,
        MIN_PITCH,
        MAX_PITCH,
      );
      targetYawRef.current += recoilSpring.aimYaw;
    }
    yawRef.current = targetYawRef.current;
    pitchRef.current = targetPitchRef.current;

    const bindings = keybindsRef.current;
    const keyboardForward = keyboardMovementEnabled
      ? (isBindingDown(keys, bindings.moveForward) ? 1 : 0) +
        (isBindingDown(keys, bindings.moveBackward) ? -1 : 0)
      : 0;
    const keyboardStrafe = keyboardMovementEnabled
      ? (isBindingDown(keys, bindings.moveRight) ? 1 : 0) +
        (isBindingDown(keys, bindings.moveLeft) ? -1 : 0)
      : 0;
    const forward = THREE.MathUtils.clamp(
      keyboardForward,
      -1,
      1,
    );
    const strafe = THREE.MathUtils.clamp(
      keyboardStrafe,
      -1,
      1,
    );
    moveInputRef.current.set(strafe, forward);
    if (moveInputRef.current.lengthSq() > 1) {
      moveInputRef.current.normalize();
    }
    const traversalPath = traversalPathRef.current;
    const hasMoveInput = moveInputRef.current.lengthSq() > 0.001;
    const hasDirectionalInput = hasMoveInput;
    const crouchHeld = keyboardMovementEnabled && isBindingDown(keys, bindings.crouch);
    const localX = moveInputRef.current.x;
    const localZ = moveInputRef.current.y;
    const desired = desiredPlanarVelocityRef.current;
    const movementProfile = movementProfileRef.current;
    let slideMotionActive: boolean;
    let slideVisualActive: boolean;
    let sprintPressed: boolean;
    let sprintEligible: boolean;
    let sprinting: boolean;
    let baseMovementTier: MovementTier;
    let traversalActive: boolean;
    if (mover) {
      const { sim, settings } = mover;
      sim.world.circles = collisionCircles;
      settings.aim = adsRef.current;
      settings.aimShare = activeGun ? GUN_FAMILIES[activeGun.family].aimShare : 1;
      settings.peek = keyboardMovementEnabled &&
        isBindingDown(keys, bindings.peekLeft) !== isBindingDown(keys, bindings.peekRight);
      settings.walk = walkToggledRef.current;
      settings.crouchToggle = crouchModeSettingRef.current === 'toggle';
      settings.freeHands = !weaponEquipped;
      const paused = cameraEnabledRef.current && !gameplayInputEnabled;
      if (paused) mover.stand(nowMs);
      else mover.advance(nowMs, yawRef.current);
      const { view } = mover;
      positionRef.current.set(view.x, view.y, view.z);
      velocityRef.current.set(view.vx, view.vz).multiplyScalar(paused ? 0 : 1);
      planarSpeedRef.current = paused ? 0 : view.speed;
      verticalVelocityRef.current = view.vy;
      groundedRef.current = view.grounded;
      crouchedRef.current = view.crouched;
      movementTierRef.current = view.tier;
      slideMotionActive = slideVisualActive = view.slide.active;
      traversalActive = view.over.active;
      if (traversalActive) traversalDirRef.current.set(-Math.sin(view.over.yaw), -Math.cos(view.over.yaw));
      sprinting = view.sprinting;
      sprintPressed = keyboardMovementEnabled && sim.isHeld('sprint') && !adsRef.current;
      sprintPressedRef.current = sprintPressed;
      if (sprintPressed) walkToggledRef.current = false;
      walkPressedRef.current = keyboardMovementEnabled && walkToggledRef.current && !view.crouched;
      // In the air: whether a sprint took him there.
      sprintEligible = view.runUp > 0.5;
      baseMovementTier = sprinting ? 'run' : walkPressedRef.current ? 'walk' : 'jog';
      resolveDesiredPlanarVelocity(desired, {
        moveX: localX,
        moveY: localZ,
        aimYaw: yawRef.current,
        desiredSpeed: mover.wishSpeed(adsLerpRef.current),
      });
    } else {
    // The movement before MovementSim, up to the end of the other branch. It is not
    // indented: it goes away as it is once `?move2` is the only one.

    const crouchPressed = crouchPressedRef.current;
    crouchPressedRef.current = false;
    if (!crouchHeld) {
      slideSuppressCrouchUntilReleaseRef.current = false;
    }

    const jumpPressed = jumpPressedRef.current && keyboardMovementEnabled;
    jumpPressedRef.current = false;
    const jumpHeld = keyboardMovementEnabled && isBindingDown(keys, bindings.jump);
    slideBoostChargeRef.current = rechargeSlideBoost(slideBoostChargeRef.current, delta);

    const currentSlidePhase = slidePhaseRef.current;
    const slideInputEligible = isSlideInputEligible(
      moveInputRef.current.x,
      moveInputRef.current.y,
    );
    const currentSlideProgress = getSlidePhaseProgress(nowMs);
    if (currentSlidePhase === 'entry' || currentSlidePhase === 'glide') {
      const crouchReleased =
        crouchModeRef.current === 'hold' && !crouchHeld;
      const slideElapsedS = (nowMs - slideStartedAtRef.current) / 1000;
      if (crouchReleased) {
        beginSlideRecovery(nowMs, 'stand', 'crouch_release', crouchHeld);
      } else if (!groundedRef.current) {
        // Slid off an edge: fly on with the slide's speed, slide again on landing.
        slideOnLandingRef.current = true;
        beginSlideRecovery(nowMs, 'crouch', 'finished', crouchHeld);
      } else if (
        slideSpeedRef.current < MT.slideExitSpeed ||
        slideElapsedS > MT.slideMaxS
      ) {
        beginSlideRecovery(nowMs, 'crouch', 'finished', crouchHeld);
      } else if (
        currentSlidePhase === 'entry' &&
        currentSlideProgress >= 1
      ) {
        slidePhaseRef.current = 'glide';
        slidePhaseStartedAtRef.current = nowMs;
        slidePhaseDurationMsRef.current = MT.slideMaxS * 1000;
        getSlideStateSnapshot(nowMs);
      }
    } else if (
      currentSlidePhase === 'recover' &&
      currentSlideProgress >= 1
    ) {
      finishSlide(nowMs);
    }

    const landingSlide = slideOnLandingRef.current && groundedRef.current;
    if (groundedRef.current) {
      slideOnLandingRef.current = false;
    }
    if (
      slidePhaseRef.current === 'entry' ||
      slidePhaseRef.current === 'glide'
    ) {
      crouchedRef.current = true;
    } else if (slidePhaseRef.current === 'recover') {
      crouchedRef.current = slideEndPostureRef.current === 'crouch';
    } else {
      const slideIntent =
        (crouchPressed && slideInputEligible) ||
        (landingSlide && hasMoveInput && (crouchHeld || crouchedRef.current));
      const canStartSlide =
        slideIntent &&
        movementEnabled &&
        groundedRef.current &&
        traversalPath.kind === 'none' &&
        planarSpeedRef.current >= MT.slideMinStartSpeed &&
        nowMs >= slideCooldownUntilRef.current;
      if (canStartSlide) {
        startSlide(nowMs);
      } else {
        if (crouchPressed && !slideSuppressCrouchUntilReleaseRef.current) {
          if (crouchModeSettingRef.current === 'toggle') {
            crouchedRef.current = !crouchedRef.current;
          } else if (!crouchHoldLatchRef.current) {
            crouchedRef.current = true;
          }
        }
        if (crouchModeRef.current === 'hold') {
          if (!movementEnabled) {
            crouchedRef.current = false;
          } else if (!crouchHeld) {
            crouchedRef.current = false;
            crouchHoldLatchRef.current = false;
          } else if (
            !crouchHoldLatchRef.current &&
            !slideSuppressCrouchUntilReleaseRef.current
          ) {
            crouchedRef.current = true;
          }
        }
      }
    }

    slideMotionActive =
      slidePhaseRef.current === 'entry' || slidePhaseRef.current === 'glide';
    slideVisualActive = slidePhaseRef.current !== 'none';
    const crouchSprintLocked =
      !slideMotionActive &&
      (
        crouchedRef.current ||
        crouchLerpRef.current >= CROUCH_SPRINT_LOCK_THRESHOLD
      );
    sprintPressed =
      keyboardMovementEnabled &&
      isBindingDown(keys, bindings.sprint) &&
      !crouchSprintLocked &&
      !adsRef.current;
    if (sprintPressed) walkToggledRef.current = false;
    const walkPressed =
      keyboardMovementEnabled &&
      walkToggledRef.current &&
      !crouchSprintLocked;
    sprintPressedRef.current = sprintPressed;
    walkPressedRef.current = walkPressed;

    sprintEligible =
      hasDirectionalInput &&
      isSprintInputEligible(moveInputRef.current.x, moveInputRef.current.y);
    sprinting =
      movementEnabled &&
      movementProfile.allowSprint &&
      sprintPressed &&
      groundedRef.current &&
      sprintEligible;
    baseMovementTier = sprinting
      ? 'run'
      : walkPressed
        ? 'walk'
        : 'jog';
    const reportedMovementTier: MovementTier = slideVisualActive
      ? 'run'
      : baseMovementTier;

    const moveSpeed =
      baseMovementTier === 'run'
        ? SPRINT_SPEED * movementProfile.sprintScale
        : WALK_SPEED *
          (baseMovementTier === 'walk'
            ? movementProfile.walkScale
            : movementProfile.jogScale);

    resolveDesiredPlanarVelocity(desired, {
      moveX: localX,
      moveY: localZ,
      aimYaw: yawRef.current,
      desiredSpeed: motion.enabled
        ? motion.slowDown(
          localX,
          localZ,
          moveSpeed,
          WALK_SPEED * movementProfile.jogScale * (activeGun ? GUN_FAMILIES[activeGun.family].aimShare : 1),
          adsLerpRef.current,
          crouchedRef.current,
        )
        : moveSpeed,
    });
    movementTierRef.current = reportedMovementTier;

    if (traversalPath.kind !== 'none') {
      // A mantle or vault owns the body; its path is sampled below.
    } else if (slideMotionActive && groundedRef.current) {
      // The input steers the slide a little; the slope speeds it up or slows it.
      if (hasDirectionalInput && desired.lengthSq() > 1e-4) {
        slideHeadingYawRef.current = stepYawTowards(
          slideHeadingYawRef.current,
          Math.atan2(-desired.x, -desired.y),
          MT.slideSteerRate * delta,
        );
      }
      const headingX = -Math.sin(slideHeadingYawRef.current);
      const headingZ = -Math.cos(slideHeadingYawRef.current);
      const footY = positionRef.current.y;
      const aheadY = sampleGroundHeight(
        walkableSurfacesRef.current,
        blockingVolumesRef.current,
        positionRef.current.x + headingX * SLIDE_SLOPE_SPAN,
        positionRef.current.z + headingZ * SLIDE_SLOPE_SPAN,
        footY,
      ) ?? footY;
      const behindY = sampleGroundHeight(
        walkableSurfacesRef.current,
        blockingVolumesRef.current,
        positionRef.current.x - headingX * SLIDE_SLOPE_SPAN,
        positionRef.current.z - headingZ * SLIDE_SLOPE_SPAN,
        footY,
      ) ?? footY;
      slideSpeedRef.current = stepSlideSpeed(
        slideSpeedRef.current,
        resolveSlopeGrade(behindY, aheadY, SLIDE_SLOPE_SPAN * 2),
        delta,
        (nowMs - slideStartedAtRef.current) / 1000,
      );
      velocityRef.current.set(
        headingX * slideSpeedRef.current,
        headingZ * slideSpeedRef.current,
      );
    } else if (groundedRef.current) {
      stepGroundPlanarVelocity(
        velocityRef.current,
        desired,
        movementEnabled && hasDirectionalInput,
        delta,
      );
    } else if (!movementEnabled) {
      velocityRef.current.set(0, 0);
      airborneMomentumSpeedRef.current = 0;
    } else if (jumpPadFlightRef.current) {
      let desiredHeadingYaw = hasDirectionalInput
        ? Math.atan2(-desired.x, -desired.y)
        : yawRef.current;

      // Jump pad flight: allow forward/back freely, drastically limit left/right strafe.
      if (hasDirectionalInput) {
        const launchYaw = jumpPadLaunchYawRef.current;
        const fwdX = -Math.sin(launchYaw);
        const fwdZ = -Math.cos(launchYaw);
        const rightX = Math.cos(launchYaw);
        const rightZ = -Math.sin(launchYaw);
        const dx = desired.x;
        const dz = desired.y;
        const fwdComp  = dx * fwdX + dz * fwdZ;
        const rightComp = (dx * rightX + dz * rightZ) * 0.04; // 4% strafe allowed
        const adjX = fwdComp * fwdX + rightComp * rightX;
        const adjZ = fwdComp * fwdZ + rightComp * rightZ;
        if (adjX * adjX + adjZ * adjZ > 0.001) {
          desiredHeadingYaw = Math.atan2(-adjX, -adjZ);
        }
      }

      stepAirbornePlanarVelocity(velocityRef.current, delta, {
        hasDirectionalInput,
        desiredHeadingYaw,
        momentumSpeed: airborneMomentumSpeedRef.current,
      });
    } else {
      // Limited air control around the take-off momentum.
      stepAirPlanarVelocity(
        velocityRef.current,
        hasDirectionalInput ? desired.x : 0,
        hasDirectionalInput ? desired.y : 0,
        airSpeedCapRef.current,
        delta,
      );
    }
    planarSpeedRef.current = velocityRef.current.length();

    // ── Jumps, slide-jumps, mantles, vaults and wall jumps ──
    const forwardHeld = movementEnabled && localZ > 0.3;
    let wishDirX = 0;
    let wishDirZ = 0;
    if (hasDirectionalInput && desired.lengthSq() > 1e-6) {
      const inv = 1 / desired.length();
      wishDirX = desired.x * inv;
      wishDirZ = desired.y * inv;
    }
    if (traversalPath.kind === 'none' && movementEnabled) {
      const grounded = groundedRef.current;
      const coyoteJumpOk = !grounded &&
        !jumpedSinceGroundedRef.current &&
        nowMs - lastGroundedAtRef.current <= MT.coyoteS * 1000;
      const jumpBuffered = nowMs <= jumpBufferUntilRef.current;
      const probeOptions = ledgeProbeOptionsRef.current;
      const probe = ledgeProbeRef.current;
      const position = positionRef.current;
      const volumes = blockingVolumesRef.current;
      if (slideMotionActive && grounded && jumpBuffered) {
        // Slide-jump: stand, and carry the slide's speed into the air.
        const carry = slideSpeedRef.current * MT.slideJumpCarry;
        beginSlideRecovery(nowMs, 'stand', 'input', crouchHeld);
        if (velocityRef.current.lengthSq() > 1e-6) {
          velocityRef.current.setLength(carry);
        }
        planarSpeedRef.current = velocityRef.current.length();
        launchJump(nowMs, MT.slideJumpHeightScale, false);
      } else if (jumpBuffered && (grounded || coyoteJumpOk)) {
        let traversed = false;
        if (forwardHeld && wishDirX * wishDirX + wishDirZ * wishDirZ > 0.5 && volumes.length > 0) {
          probeOptions.reach = MT.mantleReach;
          probeOptions.minHeight = MT.vaultMinHeight;
          probeOptions.maxHeight = MT.mantleMaxHeight;
          probeOptions.allowVault = true;
          probeOptions.allowMantle = true;
          if (probeLedge(volumes, position.x, position.z, position.y, wishDirX, wishDirZ, probeOptions, probe)) {
            beginTraversal(nowMs, wishDirX, wishDirZ, false, forwardHeld);
            traversed = true;
          }
        }
        if (!traversed) {
          if (crouchedRef.current && grounded) {
            // Crouched: jump stands up first.
            crouchedRef.current = false;
            if (
              crouchModeSettingRef.current === 'hold' &&
              crouchHeld
            ) {
              crouchHoldLatchRef.current = true;
            }
            jumpBufferUntilRef.current = 0;
          } else {
            launchJump(nowMs, 1);
          }
        }
      } else if (!grounded) {
        const wantsMantle = forwardHeld || jumpHeld;
        let traversed = false;
        if (
          wantsMantle &&
          volumes.length > 0 &&
          wishDirX * wishDirX + wishDirZ * wishDirZ > 0.5
        ) {
          probeOptions.reach = MT.mantleReach * 0.6;
          probeOptions.minHeight = MT.mantleAirMinHeight;
          probeOptions.maxHeight = MT.mantleAirMaxHeight;
          probeOptions.allowVault = false;
          probeOptions.allowMantle = true;
          if (probeLedge(volumes, position.x, position.z, position.y, wishDirX, wishDirZ, probeOptions, probe)) {
            beginTraversal(nowMs, wishDirX, wishDirZ, false, forwardHeld);
            traversed = true;
          }
        }
        if (
          !traversed &&
          jumpPressed &&
          wallJumpsUsedRef.current < MT.wallJumpMaxPerAir &&
          nowMs >= wallJumpCooldownUntilRef.current &&
          nowMs - airborneSinceRef.current >= MT.wallJumpMinAirS * 1000 &&
          probeWall(
            volumes,
            position.x,
            position.z,
            position.y,
            PLAYER_RADIUS,
            MT.wallJumpReach,
            1.2,
            wallProbeRef.current,
          )
        ) {
          const wall = wallProbeRef.current;
          verticalVelocityRef.current = applyWallJumpKick(
            velocityRef.current,
            wall.normalX,
            wall.normalZ,
          );
          planarSpeedRef.current = velocityRef.current.length();
          airSpeedCapRef.current = resolveAirSpeedCap(planarSpeedRef.current);
          airborneMomentumSpeedRef.current = planarSpeedRef.current;
          wallJumpsUsedRef.current += 1;
          wallJumpCooldownUntilRef.current = nowMs + MT.wallJumpCooldownS * 1000;
          jumpBufferUntilRef.current = 0;
          jumpPadFlightRef.current = false;
          startTimedAction('wallKick', WALL_KICK_ACTION_S, nowMs);
        }
      } else if (
        forwardHeld &&
        planarSpeedRef.current >= MT.vaultMinSpeed &&
        (sprinting || slideMotionActive) &&
        volumes.length > 0
      ) {
        // Sprinting (or sliding) into a low obstacle: vault it, or hop up onto it.
        const speed = planarSpeedRef.current;
        const dirX = velocityRef.current.x / speed;
        const dirZ = velocityRef.current.y / speed;
        probeOptions.reach = 0.12 + speed * delta;
        probeOptions.minHeight = MT.vaultMinHeight;
        probeOptions.maxHeight = MT.vaultMaxHeight;
        probeOptions.allowVault = true;
        probeOptions.allowMantle = true;
        if (probeLedge(volumes, position.x, position.z, position.y, dirX, dirZ, probeOptions, probe)) {
          beginTraversal(nowMs, dirX, dirZ, true, forwardHeld);
        }
      }
    }
    traversalActive = traversalPath.kind !== 'none';
    slideMotionActive =
      slidePhaseRef.current === 'entry' || slidePhaseRef.current === 'glide';
    slideVisualActive = slidePhaseRef.current !== 'none';
    if (traversalActive) {
      const traversalU = traversalPath.durationS > 0
        ? (nowMs - traversalStartedAtRef.current) / (traversalPath.durationS * 1000)
        : 1;
      const sample = sampleTraversalPath(
        traversalPath,
        traversalU,
        traversalSampleRef.current,
      );
      const dir = traversalDirRef.current;
      if (traversalU >= 1) {
        positionRef.current.set(traversalPath.endX, traversalPath.endY, traversalPath.endZ);
        const exitSpeed = traversalPath.kind === 'vault' || forwardHeld
          ? traversalExitSpeedRef.current
          : 0;
        velocityRef.current.set(dir.x * exitSpeed, dir.y * exitSpeed);
        verticalVelocityRef.current = 0;
        if (traversalPath.kind === 'vault') {
          // Drop the last few centimetres onto the far side's floor.
          groundedRef.current = false;
          airborneSinceRef.current = nowMs;
          airSpeedCapRef.current = resolveAirSpeedCap(exitSpeed);
          airborneMomentumSpeedRef.current = exitSpeed;
        } else {
          groundedRef.current = true;
          lastGroundedAtRef.current = nowMs;
          jumpedSinceGroundedRef.current = false;
          airborneMomentumSpeedRef.current = 0;
        }
        wallJumpsUsedRef.current = 0;
        traversalPath.kind = 'none';
        traversalCameraDropRef.current = 0;
      } else {
        positionRef.current.copy(sample);
        traversalCameraDropRef.current = resolveTraversalCameraDrop(traversalPath, sample.y);
        // Reported velocity (animation, HUD): the planar pace along the path.
        const pace = traversalPath.kind === 'vault'
          ? traversalExitSpeedRef.current
          : traversalPath.distance / Math.max(0.05, traversalPath.durationS);
        velocityRef.current.set(dir.x * pace, dir.y * pace);
      }
      resolvedXZRef.current.set(positionRef.current.x, positionRef.current.z);
      planarSpeedRef.current = velocityRef.current.length();
    }
    }
    const slideState = getSlideStateSnapshot(nowMs);

    const fppLocked = firstPersonRef.current;
    const shootingAlignActive = nowMs < shootAlignUntilRef.current;
    if (fppLocked) {
      targetBodyYawRef.current = yawRef.current;
      bodyYawRef.current = yawRef.current;
      headYawOffsetRef.current = 0;
    } else if (slideVisualActive || traversalActive) {
      targetBodyYawRef.current = traversalActive
        ? Math.atan2(-traversalDirRef.current.x, -traversalDirRef.current.y)
        : slideState.headingYaw;
      bodyYawRef.current = dampAngle(
        bodyYawRef.current,
        targetBodyYawRef.current,
        RUN_TRANSITION_BODY_YAW_DAMP,
        delta,
      );
      headYawOffsetRef.current = 0;
    } else if (adsRef.current || shootingAlignActive) {
      targetBodyYawRef.current = yawRef.current;
      bodyYawRef.current = dampAngle(
        bodyYawRef.current,
        targetBodyYawRef.current,
        shootingAlignActive ? SHOOT_BODY_YAW_DAMP : ADS_BODY_YAW_DAMP,
        delta,
      );
      headYawOffsetRef.current = 0;
    } else {
      const runFacingPhase = runFacingPhaseRef.current;
      const runFacingActive = runFacingPhase !== 'off';
      const movingWithInput = movementEnabled && hasDirectionalInput;
      const forwardDiagonalMove =
        movingWithInput &&
        localZ > FORWARD_DIAGONAL_BODY_YAW_THRESHOLD &&
        Math.abs(localX) > FORWARD_DIAGONAL_BODY_YAW_THRESHOLD;
      if (movingWithInput) {
        targetBodyYawRef.current = forwardDiagonalMove
          ? yawRef.current - Math.sign(localX) * DIAGONAL_BODY_YAW_OFFSET
          : yawRef.current;
      } else if (runFacingActive) {
        targetBodyYawRef.current = runFacingYawRef.current;
        headYawOffsetRef.current = 0;
      } else {
        const rawOffset = normalizeAngle(yawRef.current - bodyYawRef.current);
        if (Math.abs(rawOffset) <= HEAD_TURN_DEAD_ZONE) {
          targetBodyYawRef.current = bodyYawRef.current;
        } else {
          targetBodyYawRef.current =
            yawRef.current - Math.sign(rawOffset) * HEAD_TURN_DEAD_ZONE;
        }
      }
      const aimBodyDelta = normalizeAngle(
        yawRef.current - targetBodyYawRef.current,
      );
      if (Math.abs(aimBodyDelta) > MAX_FREE_LOOK_YAW_OFFSET) {
        targetBodyYawRef.current =
          yawRef.current - Math.sign(aimBodyDelta) * MAX_FREE_LOOK_YAW_OFFSET;
      }
      const bodyYawDamp =
        runFacingPhase === 'running'
          ? RUN_BODY_YAW_DAMP
          : movingWithInput
            ? RUN_TRANSITION_BODY_YAW_DAMP
            : runFacingActive
              ? RUN_TRANSITION_BODY_YAW_DAMP
              : BODY_YAW_DAMP;
      bodyYawRef.current = dampAngle(
        bodyYawRef.current,
        targetBodyYawRef.current,
        bodyYawDamp,
        delta,
      );
      if (movingWithInput) {
        headYawOffsetRef.current = forwardDiagonalMove
          ? THREE.MathUtils.clamp(
              normalizeAngle(yawRef.current - bodyYawRef.current),
              -HEAD_TURN_DEAD_ZONE,
              HEAD_TURN_DEAD_ZONE,
            )
          : 0;
      } else if (!runFacingActive) {
        headYawOffsetRef.current = THREE.MathUtils.clamp(
          normalizeAngle(yawRef.current - bodyYawRef.current),
          -HEAD_TURN_DEAD_ZONE,
          HEAD_TURN_DEAD_ZONE,
        );
      }
    }

    // Our own motion turns the hips and feet itself: the body stands on the aim. It takes
    // over in the frame an obstacle's path ends: the clips would begin a fade of their own.
    const motionKnows = motion.armed() && traversalPath.kind === 'none' && cameraEnabledRef.current;
    if (motion.canPose(motionKnows)) {
      targetBodyYawRef.current = yawRef.current;
      bodyYawRef.current = yawRef.current;
      headYawOffsetRef.current = 0;
    }

    if (!mover && !traversalActive) {
      const startX = positionRef.current.x;
      const startZ = positionRef.current.z;
      const bodyHeight = crouchedRef.current ? PLAYER_CROUCH_HEIGHT : PLAYER_STAND_HEIGHT;
      resolvedXZRef.current.set(startX, startZ);
      resolvedXZRef.current.x += velocityRef.current.x * delta;
      resolvedXZRef.current.x = clamp(
        resolvedXZRef.current.x,
        worldBounds.minX + PLAYER_RADIUS,
        worldBounds.maxX - PLAYER_RADIUS,
      );
      resolveCollisions(resolvedXZRef.current, PLAYER_RADIUS, collisionRects);
      resolveCircleCollisions(
        resolvedXZRef.current,
        PLAYER_RADIUS,
        collisionCircles,
      );
      resolveBlockingVolumeCollisions(
        resolvedXZRef.current,
        PLAYER_RADIUS,
        positionRef.current.y,
        bodyHeight,
        blockingVolumesRef.current,
        groundedRef.current ? VOLUME_STEP_UP_HEIGHT : 0,
      );

      resolvedXZRef.current.y += velocityRef.current.y * delta;
      resolvedXZRef.current.y = clamp(
        resolvedXZRef.current.y,
        worldBounds.minZ + PLAYER_RADIUS,
        worldBounds.maxZ - PLAYER_RADIUS,
      );
      resolveCollisions(resolvedXZRef.current, PLAYER_RADIUS, collisionRects);
      resolveCircleCollisions(
        resolvedXZRef.current,
        PLAYER_RADIUS,
        collisionCircles,
      );
      resolveBlockingVolumeCollisions(
        resolvedXZRef.current,
        PLAYER_RADIUS,
        positionRef.current.y,
        bodyHeight,
        blockingVolumesRef.current,
        groundedRef.current ? VOLUME_STEP_UP_HEIGHT : 0,
      );

      positionRef.current.set(
        resolvedXZRef.current.x,
        positionRef.current.y,
        resolvedXZRef.current.y,
      );

      // Running into something takes the blocked part of the velocity away
      // (otherwise it comes back the moment the body slips past the corner).
      if (delta > 1e-5) {
        const movedX = (positionRef.current.x - startX) / delta;
        const movedZ = (positionRef.current.z - startZ) / delta;
        const movedSq = movedX * movedX + movedZ * movedZ;
        const velocitySq = velocityRef.current.lengthSq();
        if (movedSq < velocitySq * 0.995 - 1e-4) {
          velocityRef.current.set(movedX, movedZ);
          planarSpeedRef.current = Math.sqrt(movedSq);
          if (slideMotionActive) {
            slideSpeedRef.current = Math.min(slideSpeedRef.current, planarSpeedRef.current);
          }
          if (!groundedRef.current) {
            airSpeedCapRef.current = resolveAirSpeedCap(planarSpeedRef.current);
          }
        }
      }

      const nowJumpMs = nowMs;
      const surfaces = walkableSurfacesRef.current;
      const volumes = blockingVolumesRef.current;
      if (!groundedRef.current || verticalVelocityRef.current !== 0) {
        const vy = verticalVelocityRef.current;
        const gravity =
          vy > PEAK_VELOCITY_THRESHOLD
            ? GRAVITY_UP
            : vy > -PEAK_VELOCITY_THRESHOLD
              ? GRAVITY_PEAK
              : GRAVITY_DOWN;
        verticalVelocityRef.current += gravity * delta;
        positionRef.current.y += verticalVelocityRef.current * delta;
        const groundSample = sampleGroundHeight(
          surfaces,
          volumes,
          positionRef.current.x,
          positionRef.current.z,
          positionRef.current.y,
        );

        if (
          typeof groundSample === 'number' &&
          verticalVelocityRef.current <= 0 &&
          positionRef.current.y <= groundSample
        ) {
          positionRef.current.y = groundSample;
          const jumpPad = getJumpPadAt(
            jumpPadsRef.current,
            positionRef.current.x,
            positionRef.current.z,
            groundSample,
          );
          const padCooldownOk = nowJumpMs - lastJumpPadAtRef.current > 1500;
          if (jumpPad !== null && padCooldownOk) {
            const launchPlanarSpeed = jumpPad.launchPlanarSpeed ?? 6;
            groundedRef.current = false;
            verticalVelocityRef.current = jumpPad.boostVelocity;
            airborneMomentumSpeedRef.current = launchPlanarSpeed;
            velocityRef.current.set(
              -Math.sin(yawRef.current) * launchPlanarSpeed,
              -Math.cos(yawRef.current) * launchPlanarSpeed,
            );
            jumpPadFlightRef.current = true;
            jumpPadLaunchYawRef.current = yawRef.current;
            lastJumpPadAtRef.current = nowJumpMs;
            airborneSinceRef.current = nowJumpMs;
          } else {
            landOnGround(nowJumpMs, -verticalVelocityRef.current, crouchHeld);
          }
        } else if (
          surfaces.length === 0 &&
          positionRef.current.y <= groundLevelYRef.current
        ) {
          positionRef.current.y = groundLevelYRef.current;
          landOnGround(nowJumpMs, -verticalVelocityRef.current, crouchHeld);
        }
      } else {
        const groundSample = sampleGroundHeight(
          surfaces,
          volumes,
          positionRef.current.x,
          positionRef.current.z,
          positionRef.current.y,
        );

        if (typeof groundSample === 'number') {
          const deltaToGround = groundSample - positionRef.current.y;
          if (
            deltaToGround <= GROUND_STEP_UP_HEIGHT &&
            deltaToGround >= -GROUND_STEP_DOWN_HEIGHT
          ) {
            positionRef.current.y = groundSample;
            const jumpPad = getJumpPadAt(
              jumpPadsRef.current,
              positionRef.current.x,
              positionRef.current.z,
              groundSample,
            );
            const padCooldownOk = nowJumpMs - lastJumpPadAtRef.current > 1500;
            if (jumpPad !== null && padCooldownOk) {
              const launchPlanarSpeed = jumpPad.launchPlanarSpeed ?? 6;
              groundedRef.current = false;
              verticalVelocityRef.current = jumpPad.boostVelocity;
              airborneMomentumSpeedRef.current = launchPlanarSpeed;
              velocityRef.current.set(
                -Math.sin(yawRef.current) * launchPlanarSpeed,
                -Math.cos(yawRef.current) * launchPlanarSpeed,
              );
              jumpPadFlightRef.current = true;
              jumpPadLaunchYawRef.current = yawRef.current;
              lastJumpPadAtRef.current = nowJumpMs;
              airborneSinceRef.current = nowJumpMs;
            } else {
              groundedRef.current = true;
              airborneMomentumSpeedRef.current = 0;
              jumpPadFlightRef.current = false;
            }
          } else if (deltaToGround < -GROUND_STEP_DOWN_HEIGHT) {
            leaveGround(nowJumpMs);
          }
        } else if (surfaces.length > 0) {
          leaveGround(nowJumpMs);
        } else {
          groundedRef.current = true;
          positionRef.current.y = groundLevelYRef.current;
          airborneMomentumSpeedRef.current = 0;
        }
      }
      if (groundedRef.current) {
        lastGroundedAtRef.current = nowJumpMs;
      }

      if (
        groundedRef.current &&
        nowJumpMs - lastLandedAtRef.current >= CONSECUTIVE_JUMP_RESET_MS
      ) {
        consecutiveJumpsRef.current = 0;
      }
    }

    // The timed movement clips and the state the character animates.
    const action = movementActionRef.current;
    if (mover) {
      mover.readAction(action, bodyYawRef.current, nowMs);
    } else if (traversalActive && traversalPath.kind !== 'none') {
      action.kind = traversalPath.kind === 'vault' ? 'vault' : 'mantle';
      action.progress = clamp01(
        (nowMs - traversalStartedAtRef.current) /
          Math.max(1, traversalPath.durationS * 1000),
      );
      action.height = traversalPath.height;
      action.headingYaw = Math.atan2(-traversalDirRef.current.x, -traversalDirRef.current.y);
    } else if (slideVisualActive && slidePhaseRef.current !== 'none') {
      action.kind = 'slide';
      action.progress = 1;
      action.height = 0;
      action.headingYaw = slideHeadingYawRef.current;
    } else if (
      timedActionKindRef.current !== 'none' &&
      nowMs - timedActionStartedAtRef.current < timedActionDurationMsRef.current &&
      !(timedActionKindRef.current === 'land' && planarSpeedRef.current > LAND_ACTION_MAX_PLANAR_SPEED)
    ) {
      action.kind = timedActionKindRef.current;
      action.progress = clamp01(
        (nowMs - timedActionStartedAtRef.current) / timedActionDurationMsRef.current,
      );
      action.height = 0;
      action.headingYaw = bodyYawRef.current;
    } else {
      timedActionKindRef.current = 'none';
      action.kind = 'none';
      action.progress = 0;
      action.height = 0;
      action.headingYaw = bodyYawRef.current;
    }

    // Visual punch on top of the aim (a critically damped impulse per shot).
    recoilPitchRef.current = recoilSpringRef.current!.punchPitch;
    recoilYawRef.current = recoilSpringRef.current!.punchYaw;

    adsLerpRef.current = stepRaise(adsLerpRef.current, adsRef.current, activeGun?.raiseMs ?? 200, delta * 1000);
    const adsT = adsLerpRef.current;
    const sniperADS = activeWeapon === 'sniper' ? adsT : 0;
    const crouchTarget = crouchedRef.current ? 1 : 0;
    crouchLerpRef.current = THREE.MathUtils.damp(
      crouchLerpRef.current,
      crouchTarget,
      CROUCH_TRANSITION_SPEED,
      delta,
    );
    const crouchT = crouchLerpRef.current;
    const crouchCameraTarget =
      crouchedRef.current && crouchT >= TPP_CROUCH_CAMERA_ACTIVATION_THRESHOLD
        ? 1
        : 0;
    crouchCameraLerpRef.current = THREE.MathUtils.damp(
      crouchCameraLerpRef.current,
      crouchCameraTarget,
      TPP_CROUCH_CAMERA_TRANSITION_SPEED,
      delta,
    );
    const crouchLookHeightOffset =
      TPP_CROUCH_LOOK_HEIGHT_OFFSET * crouchCameraLerpRef.current;
    const slideCurve = resolveSlideCameraBlend(slideState);
    const slideCameraBlend = motion.enabled ? motion.slideView(slideState.phase, slideCurve, traversalActive, delta) : slideCurve;
    const slideFppDip = SLIDE_CAMERA_DIP_FPP * (motion.enabled ? motion.slideDip : slideCameraBlend);
    const slideTppDip = SLIDE_CAMERA_DIP_TPP * slideCameraBlend;
    // Landing: a short dip that eases back up. Vaults: the head rises less than the feet.
    const landingDip = mover ? mover.landingDip(nowMs) : sampleLandingDip(
      landDipDepthRef.current,
      (nowMs - landedAtMsRef.current) / 1000,
    );
    /** The eye glides over steps, the body does not. */
    const eyeSoft = mover?.view.eyeSoft ?? 0;
    const fppFeedbackDrop = slideFppDip + landingDip + traversalCameraDropRef.current - eyeSoft;
    const peekLeftHeld =
      keyboardMovementEnabled && isBindingDown(keys, bindings.peekLeft);
    const peekRightHeld =
      keyboardMovementEnabled && isBindingDown(keys, bindings.peekRight);
    leanTargetRef.current =
      !sprinting && !slideVisualActive && peekLeftHeld && !peekRightHeld
        ? -1
        : !sprinting && !slideVisualActive && peekRightHeld && !peekLeftHeld
          ? 1
          : 0;
    leanLerpRef.current = THREE.MathUtils.damp(
      leanLerpRef.current,
      leanTargetRef.current,
      LEAN_TRANSITION_SPEED,
      delta,
    );
    const leanT = leanLerpRef.current;
    // Outside play (menu, the camera flights in and out) the view stays third
    // person; a first-person start then eases from behind the shoulder into the head.
    // Aiming in third person brings the eye to the sight together with the gun.
    if (adsRef.current && Math.abs(leanT) > 0.08) {
      chosenViewRef.current = 1;
    } else {
      chosenViewRef.current = THREE.MathUtils.damp(
        chosenViewRef.current,
        cameraEnabledRef.current && firstPersonRef.current ? 1 : 0,
        VIEW_MODE_TRANSITION_SPEED,
        delta,
      );
    }
    viewModeLerpRef.current = chosenViewRef.current + (1 - chosenViewRef.current) * adsT;
    const viewT = viewModeLerpRef.current;

    const currentYaw = yawRef.current + recoilYawRef.current;
    const currentPitch = pitchRef.current + recoilPitchRef.current;
    const sinCurrentYaw = Math.sin(currentYaw);
    const cosCurrentYaw = Math.cos(currentYaw);
    const aimDir = tempAimDirRef.current;
    const pitchCos = Math.cos(currentPitch);
    aimDir
      .set(
        -sinCurrentYaw * pitchCos,
        Math.sin(currentPitch),
        -cosCurrentYaw * pitchCos,
      )
      .normalize();

    const eyeHeight = THREE.MathUtils.lerp(
      FIRST_PERSON_CAMERA_HEIGHT,
      FIRST_PERSON_CAMERA_HEIGHT_CROUCH,
      motion.enabled ? motion.easing.crouch : crouchT,
    );
    const leanTravel = motion.enabled ? motion.peekTravel : LEAN_CAMERA_OFFSET_X;
    const fppCameraPos = tempFirstPersonCameraPosRef.current;
    fppCameraPos.set(
      positionRef.current.x,
      positionRef.current.y + eyeHeight - fppFeedbackDrop,
      positionRef.current.z,
    );
    const fppClipEye = cameraClipEyeRef.current;
    fppClipEye.copy(fppCameraPos);
    fppCameraPos.addScaledVector(aimDir, FIRST_PERSON_CAMERA_FORWARD_OFFSET);
    if (sniperADS > 0) {
      fppCameraPos.x += cosCurrentYaw * 0.045 * sniperADS;
      fppCameraPos.y -= 0.02 * sniperADS;
      fppCameraPos.z += -sinCurrentYaw * 0.045 * sniperADS;
    }
    const rifleADS = activeWeapon === 'rifle' ? adsT : 0;
    if (rifleADS > 0) {
      fppCameraPos.x += cosCurrentYaw * 0.03 * rifleADS;
      fppCameraPos.y -= 0.01 * rifleADS;
      fppCameraPos.z += -sinCurrentYaw * 0.03 * rifleADS;
    }

    // Arm shortens at extreme pitch (camera comes closer when looking up/down)
    const pitchMagnitude = Math.abs(currentPitch);
    const armShortenFactor = Math.max(
      CAMERA_MIN_ARM_SCALE,
      1 - pitchMagnitude * CAMERA_ARM_PITCH_SHORTEN,
    );

    if (motion.enabled || motion.busy) {
      const { frame } = motion;
      frame.position.copy(positionRef.current);
      // The feet go by the way of the drawn body, or they slide.
      if (mover && planarSpeedRef.current > 0) frame.velocity.set(mover.view.drawnVx, mover.view.drawnVz);
      else frame.velocity.copy(velocityRef.current);
      frame.wish.copy(desired);
      frame.verticalSpeed = verticalVelocityRef.current;
      frame.grounded = groundedRef.current;
      frame.sliding = slideMotionActive;
      frame.crouched = crouchedRef.current;
      // A jump out of a sprint is still one.
      frame.sprinting = sprinting ||
        (!groundedRef.current && sprintPressed && sprintEligible && movementProfile.allowSprint);
      frame.aiming = adsRef.current;
      frame.lean = leanTargetRef.current;
      frame.aimYaw = yawRef.current;
      frame.aimPitch = pitchRef.current;
      frame.firstPerson = viewT > 0.5;
      frame.viewDrop = traversalCameraDropRef.current;
      frame.eyeSoft = eyeSoft;
      frame.vaultFloor = traversalPath.kind === 'vault' ? traversalPath.endY : null;
      motion.findRoom(eyeHeight - fppFeedbackDrop, blockingVolumesRef.current, camera, delta);
      motion.step(motionKnows, delta);
    }

    const armLenAdsTarget =
      activeWeapon === 'sniper'
        ? CAMERA_ARM_LENGTH_SNIPER_ADS
        : CAMERA_ARM_LENGTH_ADS;
    const shoulderAdsTarget =
      activeWeapon === 'sniper'
        ? SHOULDER_OFFSET_SNIPER_ADS
        : SHOULDER_OFFSET_ADS;
    const baseArmLen = THREE.MathUtils.lerp(
      CAMERA_ARM_LENGTH,
      armLenAdsTarget,
      adsT,
    );
    const armLen = baseArmLen * armShortenFactor;
    const shoulder = THREE.MathUtils.lerp(
      SHOULDER_OFFSET,
      shoulderAdsTarget,
      adsT,
    );

    // PUBG-style orbit: camera extends opposite to aimDir from pivot.
    // This keeps the character head consistently near the crosshair.
    const orbitHorizontalDist = armLen * pitchCos;
    const orbitVerticalDist = armLen * (-Math.sin(currentPitch));

    const backX = sinCurrentYaw;
    const backZ = cosCurrentYaw;
    const rightX = cosCurrentYaw;
    const rightZ = -sinCurrentYaw;

    // Pivot = character shoulder area + height bias so head sits just below crosshair
    const pivotY =
      positionRef.current.y +
      eyeSoft +
      LOOK_AT_HEIGHT +
      crouchLookHeightOffset +
      CAMERA_HEIGHT_BIAS -
      sniperADS * 0.08 -
      slideTppDip -
      landingDip * 0.5 -
      traversalCameraDropRef.current * 0.5;

    const tppCameraPos = tempThirdPersonCameraPosRef.current;
    const rawCamY = pivotY + orbitVerticalDist;
    tppCameraPos.set(
      positionRef.current.x + orbitHorizontalDist * backX + shoulder * rightX,
      Math.max(positionRef.current.y + CAMERA_MIN_Y_ABOVE_FEET, rawCamY),
      positionRef.current.z + orbitHorizontalDist * backZ + shoulder * rightZ,
    );
    if (Math.abs(leanT) > 0.001) {
      const leanOffsetX = leanT * leanTravel;
      fppCameraPos.x += cosCurrentYaw * leanOffsetX;
      fppCameraPos.z += -sinCurrentYaw * leanOffsetX;
      tppCameraPos.x += cosCurrentYaw * leanOffsetX;
      tppCameraPos.z += -sinCurrentYaw * leanOffsetX;
    }

    if (motion.enabled) {
      motion.placeEye(
        positionRef.current,
        yawRef.current,
        eyeHeight - fppFeedbackDrop,
        fppClipEye,
        fppCameraPos,
      );
      fppCameraPos.addScaledVector(aimDir, FIRST_PERSON_CAMERA_FORWARD_OFFSET);
    }

    if (cameraEnabledRef.current) {
      const volumes = blockingVolumesRef.current;
      const clippedFpp = cameraClipFirstPersonOutRef.current;
      if (volumes.length > 0) {
        clipThirdPersonCameraToVolumes(
          fppClipEye,
          fppCameraPos,
          volumes,
          FIRST_PERSON_CAMERA_BLOCKING_MARGIN,
          clippedFpp,
        );
      } else {
        clippedFpp.copy(fppCameraPos);
      }
      motion.eyeSpot.copy(clippedFpp);

      const clipEye = cameraClipEyeRef.current;
      clipEye.set(
        positionRef.current.x,
        pivotY,
        positionRef.current.z,
      );
      if (Math.abs(leanT) > 0.001) {
        const leanOffsetX = leanT * leanTravel;
        clipEye.x += cosCurrentYaw * leanOffsetX;
        clipEye.z += -sinCurrentYaw * leanOffsetX;
      }
      const clippedTpp = cameraClipOutRef.current;
      if (volumes.length > 0 && viewT < 0.995) {
        clipThirdPersonCameraToVolumes(
          clipEye,
          tppCameraPos,
          volumes,
          CAMERA_BLOCKING_MARGIN,
          clippedTpp,
        );
        camera.position.copy(clippedTpp).lerp(clippedFpp, viewT);
      } else {
        camera.position.copy(tppCameraPos).lerp(clippedFpp, viewT);
      }

      const zoomSteps = activeGun?.adsZoom ?? NO_ZOOM;
      if (adsZoomIndexRef.current >= zoomSteps.length || !mouseAdsHeldRef.current) {
        adsZoomIndexRef.current = 0;
      }

      if ('isPerspectiveCamera' in camera && camera.isPerspectiveCamera) {
        hipFovRef.current = THREE.MathUtils.damp(
          hipFovRef.current,
          fovRef.current + (adsRef.current ? 0 : SLIDE_FOV_BUMP * slideCameraBlend),
          14,
          delta,
        );
        // On the way down the sight keeps the zoom it had.
        const chosenZoom = zoomSteps[adsZoomIndexRef.current] ?? 1;
        if (adsT === 0) sightZoomRef.current = chosenZoom;
        else if (adsRef.current) sightZoomRef.current = stepZoom(sightZoomRef.current, chosenZoom, delta * 1000);
        adsZoomRef.current = sightZoomRef.current ** adsT;
        const perspectiveCamera = camera as THREE.PerspectiveCamera;
        const nextFov = zoomedFov(hipFovRef.current, adsZoomRef.current);
        if (Math.abs(nextFov - perspectiveCamera.fov) > 0.01) {
          perspectiveCamera.fov = nextFov;
          perspectiveCamera.updateProjectionMatrix();
        }
      }

      const lookAt = tempLookAtRef.current;
      lookAt.copy(camera.position).addScaledVector(aimDir, AIM_LOOK_DISTANCE);
      camera.lookAt(lookAt);
      if (Math.abs(leanT) > 0.001 && viewT > 0.95) {
        camera.rotateZ(motion.enabled ? motion.roll : -leanT * LEAN_CAMERA_TILT);
      }
      // A slight roll into the slide, first person only.
      if (slideCameraBlend > 0.001 && viewT > 0.5) {
        // Never through a magnified sight.
        const steady = mover && sightZoomRef.current >= 2 ? 1 - adsT : 1;
        camera.rotateZ(SLIDE_CAMERA_ROLL * slideCameraBlend * (viewT - 0.5) * 2 * steady);
      }
    } else if ('isPerspectiveCamera' in camera && camera.isPerspectiveCamera) {
      const perspectiveCamera = camera as THREE.PerspectiveCamera;
      const nextFov = THREE.MathUtils.damp(
        perspectiveCamera.fov,
        fovRef.current + SLIDE_FOV_BUMP * slideCameraBlend,
        14,
        delta,
      );
      if (Math.abs(nextFov - perspectiveCamera.fov) > 0.01) {
        perspectiveCamera.fov = nextFov;
        perspectiveCamera.updateProjectionMatrix();
      }
      // Play eases on from the menu camera's field of view.
      hipFovRef.current = perspectiveCamera.fov;
      adsZoomRef.current = 1;
    }

    const speed = planarSpeedRef.current;
    movingRef.current = speed > 0.15;
    sprintingRef.current =
      slideVisualActive || (baseMovementTier === 'run' && movingRef.current);

    snapshotAccumulatorRef.current += delta;
    if (snapshotAccumulatorRef.current >= 0.05) {
      snapshotAccumulatorRef.current = 0;
      const snap = snapshotObjectRef.current;
      snap.x = positionRef.current.x;
      snap.y = positionRef.current.y;
      snap.z = positionRef.current.z;
      snap.speed = speed;
      snap.sprinting = sprintingRef.current;
      snap.movementTier = movementTierRef.current;
      snap.crouched = crouchedRef.current;
      snap.moving = movingRef.current;
      snap.grounded = groundedRef.current;
      snap.pointerLocked = pointerLockedRef.current;
      snapshotCallbackRef.current(snap);
    }
  });

  return {
    addRecoil: (kick) => {
      // Recoil moves the real aim point (the crosshair climbs and the player
      // pulls down against it), eased in over a few frames, plus a small
      // visual punch; see recoil-spring.ts.
      recoilSpringRef.current!.addKick(kick, gameNow());
    },
    alignBodyToAim: (durationMs = SHOOT_ALIGN_WINDOW_MS) => {
      shootAlignUntilRef.current = Math.max(
        shootAlignUntilRef.current,
        gameNow() + Math.max(0, durationMs),
      );
    },
    getPosition: () => positionRef.current,
    getYaw: () => yawRef.current,
    getAimYaw: () => yawRef.current,
    getBodyYaw: () => bodyYawRef.current,
    getHeadYawOffset: () => headYawOffsetRef.current,
    getPitch: () => pitchRef.current + recoilPitchRef.current,
    getLeanValue: () => leanLerpRef.current,
    getPlanarVelocity: () => velocityRef.current,
    getPlanarSpeed: () => planarSpeedRef.current,
    getMoveInput: () => moveInputRef.current,
    isFirstPerson: () =>
      firstPersonRef.current
        ? viewModeLerpRef.current >= FPP_ENTER_VISUAL_THRESHOLD
        : viewModeLerpRef.current > FPP_EXIT_VISUAL_THRESHOLD,
    getViewModeLerp: () => viewModeLerpRef.current,
    isADS: () => adsRef.current,
    getAdsLerp: () => adsLerpRef.current,
    isSprinting: () => sprintingRef.current,
    isSprintPressed: () => sprintPressedRef.current,
    isWalkPressed: () => walkPressedRef.current,
    isWalkToggled: () => walkToggledRef.current,
    isCrouched: () => crouchedRef.current,
    isCrouchKeyHeld: () =>
      mover
        ? mover.sim.isHeld('crouch')
        : isBindingDown(keyStateRef.current, keybindsRef.current.crouch),
    isMoving: () => movingRef.current,
    isGrounded: () => groundedRef.current,
    getMovementTier: () => movementTierRef.current,
    getSlideState: () => getSlideStateSnapshot(),
    getMovementAction: () => movementActionRef.current,
    getVerticalVelocity: () => verticalVelocityRef.current,
    getMover: () => mover,
    setRunFacing: (phase, headingYaw) => {
      runFacingPhaseRef.current = phase;
      if (typeof headingYaw === 'number' && Number.isFinite(headingYaw)) {
        runFacingYawRef.current = normalizeAngle(headingYaw);
      }
      if (phase === 'off') {
        runFacingYawRef.current = bodyYawRef.current;
      }
    },
    setMovementProfile: (profile) => {
      movementProfileRef.current = {
        ...movementProfileRef.current,
        ...profile,
        walkScale: Math.max(
          0.15,
          profile.walkScale ?? movementProfileRef.current.walkScale,
        ),
        jogScale: Math.max(
          0.15,
          profile.jogScale ?? movementProfileRef.current.jogScale,
        ),
        sprintScale: Math.max(
          0.15,
          profile.sprintScale ?? movementProfileRef.current.sprintScale,
        ),
        allowSprint:
          profile.allowSprint ?? movementProfileRef.current.allowSprint,
      };
    },
    requestPointerLock: () => {
      userGestureCallbackRef.current();
      return requestLock(gl.domElement);
    },
    releasePointerLock: releasePointerCapture,
    setPose: (position, yawRadians, pitchRadians = spawnPitch) => {
      motion.reset();
      positionRef.current.copy(position);
      resolvedXZRef.current.set(position.x, position.z);
      velocityRef.current.set(0, 0);
      desiredPlanarVelocityRef.current.set(0, 0);
      moveInputRef.current.set(0, 0);
      verticalVelocityRef.current = 0;
      airborneMomentumSpeedRef.current = 0;
      groundedRef.current = true;
      jumpPressedRef.current = false;
      jumpBufferUntilRef.current = 0;
      yawRef.current = yawRadians;
      targetYawRef.current = yawRadians;
      bodyYawRef.current = yawRadians;
      targetBodyYawRef.current = yawRadians;
      pitchRef.current = pitchRadians;
      targetPitchRef.current = pitchRadians;
      recoilPitchRef.current = 0;
      recoilYawRef.current = 0;
      recoilSpringRef.current!.reset();
      pendingMouseRef.current.set(0, 0);
      adsRef.current = false;
      adsLerpRef.current = 0;
      adsZoomRef.current = 1;
      crouchedRef.current = false;
      crouchLerpRef.current = 0;
      crouchCameraLerpRef.current = 0;
      crouchHoldLatchRef.current = false;
      crouchPressedRef.current = false;
      firstPersonRef.current = DEFAULT_FIRST_PERSON;
      viewModeLerpRef.current = 0;
      chosenViewRef.current = 0;
      headYawOffsetRef.current = 0;
      leanTargetRef.current = 0;
      leanLerpRef.current = 0;
      sprintPressedRef.current = false;
      walkPressedRef.current = false;
      walkToggledRef.current = false;
      movementTierRef.current = 'jog';
      shootAlignUntilRef.current = 0;
      runFacingPhaseRef.current = 'off';
      runFacingYawRef.current = yawRadians;
      planarSpeedRef.current = 0;
      resetSlideState(yawRadians);
      slideSpeedRef.current = 0;
      slideBoostChargeRef.current = 1;
      slideOnLandingRef.current = false;
      traversalPathRef.current.kind = 'none';
      traversalCameraDropRef.current = 0;
      wallJumpsUsedRef.current = 0;
      wallJumpCooldownUntilRef.current = 0;
      landDipDepthRef.current = 0;
      timedActionKindRef.current = 'none';
      jumpedSinceGroundedRef.current = false;
      airSpeedCapRef.current = 0;
      keyStateRef.current = {};
      mover?.place(position.x, position.y, position.z, yawRadians, false);
      if (triggerHeldRef.current) {
        triggerHeldRef.current = false;
        triggerCallbackRef.current(false);
      }
      const snapshot = snapshotObjectRef.current;
      snapshot.x = position.x;
      snapshot.y = position.y;
      snapshot.z = position.z;
      snapshot.speed = 0;
      snapshot.sprinting = false;
      snapshot.movementTier = 'jog';
      snapshot.crouched = false;
      snapshot.moving = false;
      snapshot.grounded = true;
      snapshot.pointerLocked = pointerLockedRef.current;
      snapshotCallbackRef.current(snapshot);
      movementProfileRef.current = {
        walkScale: 1,
        jogScale: 1,
        sprintScale: 1,
        allowSprint: true,
      };
    },
    teleport: (position, yawRadians, pitchRadians) => {
      motion.reset();
      positionRef.current.copy(position);
      resolvedXZRef.current.set(position.x, position.z);
      velocityRef.current.set(0, 0);
      desiredPlanarVelocityRef.current.set(0, 0);
      verticalVelocityRef.current = 0;
      airborneMomentumSpeedRef.current = 0;
      groundedRef.current = true;
      jumpBufferUntilRef.current = 0;
      yawRef.current = yawRadians;
      targetYawRef.current = yawRadians;
      bodyYawRef.current = yawRadians;
      targetBodyYawRef.current = yawRadians;
      runFacingYawRef.current = yawRadians;
      if (pitchRadians !== undefined) {
        pitchRef.current = pitchRadians;
        targetPitchRef.current = pitchRadians;
      }
      recoilPitchRef.current = 0;
      recoilYawRef.current = 0;
      recoilSpringRef.current!.reset();
      planarSpeedRef.current = 0;
      resetSlideState(yawRadians);
      slideSpeedRef.current = 0;
      slideOnLandingRef.current = false;
      traversalPathRef.current.kind = 'none';
      traversalCameraDropRef.current = 0;
      wallJumpsUsedRef.current = 0;
      wallJumpCooldownUntilRef.current = 0;
      landDipDepthRef.current = 0;
      timedActionKindRef.current = 'none';
      jumpedSinceGroundedRef.current = false;
      airSpeedCapRef.current = 0;
      jumpPadFlightRef.current = false;
      mover?.place(position.x, position.y, position.z, yawRadians, true);
    },
  };
}

function resolveCollisions(
  positionXZ: THREE.Vector2,
  radius: number,
  collisionRects: readonly CollisionRect[],
) {
  for (const rect of collisionRects) {
    resolveCircleRect(positionXZ, radius, rect);
  }
}

function resolveCircleCollisions(
  positionXZ: THREE.Vector2,
  radius: number,
  collisionCircles: readonly CollisionCircle[],
) {
  for (const circle of collisionCircles) {
    resolveCircleCircle(positionXZ, radius, circle);
  }
}

/**
 * Pushes the body out of the blocking volumes it overlaps. `stepUp` (grounded
 * only) lets the body onto a standable top at most that far above the feet,
 * e.g. off the top of a ramp onto a box at about the same height: the ground
 * sample then lifts the feet onto it.
 */
function resolveBlockingVolumeCollisions(
  positionXZ: THREE.Vector2,
  radius: number,
  footY: number,
  height: number,
  blockingVolumes: readonly BlockingVolume[],
  stepUp = 0,
) {
  const playerTop = footY + height;

  for (const volume of blockingVolumes) {
    const halfHeight = volume.size[1] / 2;
    const minY = volume.center[1] - halfHeight;
    const maxY = volume.center[1] + halfHeight;

    if (playerTop <= minY || footY >= maxY) {
      continue;
    }
    if (
      stepUp > 0 &&
      footY + stepUp >= maxY &&
      volume.size[0] >= BLOCKING_TOP_MIN_WIDTH &&
      volume.size[2] >= BLOCKING_TOP_MIN_WIDTH
    ) {
      continue;
    }

    resolveCircleRect(positionXZ, radius, {
      minX: volume.center[0] - volume.size[0] / 2,
      maxX: volume.center[0] + volume.size[0] / 2,
      minZ: volume.center[2] - volume.size[2] / 2,
      maxZ: volume.center[2] + volume.size[2] / 2,
    });
  }
}

/** Highest walkable surface or standable volume top at (x, z), at most a step above `currentY`. */
function sampleGroundHeight(
  surfaces: readonly WalkableSurface[],
  volumes: readonly BlockingVolume[],
  x: number,
  z: number,
  currentY: number,
): number | undefined {
  const surfaceHeight = surfaces.length > 0
    ? sampleWalkableSurfaceHeight(surfaces, x, z, currentY, GROUND_STEP_UP_HEIGHT)
    : null;
  const blockingTopHeight = sampleBlockingVolumeTop(
    volumes,
    x,
    z,
    currentY,
    GROUND_STEP_UP_HEIGHT,
  );
  if (surfaceHeight === null && blockingTopHeight === null) return undefined;
  if (surfaceHeight === null) return blockingTopHeight ?? undefined;
  if (blockingTopHeight === null) return surfaceHeight;
  return Math.max(surfaceHeight, blockingTopHeight);
}

function sampleBlockingVolumeTop(
  blockingVolumes: readonly BlockingVolume[],
  x: number,
  z: number,
  currentY: number,
  maxStepUp = Number.POSITIVE_INFINITY,
) {
  let resolvedHeight: number | null = null;
  const maxAllowedHeight = currentY + maxStepUp;

  for (const volume of blockingVolumes) {
    if (
      volume.size[0] < BLOCKING_TOP_MIN_WIDTH ||
      volume.size[2] < BLOCKING_TOP_MIN_WIDTH
    ) {
      continue;
    }

    const minX = volume.center[0] - volume.size[0] / 2;
    const maxX = volume.center[0] + volume.size[0] / 2;
    const minZ = volume.center[2] - volume.size[2] / 2;
    const maxZ = volume.center[2] + volume.size[2] / 2;

    if (
      x < minX - BLOCKING_TOP_EPSILON ||
      x > maxX + BLOCKING_TOP_EPSILON ||
      z < minZ - BLOCKING_TOP_EPSILON ||
      z > maxZ + BLOCKING_TOP_EPSILON
    ) {
      continue;
    }

    const topY = volume.center[1] + volume.size[1] / 2;
    if (topY > maxAllowedHeight) {
      continue;
    }

    if (resolvedHeight === null || topY > resolvedHeight) {
      resolvedHeight = topY;
    }
  }

  return resolvedHeight;
}

function isBindingDown(keys: KeyState, bindingCode: string) {
  return Boolean(bindingCode && keys[bindingCode]);
}

function normalizeAngle(angleRadians: number) {
  return Math.atan2(Math.sin(angleRadians), Math.cos(angleRadians));
}

function clamp01(value: number) {
  return clamp(value, 0, 1);
}

function isSlideInputEligible(moveX: number, moveY: number) {
  return moveY >= SLIDE_TRIGGER_FORWARD_MIN &&
    isSprintInputEligible(moveX, moveY);
}

function resolveSlideCameraBlend(slideState: SlideState) {
  if (!slideState.active) {
    return 0;
  }
  if (slideState.phase === 'entry') {
    return THREE.MathUtils.smoothstep(slideState.progress, 0, 1);
  }
  if (slideState.phase === 'glide') {
    return 1;
  }
  if (slideState.phase === 'recover') {
    return 1 - THREE.MathUtils.smoothstep(slideState.progress, 0, 1);
  }
  return 0;
}

function dampAngle(
  current: number,
  target: number,
  smoothing: number,
  delta: number,
) {
  const deltaAngle = normalizeAngle(target - current);
  const next = THREE.MathUtils.damp(0, deltaAngle, smoothing, delta);
  return normalizeAngle(current + next);
}

/**
 * Look speed (radians per mouse count). Aiming divides it by the zoom on
 * screen, so a hand movement covers the same distance on screen at every
 * zoom; the player's ADS multipliers go on top (1 = exactly that).
 */
function resolveLookSensitivity(
  sensitivity: AimSensitivitySettings,
  activeWeapon: WeaponKind,
  adsT: number,
  zoom: number,
) {
  const baseMultiplier = clamp(sensitivity.look, 0.01, 5);
  const adsMultiplier = THREE.MathUtils.lerp(
    1,
    clamp(
      activeWeapon === 'sniper'
        ? sensitivity.sniperAds
        : sensitivity.rifleAds,
      0.01,
      MAX_ADS_MULTIPLIER,
    ),
    adsT,
  );
  const verticalMultiplier = clamp(sensitivity.vertical, 0.1, 3);
  const horizontal = (LOOK_SENSITIVITY * baseMultiplier * adsMultiplier) / zoom;

  return {
    horizontal,
    vertical: horizontal * verticalMultiplier,
  };
}

function resolveCircleRect(
  positionXZ: THREE.Vector2,
  radius: number,
  rect: CollisionRect,
) {
  const closestX = clamp(positionXZ.x, rect.minX, rect.maxX);
  const closestZ = clamp(positionXZ.y, rect.minZ, rect.maxZ);
  let dx = positionXZ.x - closestX;
  let dz = positionXZ.y - closestZ;
  let distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) {
    return;
  }

  if (distSq < 1e-8) {
    const left = Math.abs(positionXZ.x - rect.minX);
    const right = Math.abs(rect.maxX - positionXZ.x);
    const top = Math.abs(positionXZ.y - rect.minZ);
    const bottom = Math.abs(rect.maxZ - positionXZ.y);
    const minPenetration = Math.min(left, right, top, bottom);

    if (minPenetration === left) {
      dx = -1;
      dz = 0;
      distSq = 1;
    } else if (minPenetration === right) {
      dx = 1;
      dz = 0;
      distSq = 1;
    } else if (minPenetration === top) {
      dx = 0;
      dz = -1;
      distSq = 1;
    } else {
      dx = 0;
      dz = 1;
      distSq = 1;
    }
  }

  const dist = Math.sqrt(distSq);
  const pushDistance = radius - dist;
  positionXZ.x += (dx / dist) * pushDistance;
  positionXZ.y += (dz / dist) * pushDistance;
}

function resolveCircleCircle(
  positionXZ: THREE.Vector2,
  radius: number,
  circle: CollisionCircle,
) {
  const dx = positionXZ.x - circle.x;
  const dz = positionXZ.y - circle.z;
  const minDistance = radius + circle.radius;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDistance * minDistance) {
    return;
  }

  if (distSq < 1e-8) {
    positionXZ.x += minDistance;
    return;
  }

  const dist = Math.sqrt(distSq);
  const pushDistance = minDistance - dist;
  positionXZ.x += (dx / dist) * pushDistance;
  positionXZ.y += (dz / dist) * pushDistance;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

/** Reduces outstanding recoil by mouse movement that opposes it. */
