import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RUN } from './anim/run-carry';
import type { BlockingVolume, JumpPad, WalkableSurface } from './map-layout';
import type { MoveButton } from '../sim/movement/movement-sim';
import { createMoveWorld } from '../sim/movement/world';
import { gameNow, isGameFrozen } from './game-clock';
import type { HandAction } from './input/actions';
import { assist, type AssistInput, type AssistOut } from './input/aim-assist';
import { getLookShare, getTiltRaise, getTiltShare, handSettings, LONGEST_TILT_S } from './input/hand-settings';
import { type Device, hands } from './input/hands';
import { WheelNotches } from './input/wheel-notches';
import { isAnyDown, MovementDriver } from './movement-driver';
import type { WeaponKind } from './Weapon';
import { hipGunScale, stepRaise, stepZoom, zoomAt, zoomedFov } from './weapons/ads';
import type { WeaponDefinition } from './weapons/catalog';
import { GUN_FAMILIES } from './weapons/gun-rules';
import { getSightView, isScope, type SightId } from './weapons/sight-choice';
import { type RecoilKick, RecoilSpring } from './weapons/recoil-spring';
import { type KeptPlay, useKeptRef } from './scene/runtime/kept-play';
import { pressBotLevel, pressHelp } from './scene/playground/play-actions';
import type { PlayerMotion } from './scene/runtime/player-motion';
import { requestStillStep, stillStep, usePlayerFrame } from './scene/runtime/range-frame';
import { cameraRoomFor, createThirdView, ThirdCamera, wideViewArm } from './scene/runtime/third-camera';
import { TurnedView } from './scene/runtime/turned-view';
import { acceptsGameInput, getSession, isHeldByHands, openGunRack, pauseSession } from './session';
import { releasePointerCapture, requestPointerCapture } from './session-input';
import { type ActionKeys, isKeyInUse, MOUSE_KEYS, WHEEL_DOWN, WHEEL_UP } from './settings/bindings';
import {
  type AimSensitivitySettings,
  type CollisionCircle,
  type CollisionRect,
  DEFAULT_FIRST_PERSON,
  MAX_ADS_MULTIPLIER,
  type MovementTier,
  type WorldBounds,
} from './types';
import { resolveDesiredPlanarVelocity, boostFov, VIEW_TUNING } from './movement';

type PlayerAction =
  | 'unarm'
  | 'inspect'
  | 'melee'
  | 'reload'
  | 'reset'
  | 'equipRifle'
  | 'equipSniper'
  /** The one not in the hands. */
  | 'otherGun';

/** Actions of the hands that move the body, and those the gun answers, as with their keys. */
const MOVE_ACTIONS: Partial<Record<HandAction, MoveButton>> = { jump: 'jump', crouch: 'crouch', sprint: 'sprint' };
const GUN_ACTIONS: Partial<Record<HandAction, PlayerAction>> = {
  reload: 'reload',
  inspect: 'inspect',
  melee: 'melee',
  reset: 'reset',
  primary: 'equipRifle',
  sidearm: 'equipSniper',
  unarm: 'unarm',
  otherGun: 'otherGun',
};
/** What a key asks of the gun and the range. */
const KEY_ACTIONS = ['unarm', 'reload', 'inspect', 'melee', 'reset', 'equipRifle', 'equipSniper'] as const;

type UsePlayerControllerOptions = {
  /** Holds the player: a rebuilt canvas finds him where he was. */
  kept: KeptPlay;
  collisionRects: readonly CollisionRect[];
  collisionCircles: readonly CollisionCircle[];
  blockingVolumes?: readonly BlockingVolume[];
  /** What only the camera goes round, beside the blocks: round pipes, as boxes inside them. */
  cameraVolumes?: readonly BlockingVolume[];
  jumpPads?: readonly JumpPad[];
  worldBounds: WorldBounds;
  spawnPosition: [number, number, number];
  groundLevelY?: number;
  walkableSurfaces?: readonly WalkableSurface[];
  spawnYaw: number;
  spawnPitch: number;
  sensitivity: AimSensitivitySettings;
  keys: ActionKeys;
  fov: number;
  inputEnabled: boolean;
  gameplayInputEnabled: boolean;
  cameraEnabled: boolean;
  onAction: (action: PlayerAction) => void;
  /** The fire button went down or up; called from the input event itself. */
  onTriggerChange: (firing: boolean) => void;
  /** Held input was dropped (pause, lost pointer): forget clicks not fired yet. */
  onTriggerCancel: () => void;
  /**
   * The aim button went down or up. True for a press: the empty hands strike with it, and until it is pressed again no
   * sight comes up by it, whatever is in the hands by then.
   */
  onAimPress: (down: boolean) => boolean;
  onUserGesture: () => void;
  getWeaponEquipped: () => boolean;
  getActiveWeapon: () => WeaponKind;
  /** For its raise time, its speed while aiming and its zoom steps, which the mouse wheel cycles. */
  getActiveGun: () => WeaponDefinition | null;
  /** The sight on that gun: a sniper without its scope is aimed like any other gun. */
  getActiveSight: () => SightId;
  /** Reloading or switching: the aim drops until it is over. */
  getIsAimBlocked: () => boolean;
  getIsReloading: () => boolean;
  /** Our own body motion ("Character motion: New"): the camera rides on its eye. */
  motion: PlayerMotion;
};

export type RunFacingPhase = 'off' | 'start' | 'running' | 'stop';

export type SlidePhase = 'none' | 'entry' | 'glide' | 'recover';

export type SlideState = {
  active: boolean;
  phase: SlidePhase;
  progress: number;
  headingYaw: number;
};

/**
 * A movement move the character animates with its own clip: slide, wall-jump
 * kick, hard landing. `progress` runs 0..1 for the timed ones (the slide holds
 * its pose and reports 1).
 */
export type MovementActionKind = 'none' | 'slide' | 'wallKick' | 'land';

export type MovementActionState = {
  kind: MovementActionKind;
  progress: number;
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
  /** What the raised sight zooms to right now; between two steps while the wheel changes it. */
  getSightZoom: () => number;
  /** The zoom on screen: 1 from the hip. */
  getLiveZoom: () => number;
  /** He looks round: this far away from the aim (radians); 0 when the view is on it. */
  getLookAway: () => number;
  /** Last in the player's frame: from here on the camera is turned to where he looks. */
  turnView: () => void;
  /** How much larger than life the gun is drawn with the sight down (`hipGunScale`); 1 from outside. */
  getHipGunScale: () => number;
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
  /** What moves the player: its view and its events of this frame. */
  getMover: () => MovementDriver;
  setRunFacing: (phase: RunFacingPhase, headingYaw?: number) => void;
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

const LOOK_SENSITIVITY = 0.0022;
const MAX_PITCH = 0.85;
const MIN_PITCH = -1.5;
/** When the browser saw the key, on the game clock. */
const gameTimeOf = (event: Event) => {
  // eslint-disable-next-line no-restricted-properties -- real time: compared with the event's own stamp
  const age = performance.now() - event.timeStamp;
  return age >= 0 && age < 1000 ? gameNow() - age : gameNow();
};

/**
 * Dev-only movement probe: open the dev server with `?movedebug` and
 * `window.__moveDebug` gives `state()` (position, velocities, grounded, slide),
 * `sim` (the MovementSim) and `teleport(x, y, z, yawDeg)`, for scripted movement tests.
 */
const MOVE_DEBUG_ENABLED = import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).has('movedebug');

const CAMERA_ARM_LENGTH = 2.25;
const CAMERA_ARM_LENGTH_ADS = 0.0;
const CAMERA_ARM_LENGTH_SNIPER_ADS = 0.78;
const CAMERA_HEIGHT_BIAS = 0.55;
/** So much higher for each further length of the arm (metres, see wideViewArm). */
const WIDE_VIEW_UP = 0.25;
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
const SLIDE_CAMERA_DIP_TPP = 0.12;
const BODY_YAW_DAMP = 14;
const RUN_BODY_YAW_DAMP = 24;
const RUN_TRANSITION_BODY_YAW_DAMP = 16;
const ADS_BODY_YAW_DAMP = 22;
const SHOOT_BODY_YAW_DAMP = 34;
const SHOOT_ALIGN_WINDOW_MS = 180;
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

/** Where he looks after a fall: nearly level (radians). */
const LEVEL_LOOK = -0.05;

function clipFirstPersonCameraToVolumes(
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
/** `viewT`: 0 behind the shoulder to 1 in the eye; `chosen`: he wants first person. */
const showsFirstPerson = (chosen: boolean, viewT: number): boolean =>
  chosen ? viewT >= FPP_ENTER_VISUAL_THRESHOLD : viewT > FPP_EXIT_VISUAL_THRESHOLD;

export function usePlayerController({
  kept,
  collisionRects,
  collisionCircles,
  blockingVolumes,
  cameraVolumes,
  jumpPads,
  worldBounds,
  spawnPosition,
  groundLevelY,
  walkableSurfaces,
  spawnYaw,
  spawnPitch,
  sensitivity,
  keys: actionKeys,
  fov,
  inputEnabled,
  gameplayInputEnabled,
  cameraEnabled,
  onAction,
  onTriggerChange,
  onTriggerCancel,
  onAimPress,
  onUserGesture,
  getWeaponEquipped,
  getActiveWeapon,
  getActiveGun,
  getActiveSight,
  getIsAimBlocked,
  getIsReloading,
  motion,
}: UsePlayerControllerOptions): PlayerControllerApi {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const pictureWidth = useThree((state) => state.size.width);
  const pictureHeight = useThree((state) => state.size.height);
  const moveWorld = useMemo(
    () => kept.memo(
      'player.world',
      () => createMoveWorld({ blockingVolumes, walkableSurfaces, collisionRects, jumpPads, bounds: worldBounds, groundLevelY }),
      [blockingVolumes, walkableSurfaces, collisionRects, jumpPads, worldBounds, groundLevelY],
    ),
    [kept, blockingVolumes, walkableSurfaces, collisionRects, jumpPads, worldBounds, groundLevelY],
  );
  const [mover] = useState(() => kept.get('player.mover', () => new MovementDriver(moveWorld)));

  const keyStateRef = useRef<KeyState>({});
  const positionRef = useKeptRef(
    kept,
    'player.position',
    new THREE.Vector3(spawnPosition[0], spawnPosition[1], spawnPosition[2]),
  );
  const velocityRef = useKeptRef(kept, 'player.velocity', new THREE.Vector2(0, 0));
  const desiredPlanarVelocityRef = useRef(new THREE.Vector2(0, 0));
  const moveInputRef = useRef(new THREE.Vector2(0, 0));
  const sprintPressedRef = useRef(false);
  const walkPressedRef = useRef(false);
  /** Walk is a toggle. It outlives a pause; sprinting or a respawn ends it. */
  const walkToggledRef = useKeptRef(kept, 'player.walkToggled', false);
  const crouchedRef = useKeptRef(kept, 'player.crouched', false);
  const pointerLockedRef = useRef(false);
  const triggerHeldRef = useRef(false);
  const mouseTriggerHeldRef = useRef(false);
  const movingRef = useKeptRef(kept, 'player.moving', false);
  const sprintingRef = useKeptRef(kept, 'player.sprinting', false);
  const planarSpeedRef = useKeptRef(kept, 'player.planarSpeed', 0);
  const movementTierRef = useKeptRef<MovementTier>(kept, 'player.movementTier', 'jog');
  const groundedRef = useKeptRef(kept, 'player.grounded', true);
  const verticalVelocityRef = useKeptRef(kept, 'player.verticalVelocity', 0);
  const yawRef = useKeptRef(kept, 'player.yaw', spawnYaw);
  const bodyYawRef = useKeptRef(kept, 'player.bodyYaw', spawnYaw);
  const pitchRef = useKeptRef(kept, 'player.pitch', spawnPitch);
  const targetYawRef = useKeptRef(kept, 'player.targetYaw', spawnYaw);
  const targetBodyYawRef = useKeptRef(kept, 'player.targetBodyYaw', spawnYaw);
  const shootAlignUntilRef = useRef(0);
  const runFacingPhaseRef = useRef<RunFacingPhase>('off');
  const runFacingYawRef = useRef(spawnYaw);
  const headYawOffsetRef = useKeptRef(kept, 'player.headYawOffset', 0);
  const targetPitchRef = useKeptRef(kept, 'player.targetPitch', 0);
  const pendingMouseRef = useRef(new THREE.Vector2(0, 0));
  const recoilPitchRef = useKeptRef(kept, 'player.recoilPitch', 0);
  const recoilYawRef = useKeptRef(kept, 'player.recoilYaw', 0);
  const firstPersonRef = useKeptRef(kept, 'player.firstPerson', DEFAULT_FIRST_PERSON);
  const adsRef = useRef(false);
  /** The aim button is down; survives reloads, bolt cycling and gun switches. */
  const mouseAdsHeldRef = useRef(false);
  /** The held aim button is the fists'. */
  const aimIsFistsRef = useRef(false);
  const adsLerpRef = useKeptRef(kept, 'player.adsLerp', 0);
  const crouchLerpRef = useKeptRef(kept, 'player.crouchLerp', 0);
  const crouchCameraLerpRef = useKeptRef(kept, 'player.crouchCameraLerp', 0);
  /** The view that was chosen, 0 behind the shoulder; `viewModeLerpRef` is this and the raise. */
  const chosenViewRef = useKeptRef(kept, 'player.chosenView', 0);
  const viewModeLerpRef = useKeptRef(kept, 'player.viewModeLerp', 0);
  /** Seen from above, the way over the thing the player goes over. */
  const overDirRef = useKeptRef(kept, 'player.overDir', new THREE.Vector2(0, -1));
  const movementActionRef = useKeptRef<MovementActionState>(kept, 'player.movementAction', {
    kind: 'none',
    progress: 0,
    headingYaw: spawnYaw,
  });
  const leanTargetRef = useRef(0);
  const leanLerpRef = useKeptRef(kept, 'player.leanLerp', 0);
  const adsZoomIndexRef = useRef(0);
  /** The sight's own zoom; how much of it is on screen goes by the raise. */
  const sightZoomRef = useKeptRef(kept, 'player.sightZoom', 1);
  /** The gun and sight that zoom belongs to. */
  const zoomOwnerRef = useKeptRef<{ gun: WeaponDefinition | null; sight: SightId | null }>(
    kept,
    'player.zoomOwner',
    { gun: null, sight: null },
  );
  /** Zoom on screen right now (1 from the hip); the mouse slows down with it. */
  const adsZoomRef = useKeptRef(kept, 'player.adsZoom', 1);
  /** Eased field of view before any ADS zoom. */
  const hipFovRef = useKeptRef(kept, 'player.hipFov', fov);
  /** The gun rack is open: the range runs on, the player does not. */
  const standsRef = useRef(false);
  // Recoil the gun added to the aim that has not been recovered or pulled down yet.
  // Smooth shot kick, visual punch and recovery (recoil-spring.ts).
  const recoilSpringRef = useRef(kept.get('player.recoil', () => new RecoilSpring()));
  const assistFrameRef = useRef(createAssistFrame());
  /** Game time. */
  const lastShotMsRef = useRef(Number.NEGATIVE_INFINITY);
  const tempLookAtRef = useRef(new THREE.Vector3());
  const tempAimDirRef = useRef(new THREE.Vector3());
  const tempFirstPersonCameraPosRef = useRef(new THREE.Vector3());
  const thirdCameraRef = useRef(kept.get('player.thirdCamera', () => new ThirdCamera()));
  const thirdViewRef = useRef(createThirdView());
  const thirdPlaceRef = useRef(new THREE.Vector3());
  /** Looking round while the aim stays (the eye button). */
  const turnedRef = useRef(kept.get('player.turnedView', () => new TurnedView()));
  const cameraClipEyeRef = useRef(new THREE.Vector3());
  const cameraClipFirstPersonOutRef = useRef(new THREE.Vector3());
  const actionCallbackRef = useRef(onAction);
  const triggerCallbackRef = useRef(onTriggerChange);
  const triggerCancelCallbackRef = useRef(onTriggerCancel);
  const aimPressCallbackRef = useRef(onAimPress);
  const userGestureCallbackRef = useRef(onUserGesture);
  const weaponEquippedGetterRef = useRef(getWeaponEquipped);
  const activeWeaponGetterRef = useRef(getActiveWeapon);
  const activeGunGetterRef = useRef(getActiveGun);
  const activeSightGetterRef = useRef(getActiveSight);
  const aimBlockedGetterRef = useRef(getIsAimBlocked);
  const reloadingGetterRef = useRef(getIsReloading);
  const sensitivityRef = useRef(sensitivity);
  const actionKeysRef = useRef(actionKeys);
  /** Whose button it was: a crouch keeps the rule of the device it was made with. */
  const crouchByRef = useKeptRef<Device>(kept, 'player.crouchBy', 'mouse');
  const fovRef = useRef(fov);
  const inputEnabledRef = useRef(inputEnabled);
  const gameplayInputEnabledRef = useRef(gameplayInputEnabled);
  const cameraEnabledRef = useRef(cameraEnabled);
  const blockingVolumesRef = useRef(blockingVolumes ?? []);
  useLayoutEffect(() => {
    mover.sim.world = moveWorld;
    if (kept.playing) return;
    const { x, y, z } = positionRef.current;
    mover.place(x, y, z, yawRef.current, false);
  }, [kept, mover, moveWorld, positionRef, yawRef]);
  /** Put somewhere else in play: view and body are there at once, nothing glides over. */
  const standThere = (yawRadians: number, pitchRadians?: number) => {
    motion.reset();
    thirdCameraRef.current.reset();
    turnedRef.current.reset();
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
    recoilSpringRef.current.reset();
  };
  /** Somebody has the game: the mouse is captured, or a controller or a finger plays. */
  const isInHands = useCallback(() => pointerLockedRef.current || isHeldByHands(getSession()), []);

  const syncTriggerHeld = useCallback((nextHeld: boolean) => {
    if (triggerHeldRef.current === nextHeld) {
      return;
    }
    triggerHeldRef.current = nextHeld;
    triggerCallbackRef.current(nextHeld);
  }, []);

  /** From the input event itself. While another device still holds the button nothing is let go. */
  const pressAim = useCallback((down: boolean) => {
    if (down) aimIsFistsRef.current = aimPressCallbackRef.current(true);
    else if (!mouseAdsHeldRef.current && !hands.held('aim')) {
      if (aimIsFistsRef.current) aimPressCallbackRef.current(false);
      aimIsFistsRef.current = false;
    }
  }, []);

  const clearHeldCombatInput = useCallback(() => {
    mouseTriggerHeldRef.current = false;
    mouseAdsHeldRef.current = false;
    aimIsFistsRef.current = false;
    adsRef.current = false;
    syncTriggerHeld(false);
    triggerCancelCallbackRef.current();
  }, [syncTriggerHeld]);

  /** How many zooms the raised sight has; 0 while nobody aims. */
  const getZoomSteps = useCallback(() => {
    const gun = activeGunGetterRef.current();
    return gun && adsRef.current ? getSightView(gun, activeSightGetterRef.current()).adsZoom.length : 0;
  }, []);
  /** One key or button goes through all of them and starts over. */
  const nextZoom = useCallback(() => {
    const steps = getZoomSteps();
    if (steps > 1) adsZoomIndexRef.current = (adsZoomIndexRef.current + 1) % steps;
  }, [getZoomSteps]);

  /** Lets go of every key and button: the player loses the controls. */
  const releaseInput = useCallback(() => {
    keyStateRef.current = {};
    hands.letGo(gameNow());
    mover.sim.releaseButtons();
    sprintPressedRef.current = false;
    walkPressedRef.current = false;
    shootAlignUntilRef.current = 0;
    runFacingPhaseRef.current = 'off';
    runFacingYawRef.current = bodyYawRef.current;
    // What is eased (the lean, the head's turn) goes on from where it is, or a pause would make the view jump.
    leanTargetRef.current = 0;
    clearHeldCombatInput();
  }, [bodyYawRef, clearHeldCombatInput, mover]);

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
        mode: mover.view.mode,
        slidePhase: mover.slide.phase,
        slideSpeed: mover.view.slide.speed,
        slideBoostCharge: mover.view.slideReady.ready ? 1 : 0,
        runUp: mover.view.runUp,
        action: movementActionRef.current.kind,
        actionProgress: movementActionRef.current.progress,
        walkToggled: walkToggledRef.current,
        yaw: yawRef.current,
        pitch: pitchRef.current,
        lookYaw: turnedRef.current.look.yaw,
        lookPitch: turnedRef.current.look.pitch,
        kickScale: mover.recoil.scale,
        punchPitch: recoilPitchRef.current,
        punchYaw: recoilYawRef.current,
        cameraY: camera.position.y,
        firstPerson: firstPersonRef.current,
      }),
      sim: mover.sim,
      run: RUN,
      teleport: (x: number, y: number, z: number, yawDeg = 0) => {
        motion.reset();
        assist.reset();
        thirdCameraRef.current.reset();
        turnedRef.current.reset();
        const yaw = THREE.MathUtils.degToRad(yawDeg);
        positionRef.current.set(x, y, z);
        velocityRef.current.set(0, 0);
        verticalVelocityRef.current = 0;
        groundedRef.current = true;
        yawRef.current = yaw;
        targetYawRef.current = yaw;
        bodyYawRef.current = yaw;
        targetBodyYawRef.current = yaw;
        pitchRef.current = -0.05;
        targetPitchRef.current = -0.05;
        mover.place(x, y, z, yaw, true);
      },
      setPitch: (pitch: number) => {
        pitchRef.current = pitch;
        targetPitchRef.current = pitch;
      },
    };
    return () => {
      delete target.__moveDebug;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dev only; the refs never change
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
    aimPressCallbackRef.current = onAimPress;
  }, [onAimPress, onTriggerCancel, onTriggerChange]);

  useEffect(() => {
    userGestureCallbackRef.current = onUserGesture;
  }, [onUserGesture]);

  useEffect(() => {
    weaponEquippedGetterRef.current = getWeaponEquipped;
  }, [getWeaponEquipped]);

  useEffect(() => {
    activeWeaponGetterRef.current = getActiveWeapon;
    activeGunGetterRef.current = getActiveGun;
    activeSightGetterRef.current = getActiveSight;
  }, [getActiveWeapon, getActiveGun, getActiveSight]);

  useEffect(() => {
    aimBlockedGetterRef.current = getIsAimBlocked;
    reloadingGetterRef.current = getIsReloading;
  }, [getIsAimBlocked, getIsReloading]);

  useEffect(() => {
    sensitivityRef.current = sensitivity;
  }, [sensitivity]);

  useEffect(() => {
    actionKeysRef.current = actionKeys;
    // Nobody could stand him up again who had just taken his key away.
    if (actionKeys.crouchToggle.length === 0) mover.sim.state.staysLow = false;
  }, [actionKeys, mover]);
  // A rebuilt canvas has not seen which keys are down.
  useEffect(() => mover.sim.releaseButtons(), [mover]);

  useEffect(() => {
    // Behind the pause menu there is no time to ease in.
    if (isGameFrozen()) hipFovRef.current += fov - fovRef.current;
    fovRef.current = fov;
    requestStillStep();
  }, [fov, hipFovRef]);
  // A wider window needs more air round the camera too.
  useEffect(requestStillStep, [pictureWidth, pictureHeight]);

  useEffect(() => {
    inputEnabledRef.current = inputEnabled;
    if (!inputEnabled) {
      releaseInput();
    }
  }, [inputEnabled, releaseInput]);

  useEffect(() => {
    gameplayInputEnabledRef.current = gameplayInputEnabled;
    if (!gameplayInputEnabled) {
      releaseInput();
    }
  }, [gameplayInputEnabled, releaseInput]);

  useEffect(() => {
    cameraEnabledRef.current = cameraEnabled;
  }, [cameraEnabled]);

  useEffect(() => {
    blockingVolumesRef.current = cameraVolumes ? [...blockingVolumes ?? [], ...cameraVolumes] : blockingVolumes ?? [];
  }, [blockingVolumes, cameraVolumes]);

  useEffect(() => {
    const element = gl.domElement;
    const wheel = new WheelNotches();

    /** What a fresh press does besides moving him: of a key, a mouse button or the wheel. */
    const pressAction = (code: string) => {
      const keys = actionKeysRef.current;
      for (const action of KEY_ACTIONS) {
        if (!keys[action].includes(code)) continue;
        if (action === 'reset' && keys.reload.includes(code)) continue;
        actionCallbackRef.current(action);
      }
      if (keys.toggleView.includes(code)) firstPersonRef.current = !firstPersonRef.current;
      if (keys.zoom.includes(code)) nextZoom();
      if (!isInHands()) return;
      if (keys.walkModifier.includes(code)) walkToggledRef.current = !walkToggledRef.current;
      if (keys.crouch.includes(code) || keys.crouchToggle.includes(code)) crouchByRef.current = 'mouse';
    };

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
        isInHands() &&
        (event.ctrlKey || event.altKey) &&
        event.code !== 'F4'
      ) {
        event.preventDefault();
      }

      const { code, repeat } = event;
      const keys = actionKeysRef.current;
      keyStateRef.current[code] = true;
      if (isInHands()) {
        if (repeat) mover.hold(code, keys, gameNow());
        else mover.key(code, true, keys, keyStateRef.current, gameTimeOf(event), gameNow());
      }
      if (!repeat) pressAction(code);
    };

    const letGoOf = (code: string, event: Event) => {
      keyStateRef.current[code] = false;
      mover.key(code, false, actionKeysRef.current, keyStateRef.current, gameTimeOf(event), gameNow());
    };

    const onKeyUp = (event: KeyboardEvent) => {
      // Releasing Alt on its own moves focus to the browser's menu.
      if (event.key === 'Alt' && isInHands()) {
        event.preventDefault();
      }
      letGoOf(event.code, event);
    };

    const onMouseDown = (event: MouseEvent) => {
      if (!inputEnabledRef.current || !gameplayInputEnabledRef.current) {
        return;
      }
      if (event.button === 2) {
        mouseAdsHeldRef.current = pointerLockedRef.current;
        if (mouseAdsHeldRef.current) pressAim(true);
        return;
      }

      const key = MOUSE_KEYS[event.button];
      if (key && isInHands()) {
        // The middle one would scroll the page by itself.
        event.preventDefault();
        keyStateRef.current[key] = true;
        mover.key(key, true, actionKeysRef.current, keyStateRef.current, gameTimeOf(event), gameNow());
        pressAction(key);
      }

      if (event.button !== 0) {
        return;
      }

      userGestureCallbackRef.current();

      if (!pointerLockedRef.current) {
        void requestLock(element);
        return;
      }

      hands.triggerBy = 'mouse';
      mouseTriggerHeldRef.current = true;
      syncTriggerHeld(true);
    };

    const onMouseUp = (event: MouseEvent) => {
      if (event.button === 2) {
        const wasHeld = mouseAdsHeldRef.current;
        mouseAdsHeldRef.current = false;
        adsRef.current = false;
        if (wasHeld) pressAim(false);
        return;
      }

      const key = MOUSE_KEYS[event.button];
      if (key) {
        // Else the browser goes back a page, out of the game.
        if (getSession().phase === 'playing') event.preventDefault();
        letGoOf(key, event);
      }

      if (event.button !== 0) {
        return;
      }

      mouseTriggerHeldRef.current = false;
      syncTriggerHeld(hands.held('fire'));
    };

    const onContextMenu = (event: Event) => {
      event.preventDefault();
    };

    const isBound = (code: string) => isKeyInUse(actionKeysRef.current, code);

    const onWheel = (event: WheelEvent) => {
      if (
        !pointerLockedRef.current ||
        !inputEnabledRef.current ||
        !gameplayInputEnabledRef.current
      ) return;
      // With Ctrl down, a crouch key for many, the browser would zoom the page.
      event.preventDefault();
      const notches = wheel.step(event, event.timeStamp);
      if (notches === 0) return;
      const code = notches < 0 ? WHEEL_UP : WHEEL_DOWN;
      // Up at the eye, a sight with several zooms has the wheel: up is closer, down is wider.
      const steps = getZoomSteps();
      if (steps > 1) {
        adsZoomIndexRef.current = THREE.MathUtils.clamp(adsZoomIndexRef.current - notches, 0, steps - 1);
        return;
      }
      if (isBound(code)) {
        const atMs = gameTimeOf(event);
        for (let i = 0; i < Math.abs(notches); i += 1) mover.tap(code, actionKeysRef.current, atMs, gameNow());
        pressAction(code);
        return;
      }
    };
    // The same for the page behind the gun rack: Ctrl may still be held from play.
    const keepPageSize = (event: WheelEvent) => {
      const { phase, overlay } = getSession();
      if (event.ctrlKey && phase === 'playing' && overlay !== 'pause') event.preventDefault();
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
          if (keyStateRef.current[code]) mover.hold(code, actionKeysRef.current, gameNow());
        }
      } else {
        releaseInput();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    element.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    element.addEventListener('contextmenu', onContextMenu);
    element.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('wheel', keepPageSize, { passive: false });
    document.addEventListener('pointerlockchange', onPointerLockChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      element.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      element.removeEventListener('contextmenu', onContextMenu);
      element.removeEventListener('wheel', onWheel);
      window.removeEventListener('wheel', keepPageSize);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
    };
  }, [crouchByRef, firstPersonRef, getZoomSteps, gl.domElement, isInHands, mover, nextZoom, pressAim, releaseInput, requestLock, syncTriggerHeld, walkToggledRef]);

  // Controller and fingers: a press acts at once, inside the reading, like a key.
  useEffect(() => hands.onAction((action, down, atMs) => {
    const button = MOVE_ACTIONS[action];
    if (down && !(acceptsGameInput(getSession()) && isInHands())) return;
    if (button) {
      if (down && button === 'crouch') crouchByRef.current = hands.device;
      mover.press(button, down, keyStateRef.current, actionKeysRef.current, atMs, gameNow());
      return;
    }
    if (action === 'fire') {
      if (down) userGestureCallbackRef.current();
      syncTriggerHeld(down || mouseTriggerHeldRef.current);
      return;
    }
    // The sight and the peeks are read in every frame, but a blow with the aim button starts at its press.
    if (action === 'aim') {
      if (down) userGestureCallbackRef.current();
      pressAim(down);
      return;
    }
    if (!down) return;
    const gunAction = GUN_ACTIONS[action];
    if (gunAction) {
      actionCallbackRef.current(gunAction);
      return;
    }
    switch (action) {
      case 'zoomOrView':
      case 'zoom':
        if (getZoomSteps() > 1) nextZoom();
        else if (action === 'zoomOrView') firstPersonRef.current = !firstPersonRef.current;
        break;
      case 'view':
        firstPersonRef.current = !firstPersonRef.current;
        break;
      case 'guns':
        openGunRack();
        break;
      case 'pause':
        pauseSession();
        break;
      case 'help':
        pressHelp();
        break;
      case 'botLevel':
        pressBotLevel();
        break;
    }
  }), [crouchByRef, firstPersonRef, getZoomSteps, isInHands, mover, nextZoom, pressAim, syncTriggerHeld]);

  usePlayerFrame((_, rawDelta, live) => {
    const delta = live ? Math.min(rawDelta, 1 / 20) : stillStep.player;
    const nowMs = gameNow();
    const keys = keyStateRef.current;
    // From the session itself: after a pause the clock may be a frame ahead of React.
    const gameplayInputEnabled = acceptsGameInput(getSession());
    const inHands = isInHands();
    const movementEnabled = gameplayInputEnabled && inHands;
    const mouseLookEnabled = movementEnabled;
    const weaponEquipped = weaponEquippedGetterRef.current();
    const activeWeapon = activeWeaponGetterRef.current();

    // A held aim button comes back by itself once the gun is free again.
    const aimHeld = !aimIsFistsRef.current && (mouseAdsHeldRef.current || hands.held('aim'));
    adsRef.current = inHands &&
      aimHeld &&
      weaponEquipped &&
      !aimBlockedGetterRef.current();

    syncTriggerHeld(
      gameplayInputEnabled &&
        inHands &&
        (mouseTriggerHeldRef.current || hands.held('fire')),
    );

    const activeGun = activeGunGetterRef.current();
    const activeSight = activeSightGetterRef.current();
    const sniperScope = activeWeapon === 'sniper' && isScope(activeSight);
    const lookSensitivity = resolveLookSensitivity(
      sensitivityRef.current,
      sniperScope,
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
      recoilSpringRef.current.look(pitchDelta, yawDelta);
      mouse.set(0, 0);
      hands.turnedBy.mouse += Math.abs(yawDelta) + Math.abs(pitchDelta);
    }
    const { frame: asked } = hands;
    const { look } = turnedRef.current;
    const wantsLook = hands.held('lookAround');
    if (look.needs(wantsLook)) {
      look.step({
        dt: live ? delta : 0,
        held: wantsLook && movementEnabled,
        free: !adsRef.current && adsLerpRef.current === 0 &&
          Math.abs(chosenViewRef.current - (firstPersonRef.current ? 1 : 0)) < 0.01,
        turnYaw: live ? asked.aroundYaw : 0,
        turnPitch: live ? asked.aroundPitch : 0,
        aimPitch: pitchRef.current,
        minPitch: MIN_PITCH,
        maxPitch: MAX_PITCH,
        own: firstPersonRef.current,
      });
    }
    // While he looks round nothing turns the aim but the gun's own kick.
    if (live && mouseLookEnabled && !look.held && (hands.turns || (asked.push > 0 && hands.device !== 'mouse'))) {
      const device = hands.device === 'touch' ? 'touch' : 'pad';
      const raise = adsLerpRef.current;
      const sightZoom = sightZoomRef.current;
      // The shares are those with the sight all the way up; like the mouse, the turn also slows by the zoom on screen.
      const stick = (THREE.MathUtils.lerp(1, getLookShare('pad', sightZoom), raise) / adsZoomRef.current) * delta;
      const thumb = THREE.MathUtils.lerp(1, getLookShare('touch', sightZoom), raise) / adsZoomRef.current;
      // The tilt waits until he sees the aim again: a hand that slides over the glass shakes the phone.
      const tilt = look.active ? 0 : (THREE.MathUtils.lerp(1, getTiltShare(sightZoom), raise) / adsZoomRef.current) *
        getTiltRaise(raise) * Math.min(delta, LONGEST_TILT_S);
      const { input, out } = assistFrameRef.current;
      const stickYaw = asked.turnYaw * stick;
      const stickPitch = asked.turnPitch * stick;
      const thumbYaw = asked.dragYaw * thumb;
      const thumbPitch = asked.dragPitch * thumb;
      input.dt = delta;
      input.nowMs = nowMs;
      input.device = device;
      input.eye.copy(camera.position);
      input.velocityX = velocityRef.current.x;
      input.velocityY = verticalVelocityRef.current;
      input.velocityZ = velocityRef.current.y;
      input.yaw = yawRef.current + recoilYawRef.current;
      input.pitch = pitchRef.current + recoilPitchRef.current;
      input.handYaw = stickYaw + thumbYaw;
      input.handPitch = stickPitch + thumbPitch;
      input.tiltYaw = asked.tiltYaw * tilt;
      input.tiltPitch = asked.tiltPitch * tilt;
      input.push = asked.push;
      input.zoom = adsZoomRef.current;
      input.sightZoom = sightZoom;
      input.raise = raise;
      input.raising = adsRef.current && raise < 1;
      input.gun = activeGun;
      input.sight = activeSight;
      input.lastShotMs = lastShotMsRef.current;
      if (look.active) {
        // What lies under the middle of the picture is not what he aims at: no help.
        out.yaw = out.ownYaw = input.handYaw;
        out.pitch = out.ownPitch = input.handPitch;
      } else {
        assist.step(input, out);
      }
      targetYawRef.current += out.yaw;
      targetPitchRef.current = THREE.MathUtils.clamp(targetPitchRef.current + out.pitch, MIN_PITCH, MAX_PITCH);
      // Only what the hand did itself pays recoil off, never a push of the assist.
      recoilSpringRef.current.look(out.ownPitch, out.ownYaw);
      hands.turnedBy.pad += Math.abs(stickYaw) + Math.abs(stickPitch);
      hands.turnedBy.touch += Math.abs(thumbYaw) + Math.abs(thumbPitch) +
        Math.abs(input.tiltYaw) + Math.abs(input.tiltPitch);
    }
    // Each shot's kick eases into the aim over a few frames; after the spray
    // the aim eases back (critically damped, the same at any frame rate).
    const recoilSpring = recoilSpringRef.current;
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

    const bindings = actionKeysRef.current;
    const keyboardForward = movementEnabled
      ? (isAnyDown(bindings.moveForward, keys) ? 1 : 0) +
        (isAnyDown(bindings.moveBackward, keys) ? -1 : 0)
      : 0;
    const keyboardStrafe = movementEnabled
      ? (isAnyDown(bindings.moveRight, keys) ? 1 : 0) +
        (isAnyDown(bindings.moveLeft, keys) ? -1 : 0)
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
    const stickWalks = live && movementEnabled && asked.push > 0;
    if (stickWalks) {
      const keyHeld = isAnyDown(bindings.moveForward, keys) || isAnyDown(bindings.moveBackward, keys) ||
        isAnyDown(bindings.moveLeft, keys) || isAnyDown(bindings.moveRight, keys);
      if (!keyHeld) moveInputRef.current.set(asked.moveX, asked.moveY);
    }
    const hasMoveInput = moveInputRef.current.lengthSq() > 0.001;
    const localX = moveInputRef.current.x;
    const localZ = moveInputRef.current.y;
    const desired = desiredPlanarVelocityRef.current;
    const { sim, settings } = mover;
    sim.world.circles = collisionCircles;
    settings.aim = adsRef.current;
    settings.aimShare = activeGun ? GUN_FAMILIES[activeGun.family].aimShare : 1;
    const peekLeftHeld = movementEnabled && (isAnyDown(bindings.peekLeft, keys) || hands.held('peekLeft'));
    const peekRightHeld = movementEnabled && (isAnyDown(bindings.peekRight, keys) || hands.held('peekRight'));
    settings.peek = peekLeftHeld !== peekRightHeld;
    settings.walk = walkToggledRef.current;
    // Down by a tap on the controller, a knock on the mouse must not get him up.
    if (live && !sim.state.wantCrouch) crouchByRef.current = hands.device;
    // The layer of the fingers makes a tap last by itself, and the keys have a key for each.
    mover.tapCrouch(crouchByRef.current === 'pad' && handSettings.pad.crouch === 'tap', bindings.crouchToggle.length > 0);
    settings.freeHands = !weaponEquipped;
    // Behind the gun rack. While the range itself stands he keeps the speed he had.
    if (live) standsRef.current = cameraEnabledRef.current && !gameplayInputEnabled;
    const stands = standsRef.current;
    if (live) {
      if (stickWalks) sim.stick(asked.moveX, asked.moveY, asked.push, asked.fresh);
      else sim.stick(0, 0, 0, false);
    }
    if (stands) mover.stand(nowMs);
    else mover.advance(nowMs, yawRef.current);
    // A fall on a movement map: he stands at the checkpoint again, and looks along the way in this very picture.
    if (!stands && sim.placedYaw !== null) standThere(sim.placedYaw, LEVEL_LOOK);
    const { view } = mover;
    positionRef.current.set(view.x, view.y, view.z);
    velocityRef.current.set(view.vx, view.vz).multiplyScalar(stands ? 0 : 1);
    planarSpeedRef.current = stands ? 0 : view.speed;
    mover.stepRecoil(planarSpeedRef.current, adsLerpRef.current, delta);
    verticalVelocityRef.current = view.vy;
    groundedRef.current = view.grounded;
    crouchedRef.current = view.crouched;
    movementTierRef.current = view.tier;
    const sliding = view.slide.active;
    const goingOver = view.over.active;
    if (goingOver) overDirRef.current.set(-Math.sin(view.over.yaw), -Math.cos(view.over.yaw));
    const sprinting = view.sprinting;
    const sprintPressed = movementEnabled && sim.isHeld('sprint') && !adsRef.current;
    sprintPressedRef.current = sprintPressed;
    if (sprintPressed) walkToggledRef.current = false;
    walkPressedRef.current = movementEnabled && walkToggledRef.current && !view.crouched;
    resolveDesiredPlanarVelocity(desired, {
      moveX: localX,
      moveY: localZ,
      aimYaw: yawRef.current,
      desiredSpeed: mover.wishSpeed(adsLerpRef.current),
    });
    const slideState = mover.slide;

    const fppLocked = firstPersonRef.current;
    const shootingAlignActive = nowMs < shootAlignUntilRef.current;
    if (fppLocked) {
      targetBodyYawRef.current = yawRef.current;
      bodyYawRef.current = yawRef.current;
      headYawOffsetRef.current = 0;
    } else if (sliding || goingOver) {
      targetBodyYawRef.current = goingOver
        ? Math.atan2(-overDirRef.current.x, -overDirRef.current.y)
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
      const movingWithInput = movementEnabled && hasMoveInput;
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

    // Our own motion turns the hips and feet itself: the body stands on the aim.
    if (motion.canPose(cameraEnabledRef.current)) {
      targetBodyYawRef.current = yawRef.current;
      bodyYawRef.current = yawRef.current;
      headYawOffsetRef.current = 0;
    }

    // The timed movement clips and the state the character animates.
    mover.readAction(movementActionRef.current, bodyYawRef.current, nowMs);

    // Visual punch on top of the aim (a critically damped impulse per shot).
    recoilPitchRef.current = recoilSpringRef.current.punchPitch;
    recoilYawRef.current = recoilSpringRef.current.punchYaw;

    adsLerpRef.current = stepRaise(
      adsLerpRef.current,
      adsRef.current,
      activeGun?.raiseMs ?? 200,
      delta * 1000,
      activeGun?.lowerMs,
    );
    const adsT = adsLerpRef.current;
    const sniperADS = sniperScope ? adsT : 0;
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
    const slideCameraBlend = motion.enabled ? motion.slideView(slideState.phase, slideCurve, goingOver, delta) : slideCurve;
    const slideFppDip = VIEW_TUNING.slideCameraDrop * (motion.enabled ? motion.slideDip : slideCameraBlend);
    const slideTppDip = SLIDE_CAMERA_DIP_TPP * slideCameraBlend;
    // Landing: a short dip that eases back up.
    const landingDip = mover.landingDip(nowMs);
    /** Stairs are a ramp for the eye; the feet take them step by step. */
    const { footing } = mover;
    const { eye: eyeSoft } = footing;
    const fppFeedbackDrop = slideFppDip + landingDip - eyeSoft;
    leanTargetRef.current =
      !sprinting && !sliding && peekLeftHeld && !peekRightHeld
        ? -1
        : !sprinting && !sliding && peekRightHeld && !peekLeftHeld
          ? 1
          : 0;
    leanLerpRef.current = THREE.MathUtils.damp(
      leanLerpRef.current,
      leanTargetRef.current,
      LEAN_TRANSITION_SPEED,
      delta,
    );
    const leanT = leanLerpRef.current;
    // Only V moves it: a start of play begins in the chosen view (`setPose`).
    // Aiming in third person brings the eye to the sight together with the gun, in a peek too.
    if (!live && stillStep.player > 0) {
      // Put on the range while it stands (a rebuilt canvas): no flight, he is there.
      chosenViewRef.current = firstPersonRef.current ? 1 : 0;
    } else {
      chosenViewRef.current = THREE.MathUtils.damp(
        chosenViewRef.current,
        firstPersonRef.current ? 1 : 0,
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

    if (motion.enabled || motion.busy) {
      const { frame } = motion;
      frame.position.copy(positionRef.current);
      // The feet go by the way of the drawn body, or they slide.
      if (planarSpeedRef.current > 0) frame.velocity.set(view.drawnVx, view.drawnVz);
      else frame.velocity.copy(velocityRef.current);
      frame.wish.copy(desired);
      frame.verticalSpeed = verticalVelocityRef.current;
      frame.grounded = groundedRef.current;
      frame.sliding = sliding;
      frame.crouched = crouchedRef.current;
      // A jump out of a sprint is still one.
      frame.sprinting = sprinting || (!view.grounded && sprintPressed && view.runUp > 0.5);
      frame.aiming = adsRef.current;
      frame.lean = leanTargetRef.current;
      frame.aimYaw = yawRef.current;
      frame.aimPitch = pitchRef.current;
      frame.firstPerson = showsFirstPerson(firstPersonRef.current, viewT);
      frame.eyeSoft = eyeSoft;
      frame.bodySoft = footing.body;
      frame.moves = view;
      motion.findRoom(eyeHeight - fppFeedbackDrop, blockingVolumesRef.current, camera, 1 - viewT, delta);
      motion.step(cameraEnabledRef.current, delta);
    }

    const armLenAdsTarget =
      sniperScope
        ? CAMERA_ARM_LENGTH_SNIPER_ADS
        : CAMERA_ARM_LENGTH_ADS;
    const shoulderAdsTarget =
      sniperScope
        ? SHOULDER_OFFSET_SNIPER_ADS
        : SHOULDER_OFFSET_ADS;
    const wide = wideViewArm(fovRef.current);
    const armLen = THREE.MathUtils.lerp(
      CAMERA_ARM_LENGTH * wide,
      armLenAdsTarget,
      adsT,
    );
    const shoulder = THREE.MathUtils.lerp(
      SHOULDER_OFFSET * wide,
      shoulderAdsTarget,
      adsT,
    );

    // Pivot = character shoulder area + height bias so head sits just below crosshair
    const pivotY =
      positionRef.current.y +
      footing.camera +
      LOOK_AT_HEIGHT +
      crouchLookHeightOffset +
      CAMERA_HEIGHT_BIAS +
      // From further back his head would come up to the crosshair.
      (wide - 1) * WIDE_VIEW_UP * (1 - adsT) -
      sniperADS * 0.08 -
      slideTppDip -
      landingDip * 0.5;

    // Behind the shoulder too the view goes out only as far as the peek has room, or it stands behind the wall.
    const { room } = motion.frame;
    const leanOffsetX = motion.enabled
      ? clamp(leanT * leanTravel, -room.left, room.right)
      : leanT * leanTravel;
    if (Math.abs(leanT) > 0.001) {
      fppCameraPos.x += cosCurrentYaw * leanOffsetX;
      fppCameraPos.z += -sinCurrentYaw * leanOffsetX;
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
        clipFirstPersonCameraToVolumes(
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

      if (viewT < 1) {
        const behind = thirdViewRef.current;
        behind.x = positionRef.current.x;
        behind.y = positionRef.current.y;
        behind.z = positionRef.current.z;
        behind.pivotY = pivotY;
        behind.yaw = currentYaw;
        behind.pitch = currentPitch;
        behind.arm = armLen;
        behind.away = footing.away;
        behind.fall = footing.fall;
        behind.landsS = footing.landsS;
        behind.floorY = positionRef.current.y + footing.floor;
        behind.shoulder = shoulder;
        behind.side = leanOffsetX;
        behind.velocityX = velocityRef.current.x;
        behind.velocityZ = velocityRef.current.y;
        // In a slide or over a block the keys do not turn him.
        const free = !sliding && !goingOver && groundedRef.current;
        behind.wishX = free ? desired.x : velocityRef.current.x;
        behind.wishZ = free ? desired.y : velocityRef.current.y;
        behind.room = cameraRoomFor(camera);
        const behindPlace = thirdPlaceRef.current;
        thirdCameraRef.current.place(behind, volumes, delta, behindPlace);
        camera.position.copy(behindPlace).lerp(clippedFpp, viewT);
      } else {
        thirdCameraRef.current.reset();
        camera.position.copy(clippedFpp);
      }
      turnedRef.current.place(
        currentYaw, currentPitch, viewT < 1 ? thirdViewRef.current : null, thirdCameraRef.current, thirdPlaceRef.current,
        clippedFpp, viewT, camera, volumes, delta,
      );

      const zoomSteps = activeGun ? getSightView(activeGun, activeSight).adsZoom : NO_ZOOM;
      if (adsZoomIndexRef.current >= zoomSteps.length || !aimHeld) {
        adsZoomIndexRef.current = 0;
      }

      if ('isPerspectiveCamera' in camera && camera.isPerspectiveCamera) {
        hipFovRef.current = THREE.MathUtils.damp(
          hipFovRef.current,
          fovRef.current + (adsRef.current ? 0 : VIEW_TUNING.slideFovBump * slideCameraBlend + boostFov(view.thrownS, view.thrownPerfect)),
          14,
          delta,
        );
        // On the way down the sight keeps the zoom it had.
        const chosenZoom = zoomSteps[adsZoomIndexRef.current] ?? 1;
        const { current: zoomOwner } = zoomOwnerRef;
        // Another gun or sight while the range stands (an imported profile): no time passes to step there.
        const isSwapped = !live && (zoomOwner.gun !== activeGun || zoomOwner.sight !== activeSight);
        zoomOwner.gun = activeGun;
        zoomOwner.sight = activeSight;
        if (adsT === 0 || isSwapped) sightZoomRef.current = chosenZoom;
        else if (adsRef.current) sightZoomRef.current = stepZoom(sightZoomRef.current, chosenZoom, delta * 1000);
        adsZoomRef.current = zoomAt(sightZoomRef.current, adsT);
        const perspectiveCamera = camera as THREE.PerspectiveCamera;
        const nextFov = zoomedFov(hipFovRef.current, adsZoomRef.current);
        if (Math.abs(nextFov - perspectiveCamera.fov) > 0.01) {
          perspectiveCamera.fov = nextFov;
          perspectiveCamera.updateProjectionMatrix();
          // While the range stands: once more, or a wider picture opens the wall beside the camera.
          if (!live) requestStillStep();
        }
      }

      const lookAt = tempLookAtRef.current;
      lookAt.copy(camera.position).addScaledVector(aimDir, AIM_LOOK_DISTANCE);
      camera.lookAt(lookAt);
      // The head's tilt comes with the eye, not at once at the end of the way there.
      const tilt = THREE.MathUtils.smoothstep(viewT, FPP_ENTER_VISUAL_THRESHOLD, 1);
      if (tilt > 0) camera.rotateZ((motion.enabled ? motion.roll : -leanT * LEAN_CAMERA_TILT) * tilt);
      // A slight roll into the slide, first person only.
      if (slideCameraBlend > 0.001 && viewT > 0.5) {
        // Never through a magnified sight.
        const steady = sightZoomRef.current >= 2 ? 1 - adsT : 1;
        camera.rotateZ(THREE.MathUtils.DEG2RAD * VIEW_TUNING.slideCameraRollDeg * slideCameraBlend * (viewT - 0.5) * 2 * steady);
      }
    } else if ('isPerspectiveCamera' in camera && camera.isPerspectiveCamera) {
      // Outside play the camera is somebody else's: the body hangs from it.
      motion.eyeSpot.copy(camera.position);
      const perspectiveCamera = camera as THREE.PerspectiveCamera;
      const nextFov = THREE.MathUtils.damp(
        perspectiveCamera.fov,
        fovRef.current + VIEW_TUNING.slideFovBump * slideCameraBlend,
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
      sliding || (sprinting && movingRef.current);

    if (live) {
      const { seen } = hands;
      seen.raise = adsLerpRef.current;
      seen.aims = adsRef.current;
      seen.reloads = reloadingGetterRef.current();
      seen.zoom = adsZoomRef.current;
      seen.zoomSteps = activeGun ? getSightView(activeGun, activeSight).adsZoom.length : 1;
      seen.onGround = view.grounded;
      seen.sliding = sliding;
      seen.slideReadyIn = view.slideReady.remainingMs;
      seen.wall = view.wall.touching;
      seen.canClimb = view.wall.canClimb;
      seen.throwOpen = sim.throwOpen;
      // Last: everything in this frame has read them.
      hands.endFrame();
    }
  });

  return {
    addRecoil: (kick) => {
      // Recoil moves the real aim point (the crosshair climbs and the player
      // pulls down against it), eased in over a few frames, plus a small
      // visual punch; see recoil-spring.ts.
      recoilSpringRef.current.addKick(kick, gameNow(), mover.recoil.scale);
      lastShotMsRef.current = gameNow();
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
    isFirstPerson: () => showsFirstPerson(firstPersonRef.current, viewModeLerpRef.current),
    getViewModeLerp: () => viewModeLerpRef.current,
    isADS: () => adsRef.current,
    getAdsLerp: () => adsLerpRef.current,
    getSightZoom: () => sightZoomRef.current,
    getLiveZoom: () => adsZoomRef.current,
    getLookAway: () => turnedRef.current.look.away,
    turnView: () => {
      if (cameraEnabledRef.current) turnedRef.current.turn(camera);
    },
    getHipGunScale: () => THREE.MathUtils.lerp(
      1,
      hipGunScale(hipFovRef.current, fovRef.current),
      // From where V leaves the eye: before that the gun is one of the things on the range.
      THREE.MathUtils.smoothstep(viewModeLerpRef.current, FPP_EXIT_VISUAL_THRESHOLD, 1),
    ),
    isSprinting: () => sprintingRef.current,
    isSprintPressed: () => sprintPressedRef.current,
    isWalkPressed: () => walkPressedRef.current,
    isWalkToggled: () => walkToggledRef.current,
    isCrouched: () => crouchedRef.current,
    isCrouchKeyHeld: () => mover.sim.isHeld('crouch'),
    isMoving: () => movingRef.current,
    isGrounded: () => groundedRef.current,
    getMovementTier: () => movementTierRef.current,
    getSlideState: () => mover.slide,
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
    requestPointerLock: () => {
      userGestureCallbackRef.current();
      return requestLock(gl.domElement);
    },
    releasePointerLock: releasePointerCapture,
    setPose: (position, yawRadians, pitchRadians = spawnPitch) => {
      motion.reset();
      assist.reset();
      thirdCameraRef.current.reset();
      turnedRef.current.reset();
      positionRef.current.copy(position);
      velocityRef.current.set(0, 0);
      desiredPlanarVelocityRef.current.set(0, 0);
      moveInputRef.current.set(0, 0);
      verticalVelocityRef.current = 0;
      groundedRef.current = true;
      yawRef.current = yawRadians;
      targetYawRef.current = yawRadians;
      bodyYawRef.current = yawRadians;
      targetBodyYawRef.current = yawRadians;
      pitchRef.current = pitchRadians;
      targetPitchRef.current = pitchRadians;
      recoilPitchRef.current = 0;
      recoilYawRef.current = 0;
      recoilSpringRef.current.reset();
      pendingMouseRef.current.set(0, 0);
      adsRef.current = false;
      adsLerpRef.current = 0;
      adsZoomRef.current = 1;
      crouchedRef.current = false;
      crouchLerpRef.current = 0;
      crouchCameraLerpRef.current = 0;
      firstPersonRef.current = DEFAULT_FIRST_PERSON;
      chosenViewRef.current = firstPersonRef.current ? 1 : 0;
      viewModeLerpRef.current = chosenViewRef.current;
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
      keyStateRef.current = {};
      mover.place(position.x, position.y, position.z, yawRadians, false);
      if (triggerHeldRef.current) {
        triggerHeldRef.current = false;
        triggerCallbackRef.current(false);
      }
    },
    teleport: (position, yawRadians, pitchRadians) => {
      standThere(yawRadians, pitchRadians);
      positionRef.current.copy(position);
      velocityRef.current.set(0, 0);
      desiredPlanarVelocityRef.current.set(0, 0);
      verticalVelocityRef.current = 0;
      groundedRef.current = true;
      planarSpeedRef.current = 0;
      mover.place(position.x, position.y, position.z, yawRadians, true);
    },
  };
}

function createAssistFrame(): { input: AssistInput; out: AssistOut } {
  return {
    input: {
      dt: 0, nowMs: 0, device: 'pad', eye: new THREE.Vector3(), velocityX: 0, velocityY: 0, velocityZ: 0, yaw: 0, pitch: 0,
      handYaw: 0, handPitch: 0, tiltYaw: 0, tiltPitch: 0, push: 0, zoom: 1, sightZoom: 1, raise: 0, raising: false,
      gun: null, sight: 'irons', lastShotMs: Number.NEGATIVE_INFINITY,
    },
    out: { yaw: 0, pitch: 0, ownYaw: 0, ownPitch: 0 },
  };
}

function normalizeAngle(angleRadians: number) {
  return Math.atan2(Math.sin(angleRadians), Math.cos(angleRadians));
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
  sniperScope: boolean,
  adsT: number,
  zoom: number,
) {
  const baseMultiplier = clamp(sensitivity.look, 0.01, 5);
  const adsMultiplier = THREE.MathUtils.lerp(
    1,
    clamp(
      sniperScope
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

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
