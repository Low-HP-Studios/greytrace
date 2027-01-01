import {
  forwardRef,
  type MutableRefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { countProbeRender } from "./runtime/perf-probe";
import {
  BEHAVIOUR_PROBE_ENABLED,
  findProbeBone,
  findProbeJoints,
  probeClips,
  probeLocal,
  probeMatrix,
  probeNumbers,
  probePosition,
  recordFrame,
  registerProbeReset,
  registerProbeSource,
} from "./runtime/behaviour-probe";
import { type AudioVolumeSettings, sharedAudioManager } from "../Audio";
import { getRun, isTriggerClosed, runKeys } from "../challenges/run-store";
import { WEAPON_SLOT } from "../hud/rack/rack-places";
import {
  type PlayerControllerApi,
  type RunFacingPhase,
  usePlayerController,
} from "../PlayerController";
import type { TargetVisualHandle } from "../target-logic";
import { type TargetStore, useTargetBlockers } from "../targets/target-store";
import {
  HITBOX_DEBUG_ENABLED,
  hitboxDebugApi,
  takeHitboxDebugShots,
} from "./hitbox-debug";
import {
  type SniperRechamberState,
  type WeaponKind,
  type WeaponSlotId,
  type WeaponSlotState,
  type WeaponShotEvent,
  WeaponSystem,
  type WeaponSwitchState,
  HAND_ALONE,
} from "../Weapon";
import type {
  GameSettings,
  MovementProfileSettings,
  ScenePresentation,
  TargetColor,
  WeaponAlignmentOffset,
} from "../types";
import type { ActionKeys } from "../settings/bindings";
import { resolveLocalPlanarVector } from "../movement";
import type { MovementActionKind } from "../PlayerController";
import { type Felt, feel } from "../feel/feel";
import { gameNow } from "../game-clock";
import { assistWorld } from "../input/aim-assist";
import type { GtMovementActionClip } from "./character-clip-set";

import {
  type CharacterModelOverride,
  normalizeBoneName,
  resolveFootstepPlaybackRate,
  useCharacterModel,
} from "./CharacterModel";
import { ShotEffects } from "./ShotEffects";
import { useCharacterReadiness, useSkeletonRelease } from "./use-character-readiness";
import { holdPlay } from "./play-readiness";
import { useMeleeKnife } from "./use-melee-knife";
import { usePlayPreparation } from "./use-play-preparation";
import { type LoadedGun, useLoadoutGuns } from "./WeaponModels";
import { GunPartAnimator } from "../weapons/gun-parts";
import { type ForcedPlan, isReload, ReloadChoreographer, standingParts, type StrokeInput } from "../weapons/reload-choreography";
import { getPlan } from "../weapons/reloads";
import { getGunLook, type GunLook } from "../weapons/collections";
import { GunInspect, type InspectSituation } from "../weapons/inspect";
import { DrawnGun } from "./runtime/drawn-gun";
import { muzzleWithoutInspect } from "./runtime/inspect-shot";
import { placeRunGun } from "./runtime/run-gun";
import { RunWall } from "./runtime/run-wall";
import type { BlockingVolume } from "../map-layout";
import type { GunPlace } from "../anim/run-carry";
import { isScope } from "../weapons/sight-choice";
import { MAG } from "../weapons/reloads/plan";
import {
  CANVAS_CAMERA,
  CHARACTER_YAW_OFFSET,
  type CharacterAnimState,
  RIFLE_RUN_START_MS,
  RIFLE_RUN_STOP_MS,
  Z_AXIS,
} from "./scene-constants";
import type { PracticeMapDefinition } from "./practice-maps";
import {
  AimingState,
  GameplayRuntimeHandle,
} from "./runtime/types";
import {
  HEAD_YAW_AXIS,
  X_AXIS,
  HEAD_YAW_QUAT,
  HEAD_PITCH_QUAT,
  TORSO_LEAN_ANGLE,
  FP_TORSO_LEAN_ANGLE,
  HEAD_LEAN_ANGLE,
  CROUCH_AIM_HEAD_LIFT_ANGLE,
  CROUCH_AIM_TORSO_LIFT_ANGLE,
  SLIDE_TORSO_BACK_ANGLE,
  SLIDE_CHARACTER_DROP,
  AIM_PITCH_TORSO_FRACTION,
  AIM_PITCH_HEAD_FRACTION,
  AIM_YAW_TORSO_FRACTION,
  RIFLE_READY_PITCH_TORSO_FRACTION,
  AIM_PITCH_HEAD_QUAT,
  RIFLE_READY_YAW_OFFSET,
  Y_AXIS,
} from "./runtime/pose-constants";
import { EMPTY_JUMP_PADS } from "./runtime/jump-pads";
import { JumpPadFx } from "./runtime/JumpPadFx";
import {
  createWeaponHandAttach,
  updateBackWeaponMesh,
  createBackWeaponAttach,
  setBackRoom,
  createThighHolsterAttach,
  computeHolsterPose,
  type BackWeaponAttach,
  type BackWeaponPose,
  type WeaponStancePlacement,
  updateCharacterWeaponMesh,
  resolveDisplayedSlot,
  resolveSwitchPoseBlend,
} from "./runtime/weapon-visuals";
import {
  applyReloadGunPose,
  applyStanceArmIK,
  beginStanceFrame,
  computeGunHandTargets,
  computePistolPose,
  createGunHandTargets,
  createStanceSkeleton,
  fitGunToReach,
  swingGunToReach,
  restChestTurn,
  turnChestForReach,
  getChestFrame,
  measureChestYaw,
  SHOULDERED_ELBOW_OUT,
  type StanceSkeleton,
} from "./runtime/weapon-stance";
import { RibRoom } from "./runtime/rib-room";
import { IK_DEBUG_ENABLED, setIkDebugContext, setIkDebugTransient } from "./runtime/ik-debug";
import { beginIkCorrections } from "./runtime/ik-corrections";
import { ClassicArms } from "./runtime/classic-arms";
import { FLUNG_OPEN_SECONDS, GripFingers } from "./runtime/grip-fingers";
import { GunDraw, LATE_MS, type Holstered, type HolsterPlace } from "./runtime/gun-draw";
import { GunLeavings, type LeavingsSituation } from "./runtime/gun-leavings";
import { isShoulderedStance } from "../weapons/stances";
import { SightWindow } from "./runtime/sight-glass";
import { ViewChange } from "./runtime/view-change";
import { setMuzzleFlashSight } from "./runtime/shot-fx/muzzle-flash";
import { updateViewModelArms, updateViewModelDepth, updateViewModelScale, viewModelScale } from "./runtime/view-model";
import { muzzleFlashGeometry, muzzleFlashMaterial } from "./runtime/shot-fx/muzzle-flash";
import { shotVisuals } from "./runtime/shot-visuals";
import { PEEK_MAX_PULL, shoulderOutOfView, tipShoulderToReach, turnShouldersInPeek } from "./runtime/peek-shoulders";
import { PlayerMotion } from "./runtime/player-motion";
import { GunMirror, mirrorPoint, mirrorVolumes, mirrorWay, realCamera, swapCamera, twinOf } from "./runtime/gun-side";
import { type KeptPlay, useKeptRef } from "./runtime/kept-play";
import { requestStillStep, settleStanding, stillStep, usePlayerFrame } from "./runtime/range-frame";
import { isPhone } from "../phone/phone-profile";
import { acceptsGameInput, getSession } from "../session";
import { registerShadowCaster } from "./runtime/shadow-casters";
import {
  bendSpine,
  captureSpine,
  createSpineChain,
  restoreSpine,
  type SpineChain,
} from "./runtime/spine-pose";
import { MELEE } from "../melee/melee-data";
import { FistShow, type FistShowSituation } from "../melee/fist-show";
import { type KnifeSituation, KnifeState } from "../melee/knife-state";
import { getMeleeLook } from "../weapons/melee-looks";
import { getMeleeHolds } from "../weapons/melee-looks/holds";
import { collectBulletHittables } from "./runtime/ballistics";
import { Gunfire } from "./runtime/gunfire";
import { viewTear } from "./runtime/claw-strikes";
import { createKnifeBody, KnifeHand } from "./runtime/knife-hand";
import { SheathDraw, type SheathFrame } from "./runtime/sheath-draw";
import { FistWays } from "./runtime/fist-ways";
import { createGuardBody, GuardHands } from "./runtime/guard-hands";
import { gunAside, gunIsFree, PunchHand, viewNod } from "./runtime/punch-hand";
import { isReallyInAir, type PunchLook, type PunchSituation, Punches } from "./runtime/punches";
import { footstepSurfaceAt } from "./beach/beach-layout";
import { hallStepAt } from "./hall/halls";
import { publishSpread, showCrosshairAhead } from "../hud/spread-readout";
import { showBoost } from "../hud/boost-events";
import { boostTiming, countBoost, drawBoostSign } from "../hud/boost-sign";
import { publishLoadoutHud } from "../hud/loadout-hud-store";
import { publishSlideWait } from "../hud/slide-wait";
import { StanceTracker } from "../hud/stance";
import { TARGET_RULES } from "../target-health";
import { ADS_READY_T } from "../weapons/ads";
import type { SuitChoice } from "../suits/catalog";
import { getLoadoutFinish, getWeapon, type WeaponLoadout } from "../weapons/catalog";
import { getLoadoutSight, getSightView } from "../weapons/sight-choice";
import {
  type FirstPersonBody,
  HeadHide,
  createFirstPersonBody,
  disposeFirstPersonBody,
  placeFirstPersonBody,
  leaveArmsOut,
  updateFirstPersonBodyMaterials,
  updateFirstPersonHeadPivot,
} from "./runtime/fp-body";
import {
  clamp01,
  resolveStateDurationSeconds,
  resolveCrouchTransitionTargetPose,
  RifleRunVisualState,
  UnarmedWalkVisualState,
  CrouchTransitionState,
  UNARMED_WALK_START_MS,
  UNARMED_WALK_STOP_MS,
  CROUCH_ENTER_TRANSITION_MS,
  CROUCH_ENTER_BLEND_SECONDS,
  CROUCH_TRANSITION_MS,
  RIFLE_RUN_INPUT_GRACE_MS,
  RIFLE_NEUTRAL_SPRINT_STOP_SPEED,
  DIRECTION_CHANGE_THRESHOLD_RAD,
  DIRECTION_CHANGE_PAUSE_MS,
  DIRECTION_CHANGE_DAMP_RATE,
  DIRECTION_CHANGE_MIN_INPUT_LENGTH,
  SPRINT_STOP_RECOVERY_MS,
  SLIDE_LOWER_BODY_FADE_SECONDS,
  RIFLE_LOCOMOTION_SCALE_MIN,
  RIFLE_LOCOMOTION_SCALE_MAX,
  PLAYER_WALK_SPEED,
  PLAYER_SPRINT_SPEED,
  UNARMED_WALK_SPEED_SCALE,
  FootstepPhaseTracker,
  consumeFootstepTrigger,
  isSlideMotionActive,
  resolveSlideLowerBodyState,
  resolveSlidePoseBlend,
  createSometimesStepWindow,
  resolveRifleWalkState,
  resolveRifleAimWalkState,
  resolveWalkState,
  resolveRifleJogState,
  resolveCrouchState,
  computeInputAngleDelta,
  updateVisualLocomotionInput,
  stabilizeLateralTransition,
  shouldUseRifleRunInput,
  isStandingRifleDirectionPauseEligible,
  normalizeAngle,
  resolveMovementHeadingYaw,
} from "./runtime/locomotion";

/** Clip that plays each movement action (none: the locomotion clips). */
const MOVEMENT_ACTION_CLIPS: Record<MovementActionKind, GtMovementActionClip | null> = {
  none: null,
  slide: "rifleSlide",
  wallKick: "rifleWallKick",
  land: "rifleLand",
};

export type {
  HitMarkerKind,
  AimingState,
  GameplayRuntimeHandle,
} from "./runtime/types";

type GameplayRuntimeProps = {
  /** What outlives a rebuilt canvas. */
  kept: KeptPlay;
  /** The range stands still (session.ts). */
  frozen: boolean;
  /** The loading screen is gone. */
  booted: boolean;
  practiceMap: PracticeMapDefinition;
  audioVolumes: AudioVolumeSettings;
  presentation: ScenePresentation;
  gameplayInputEnabled: boolean;
  sensitivity: GameSettings["sensitivity"];
  keys: ActionKeys;
  characterMotion: GameSettings["characterMotion"];
  gunHand: GameSettings["gunHand"];
  missRing: boolean;
  /** The arcs that say when to jump again for a boost. */
  boostSign: boolean;
  fov: number;
  weaponAlignment: WeaponAlignmentOffset;
  movement: MovementProfileSettings;
  loadout: WeaponLoadout;
  suit: SuitChoice;
  /** The sun casts shadows in play (it never does behind the menu). */
  sunCasts: boolean;
  targetColor: TargetColor;
  targetStore: TargetStore;
  targetVisualRegistryRef: MutableRefObject<Map<string, TargetVisualHandle>>;
  onWeaponEquippedChange: (equipped: boolean) => void;
  onActiveWeaponChange: (weapon: WeaponKind) => void;
  onSniperRechamberChange: (state: SniperRechamberState) => void;
  onAimingStateChange: (state: AimingState) => void;
  onCriticalAssetsReadyChange?: (ready: boolean) => void;
  characterOverride?: CharacterModelOverride;
};

// Camera near plane while aiming: the eye point sits on the camera, and the
// nearest sight parts (rear blade, optic body, 2x reticle) are 6-8 cm ahead.
const ADS_CAMERA_NEAR = 0.04;
// First-person near plane: the solid body's chest and shoulders sit just
// under and behind the camera.
const FIRST_PERSON_BODY_NEAR = 0.05;
/** So far on the way into the eye (0-1) all of his body behind it is out of the picture. */
const BODY_SUNK_FROM = 0.84;
/** ... and from here on the camera is past the guns on his back. On the way out the view is no longer his own by then. */
const BACK_GONE_FROM = 0.75;

// Per-weapon stances (runtime/weapon-stance.ts).
/** How far the heavy may slide back at the hip before the stock meets the body. */
const HEAVY_HIP_MAX_PULL = 0.25;
// Third person, shouldered guns: pull the gun back (at most this far, metres)
// only once a hand would have to reach past this share of the arm.
const THIRD_PERSON_MAX_PULL = 0.3;
const THIRD_PERSON_REACH_SHARE = 0.98;
// ... and, if that is not enough, swing it about the grip (at most this far).
const THIRD_PERSON_MAX_SWING = THREE.MathUtils.degToRad(50);
const _inspectSituation: InspectSituation = { weaponId: null, ready: false, busy: false };
/** Filled in every frame before it is read. */
const _leavings = { velocity: new THREE.Vector3() } as LeavingsSituation;
/**
 * Share of the chest twist taken out while holding a pistol. The pistol clips
 * are already square (so this measures ~0 over them); it still matters where a
 * rifle clip plays the whole body, as in the sprint.
 */
const PISTOL_TWIST_REDUCTION = 0.8;
/** How fast the stance blends follow their targets (1/s, THREE.MathUtils.damp). */
const STANCE_BLEND_RATE = 10;
/** First person sprint carry blend rate (1/s). */
const FP_SPRINT_BLEND_RATE = 6;
const ARM_IK_BLEND_RATE = 14;
/** At a wall the gun goes up beside the shoulder: not for this long after a shot. */
const GUN_STAYS_DOWN_MS = 350;
/** The pistol stays at eye line this long after a shot. */
const PISTOL_AIM_HOLD_MS = 900;
/** The trigger finger stays on the trigger this long after a shot (no on/off between taps). */
const TRIGGER_FINGER_HOLD_MS = 600;
/** Third person: how far the head tips down to watch the gun during a reload. */
const RELOAD_HEAD_DOWN_ANGLE = THREE.MathUtils.degToRad(22);
/** First person: how far the head tips to the magazine in a reload, and its share of a knock on the gun. About the line of sight: the aim stays. */
const RELOAD_VIEW_TIP = THREE.MathUtils.degToRad(0.45);
const RELOAD_VIEW_JOLT = 0.12;
/** First person: how much of a reload's pose the gun gives up while it is held up at a wall. */
const RELOAD_GIVES_AT_WALL = 0.75;
/** A hand of which more than this is on an edge or a wall is not free for a punch. */
const HAND_ELSEWHERE = 0.02;
/** On Classic a weapon switch carries a pistol all the way to its thigh holster, a long gun part of the way to the back. */
const THIGH_HOLSTER_REACH = 1;
/** With a gun so far on its way down the left hand has let go of it, and may go to the knife. */
const LEFT_IS_FREE = 0.3;
const BACK_HOLSTER_REACH = 0.45;
const _stancePlacement: WeaponStancePlacement = {
  pistolPose: null,
  chestQuaternion: null,
  holster: null,
  firstPersonSprint: 0,
  step: new THREE.Vector3(),
};
/** A scope stands so far over the line one looks along (metres). */
const SCOPE_ABOVE_ITS_LINE = 0.025;
const NO_VOLUMES: readonly BlockingVolume[] = [];
const _runPlace: GunPlace = { right: 0, up: 0, ahead: 0, yaw: 0, pitch: 0, roll: 0 };
const _pistolPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const _chestFramePos = new THREE.Vector3();
const _chestFrameQuat = new THREE.Quaternion();
const _holsterPose = {
  position: new THREE.Vector3(),
  quaternion: new THREE.Quaternion(),
  place: "back" as HolsterPlace,
  reach: 1,
  turn: new THREE.Quaternion(0, 0, 0, 0),
};
/** The next gun in its place, while this one is put away. */
const _nextHolster: Holstered = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), place: "back" };
const _holsterOffset = new THREE.Vector3();
const _thighAnchor = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const _cameraForward = new THREE.Vector3();
const _gunHandTargets = createGunHandTargets();
const _shotEye = new THREE.Vector3();
const _punchLook: PunchLook = { eye: new THREE.Vector3(), from: new THREE.Vector3(), way: new THREE.Vector3(), firstPerson: true };
const _punchPlace: GunPlace = { right: 0, up: 0, ahead: 0, yaw: 0, pitch: 0, roll: 0 };
const _punchBody = { eye: new THREE.Vector3(), yaw: 0, pitch: 0, own: 1, drawn: 1 };
const _guardBody = createGuardBody();
const _fistSituation: FistShowSituation = { bare: false, empty: false, busy: false, strike: { active: false } };
const _punchSituation: PunchSituation = { armed: false, free: false, inAir: false, body: null };
const _knifeSituation: KnifeSituation = { model: "none", empty: false, busy: false, strike: { active: false, item: "fists", serial: 0 } };
const _knifeBody = createKnifeBody();
_knifeSituation.stance = _knifeBody.stance;
/** The knife between its sheath and the hand; never read before it is filled in. */
const _sheathFrame = { chest: new THREE.Vector3(), turn: new THREE.Quaternion(), goesTo: new THREE.Vector3(), lies: new THREE.Quaternion() } as SheathFrame;
const _torsoBend = new THREE.Quaternion();
const _torsoPart = new THREE.Quaternion();
/** Adds a turn to this frame's torso bend. */
function turnTorso(axis: THREE.Vector3, angle: number) {
  _torsoBend.premultiply(_torsoPart.setFromAxisAngle(axis, angle));
}
/** Easing (1/s) of the ready pose and the aim follow on the torso. */
const TORSO_BLEND_RATE = 14;

/** How full a gun's magazine is, 0 to 1. */
const fullness = ({ magAmmo, maxMagAmmo }: WeaponSlotState) => Math.min(1, magAmmo / Math.max(1, maxMagAmmo));

/** Pistol-stance guns ride the thigh holster when the body has one; the rest sling on the back. */
function holstersOnThigh(gun: LoadedGun | null, thighAttach: BackWeaponPose | null): boolean {
  return gun !== null && thighAttach !== null && !isShoulderedStance(gun.stance);
}

/**
 * The world pose of `gun`'s hand instance as it sits in its holster (back
 * sling or thigh), for the weapon switch. False if that holster is missing.
 */
function resolveHolsterHandPose(
  slot: WeaponSlotId,
  gun: LoadedGun,
  otherGun: LoadedGun | null,
  backBone: THREE.Object3D | null,
  backAttach: BackWeaponAttach | null,
  thighBone: THREE.Object3D | null,
  thighAttach: BackWeaponPose | null,
  scale: number,
  out: Holstered & { reach?: number },
): boolean {
  const onThigh = holstersOnThigh(gun, thighAttach);
  const bone = onThigh ? thighBone : backBone;
  const attach = onThigh ? thighAttach : backAttach?.[slot] ?? null;
  if (!bone || !attach) return false;
  bone.matrixWorld.decompose(_thighAnchor.position, _thighAnchor.quaternion, _holsterOffset);
  const stacked = !onThigh && slot === "slotB" && otherGun !== null &&
    !holstersOnThigh(otherGun, thighAttach);
  computeHolsterPose(_thighAnchor, attach, scale, stacked, gun.centre, out.position, out.quaternion);
  // The hand instance has its origin on the grip; the holstered one is centred.
  _holsterOffset.copy(gun.centre).applyQuaternion(out.quaternion);
  out.position.sub(_holsterOffset);
  out.place = onThigh ? "thigh" : "back";
  out.reach = onThigh ? THIGH_HOLSTER_REACH : BACK_HOLSTER_REACH;
  return true;
}

/** A shot from a sprint ends it; it goes on this long after the last one. */
const SPRINT_AFTER_SHOT_MS = 300;
/** The clips' share of a still step (range-frame.ts). */
const STILL_CLIP_STEP_S = 1e-5;
/** Base fields for dev test shots (?hitboxes) fired when no real shot is in the frame. */
const DEBUG_SHOT_TEMPLATE: WeaponShotEvent = {
  timestamp: 0,
  firedAtMs: 0,
  shotIndex: 0,
  pelletIndex: 0,
  weaponId: "arc",
  weaponType: "rifle",
  origin: new THREE.Vector3(),
  direction: new THREE.Vector3(0, 0, -1),
  kick: null,
  lastRound: false,
};

/** What a gun is heard with, for a pick in play. */
const loadGunSounds = (id: LoadedGun["id"], look: GunLook | null) =>
  sharedAudioManager.loadGunSounds(id, look?.sounds ?? null, look?.hitSound ?? null);

/** What his feet sound like there: steps, jumps, landings and slides all ask here. */
const groundUnder = (world: PracticeMapDefinition["world"], y: number, z: number) => world === "range" ? hallStepAt(y, z) : footstepSurfaceAt(y);

export const GameplayRuntime = forwardRef<
  GameplayRuntimeHandle,
  GameplayRuntimeProps
>(function GameplayRuntime({
  kept,
  frozen,
  booted,
  practiceMap,
  audioVolumes,
  presentation,
  gameplayInputEnabled,
  sensitivity,
  keys,
  characterMotion,
  gunHand,
  missRing,
  boostSign,
  fov,
  weaponAlignment,
  movement,
  loadout,
  suit,
  sunCasts,
  targetColor,
  targetStore,
  targetVisualRegistryRef,
  onWeaponEquippedChange,
  onActiveWeaponChange,
  onSniperRechamberChange,
  onAimingStateChange,
  onCriticalAssetsReadyChange,
  characterOverride,
}: GameplayRuntimeProps, ref) {
  countProbeRender("runtimeRenders");
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const viewHeight = useThree((state) => state.size.height);
  const scene = useThree((state) => state.scene);
  const spawnPosition = practiceMap.playerSpawn.position;
  const spawnYaw = practiceMap.playerSpawn.yaw;
  const spawnPitch = practiceMap.playerSpawn.pitch;
  const jumpPads = practiceMap.jumpPads ?? EMPTY_JUMP_PADS;
  const spawnPositionVector = useMemo(
    () => new THREE.Vector3(spawnPosition[0], spawnPosition[1], spawnPosition[2]),
    [spawnPosition],
  );

  const {
    model: characterModel,
    ready: characterReady,
    current: characterIsPicked,
    setAnimState: setCharacterAnim,
    updateAnimation: updateCharacterAnimation,
    releaseClips: releaseCharacterClips,
    getFootstepSample,
  } = useCharacterModel(characterOverride);
  const restPoseOnly = characterModel?.userData.restPoseOnly === true;
  // "Character motion: New" (runtime/player-motion.ts); the controller steps it.
  /** The canvas was rebuilt in the middle of a run: everything is there but the bodies and the guns. */
  const rejoinsRef = useRef(kept.playing !== null);
  const [playerMotion] = useState(() => kept.get("player.motion", () => new PlayerMotion()));
  playerMotion.enabled = characterMotion === "new";
  useEffect(
    () =>
      characterModel && characterOverride
        ? playerMotion.attach(characterModel, characterOverride, releaseCharacterClips, () => settleStanding(!rejoinsRef.current))
        : undefined,
    [characterModel, characterOverride, playerMotion, releaseCharacterClips],
  );
  // Animated bodies carry their own weapon pose in the hand; anything else
  // keeps the weapon alignment from the settings.
  const weaponAttachFrame = characterOverride?.weaponAttach;
  const weaponHandAttach = useMemo(
    () =>
      weaponAttachFrame && !restPoseOnly
        ? createWeaponHandAttach(weaponAttachFrame)
        : null,
    [weaponAttachFrame, restPoseOnly],
  );
  const hasWeaponAttachFrame = Boolean(weaponAttachFrame);
  const characterId = characterOverride?.id;
  const characterModelScale = characterModel?.scale.x ?? 1;
  // This gun's own model for the primary (slot A) and sidearm (slot B).
  const guns = useLoadoutGuns(loadout, presentation.phase === "playing", frozen, sunCasts, loadGunSounds);
  const gunsRef = useRef(guns);
  gunsRef.current = guns;
  // While the range stands: a rebuilt canvas, a gun from the tuning menu, moved alignment sliders.
  useEffect(() => {
    if (characterModel && characterReady) settleStanding(!rejoinsRef.current);
  }, [characterModel, characterReady]);
  useEffect(() => settleStanding(false), [guns.slotA, guns.slotB, guns.ready]);
  useEffect(requestStillStep, [weaponAlignment]);

  const weaponRef = useRef(kept.get("weapon", () => new WeaponSystem()));
  const gunPartsRef = useRef(new GunPartAnimator());
  useEffect(() => {
    const gunParts = gunPartsRef.current;
    // The loaded guns are cached across mounts: leave them at rest.
    return () => gunParts.reset();
  }, []);
  // Per-gun reload timeline: gun pose, left hand, parts and sound cues.
  const reloadChoreoRef = useRef(kept.get("weapon.reload", () => new ReloadChoreographer()));
  const drawnGunRef = useRef(new DrawnGun());
  const viewChangeRef = useRef(new ViewChange());
  const headHideRef = useRef(new HeadHide());
  const inspectRef = useRef(kept.get("weapon.inspect", () => new GunInspect()));
  /** The weapon group's place without the inspect, and the muzzle of a shot that ends one. */
  const inspectRestRef = useRef({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), muzzle: new THREE.Vector3() });
  /** The same without the run, and for a shot out of one. */
  const runRestRef = useRef({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), muzzle: new THREE.Vector3() });
  const runWallRef = useRef(new RunWall());
  const strokeInputRef = useRef<StrokeInput>({ weaponId: "kestrel", elapsedMs: 0, ms: 1 });
  useEffect(() => {
    if (!IK_DEBUG_ENABLED) return;
    // ?ikdebug: scripts read the reload frame, set the magazine and hold any plan of the gun at any time.
    const target = window as unknown as { __reloadDebug?: unknown };
    const { current: choreographer } = reloadChoreoRef;
    target.__reloadDebug = {
      frame: choreographer.frame,
      weapon: weaponRef.current,
      getPlan,
      look: () => choreographer.look,
      show: (forced: ForcedPlan | null) => {
        choreographer.forced = forced;
      },
    };
    return () => {
      delete target.__reloadDebug;
    };
  }, []);
  /** Last frame's reload pose weight: the head looks down at the gun (third person). */
  const reloadLookRef = useRef(0);
  const audioRef = useRef(sharedAudioManager);
  const controllerRef = useRef<PlayerControllerApi | null>(null);
  const mirrorGroupRef = useRef<THREE.Group>(null);
  const mirrorRef = useRef<GunMirror | null>(null);
  const [jumpPadActivatedAt, setJumpPadActivatedAt] = useState<number[]>(
    () => jumpPads.map(() => Number.NEGATIVE_INFINITY),
  );

  const weaponEquippedCallbackRef = useRef(onWeaponEquippedChange);
  const activeWeaponCallbackRef = useRef(onActiveWeaponChange);
  const sniperRechamberCallbackRef = useRef(onSniperRechamberChange);
  const aimingStateCallbackRef = useRef(onAimingStateChange);

  const lastWeaponEquippedRef = useRef<boolean | null>(null);
  const lastActiveWeaponRef = useRef<WeaponKind | null>(null);
  const lastADSRef = useRef<boolean | null>(null);
  const lastFirstPersonRef = useRef<boolean | null>(null);
  const lastScopedViewRef = useRef<boolean | null>(null);
  const rifleFireIntentRef = useRef(false);
  const rifleRunStateRef = useRef<RifleRunVisualState>("idle");
  const rifleRunStateUntilRef = useRef(0);
  const rifleRunInputGraceUntilRef = useRef(0);
  const rifleRunHeadingYawRef = useRef(spawnYaw);
  const crouchTransitionStateRef = useRef<CrouchTransitionState>("idle");
  const crouchTransitionStartedAtRef = useRef(0);
  const crouchTransitionDurationRef = useRef(0);
  const crouchTransitionUseRifleRef = useRef(false);
  const crouchTransitionPoseFromRef = useRef(0);
  const wasCrouchedRef = useKeptRef(kept, "player.wasCrouched", false);
  const movementSettingsRef = useRef<MovementProfileSettings>(movement);
  const locomotionVisualInputRef = useRef(new THREE.Vector2());
  const locomotionLocalVelocityRef = useRef(new THREE.Vector2());
  const directionChangeTrackedInputRef = useRef(new THREE.Vector2());
  const directionChangePauseUntilRef = useRef(0);
  const sprintStopRecoveryUntilRef = useRef(0);
  const skipDirectionChangeSnapRef = useRef(false);
  const unarmedWalkStateRef = useRef<UnarmedWalkVisualState>("idle");
  const unarmedWalkStateUntilRef = useRef(0);
  const stanceTrackerRef = useRef(new StanceTracker());
  const feltRef = useRef<Felt>({ gun: null, blockedBy: "noWeapon", firing: false, raise: 0 });
  const lastCharacterAnimStateRef = useRef<CharacterAnimState>("idle");

  const playerCharacterRef = useRef<THREE.Group>(null);
  // Sun-shadow flags and a blob shadow for the player's body (SunLight, BlobShadows).
  useEffect(() => {
    const root = playerCharacterRef.current;
    return root ? registerShadowCaster(root) : undefined;
  }, []);
  const backSlotARef = useRef<THREE.Group>(null);
  const backSlotBRef = useRef<THREE.Group>(null);
  const characterWeaponRef = useRef<THREE.Group>(null);
  const characterMuzzleRef = useRef<THREE.Mesh>(null);

  const tempMuzzleRef = useRef(new THREE.Vector3());
  const bulletHittableMeshesRef = useRef<THREE.Object3D[]>([]);
  const bulletHittableMeshesDirtyRef = useRef(true);
  const targetStoreRef = useRef(targetStore);
  targetStoreRef.current = targetStore;
  const [gunfire] = useState(() => kept.get("gunfire", () => new Gunfire()));
  gunfire.game = {
    getMeshes: () => bulletHittableMeshesRef.current,
    getStore: () => targetStoreRef.current,
    getHandles: () => targetVisualRegistryRef.current,
    getAudio: () => audioRef.current,
    getSkinHit: (id) => getGunLook(id, getLoadoutFinish(loadout, id))?.hitSound ?? null,
  };
  const [leavings] = useState(() => kept.get("gun.leavings", () => new GunLeavings()));
  const [punches] = useState(() => kept.get("melee", () => new Punches(gunfire)));
  playerMotion.fists = punches.melee;
  const [punchHand] = useState(() => new PunchHand());
  const [guardHands] = useState(() => new GuardHands());
  // What they do with nobody near.
  const [fistShow] = useState(() => kept.get("melee.show", () => new FistShow()));
  const [fistWays] = useState(() => new FistWays());
  guardHands.show = fistWays;
  playerMotion.punch.cue.show = fistWays.trunk;
  // The knife he has chosen for his empty hand. Without one nothing of all this runs.
  const { knife, state: knifeModel } = useMeleeKnife(loadout.melee, sunCasts);
  const knifeHolds = knife ? getMeleeHolds(knife.look.id, characterId) : null;
  const holdsKnife = knifeModel === "there" && knife !== null && knifeHolds !== null;
  const [knifeState] = useState(() => kept.get("melee.knife", () => new KnifeState()));
  const [knifeHand] = useState(() => new KnifeHand());
  const [sheathDraw] = useState(() => new SheathDraw());
  punches.melee.inEmptyHand = holdsKnife ? knife.look.id : "fists";
  playerMotion.knife = holdsKnife;
  // The aim assist of a controller looks at the same range.
  assistWorld.current = gunfire.game;
  gunfire.bullets.missRing = missRing;
  gunfire.bullets.onlyInSight = practiceMap.world === "saltern";
  const lastSniperRechamberActiveRef = useKeptRef<boolean | null>(kept, "weapon.lastBolt", null);
  /** The switch state of the last frame. */
  const lastSwitchRef = useKeptRef<WeaponSwitchState>(kept, "weapon.lastSwitch", {
    active: false,
    shownSlot: null,
    toSlot: null,
    lowered: 0,
    remainingMs: 0,
    lowerMs: 0,
    raiseMs: 0,
  });
  const lastReloadActiveRef = useKeptRef<boolean | null>(kept, "weapon.lastReload", null);
  const lastReloadWeaponKindRef = useKeptRef<WeaponKind | null>(kept, "weapon.lastReloadKind", null);
  const characterWeaponAttachBoneRef = useRef<THREE.Bone | null>(null);
  const characterHeadBoneRef = useRef<THREE.Bone | null>(null);
  const spineRef = useRef<SpineChain | null>(null);
  const characterHeadBaseQuatRef = useRef<THREE.Quaternion | null>(null);
  const tempCharacterWeaponAnchorWorldRef = useRef(new THREE.Vector3());
  const tempBoneWorldQuatRef = useRef(new THREE.Quaternion());
  const tempBackWeaponAnchorWorldRef = useRef(new THREE.Vector3());
  const tempBackWeaponAnchorQuatRef = useRef(new THREE.Quaternion());
  const characterWeaponAnchorRef = useRef<
    {
      position: THREE.Vector3;
      quaternion: THREE.Quaternion;
    } | null
  >(null);
  const characterBackBoneRef = useRef<THREE.Bone | null>(null);
  const backWeaponAttachRef = useRef<BackWeaponAttach | null>(null);
  const thighHolsterAttachRef = useRef<BackWeaponPose | null>(null);
  const stanceSkeletonRef = useRef<StanceSkeleton | null>(null);
  const ribRoomRef = useRef<RibRoom | null>(null);
  const gripFingersRef = useRef<GripFingers | null>(null);
  const gunDraw = useRef(new GunDraw()).current;
  const classicArmsRef = useRef<ClassicArms | null>(null);
  // Smoothed stance blends: pistol aim and sprint, the pistol's chest
  // twist correction, and the arm IK weights.
  const stanceBlendRef = useKeptRef(kept, "player.stanceBlend", {
    aim: 0,
    sprint: 0,
    /** First person sprint carry (eased into weapon-visuals.ts' camera-held gun). */
    fpSprint: 0,
    twist: 0,
    /** Third-person ready pose, and how much the torso and head follow the aim (not in a sprint). */
    ready: 0,
    aimFollow: 1,
    right: 0,
    left: 0,
    lastShotMs: Number.NEGATIVE_INFINITY,
    /** Last frame's displayed gun is a pistol (read by the next frame's anim request). */
    pistolHeld: false,
  });
  const backWeaponAnchorRef = useRef<
    {
      position: THREE.Vector3;
      quaternion: THREE.Quaternion;
    } | null
  >(null);
  const fpBodyRef = useRef<FirstPersonBody | null>(null);
  const [sightWindow] = useState(() => new SightWindow());
  const footstepPhaseRef = useRef<FootstepPhaseTracker>({
    cycle: 0,
    lastNormalizedTime: 0,
    clip: null,
  });
  /** Set by resetForMenu on mount; a random draw here would repeat on every render. */
  const stepsBeforeSometimesRef = useRef(0);


  // Dev (?hitboxes): place the player and read the camera, for scripted shots.
  useEffect(() => {
    if (!HITBOX_DEBUG_ENABLED) return undefined;
    const debug = hitboxDebugApi();
    debug.pose = (x: number, y: number, z: number, yaw: number, pitch = 0) => {
      controllerRef.current?.setPose(new THREE.Vector3(x, y, z), yaw, pitch);
    };
    debug.resetHp = () => targetStore.reset();
    // A bullet-stopping box, for occlusion tests; returns a remover.
    debug.wall = (x: number, y: number, z: number, w: number, h: number, d: number) => {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: "#8a8f99" }),
      );
      wall.position.set(x, y, z);
      wall.userData.bulletHittable = true;
      scene.add(wall);
      bulletHittableMeshesDirtyRef.current = true;
      return () => {
        scene.remove(wall);
        wall.geometry.dispose();
        (wall.material as THREE.Material).dispose();
        bulletHittableMeshesDirtyRef.current = true;
      };
    };
    debug.camera = () => {
      const position = camera.getWorldPosition(new THREE.Vector3());
      const direction = camera.getWorldDirection(new THREE.Vector3());
      return { position: position.toArray(), direction: direction.toArray() };
    };
    return () => {
      delete debug.pose;
      delete debug.resetHp;
      delete debug.wall;
      delete debug.camera;
    };
  }, [camera, scene, targetStore]);

  // Dev (?behaviour): what the player, the gun and the camera show after a frame.
  useEffect(() => {
    if (!BEHAVIOUR_PROBE_ENABLED) return undefined;
    const perspective = camera as THREE.PerspectiveCamera;
    const bones = [
      "Head", "Spine2", "LeftHand", "RightHand", "LeftFoot", "RightFoot",
      "LeftHandIndex3", "RightHandIndex3",
    ].map((name) => [name, findProbeBone(characterModel, name)] as const);
    const joints = characterModel && findProbeJoints(characterModel);
    const shown = (object: THREE.Object3D | null) =>
      object?.visible ? probeMatrix(object.matrixWorld) : null;
    const removers = [
      registerProbeReset("footsteps", () => {
        stepsBeforeSometimesRef.current = createSometimesStepWindow();
      }),
      registerProbeSource("player", "movement", () => {
        const player = controllerRef.current;
        return player && {
          position: player.getPosition().toArray(),
          velocity: player.getPlanarVelocity().toArray(),
          speed: player.getPlanarSpeed(),
          verticalVelocity: player.getVerticalVelocity(),
          input: player.getMoveInput().toArray(),
          grounded: player.isGrounded(),
          moving: player.isMoving(),
          crouched: player.isCrouched(),
          sprinting: player.isSprinting(),
          walking: player.isWalkPressed(),
          tier: player.getMovementTier(),
          slide: { ...player.getSlideState() },
          action: { ...player.getMovementAction() },
        };
      }),
      registerProbeSource("player", "melee", () => {
        const { active, serial, kind, weight, row, waits, hand, armed, phase, landed, strike, aim, meets, share } = punches.view;
        return active
          ? { serial, kind, weight, row, waits, hand, armed, phase, landed, meets, share, aim: aim.toArray(), struck: strike.kind, target: strike.targetId, at: strike.point.toArray() }
          : { serial };
      }),
      registerProbeSource("player", "leavings", () => leavings.probe()),
      registerProbeSource("player", "fistShow", () => {
        const { move, mirrored, serial, ms } = fistShow.view;
        return { move, mirrored, serial, ms, share: fistWays.share };
      }),
      registerProbeSource("player", "knife", () => {
        if (!knife) return undefined;
        const { root, sockets } = knife.model;
        const { doing, serial, ms, rare } = knifeState.view;
        const { sleeve, out, left: { hands: [left] } } = knifeHand;
        return {
          doing, serial, ms, rare, blow: punches.view.blow, sleeve, hand: out.hand, lights: [...out.lights], left: { at: left.at.toArray(), weight: left.weight },
          knife: shown(root), tip: sockets.tip.getWorldPosition(new THREE.Vector3()).toArray(),
        };
      }),
      registerProbeSource("player", "aim", () => {
        const player = controllerRef.current;
        return player && {
          yaw: player.getYaw(),
          aimYaw: player.getAimYaw(),
          pitch: player.getPitch(),
          bodyYaw: player.getBodyYaw(),
          headYaw: player.getHeadYawOffset(),
          lean: player.getLeanValue(),
          view: player.getViewModeLerp(),
          firstPerson: player.isFirstPerson(),
          ads: player.isADS(),
          adsBlend: player.getAdsLerp(),
        };
      }),
      registerProbeSource("player", "camera", () => ({
        position: camera.position.toArray(),
        rotation: camera.quaternion.toArray(),
        fov: perspective.fov,
        near: perspective.near,
        viewModelScale: viewModelScale.value,
      })),
      registerProbeSource("player", "weapon", () => {
        const weapon = weaponRef.current;
        const nowMs = gameNow();
        const hidden = weapon as unknown as Record<string, unknown>;
        const { slotA, slotB, activeSlot, weaponRaised } = weapon.getLoadoutState();
        return {
          id: weapon.getActiveWeaponId(),
          activeSlot,
          weaponRaised,
          ammo: [slotA.magAmmo, slotB.magAmmo],
          reload: { ...weapon.getReloadState(nowMs) },
          bolt: { ...weapon.getSniperRechamberState(nowMs) },
          switch: { ...weapon.getSwitchState(nowMs) },
          spread: weapon.getCurrentSpreadDegrees(nowMs),
          aiming: hidden.raised,
          triggerHeld: hidden.triggerHeld,
          shotIndex: hidden.shotIndex,
          burstRemaining: hidden.burstRemaining,
        };
      }),
      registerProbeSource("player", "clips", () => {
        const mixer = characterModel?.userData.__mixer as THREE.AnimationMixer | undefined;
        return mixer ? { mixerTime: mixer.time, clips: probeClips(mixer) } : null;
      }),
      registerProbeSource("player", "pose", () =>
        characterModel && {
          root: playerCharacterRef.current && probeMatrix(playerCharacterRef.current.matrixWorld),
          visible: playerCharacterRef.current?.visible,
          ...Object.fromEntries(bones.map(([name, bone]) => [name, bone && probePosition(bone)])),
        }),
      // Every bone's own turn: the clips and the motion made by code both end here.
      registerProbeSource("player", "joints", () => joints && Object.fromEntries(joints.map((bone) =>
        [bone.name, bone === joints[0] ? probeLocal(bone) : bone.quaternion.toArray()]
      ))),
      registerProbeSource("player", "motion", () => probeNumbers(playerMotion)),
      registerProbeSource("player", "gun", () => ({
        held: shown(characterWeaponRef.current),
        muzzle: characterMuzzleRef.current && probeMatrix(characterMuzzleRef.current.matrixWorld),
        backA: shown(backSlotARef.current),
        backB: shown(backSlotBRef.current),
        flash: characterMuzzleRef.current?.visible,
      })),
      // Read off the materials, so it is what the shader gets.
      registerProbeSource("player", "body", () => {
        const body = fpBodyRef.current;
        return body && {
          headHide: body.headHide.value,
          headPivot: body.headPivot.value.toArray(),
          armFade: body.armFade.value,
          visible: Object.fromEntries(body.materials.map((material, index) =>
            [`${index}-${material.name}`, material.visible]
          )),
        };
      }),
      ...([["slotA", guns.slotA], ["slotB", guns.slotB]] as const).map(([slot, gun]) =>
        registerProbeSource("gunParts", slot, () => {
          if (!gun) return null;
          const { trigger, bolt, pump, cylinder, hammer, crane, cover, things } = gun.parts;
          const mag = things.find(({ node }) => node.name === MAG) ?? null;
          const moving = { trigger, bolt, pump, cylinder, hammer, mag, crane, cover };
          return {
            id: gun.id,
            inHand: gun.hand.visible,
            finish: gun.finish.probe(gun.hand),
            look: gun.lookMotion?.probe() ?? null,
            ...Object.fromEntries(Object.entries(moving).map(([name, part]) =>
              [name, part ? probeLocal(part.node) : "none"]
            )),
          };
        })
      ),
    ];
    return () => {
      for (const remove of removers) remove();
    };
  }, [camera, characterModel, guns.slotA, guns.slotB, fistShow, fistWays, knife, knifeHand, knifeState, leavings, playerMotion, punches]);

  useEffect(() => {
    weaponEquippedCallbackRef.current = onWeaponEquippedChange;
  }, [onWeaponEquippedChange]);

  useEffect(() => {
    activeWeaponCallbackRef.current = onActiveWeaponChange;
  }, [onActiveWeaponChange]);

  useEffect(() => {
    sniperRechamberCallbackRef.current = onSniperRechamberChange;
  }, [onSniperRechamberChange]);

  useEffect(() => {
    aimingStateCallbackRef.current = onAimingStateChange;
  }, [onAimingStateChange]);

  useEffect(() => {
    if (!characterModel) {
      characterWeaponAttachBoneRef.current = null;
      characterHeadBoneRef.current = null;
      spineRef.current = null;
      characterHeadBaseQuatRef.current = null;
      characterWeaponAnchorRef.current = null;
      backWeaponAnchorRef.current = null;
      characterBackBoneRef.current = null;
      backWeaponAttachRef.current = null;
      thighHolsterAttachRef.current = null;
      stanceSkeletonRef.current = null;
      ribRoomRef.current = null;
      return;
    }

    let rightHandBone: THREE.Bone | null = null;
    let backBone: THREE.Bone | null = null;
    let headBone: THREE.Bone | null = null;
    characterModel.traverse((child) => {
      if (!(child as THREE.Bone).isBone) return;
      const bone = child as THREE.Bone;
      const normalized = normalizeBoneName(bone.name).toLowerCase();
      if (!backBone && normalized === "spine2") {
        backBone = bone;
      }
      if (
        !rightHandBone &&
        (normalized === "r_hand" ||
          normalized === "righthand" ||
          normalized === "right_hand" ||
          normalized === "hand_r" ||
          normalized === "hand.r" ||
          normalized.includes("r_hand") ||
          normalized.includes("right_hand") ||
          normalized.includes("righthand") ||
          normalized.includes("hand_r"))
      ) {
        rightHandBone = bone;
      }
      if (
        !headBone &&
        (normalized === "head" ||
          normalized === "head_end" ||
          normalized.includes("head"))
      ) {
        if (normalized === "head") {
          headBone = bone;
        } else if (!headBone) {
          headBone = bone;
        }
      }
    });

    const resolvedRightHandBone = rightHandBone as THREE.Bone | null;
    const resolvedHeadBone = headBone as THREE.Bone | null;
    // gt_rig bodies sling the holstered weapons from Spine2 (between the
    // shoulder blades).
    const resolvedBackBone = backBone as THREE.Bone | null;
    characterBackBoneRef.current = resolvedBackBone;
    backWeaponAttachRef.current = hasWeaponAttachFrame && resolvedBackBone
      ? createBackWeaponAttach(characterModel, resolvedBackBone)
      : null;
    // Stances: arm IK chains, chest and thigh (gt_rig bodies only).
    const stanceSkeleton = hasWeaponAttachFrame
      ? createStanceSkeleton(characterModel, characterId)
      : null;
    stanceSkeletonRef.current = stanceSkeleton;
    ribRoomRef.current = stanceSkeleton && new RibRoom(characterModel);
    gripFingersRef.current = stanceSkeleton && new GripFingers(characterModel, stanceSkeleton.grips);
    classicArmsRef.current = stanceSkeleton && new ClassicArms(characterModel, stanceSkeleton);
    thighHolsterAttachRef.current = stanceSkeleton?.thigh
      ? createThighHolsterAttach(characterModel, stanceSkeleton.thigh)
      : null;
    if (stanceSkeleton && (!stanceSkeleton.right || !stanceSkeleton.left)) {
      console.warn("[Character] Arm bones for the weapon stances not found");
    }
    characterWeaponAttachBoneRef.current = resolvedRightHandBone;
    characterHeadBoneRef.current = resolvedHeadBone;
    spineRef.current = createSpineChain(characterModel);
    if (resolvedHeadBone) {
      characterHeadBaseQuatRef.current = resolvedHeadBone.quaternion.clone();
    } else {
      characterHeadBaseQuatRef.current = null;
    }
    if (!resolvedRightHandBone) {
      console.warn(
        "[Character] Could not find right-hand bone for weapon attach",
      );
    }
  }, [characterId, characterModel, hasWeaponAttachFrame]);

  // True first-person body (runtime/fp-body.ts): solid body, head hidden in
  // the colour pass only.
  useEffect(() => {
    if (!characterModel) {
      fpBodyRef.current = null;
      return;
    }
    const body = createFirstPersonBody(characterModel);
    fpBodyRef.current = body;
    return () => {
      if (body) disposeFirstPersonBody(body);
      fpBodyRef.current = null;
    };
  }, [characterModel]);

  // After the effect above, which gives the body its shaders. Behind the menu usePlayPreparation does it.
  const inMenu = presentation.phase === "menu";
  useCharacterReadiness(inMenu ? null : characterModel, sunCasts);
  useSkeletonRelease(characterModel);

  // The body always has the shaders of every outfit, so a change compiles nothing.
  const wornRef = useRef<Promise<unknown> | null>(null);
  useEffect(() => {
    wornRef.current = fpBodyRef.current?.suit.wear(suit, gl).then(() => {
      if (characterModel) sheathRef.current?.fit(characterModel);
      requestStillStep();
    }) ?? null;
  }, [characterModel, gl, suit]);

  // Laid on him as he is dressed: again after every change of clothes, above.
  const sheath = knife?.sheath ?? null;
  const sheathRef = useRef(sheath);
  sheathRef.current = sheath;
  useEffect(() => {
    sightWindow.worn = sheath?.materials ?? null;
    if (characterModel) sheath?.fit(characterModel);
  }, [characterModel, sheath, sightWindow]);

  // After the effect above, which gives the body its clothes.
  usePlayPreparation({
    inMenu,
    guns,
    loadout,
    model: characterModel,
    modelReady: characterIsPicked,
    suit,
    worn: wornRef,
    shadows: sunCasts,
  });

  useEffect(() => {
    audioRef.current.setVolumes(audioVolumes);
  }, [audioVolumes]);

  useEffect(() => {
    setJumpPadActivatedAt(jumpPads.map(() => Number.NEGATIVE_INFINITY));
  }, [jumpPads, spawnPosition]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      // They wait with the range and go on with it.
      if (kept.playing) return;
      audio.cancelReload();
      audio.stopReloadCues();
      audio.cancelSniperShelling();
      audio.endGunRun(true);
    };
  }, [kept]);

  // Each gun's own sounds: the loadout's two sets, and the hits of their skins. Play waits for them, so the
  // first shot is never heard with another sound; a gun picked in play waits in useLoadoutGuns. On a phone the menu
  // comes before them, 2 seconds earlier for it.
  const soundsLoad = !isPhone || (booted && guns.ready);
  const primaryLook = getGunLook(loadout.primary, getLoadoutFinish(loadout, loadout.primary));
  const sidearmLook = getGunLook(loadout.sidearm, getLoadoutFinish(loadout, loadout.sidearm));
  const primarySounds = primaryLook?.sounds ?? null;
  const sidearmSounds = sidearmLook?.sounds ?? null;
  const primaryHit = primaryLook?.hitSound ?? null;
  const sidearmHit = sidearmLook?.hitSound ?? null;
  const knifeLook = getMeleeLook(loadout.melee);
  useEffect(() => {
    const { current: audio } = audioRef;
    const letGo = holdPlay();
    if (soundsLoad) {
      void Promise.all([
        audio.preloadGunSounds([loadout.primary, loadout.sidearm], [primarySounds, sidearmSounds]),
        audio.preloadSkinHits([primaryHit, sidearmHit].filter((id) => id !== null)),
        audio.preloadKnife(knifeLook?.id ?? null),
      ]).finally(letGo);
    }
    return letGo;
  }, [loadout.primary, loadout.sidearm, primarySounds, sidearmSounds, primaryHit, sidearmHit, knifeLook, soundsLoad]);
  // A gun is heard as it is seen: not before its new model is in the picture.
  useLayoutEffect(() => {
    for (const gun of [guns.slotA, guns.slotB]) if (gun) audioRef.current.setGunLook(gun.id, gun.look?.sounds ?? null);
  }, [guns.slotA, guns.slotB]);

  useEffect(() => {
    movementSettingsRef.current = movement;
  }, [movement]);

  const loadoutRef = useRef(loadout);

  useEffect(() => {
    onCriticalAssetsReadyChange?.(characterReady && guns.ready);
  }, [characterReady, onCriticalAssetsReadyChange, guns.ready]);

  /** Puts another gun in the hands. The key of the gun already there cuts nothing, so its sounds go on. */
  const switchGun = useCallback((change: (weapon: WeaponSystem, nowMs: number) => boolean) => {
    const weapon = weaponRef.current;
    const nowMs = gameNow();
    const boltOpen = weapon.getSniperRechamberState(nowMs).active;
    if (!change(weapon, nowMs)) return;
    audioRef.current.cancelReload();
    audioRef.current.stopReloadCues();
    audioRef.current.cancelSniperShelling();
    audioRef.current.endGunRun(boltOpen);
    audioRef.current.letGunSoundsGo();
  }, []);

  const handleAction = useCallback(
    (action: string) => {
      const weapon = weaponRef.current;
      if (action === "equipRifle" || action === "equipSniper" || action === "unarm" || action === "otherGun") {
        if (runKeys.current.otherGun()) return;
        switchGun((guns, nowMs) => {
          if (action === "unarm") return guns.unarm(nowMs);
          if (action !== "otherGun") return guns.setActiveSlot(action === "equipRifle" ? "slotA" : "slotB", nowMs);
          // With empty hands, or on the way there, the last one.
          const { toSlot } = guns.getSwitchState(nowMs);
          const slot = toSlot === null ? guns.getLoadoutState().activeSlot : toSlot === "slotA" ? "slotB" : "slotA";
          return guns.setActiveSlot(slot, nowMs);
        });
        return;
      }
      if (action === "reload") {
        weapon.beginReload(gameNow());
        return;
      }
      if (action === "melee") {
        punches.press(gameNow());
        return;
      }
      if (action === "inspect") {
        inspectRef.current.ask();
        knifeState.ask();
        fistShow.ask(gameNow());
        return;
      }
      if (action === "reset") {
        if (runKeys.current.again()) return;
        targetStore.reset();
      }
    },
    [fistShow, knifeState, punches, switchGun, targetStore],
  );

  /** In the menu nothing steps: the first picture of the HUD has to find the new guns and full magazines there. */
  const showGunsAhead = useCallback(() => {
    const weapon = weaponRef.current;
    const nowMs = gameNow();
    publishLoadoutHud(
      weapon.getLoadoutState(), weapon.getSwitchState(nowMs), weapon.getReloadState(nowMs), "stand", false, nowMs,
    );
    showCrosshairAhead(weapon.getRaisedWeaponId());
  }, []);

  useEffect(() => {
    loadoutRef.current = loadout;
    const weapon = weaponRef.current;
    const loadoutState = weapon.getLoadoutState();
    if (!loadoutState.slotA.hasWeapon && !loadoutState.slotB.hasWeapon) {
      return;
    }
    // The gun rack has already put its gun in the hands (takeInHand).
    if (loadoutState.slotA.weaponId !== loadout.primary) {
      weapon.equipSlotWithWeapon("slotA", loadout.primary, { infiniteReserveAmmo: true });
    }
    if (loadoutState.slotB.weaponId !== loadout.sidearm) {
      weapon.equipSlotWithWeapon("slotB", loadout.sidearm, { infiniteReserveAmmo: true });
    }
    if (getSession().phase === "menu") showGunsAhead();
  }, [loadout, showGunsAhead]);

  const handleTriggerChange = useCallback((firing: boolean) => {
    const nowMs = gameNow();
    if (firing && isTriggerClosed(nowMs)) return;
    // Empty hands, or hands on the way there: the fire button is the fists'.
    const fists = weaponRef.current.getSwitchState(nowMs).toSlot === null;
    if (fists || !firing) punches.fire(firing, nowMs);
    if (fists && firing) return;
    rifleFireIntentRef.current = firing;
    if (firing) {
      weaponRef.current.pressTrigger(nowMs);
    } else {
      weaponRef.current.releaseTrigger();
    }
  }, [punches]);

  const handleAimPress = useCallback((down: boolean) => {
    const nowMs = gameNow();
    // With a gun in the hands, or on the way there, the button is its sight's.
    if (down && weaponRef.current.getSwitchState(nowMs).toSlot !== null) return false;
    punches.fire(down, nowMs, "heavy");
    return down;
  }, [punches]);

  const handleTriggerCancel = useCallback(() => {
    rifleFireIntentRef.current = false;
    weaponRef.current.cancelTrigger();
    punches.drop(gameNow());
  }, [punches]);

  const handleUserGesture = useCallback(() => {
    audioRef.current.ensureStarted();
  }, []);

  const handleGetWeaponEquipped = useCallback(() => {
    return weaponRef.current.isEquipped();
  }, []);

  const handleGetActiveWeapon = useCallback(() => {
    return weaponRef.current.getActiveWeapon();
  }, []);

  const handleGetActiveGun = useCallback(() => {
    const id = weaponRef.current.getActiveWeaponId();
    return id ? getWeapon(id) : null;
  }, []);

  const handleGetActiveSight = useCallback(() => {
    const id = weaponRef.current.getActiveWeaponId();
    return id ? getLoadoutSight(loadoutRef.current, id) : "irons";
  }, []);

  const handleGetIsAimBlocked = useCallback(() => {
    const nowMs = gameNow();
    const weapon = weaponRef.current;
    // The aim comes back up at the very end of a reload, a frame early, so a
    // held aim (and a buffered click) is exact once the gun can fire.
    const raiseMs = handleGetActiveGun()?.raiseMs ?? 0;
    return weapon.getReloadState(nowMs).remainingMs > raiseMs + 20 ||
      weapon.getSwitchState(nowMs).active ||
      // The left hand is out for a punch, or has to finish the reload it left for one.
      punches.holdsGun(nowMs) || weapon.isReloadWaiting();
  }, [handleGetActiveGun, punches]);

  // (A finger's tapped aim goes down for both and stays there.)
  const handleGetIsReloading = useCallback(() => {
    const nowMs = gameNow();
    return weaponRef.current.isReloading(nowMs) || punches.holdsGun(nowMs);
  }, [punches]);

  const targetBlockers = useTargetBlockers(targetStore);

  usePlayerFrame(() => mirrorRef.current?.off());
  const realController = usePlayerController({
    kept,
    collisionRects: practiceMap.collisionRects,
    collisionCircles: targetBlockers,
    blockingVolumes: practiceMap.blockingVolumes,
    jumpPads: practiceMap.jumpPads,
    worldBounds: practiceMap.playerBounds ?? practiceMap.worldBounds,
    spawnPosition,
    groundLevelY: spawnPosition[1],
    walkableSurfaces: practiceMap.walkableSurfaces,
    spawnYaw,
    spawnPitch,
    sensitivity,
    keys,
    fov,
    inputEnabled: presentation.inputEnabled,
    gameplayInputEnabled,
    cameraEnabled: presentation.phase === "playing",
    onAction: handleAction,
    onTriggerChange: handleTriggerChange,
    onTriggerCancel: handleTriggerCancel,
    onAimPress: handleAimPress,
    onUserGesture: handleUserGesture,
    getWeaponEquipped: handleGetWeaponEquipped,
    getActiveWeapon: handleGetActiveWeapon,
    getActiveGun: handleGetActiveGun,
    getActiveSight: handleGetActiveSight,
    getIsAimBlocked: handleGetIsAimBlocked,
    getIsReloading: handleGetIsReloading,
    motion: playerMotion,
  });

  controllerRef.current = realController;
  // Everything of the player's picture is worked out for his twin if the gun is in the left hand (runtime/gun-side.ts).
  const controller = gunHand === "left" ? twinOf(realController) : realController;

  const resetForMenu = useCallback(() => {
    audioRef.current.stopRange();
    audioRef.current.letGunSoundsGo();
    weaponRef.current.reset();
    controllerRef.current?.setPose(
      spawnPositionVector,
      spawnYaw,
      spawnPitch,
    );
    gunfire.clear();
    leavings.clear();
    punches.reset();
    punchHand.reset();
    guardHands.reset();
    fistShow.reset();
    fistWays.reset();
    knifeState.reset();
    knifeHand.reset();
    sheathDraw.reset();
    _knifeBody.stance.reset();
    playerMotion.punch.reset();
    shotVisuals.clear(gameNow());
    lastActiveWeaponRef.current = "rifle";
    lastADSRef.current = false;
    lastFirstPersonRef.current = false;
    lastSniperRechamberActiveRef.current = false;
    lastReloadActiveRef.current = false;
    lastReloadWeaponKindRef.current = null;
    reloadChoreoRef.current.reset();
    inspectRef.current.stop();
    // No hold or carry of the last run is eased out in the first frames of the next.
    viewChangeRef.current.forget();
    Object.assign(stanceBlendRef.current, {
      aim: 0, sprint: 0, fpSprint: 0, twist: 0, ready: 0, aimFollow: 1,
      lastShotMs: Number.NEGATIVE_INFINITY, pistolHeld: false,
    });
    playerMotion.pistol = playerMotion.empty = false;
    reloadLookRef.current = 0;
    bulletHittableMeshesRef.current = [];
    bulletHittableMeshesDirtyRef.current = true;
    rifleFireIntentRef.current = false;
    rifleRunStateRef.current = "idle";
    rifleRunStateUntilRef.current = 0;
    rifleRunInputGraceUntilRef.current = 0;
    rifleRunHeadingYawRef.current = spawnYaw;
    crouchTransitionStateRef.current = "idle";
    crouchTransitionStartedAtRef.current = 0;
    crouchTransitionDurationRef.current = 0;
    crouchTransitionUseRifleRef.current = false;
    crouchTransitionPoseFromRef.current = 0;
    wasCrouchedRef.current = false;
    locomotionVisualInputRef.current.set(0, 0);
    locomotionLocalVelocityRef.current.set(0, 0);
    directionChangeTrackedInputRef.current.set(0, 0);
    directionChangePauseUntilRef.current = 0;
    sprintStopRecoveryUntilRef.current = 0;
    skipDirectionChangeSnapRef.current = false;
    unarmedWalkStateRef.current = "idle";
    unarmedWalkStateUntilRef.current = 0;
    footstepPhaseRef.current = {
      cycle: 0,
      lastNormalizedTime: 0,
      clip: null,
    };
    stepsBeforeSometimesRef.current = createSometimesStepWindow();
    lastCharacterAnimStateRef.current = "idle";
    controllerRef.current?.setRunFacing("off");
    activeWeaponCallbackRef.current("rifle");
    sniperRechamberCallbackRef.current({
      active: false,
      progress: 1,
      remainingMs: 0,
    });
    aimingStateCallbackRef.current({
      ads: false,
      firstPerson: false,
      scoped: false,
    });
    weaponRef.current.equipSlotWithWeapon("slotA", loadoutRef.current.primary, {
      infiniteReserveAmmo: true,
    });
    weaponRef.current.equipSlotWithWeapon("slotB", loadoutRef.current.sidearm, {
      infiniteReserveAmmo: true,
    });
    weaponRef.current.setActiveSlot("slotA");
    showGunsAhead();
    // Every start is with empty hands (hud/GunPrompt.tsx says how to get a gun), only a challenge begins with its own.
    const { phase, gun } = getRun();
    const inRun = phase === "countdown" && gun !== null;
    if (inRun) weaponRef.current.setActiveSlot(WEAPON_SLOT[getWeapon(gun).slot]);
    else weaponRef.current.unarm(gameNow());
    weaponRef.current.finishSwitch(gameNow());
    showGunsAhead();
    lastWeaponEquippedRef.current = inRun;
    weaponEquippedCallbackRef.current(inRun);
    setJumpPadActivatedAt(jumpPads.map(() => Number.NEGATIVE_INFINITY));
  }, [
    leavings,
    fistShow,
    fistWays,
    gunfire,
    jumpPads,
    guardHands,
    knifeHand,
    sheathDraw,
    knifeState,
    lastReloadActiveRef,
    lastReloadWeaponKindRef,
    lastSniperRechamberActiveRef,
    playerMotion,
    punchHand,
    punches,
    showGunsAhead,
    spawnPitch,
    spawnPositionVector,
    spawnYaw,
    stanceBlendRef,
    wasCrouchedRef,
  ]);

  useEffect(() => {
    if (kept.playing === practiceMap.id) stepsBeforeSometimesRef.current = createSometimesStepWindow();
    else resetForMenu();
  }, [kept, practiceMap.id, resetForMenu]);

  useImperativeHandle(ref, () => ({
    requestPointerLock: () =>
      controllerRef.current?.requestPointerLock() ?? Promise.resolve(false),
    releasePointerLock: () => {
      controllerRef.current?.releasePointerLock();
    },
    resetForMenu,
    getPlayerPosition: () => controllerRef.current?.getPosition() ?? null,
    getMover: () => controllerRef.current?.getMover() ?? null,
    teleportPlayer: (position, yaw, pitch) => {
      controllerRef.current?.teleport(position, yaw, pitch);
    },
    takeInHand: (slot, gunId) => {
      switchGun((weapon, nowMs) =>
        gunId
          ? weapon.takeInHand(slot, gunId, nowMs, { infiniteReserveAmmo: true })
          : weapon.setActiveSlot(slot, nowMs));
      settleStanding(false);
    },
    readyGuns: (slot) => {
      gunfire.clear();
      fistShow.reset();
      handleTriggerCancel();
      switchGun((weapon, nowMs) => {
        const wasEmpty = weapon.getSwitchState(nowMs).toSlot === null;
        weapon.equipSlotWithWeapon("slotA", loadoutRef.current.primary, { infiniteReserveAmmo: true });
        weapon.equipSlotWithWeapon("slotB", loadoutRef.current.sidearm, { infiniteReserveAmmo: true });
        weapon.setActiveSlot(slot, nowMs);
        // A challenge never begins with empty hands.
        if (wasEmpty) weapon.finishSwitch(nowMs);
        return true;
      });
    },
    isGunUp: (slot) => {
      const { active, toSlot } = weaponRef.current.getSwitchState(gameNow());
      return !active && toSlot === slot;
    },
    cancelTrigger: handleTriggerCancel,
    getSlotInHand: () => weaponRef.current.getSwitchState(gameNow()).toSlot,
  }), [fistShow, gunfire, handleTriggerCancel, resetForMenu, switchGun]);

  usePlayerFrame((_, delta, live) => {
    const clampedDelta = live ? Math.min(delta, 1 / 20) : stillStep.hands;
    swapCamera(camera, playerMotion.eyeSpot);
    punchHand.undo();
    guardHands.undo(playerMotion.posing);
    knifeHand.undo();
    playerMotion.finishPunch(clampedDelta);
    const nowMs = gameNow();
    const weapon = weaponRef.current;
    const audio = audioRef.current;
    // A gun is not up before its model is there. One that failed to load is not waited for.
    kept.playing = getSession().phase === "playing" ? practiceMap.id : null;
    if (rejoinsRef.current && live && guns.ready) rejoinsRef.current = false;
    if (presentation.phase === "playing" && !rejoinsRef.current) {
      if (guns.slotA || !guns.ready) weapon.waitForModel("slotA", guns.slotA?.id ?? null, nowMs);
      if (guns.slotB || !guns.ready) weapon.waitForModel("slotB", guns.slotB?.id ?? null, nowMs);
      // Taken in hand while the range stands: up at once, there is no time to draw it.
      if (!live && stillStep.hands > 0 && guns.ready) weapon.finishSwitch(nowMs);
    }
    // The tuning menu.
    if (import.meta.env.DEV) targetStore.setFullHealth(TARGET_RULES.health);
    audio.updateGunSounds(rifleFireIntentRef.current);
    const activeWeaponKind = weapon.getActiveWeapon();
    const movementSettings = movementSettingsRef.current;
    const rifleWalkSpeedScale = Math.max(
      0.2,
      movementSettings.rifleWalkSpeedScale,
    );
    const rifleJogSpeedScale = Math.max(
      0.2,
      movementSettings.rifleJogSpeedScale,
    );
    const rifleRunSpeedScale = Math.max(
      0.2,
      movementSettings.rifleRunSpeedScale,
    );
    const crouchSpeedScale = THREE.MathUtils.clamp(
      movementSettings.crouchSpeedScale,
      0.2,
      1.2,
    );
    const sniperRechamber = weapon.getSniperRechamberState(nowMs);
    const previousSniperRechamberActive = lastSniperRechamberActiveRef.current;
    if (sniperRechamber.active && !previousSniperRechamberActive && lastSwitchRef.current.active) {
      // The gun is back up after a switch that cut its bolt cycle.
      audio.resumeBolt(weapon.getActiveWeaponId(), weapon.getBoltElapsedMs(nowMs));
    }
    if (previousSniperRechamberActive !== sniperRechamber.active) {
      lastSniperRechamberActiveRef.current = sniperRechamber.active;
      sniperRechamberCallbackRef.current(sniperRechamber);
      // A gun with its own sound set plays its own bolt with each shot.
      if (
        !previousSniperRechamberActive &&
        sniperRechamber.active &&
        activeWeaponKind === "sniper" &&
        !audio.hasGunSoundSet(weapon.getActiveWeaponId())
      ) {
        audio.playSniperShelling();
      } else if (
        previousSniperRechamberActive &&
        (!sniperRechamber.active || activeWeaponKind !== "sniper")
      ) {
        audio.cancelSniperShelling();
      }
    }

    const grounded = controller.isGrounded();
    const playerPosition = controller.getPosition();
    const moving = controller.isMoving() && grounded;
    const mover = controller.getMover();
    const sprinting = controller.isSprinting();
    const sprintPressed = controller.isSprintPressed();
    const walkPressed = controller.isWalkPressed();
    const movementTier = controller.getMovementTier();
    const crouched = controller.isCrouched();
    const weaponEquipped = weapon.isEquipped();
    const weaponReload = weapon.getReloadState(nowMs);
    const reloadVisible = weaponReload.active &&
      weaponReload.weaponKind !== null &&
      weaponEquipped &&
      activeWeaponKind === weaponReload.weaponKind;
    const reloadDurationSeconds = reloadVisible
      ? resolveStateDurationSeconds(
        weaponReload.progress,
        weaponReload.remainingMs,
      )
      : undefined;
    const previousReloadActive = lastReloadActiveRef.current;
    const previousReloadWeaponKind = lastReloadWeaponKindRef.current;
    if (
      reloadVisible &&
      weaponReload.weaponKind &&
      (!previousReloadActive ||
        previousReloadWeaponKind !== weaponReload.weaponKind)
    ) {
      audio.endGunRun(weaponReload.empty);
      audio.playReload(
        weaponReload.weaponKind,
        reloadDurationSeconds,
        weaponReload.weaponId ?? undefined,
      );
    } else if (previousReloadActive && !reloadVisible) {
      audio.cancelReload();
    }
    lastReloadActiveRef.current = reloadVisible;
    lastReloadWeaponKindRef.current = reloadVisible
      ? weaponReload.weaponKind
      : null;
    const adsActive = controller.isADS();
    const firstPerson = controller.isFirstPerson();
    const moveInput = controller.getMoveInput();
    const planarVelocity = controller.getPlanarVelocity();
    const planarSpeed = controller.getPlanarSpeed();
    const slideState = controller.getSlideState();
    const movementAction = controller.getMovementAction();
    const movementActionClip = MOVEMENT_ACTION_CLIPS[movementAction.kind];
    const slideMotionActive = isSlideMotionActive(slideState);
    const slidePoseBlend = resolveSlidePoseBlend(slideState);
    // The slide clip leans and drops the body itself; the procedural back
    // lean and drop are only for clip sets without one.
    const proceduralSlideBlend = movementActionClip === "rifleSlide" ? 0 : slidePoseBlend;
    const localPlanarVelocity = resolveLocalPlanarVector(
      locomotionLocalVelocityRef.current,
      planarVelocity.x,
      planarVelocity.y,
      controller.getAimYaw(),
    );
    const moveX = moveInput.x;
    const moveY = moveInput.y;
    const meaningfulDirectionInput =
      moveX * moveX + moveY * moveY >=
        DIRECTION_CHANGE_MIN_INPUT_LENGTH * DIRECTION_CHANGE_MIN_INPUT_LENGTH;
    const hasDirectionalInput = Math.abs(moveX) > 0.05 ||
      Math.abs(moveY) > 0.05;
    const movementActive = grounded && (moving || hasDirectionalInput);
    const isWeaponHoldEquipped = weaponEquipped;
    const previousRunState = rifleRunStateRef.current;
    const previousCrouched = wasCrouchedRef.current;
    const crouchEntered = crouched && !previousCrouched;
    const crouchExited = !crouched && previousCrouched;
    wasCrouchedRef.current = crouched;
    let landed = false;
    let jumpPadLaunchIndex = -1;
    const { items: moveEvents, count: moveEventCount } = mover.events;
    for (let i = 0; i < moveEventCount; i += 1) {
      const event = moveEvents[i];
      if (event.type === "landed") landed = true;
      else if (event.type === "padLaunched") jumpPadLaunchIndex = event.index;
      // After a drop the same slide goes on, and so does its sound.
      else if (event.type === "slideStarted" && !event.goesOn) audio.playSlide(event.pushed, groundUnder(practiceMap.world, event.y, playerPosition.z));
      else if (event.type === "kicked") {
        audio.playWallKick(event.quality);
        shotVisuals.kickWall(mover.view.kick, event.y, nowMs);
      } else if (event.type === "jumped" && event.boosted) {
        audio.playLedgeThrow();
        countBoost();
        if (!adsActive) showBoost(event.quality === 1 ? "perfect" : "good");
      } else if (event.type === "jumped") audio.playJump(groundUnder(practiceMap.world, event.y, playerPosition.z));
      feel.moved(event);
    }
    if (presentation.phase === "playing" && live && acceptsGameInput(getSession())) publishSlideWait(mover.view.slideReady);
    if (live) {
      boostTiming.step(
        nowMs, mover.sim, boostSign && !adsActive && presentation.phase === "playing" && acceptsGameInput(getSession()),
      );
      drawBoostSign();
      if (boostTiming.missed) showBoost(boostTiming.missed);
      if (boostTiming.struck) feel.ledgeMoment();
    }
    if (mover.fellOut) controller.teleport(spawnPositionVector, spawnYaw, spawnPitch);
    if (landed) {
      audio.playLanding(groundUnder(practiceMap.world, playerPosition.y, playerPosition.z));
    } else if (!grounded) {
      if (jumpPadLaunchIndex !== -1) {
        audio.playJumpPadLaunch();
        setJumpPadActivatedAt((previous) => {
          const next = previous.length === jumpPads.length
            ? [...previous]
            : jumpPads.map(() => Number.NEGATIVE_INFINITY);
          next[jumpPadLaunchIndex] = nowMs;
          return next;
        });
      }
    }

    let crouchTransitionState = crouchTransitionStateRef.current;
    let crouchTransitionStartedAt = crouchTransitionStartedAtRef.current;
    let crouchTransitionDuration = crouchTransitionDurationRef.current;
    let crouchTransitionUseRifle = crouchTransitionUseRifleRef.current;
    let crouchTransitionPoseFrom = crouchTransitionPoseFromRef.current;
    let currentCrouchPose = previousCrouched ? 1 : 0;

    if (
      crouchTransitionState !== "idle" &&
      crouchTransitionDuration > 0
    ) {
      const targetPose = resolveCrouchTransitionTargetPose(
        crouchTransitionState,
      );
      const progress = clamp01(
        (nowMs - crouchTransitionStartedAt) / crouchTransitionDuration,
      );
      currentCrouchPose = THREE.MathUtils.lerp(
        crouchTransitionPoseFrom,
        targetPose,
        progress,
      );
      if (progress >= 1) {
        crouchTransitionState = "idle";
        crouchTransitionStartedAt = 0;
        crouchTransitionDuration = 0;
        crouchTransitionPoseFrom = targetPose;
        currentCrouchPose = targetPose;
      }
    }

    if (slideMotionActive) {
      crouchTransitionState = "idle";
      crouchTransitionStartedAt = 0;
      crouchTransitionDuration = 0;
      crouchTransitionUseRifle = weaponEquipped;
      crouchTransitionPoseFrom = 1;
      currentCrouchPose = 1;
    }

    const startCrouchTransition = (
      nextState: Exclude<CrouchTransitionState, "idle">,
      fromPose: number,
    ) => {
      const targetPose = resolveCrouchTransitionTargetPose(nextState);
      const remainingDistance = Math.abs(targetPose - fromPose);
      if (remainingDistance <= 0.001) {
        crouchTransitionState = "idle";
        crouchTransitionStartedAt = 0;
        crouchTransitionDuration = 0;
        crouchTransitionPoseFrom = targetPose;
        currentCrouchPose = targetPose;
        return;
      }
      crouchTransitionState = nextState;
      crouchTransitionUseRifle = weaponEquipped;
      crouchTransitionStartedAt = nowMs;
      crouchTransitionDuration = (
        nextState === "enter"
          ? CROUCH_ENTER_TRANSITION_MS
          : CROUCH_TRANSITION_MS
      ) * remainingDistance;
      crouchTransitionPoseFrom = fromPose;
      currentCrouchPose = fromPose;
    };

    const crouchKeyStillHeld = controller.isCrouchKeyHeld();
    const suppressCrouchExit =
      crouchExited && crouchKeyStillHeld;
    if (!slideMotionActive && (crouchEntered || crouchExited) && !suppressCrouchExit) {
      const requestedState: Exclude<CrouchTransitionState, "idle"> =
        crouchEntered ? "enter" : "exit";
      const requestedPose = resolveCrouchTransitionTargetPose(requestedState);
      if (Math.abs(currentCrouchPose - requestedPose) <= 0.001) {
        crouchTransitionState = "idle";
        crouchTransitionStartedAt = 0;
        crouchTransitionDuration = 0;
        crouchTransitionPoseFrom = requestedPose;
      } else if (
        crouchTransitionState === "idle" ||
        crouchTransitionState !== requestedState
      ) {
        startCrouchTransition(requestedState, currentCrouchPose);
        if (requestedState === "enter") {
          audio.playCrouchEnter();
        }
      }
    }
    crouchTransitionStateRef.current = crouchTransitionState;
    crouchTransitionStartedAtRef.current = crouchTransitionStartedAt;
    crouchTransitionDurationRef.current = crouchTransitionDuration;
    crouchTransitionUseRifleRef.current = crouchTransitionUseRifle;
    crouchTransitionPoseFromRef.current = crouchTransitionPoseFrom;

    const fireInputHeld = rifleFireIntentRef.current;
    const preUpdateFireState = weapon.getFireState(nowMs);
    const fireAnimationIntent = fireInputHeld &&
      preUpdateFireState.reason === "none";
    const firePrepIntent = isWeaponHoldEquipped &&
      !adsActive &&
      !crouched &&
      fireAnimationIntent;
    const firePrepVisual = firePrepIntent && !movementActive;
    const crouchAimCompositeActive = isWeaponHoldEquipped &&
      fireAnimationIntent &&
      !adsActive &&
      (crouched || crouchTransitionState !== "idle");
    const movementHeadingYaw = resolveMovementHeadingYaw(
      controller.getAimYaw(),
      moveX,
      moveY,
      rifleRunHeadingYawRef.current,
    );

    let runState: RifleRunVisualState;
    let unarmedWalkState = unarmedWalkStateRef.current;
    let unarmedWalkUntil = unarmedWalkStateUntilRef.current;

    if (!isWeaponHoldEquipped || adsActive || crouched) {
      runState = "idle";
      rifleRunStateRef.current = "idle";
      rifleRunStateUntilRef.current = 0;
      rifleRunInputGraceUntilRef.current = 0;
      rifleRunHeadingYawRef.current = controller.getBodyYaw();
      if (!isWeaponHoldEquipped && !crouched) {
        if (!movementActive) {
          if (
            unarmedWalkState === "start" ||
            unarmedWalkState === "moving"
          ) {
            unarmedWalkState = "stop";
            unarmedWalkUntil = nowMs + UNARMED_WALK_STOP_MS;
          } else if (
            unarmedWalkState === "stop" &&
            nowMs >= unarmedWalkUntil
          ) {
            unarmedWalkState = "idle";
            unarmedWalkUntil = 0;
          }
        } else if (
          unarmedWalkState === "idle" ||
          unarmedWalkState === "stop"
        ) {
          unarmedWalkState = "start";
          unarmedWalkUntil = nowMs + UNARMED_WALK_START_MS;
        } else if (
          unarmedWalkState === "start" &&
          nowMs >= unarmedWalkUntil
        ) {
          unarmedWalkState = "moving";
          unarmedWalkUntil = 0;
        }
      } else {
        unarmedWalkState = "idle";
        unarmedWalkUntil = 0;
      }

      rifleRunStateRef.current = "idle";
      rifleRunStateUntilRef.current = 0;
    } else {
      let nextRunState = rifleRunStateRef.current;
      let runStateUntil = rifleRunStateUntilRef.current;
      const runInputActive = shouldUseRifleRunInput(
        movementActive,
        sprintPressed,
        moveX,
        moveY,
      ) && !firePrepIntent;
      if (runInputActive) {
        rifleRunInputGraceUntilRef.current = nowMs + RIFLE_RUN_INPUT_GRACE_MS;
      }
      const runInputAllowed = !firePrepIntent &&
        (
          runInputActive ||
          (
            nextRunState !== "idle" &&
            nowMs < rifleRunInputGraceUntilRef.current
          )
        );
      const runStartDurationMs = RIFLE_RUN_START_MS;
      const runStopDurationMs = RIFLE_RUN_STOP_MS;
      const neutralSprintStopEligible = !slideState.active &&
        !hasDirectionalInput &&
        planarSpeed <= RIFLE_NEUTRAL_SPRINT_STOP_SPEED;

      if (!runInputAllowed) {
        if (
          nextRunState === "start" ||
          nextRunState === "running"
        ) {
          if (neutralSprintStopEligible) {
            nextRunState = "stop";
            runStateUntil = nowMs + runStopDurationMs;
          } else if (hasDirectionalInput) {
            nextRunState = "idle";
            runStateUntil = 0;
          } else if (nextRunState === "start" && nowMs >= runStateUntil) {
            nextRunState = "running";
            runStateUntil = 0;
          }
        } else if (nextRunState === "stop" && nowMs >= runStateUntil) {
          nextRunState = "idle";
          runStateUntil = 0;
        }
      } else if (nextRunState === "idle") {
        nextRunState = "start";
        runStateUntil = nowMs + runStartDurationMs;
        rifleRunHeadingYawRef.current = movementHeadingYaw;
      } else if (
        nextRunState === "start" &&
        nowMs >= runStateUntil
      ) {
        nextRunState = "running";
        runStateUntil = 0;
      } else if (
        nextRunState === "stop" &&
        nowMs >= runStateUntil &&
        runInputActive
      ) {
        nextRunState = "start";
        runStateUntil = nowMs + runStartDurationMs;
        rifleRunHeadingYawRef.current = movementHeadingYaw;
      }

      if (nextRunState === "running" && movementActive) {
        rifleRunHeadingYawRef.current = movementHeadingYaw;
      }

      if (nextRunState === "stop" && nowMs >= runStateUntil) {
        nextRunState = "idle";
        runStateUntil = 0;
      }

      runState = nextRunState;
      rifleRunStateRef.current = nextRunState;
      rifleRunStateUntilRef.current = runStateUntil;

      unarmedWalkState = "idle";
      unarmedWalkUntil = 0;
    }

    unarmedWalkStateRef.current = unarmedWalkState;
    unarmedWalkStateUntilRef.current = unarmedWalkUntil;
    const runFacingPhase: RunFacingPhase = runState === "start" ||
        runState === "running" ||
        runState === "stop"
      ? runState
      : "off";
    if (runFacingPhase === "off") {
      controller.setRunFacing("off");
    } else {
      controller.setRunFacing(runFacingPhase, rifleRunHeadingYawRef.current);
    }

    let sprintStopRecoveryUntil = sprintStopRecoveryUntilRef.current;
    if (previousRunState === "stop" && runState === "idle") {
      sprintStopRecoveryUntil = nowMs + SPRINT_STOP_RECOVERY_MS;
    }

    let directionChangePauseUntil = directionChangePauseUntilRef.current;
    let skipDirectionChangeSnap = skipDirectionChangeSnapRef.current;
    const trackedDirectionInput = directionChangeTrackedInputRef.current;
    const standingRifleDirectionPauseEligible =
      isStandingRifleDirectionPauseEligible(
        grounded,
        moving,
        hasDirectionalInput,
        meaningfulDirectionInput,
        isWeaponHoldEquipped,
        adsActive,
        crouched,
        crouchTransitionState,
        firePrepIntent,
        runState,
      );
    const directionChangePauseWasActive = directionChangePauseUntil > nowMs;
    const phase2RecoveryActive = nowMs < sprintStopRecoveryUntil;

    if (!standingRifleDirectionPauseEligible) {
      trackedDirectionInput.set(0, 0);
      directionChangePauseUntil = 0;
      sprintStopRecoveryUntil = 0;
      skipDirectionChangeSnap = false;
    } else {
      if (!directionChangePauseWasActive && directionChangePauseUntil > 0) {
        directionChangePauseUntil = 0;
        skipDirectionChangeSnap = true;
      }

      if (meaningfulDirectionInput) {
        if (directionChangePauseWasActive || phase2RecoveryActive) {
          trackedDirectionInput.set(moveX, moveY);
        } else if (trackedDirectionInput.lengthSq() > 0.0001) {
          const angleDelta = computeInputAngleDelta(
            trackedDirectionInput,
            moveInput,
          );
          trackedDirectionInput.set(moveX, moveY);
          if (angleDelta > DIRECTION_CHANGE_THRESHOLD_RAD) {
            directionChangePauseUntil = nowMs + DIRECTION_CHANGE_PAUSE_MS;
            skipDirectionChangeSnap = false;
          }
        } else {
          trackedDirectionInput.set(moveX, moveY);
        }
      } else {
        trackedDirectionInput.set(0, 0);
      }
    }

    const directionChangePauseActive = standingRifleDirectionPauseEligible &&
      !phase2RecoveryActive &&
      directionChangePauseUntil > nowMs;
    const visualLocomotionInput = updateVisualLocomotionInput(
      locomotionVisualInputRef.current,
      movementActive,
      moveX,
      moveY,
      localPlanarVelocity.x,
      localPlanarVelocity.y,
      planarSpeed,
      clampedDelta,
      {
        pauseActive: directionChangePauseActive,
        pauseDampRate: DIRECTION_CHANGE_DAMP_RATE,
        skipSnapFromZero: skipDirectionChangeSnap,
      },
    );
    if (skipDirectionChangeSnap && !directionChangePauseActive) {
      skipDirectionChangeSnap = false;
    }
    directionChangePauseUntilRef.current = directionChangePauseUntil;
    sprintStopRecoveryUntilRef.current = sprintStopRecoveryUntil;
    skipDirectionChangeSnapRef.current = skipDirectionChangeSnap;
    const animMoveX = visualLocomotionInput.x;
    const animMoveY = visualLocomotionInput.y;

    const useUnarmedWalkLocomotion = !weaponEquipped &&
      movementTier !== "run";

    let nextAnimState: CharacterAnimState = weaponEquipped
      ? "rifleAimHold"
      : "idle";
    let lowerBodyOverlayState: CharacterAnimState | null = null;
    let upperBodyOverlayState: CharacterAnimState | null = null;
    if (slideMotionActive) {
      nextAnimState = weaponEquipped ? "rifleIdle" : "idle";
      lowerBodyOverlayState = resolveSlideLowerBodyState(
        slideState,
        weaponEquipped,
      );
      upperBodyOverlayState = weaponEquipped ? "rifleAimHold" : null;
    } else if (crouchTransitionState === "enter") {
      nextAnimState = crouchAimCompositeActive
        ? "rifleAimHold"
        : crouchTransitionUseRifle
        ? "rifleCrouchEnter"
        : "crouchEnter";
      lowerBodyOverlayState = crouchAimCompositeActive ? "crouchEnter" : null;
    } else if (crouchTransitionState === "exit") {
      nextAnimState = crouchAimCompositeActive
        ? "rifleAimHold"
        : crouchTransitionUseRifle
        ? "rifleCrouchExit"
        : "crouchExit";
      lowerBodyOverlayState = crouchAimCompositeActive ? "crouchExit" : null;
    } else if (crouched) {
      if (weaponEquipped) {
        if (crouchAimCompositeActive) {
          nextAnimState = movementActive
            ? resolveRifleAimWalkState(animMoveX, animMoveY)
            : "rifleAimHold";
          lowerBodyOverlayState = movementActive
            ? resolveCrouchState(animMoveX, animMoveY)
            : "crouchIdle";
        } else {
          nextAnimState = movementActive
            ? resolveCrouchState(animMoveX, animMoveY)
            : "crouchIdle";
          upperBodyOverlayState = movementActive
            ? "rifleCrouchWalk"
            : "rifleCrouchIdle";
        }
      } else {
        nextAnimState = movementActive
          ? resolveCrouchState(moveX, moveY)
          : "crouchIdle";
      }
    } else if (movementActive) {
      if (!weaponEquipped) {
        if (movementTier === "run") {
          nextAnimState = "sprint";
        } else if (unarmedWalkState === "start") {
          nextAnimState = "walkStart";
        } else if (unarmedWalkState === "stop") {
          nextAnimState = "walkStop";
        } else {
          nextAnimState = stabilizeLateralTransition(
            resolveWalkState(animMoveX, animMoveY, {
              useForwardDiagonalClip: useUnarmedWalkLocomotion ||
                movementTier === "walk",
            }),
            lastCharacterAnimStateRef.current,
            moveX,
            moveY,
            animMoveX,
            animMoveY,
            "walkLeft",
            "walkRight",
          );
        }
      } else if (isWeaponHoldEquipped && firePrepIntent) {
        nextAnimState = resolveRifleAimWalkState(animMoveX, animMoveY);
      } else if (isWeaponHoldEquipped && !adsActive) {
        if (runState === "start") {
          nextAnimState = "rifleRunStart";
        } else if (runState === "running") {
          nextAnimState = "rifleRun";
        } else if (runState === "stop") {
          nextAnimState = "rifleRunStop";
        } else if (directionChangePauseActive) {
          nextAnimState = "rifleJog";
        } else if (walkPressed) {
          nextAnimState = stabilizeLateralTransition(
            resolveRifleWalkState(animMoveX, animMoveY),
            lastCharacterAnimStateRef.current,
            moveX,
            moveY,
            animMoveX,
            animMoveY,
            "rifleWalkLeft",
            "rifleWalkRight",
          );
        } else {
          nextAnimState = stabilizeLateralTransition(
            resolveRifleJogState(animMoveX, animMoveY),
            lastCharacterAnimStateRef.current,
            moveX,
            moveY,
            animMoveX,
            animMoveY,
            "rifleJogLeft",
            "rifleJogRight",
          );
        }
      } else if (movementTier === "run") {
        nextAnimState = "sprint";
      } else if (Math.abs(animMoveY) >= Math.abs(animMoveX)) {
        nextAnimState = animMoveY >= 0
          ? (weaponEquipped ? "rifleWalk" : "walk")
          : (weaponEquipped ? "rifleWalkBack" : "walkBack");
      } else if (animMoveX >= 0) {
        nextAnimState = weaponEquipped ? "rifleWalkRight" : "walkRight";
      } else {
        nextAnimState = weaponEquipped ? "rifleWalkLeft" : "walkLeft";
      }
    } else if (firePrepVisual) {
      nextAnimState = weaponEquipped ? "rifleAimHold" : "idle";
    }

    // Rifle ready-pose: blend rifleAimHold upper body during standing rifle locomotion
    // so the weapon is raised to a ready position (like PUBG/Apex).
    let rifleReadyPoseActive = false;
    // Excludes: running (weapon lowered), fire prep (already aiming),
    //           crouch (has own overlay), aim-walk (already raised).
    if (
      isWeaponHoldEquipped &&
      !slideMotionActive &&
      !firePrepVisual &&
      !crouched &&
      crouchTransitionState === "idle" &&
      upperBodyOverlayState === null
    ) {
      const isRunState = nextAnimState === "rifleRun" ||
        nextAnimState === "rifleRunStart" ||
        nextAnimState === "rifleRunStop";
      const isAimState = nextAnimState === "rifleAimHold" ||
        (nextAnimState as string).startsWith("rifleAimWalk");
      if (!isRunState && !isAimState) {
        upperBodyOverlayState = "rifleAimHold";
        rifleReadyPoseActive = true;
      }
    }

    // Reloads keep the stance clip (the baked "rifleReload" would carry the
    // gun with its own hand): the reload choreography poses the gun, the left
    // hand and the gun's parts (weapons/reload-choreography.ts), and the head
    // looks down at the gun.
    if (reloadVisible) {
      if (lowerBodyOverlayState && !slideMotionActive) {
        nextAnimState = lowerBodyOverlayState;
        lowerBodyOverlayState = null;
      }
      upperBodyOverlayState = "rifleAimHold";
      rifleReadyPoseActive = false;
    }

    if (presentation.phase === "menu") {
      nextAnimState = "rifleIdle";
      lowerBodyOverlayState = null;
      upperBodyOverlayState = null;
      rifleReadyPoseActive = false;
    }

    const crouchPose = crouchTransitionState !== "idle"
      ? currentCrouchPose
      : crouched
      ? 1
      : 0;
    const crouchAimCompositePose = crouchAimCompositeActive ? crouchPose : 0;
    const standingWalkScale = !weaponEquipped
      ? UNARMED_WALK_SPEED_SCALE
      : rifleWalkSpeedScale;
    const standingJogScale = !weaponEquipped
      ? 1
      : rifleJogSpeedScale;
    const standingRunScale = !weaponEquipped
      ? 1
      : rifleRunSpeedScale;
    const movementProfileWalkScale = THREE.MathUtils.lerp(
      standingWalkScale,
      crouchSpeedScale,
      crouchPose,
    );
    const movementProfileJogScale = THREE.MathUtils.lerp(
      standingJogScale,
      crouchSpeedScale,
      crouchPose,
    );
    const baseRunScale = THREE.MathUtils.lerp(
      standingRunScale,
      crouchSpeedScale,
      crouchPose,
    );
    const runStopFactor = runState === "stop"
      ? 1 -
        clamp01(
          (nowMs - (rifleRunStateUntilRef.current - RIFLE_RUN_STOP_MS)) /
            RIFLE_RUN_STOP_MS,
        )
      : 1;
    const movementProfileRunScale = baseRunScale * runStopFactor;
    mover.setFromGame(
      movement,
      firePrepIntent || nowMs - stanceBlendRef.current.lastShotMs <= SPRINT_AFTER_SHOT_MS,
    );

    const rifleLocomotionState = nextAnimState.startsWith("rifleWalk") ||
      nextAnimState.startsWith("rifleJog") ||
      nextAnimState === "rifleRun" ||
      nextAnimState === "rifleRunStart" ||
      nextAnimState === "rifleRunStop";
    const unarmedSharedLocomotionState = nextAnimState === "walk" ||
      nextAnimState === "walkBack" ||
      nextAnimState === "walkLeft" ||
      nextAnimState === "walkRight" ||
      nextAnimState === "walkForwardLeft" ||
      nextAnimState === "walkForwardRight" ||
      nextAnimState === "walkBackwardLeft" ||
      nextAnimState === "walkBackwardRight";
    const runVisualState = nextAnimState === "rifleRun" ||
      nextAnimState === "rifleRunStart" ||
      nextAnimState === "rifleRunStop";
    const directionChangePauseNeutralJog = directionChangePauseActive &&
      nextAnimState === "rifleJog";
    const locomotionReferenceSpeed = runVisualState
      ? PLAYER_SPRINT_SPEED * movementProfileRunScale
      : PLAYER_WALK_SPEED * (
        !weaponEquipped && useUnarmedWalkLocomotion
          ? movementProfileJogScale
          : directionChangePauseNeutralJog
          ? movementProfileJogScale
          : movementTier === "walk"
          ? movementProfileWalkScale
          : movementProfileJogScale
      );
    const characterLocomotionScale =
      rifleLocomotionState || unarmedSharedLocomotionState
        ? THREE.MathUtils.clamp(
          controller.getPlanarSpeed() /
            Math.max(0.01, locomotionReferenceSpeed),
          RIFLE_LOCOMOTION_SCALE_MIN,
          RIFLE_LOCOMOTION_SCALE_MAX,
        )
        : 1;
    const lowerBodyOverlayLocomotionScale = lowerBodyOverlayState &&
        (
          lowerBodyOverlayState.startsWith("crouch") ||
          lowerBodyOverlayState.startsWith("rifleCrouch")
        )
      ? THREE.MathUtils.clamp(
        controller.getPlanarSpeed() /
          Math.max(0.01, PLAYER_WALK_SPEED * movementProfileWalkScale),
        RIFLE_LOCOMOTION_SCALE_MIN,
        RIFLE_LOCOMOTION_SCALE_MAX,
      )
      : 1;
    const audioAnimState = lowerBodyOverlayState ?? nextAnimState;
    const slideEntryLowerBodyActive = slideMotionActive &&
      (
        lowerBodyOverlayState === "crouchEnter" ||
        lowerBodyOverlayState === "rifleCrouchEnter"
      );

    // The new motion has moved the body already; the clips wait until it lets go.
    const motionPosing = playerMotion.posing;
    if (!motionPosing) setCharacterAnim(nextAnimState, {
      groundSpeed: controller.getPlanarSpeed(),
      weaponEquipped,
      aiming: weaponEquipped && (adsActive || fireAnimationIntent),
      pistol: weaponEquipped && stanceBlendRef.current.pistolHeld,
      pistolRaised: stanceBlendRef.current.aim > 0.5,
      fadeDurationSeconds:
        nextAnimState === "crouchEnter" || nextAnimState === "rifleCrouchEnter"
          ? CROUCH_ENTER_BLEND_SECONDS
          : undefined,
      lowerBodyState: lowerBodyOverlayState,
      lowerBodyFadeDurationSeconds: slideEntryLowerBodyActive
        ? SLIDE_LOWER_BODY_FADE_SECONDS
        : lowerBodyOverlayState === "crouchEnter" ||
            lowerBodyOverlayState === "rifleCrouchEnter"
        ? CROUCH_ENTER_BLEND_SECONDS
        : 0.12,
      upperBodyState: upperBodyOverlayState,
      movementAction: movementActionClip,
      movementActionProgress: movementAction.progress,
    });
    lastCharacterAnimStateRef.current = nextAnimState;
    const footstepPlaybackRate = resolveFootstepPlaybackRate(
      audioAnimState,
      lowerBodyOverlayState
        ? lowerBodyOverlayLocomotionScale
        : characterLocomotionScale,
    );

    // Looking through a scope, whose glass shows the bolt cycle instead of the HUD.
    const raisedSlot = weapon.getRaisedSlot();
    const raisedGun = raisedSlot ? gunsRef.current[raisedSlot] : null;
    const scopedView = adsActive &&
      presentation.phase === "playing" &&
      raisedGun !== null &&
      raisedGun.glass?.scope === true &&
      controller.getAdsLerp() > ADS_READY_T;

    if (
      lastADSRef.current !== adsActive ||
      lastFirstPersonRef.current !== firstPerson ||
      lastScopedViewRef.current !== scopedView
    ) {
      lastADSRef.current = adsActive;
      lastFirstPersonRef.current = firstPerson;
      lastScopedViewRef.current = scopedView;
      aimingStateCallbackRef.current({
        ads: adsActive,
        firstPerson,
        scoped: scopedView,
      });
    }

    const viewLerp = controller.getViewModeLerp();
    const firstPersonBodyMaskBlend = presentation.phase === "playing"
      ? THREE.MathUtils.smoothstep(viewLerp, 0.68, 0.9)
      : 0;
    const headPartMaskBlend = presentation.phase === "playing"
      ? headHideRef.current.step(viewLerp, firstPerson, playerMotion.eyeAhead(camera))
      : 0;
    // In first person the arms are solved onto the camera-held gun
    // (weapon-stance.ts). Bodies without them (no stance rig) keep them hidden.
    const fpArmsVisible = headPartMaskBlend <= 0.001 ||
      Boolean(
        stanceSkeletonRef.current?.right &&
          weaponHandAttach &&
          !restPoseOnly,
      );
    if (fpBodyRef.current) {
      updateFirstPersonBodyMaterials(
        fpBodyRef.current,
        headPartMaskBlend,
        fpArmsVisible,
        // Aiming puts the eye on the sights, over the shoulders; a peek of the new
        // motion brings the left one round to a long gun.
        firstPersonBodyMaskBlend * Math.max(
          THREE.MathUtils.smoothstep(controller.getAdsLerp(), 0, 0.4),
          playerMotion.enabled ? shoulderOutOfView(playerMotion.longGunOut) : 0,
          // At a wall the gun points up, and under the raised arm the open end of a sleeve would hang into the view
          // (every outfit with a shape of its own). The arm itself is seen when it goes up to an edge.
          playerMotion.enabled && fpBodyRef.current.suit.shaped
            ? playerMotion.parkour.cue.gunUp * (1 - THREE.MathUtils.smoothstep(playerMotion.parkour.handShare, 0, 0.3))
            : 0,
        ),
        presentation.phase === "playing" ? THREE.MathUtils.smoothstep(viewLerp, 0.7, BODY_SUNK_FROM) : 0,
        playerMotion.eyeAhead(camera),
      );
    }

    const playerChar = playerCharacterRef.current;
    // How far the body is over the feet on stairs, before it is hung from the eye.
    const bodyRise = motionPosing ? playerMotion.bodyRise : mover.footing.body * (1 - viewLerp);
    if (playerChar) {
      playerChar.position.set(
        playerPosition.x,
        playerPosition.y -
          SLIDE_CHARACTER_DROP * proceduralSlideBlend +
          bodyRise,
        playerPosition.z,
      );
      playerChar.rotation.y = controller.getBodyYaw() + CHARACTER_YAW_OFFSET;
      playerChar.rotation.z = 0; // first-person roll (fp-body.ts) is per frame
      // Bodies without animations stand in an A-pose: hide them in first person.
      playerChar.visible = !(firstPerson && restPoseOnly);
      playerChar.updateMatrixWorld(true);
    }

    if (characterModel) {
      const headBone = characterHeadBoneRef.current;
      const headBaseQuat = characterHeadBaseQuatRef.current;
      const spine = spineRef.current;
      if (!motionPosing) {
        playerMotion.undoLay();
        if (headBone && headBaseQuat) {
          headBone.quaternion.copy(headBaseQuat);
        }
        if (spine) restoreSpine(spine);
        // A still step needs a hair of time: a mixer that stands writes no bones, and they still have the arms of the last frame.
        // In a rebuilt canvas the clips start anew: they take the time the hands get.
        updateCharacterAnimation(live ? clampedDelta : stillStep.player || (rejoinsRef.current ? stillStep.hands : 0) || STILL_CLIP_STEP_S);
      }
      const motionFoot = playerMotion.takeFootstep();
      const footstepTrigger = motionPosing
        ? motionFoot && { kind: "step" as const, foot: motionFoot }
        : consumeFootstepTrigger(
          footstepPhaseRef.current,
          slideMotionActive ? null : getFootstepSample(),
        );
      if (footstepTrigger?.kind === "reset") {
        stepsBeforeSometimesRef.current = createSometimesStepWindow();
      } else if (footstepTrigger?.kind === "step") {
        const footstepVariant = stepsBeforeSometimesRef.current <= 0
          ? "sometimes"
          : footstepTrigger.foot;
        if (footstepVariant === "sometimes") {
          stepsBeforeSometimesRef.current = createSometimesStepWindow();
        } else {
          stepsBeforeSometimesRef.current -= 1;
        }
        audio.playFootstep(footstepVariant, footstepPlaybackRate, groundUnder(practiceMap.world, playerPosition.y, playerPosition.z), sprinting);
      }
      if (headBone) {
        if (!characterHeadBaseQuatRef.current) {
          characterHeadBaseQuatRef.current = headBone.quaternion.clone();
        } else {
          characterHeadBaseQuatRef.current.copy(headBone.quaternion);
        }
      }
      if (spine) captureSpine(spine);
    }

    // Eased, so the torso does not jump when a start or a sprint switches these.
    const torsoBlend = stanceBlendRef.current;
    torsoBlend.ready = THREE.MathUtils.damp(
      torsoBlend.ready,
      rifleReadyPoseActive ? 1 : 0,
      TORSO_BLEND_RATE,
      clampedDelta,
    );
    torsoBlend.aimFollow = THREE.MathUtils.damp(
      torsoBlend.aimFollow,
      weaponEquipped && !sprinting ? 1 : 0,
      TORSO_BLEND_RATE,
      clampedDelta,
    );

    const leanValue = controller.getLeanValue();
    const torsoLean = leanValue *
      THREE.MathUtils.lerp(TORSO_LEAN_ANGLE, FP_TORSO_LEAN_ANGLE, THREE.MathUtils.clamp(viewLerp, 0, 1));
    // The new motion turns the head and torso itself.
    const clipTorso = presentation.phase === "playing" && !motionPosing;
    const headBone = characterHeadBoneRef.current;
    if (headBone) {
      headBone.scale.setScalar(1);
      // Leaning: the eyes stay closer to level than the chest.
      if (clipTorso && Math.abs(leanValue) > 0.001) {
        _torsoPart.setFromAxisAngle(Z_AXIS, leanValue * HEAD_LEAN_ANGLE - torsoLean);
        headBone.quaternion.premultiply(_torsoPart);
      }
      if (clipTorso && !firstPerson) {
        const headYawOffset = controller.getHeadYawOffset();
        if (Math.abs(headYawOffset) > 0.001) {
          HEAD_YAW_QUAT.setFromAxisAngle(HEAD_YAW_AXIS, headYawOffset);
          headBone.quaternion.premultiply(HEAD_YAW_QUAT);
        }
        if (crouchAimCompositePose > 0.001) {
          HEAD_PITCH_QUAT.setFromAxisAngle(
            X_AXIS,
            -CROUCH_AIM_HEAD_LIFT_ANGLE * crouchAimCompositePose,
          );
          headBone.quaternion.premultiply(HEAD_PITCH_QUAT);
        }
        // Aim pitch follow: tilt head to follow camera pitch when weapon equipped
        const headPitchContrib = -controller.getPitch() * AIM_PITCH_HEAD_FRACTION *
          torsoBlend.aimFollow;
        if (Math.abs(headPitchContrib) > 0.001) {
          AIM_PITCH_HEAD_QUAT.setFromAxisAngle(X_AXIS, headPitchContrib);
          headBone.quaternion.premultiply(AIM_PITCH_HEAD_QUAT);
        }
      }
      // Reloading: look down at the gun.
      if ((clipTorso || motionPosing) && !firstPerson && reloadLookRef.current > 0.001) {
        HEAD_PITCH_QUAT.setFromAxisAngle(X_AXIS, RELOAD_HEAD_DOWN_ANGLE * reloadLookRef.current);
        headBone.quaternion.premultiply(HEAD_PITCH_QUAT);
      }
    }

    // Every turn of the torso adds up in `_torsoBend` (in the hips' frame) and
    // is shared over the spine bones at the end (runtime/spine-pose.ts).
    const spine = spineRef.current;
    if (spine && clipTorso) {
      _torsoBend.identity();
      // Pistols are held square to the target: take most of the rifle clips'
      // chest twist out (about the spine), keeping the head where it looked.
      const stanceSkeleton = stanceSkeletonRef.current;
      const pistolTwist = stanceBlendRef.current.twist;
      if (stanceSkeleton && pistolTwist > 0.001) {
        const untwist = -measureChestYaw(stanceSkeleton) * PISTOL_TWIST_REDUCTION * pistolTwist;
        turnTorso(Y_AXIS, untwist);
        _torsoPart.setFromAxisAngle(Y_AXIS, -untwist);
        headBone?.quaternion.premultiply(_torsoPart);
      }
      turnTorso(X_AXIS, -CROUCH_AIM_TORSO_LIFT_ANGLE * crouchAimCompositePose);
      // Aim follow, third person only: first person holds the gun on the
      // camera, and bending the solid body over with the view would fold it
      // into the camera (fp-body.ts).
      if (!firstPerson) {
        const ready = torsoBlend.ready;
        // Keep the ready-pose from visually drifting the muzzle away from the crosshair.
        turnTorso(Y_AXIS, RIFLE_READY_YAW_OFFSET * ready);
        // When the rifle ready-pose is code-driven, the torso needs stronger
        // tracking or the weapon visually points off-crosshair until firing.
        turnTorso(
          X_AXIS,
          -controller.getPitch() * torsoBlend.aimFollow *
            THREE.MathUtils.lerp(AIM_PITCH_TORSO_FRACTION, RIFLE_READY_PITCH_TORSO_FRACTION, ready),
        );
        // Yaw: rotate torso towards aim direction (offset from body facing)
        turnTorso(
          Y_AXIS,
          normalizeAngle(controller.getYaw() - controller.getBodyYaw()) * torsoBlend.aimFollow *
            THREE.MathUtils.lerp(AIM_YAW_TORSO_FRACTION, 1, ready),
        );
      }
      const { cue } = playerMotion.punch;
      const chestYaw = cue.chestYaw + fistWays.trunk.chestYaw;
      const front = cue.front + fistWays.trunk.front;
      if (chestYaw !== 0) {
        turnTorso(Y_AXIS, chestYaw);
        turnTorso(X_AXIS, front * 0.5);
        _torsoPart.setFromAxisAngle(Y_AXIS, -chestYaw);
        headBone?.quaternion.premultiply(_torsoPart);
      }
      turnTorso(X_AXIS, -SLIDE_TORSO_BACK_ANGLE * proceduralSlideBlend);
      turnTorso(Z_AXIS, torsoLean);
      bendSpine(spine, _torsoBend);
    }
    playerMotion.layOverClips();

    // First person: the camera sits at a fixed eye height, but the animated
    // head leans and dips with the gait. Keep the body's head just behind the
    // camera (runtime/fp-body.ts); otherwise the hand-held weapon sinks out of
    // view whenever the torso leans.
    const fpBody = fpBodyRef.current;
    const underEye = !weaponHandAttach ? 0 : motionPosing ? playerMotion.bodyUnderEye(controller.getAdsLerp()) : firstPersonBodyMaskBlend;
    if (fpBody && playerChar) {
      placeFirstPersonBody(
        fpBody,
        playerChar,
        playerMotion.ownEye(camera, firstPerson),
        controller.getPitch(),
        underEye,
        mover.footing.eye - bodyRise,
        !motionPosing,
      );
      updateFirstPersonHeadPivot(fpBody);
    }
    if (backWeaponAttachRef.current) {
      const suit = fpBody?.suit;
      setBackRoom(backWeaponAttachRef.current, suit?.shaped ? suit.backRoom + (weaponAttachFrame?.outfitBackRoom ?? 0) : weaponAttachFrame?.backRoom ?? 0);
    }
    playerMotion.keepFeetUp();
    playerMotion.stepFeet(mover.sim.world, bodyRise + (mover.footing.eye - bodyRise) * underEye, clampedDelta);

    const switchState = weapon.getSwitchState(nowMs);
    // A pump still sounding stops as its gun leaves the hands.
    const gunSwapped = switchState.shownSlot !== lastSwitchRef.current.shownSlot;
    if (gunSwapped) {
      audio.endGunRun(true);
      leavings.putAway();
    }
    if (gunSwapped || !switchState.active) _holsterPose.turn.set(0, 0, 0, 0);
    lastSwitchRef.current = switchState;
    const handBone = characterWeaponAttachBoneRef.current;
    let characterWeaponAnchor = characterWeaponAnchorRef.current;
    if (handBone) {
      handBone.getWorldPosition(tempCharacterWeaponAnchorWorldRef.current);
      handBone.getWorldQuaternion(tempBoneWorldQuatRef.current);
      if (!characterWeaponAnchor) {
        characterWeaponAnchor = {
          position: tempCharacterWeaponAnchorWorldRef.current,
          quaternion: tempBoneWorldQuatRef.current,
        };
        characterWeaponAnchorRef.current = characterWeaponAnchor;
      }
    } else {
      characterWeaponAnchor = null;
    }
    // The menu character holds the primary.
    const forcedDisplaySlot: WeaponSlotId | null = presentation.phase === "menu"
      ? "slotA"
      : null;

    // ── Weapon stance: where the gun goes before the arms are solved ──
    const stanceSkeleton = stanceSkeletonRef.current;
    const stanceBlend = stanceBlendRef.current;
    const stanceSlot = resolveDisplayedSlot(switchState, forcedDisplaySlot);
    const stanceGun = stanceSlot ? gunsRef.current[stanceSlot] : null;
    const pistolHeld = stanceGun !== null && !isShoulderedStance(stanceGun.stance);
    stanceBlend.pistolHeld = pistolHeld;
    playerMotion.pistol = pistolHeld;
    playerMotion.empty = stanceGun === null;
    const firing = fireInputHeld || nowMs - stanceBlend.lastShotMs < GUN_STAYS_DOWN_MS;
    playerMotion.gunBusy = Math.max(controller.getAdsLerp(), firing ? 1 : 0);
    playerMotion.handBusy = adsActive || weaponReload.active || switchState.active;
    const runAnimActive = nextAnimState === "rifleRun" ||
      nextAnimState === "rifleRunStart" ||
      nextAnimState === "rifleRunStop";
    stanceBlend.aim = THREE.MathUtils.damp(
      stanceBlend.aim,
      // Raised while aiming, holding the trigger, or just after a shot.
      adsActive || fireInputHeld || nowMs - stanceBlend.lastShotMs < PISTOL_AIM_HOLD_MS ? 1 : 0,
      STANCE_BLEND_RATE,
      clampedDelta,
    );
    stanceBlend.sprint = THREE.MathUtils.damp(
      stanceBlend.sprint,
      runAnimActive && !adsActive ? 1 : 0,
      STANCE_BLEND_RATE,
      clampedDelta,
    );
    // First person: the gun goes into the sprint carry a little slower than
    // the third-person blend, and not while reloading or switching.
    stanceBlend.fpSprint = THREE.MathUtils.damp(
      stanceBlend.fpSprint,
      firstPerson && runAnimActive && !adsActive && !weaponReload.active && !switchState.active ? 1 : 0,
      FP_SPRINT_BLEND_RATE,
      clampedDelta,
    );
    stanceBlend.twist = THREE.MathUtils.damp(
      stanceBlend.twist,
      pistolHeld && presentation.phase === "playing" ? 1 : 0,
      STANCE_BLEND_RATE,
      clampedDelta,
    );
    let stancePlacement: WeaponStancePlacement | null = null;
    if (stanceSkeleton && weaponHandAttach && stanceGun && playerChar) {
      // Bones are current after the clip, torso and first-person adjustments.
      playerChar.updateMatrixWorld(true);
      stancePlacement = _stancePlacement;
      // Eased (smoothstep) so the gun starts and settles gently.
      _stancePlacement.firstPersonSprint = stanceBlend.fpSprint * stanceBlend.fpSprint *
        (3 - 2 * stanceBlend.fpSprint);
      playerMotion.gunStep(_stancePlacement.step);
      _stancePlacement.chestQuaternion = getChestFrame(
          stanceSkeleton,
          _chestFramePos,
          _chestFrameQuat,
        )
        ? _chestFrameQuat
        : null;
      _stancePlacement.pistolPose = pistolHeld && !firstPerson &&
          computePistolPose(
            stanceSkeleton,
            presentation.phase === "playing" ? camera.quaternion : null,
            // Eased: the first shot out of a sprint does not throw the gun up in one frame.
            THREE.MathUtils.smoothstep(stanceBlend.aim, 0, 1),
            stanceBlend.sprint,
            characterModelScale,
            _pistolPose.position,
            _pistolPose.quaternion,
          )
        ? _pistolPose
        : null;
      _stancePlacement.holster = !motionPosing && switchState.active && stanceSlot &&
          resolveHolsterHandPose(
            stanceSlot,
            stanceGun,
            gunsRef.current[stanceSlot === "slotA" ? "slotB" : "slotA"],
            characterBackBoneRef.current,
            backWeaponAttachRef.current,
            stanceSkeleton.thigh,
            thighHolsterAttachRef.current,
            characterModelScale,
            _holsterPose,
          )
        ? _holsterPose
        : null;
    }

    const gunAimT = controller.getAdsLerp();
    const displayedGun = updateCharacterWeaponMesh(
      characterWeaponRef.current,
      gunsRef.current,
      characterMuzzleRef.current,
      switchState,
      characterWeaponAnchor,
      weaponAlignment,
      firstPerson,
      gunAimT,
      playerMotion.ownEye(camera, firstPerson),
      forcedDisplaySlot,
      firstPerson,
      weaponHandAttach,
      characterModelScale,
      stancePlacement,
    );

    if (displayedGun && playerChar && characterWeaponRef.current) {
      drawnGunRef.current.lay(
        displayedGun, characterWeaponRef.current, playerChar.position,
        !firstPerson && motionPosing ? playerMotion.keptShare : 0,
      );
    }

    const sightRaised = firstPerson && displayedGun && presentation.phase === "playing" ? gunAimT : 0;
    updateViewModelScale(
      (camera as THREE.PerspectiveCamera).fov,
      controller.getLiveZoom(),
      displayedGun ? getSightView(getWeapon(displayedGun.id), displayedGun.sight).adsGunFov : fov,
      sightRaised,
      firstPerson ? controller.getHipGunScale() : 1,
    );
    updateViewModelDepth(
      // Only once his back is out of the picture after V, or gun and forearms would show through it.
      firstPerson && viewLerp >= BODY_SUNK_FROM && presentation.phase === "playing" && playerMotion.parkour.handShare === 0,
    );
    sightWindow.step(
      displayedGun,
      gunsRef.current,
      fpBodyRef.current,
      sightRaised,
      controller.getSightZoom(),
      sniperRechamber.active ? sniperRechamber.progress : -1,
    );
    setMuzzleFlashSight(gunAimT > ADS_READY_T ? sightWindow.scopeRadius : 0, sightWindow.windowFoot);

    // His fists, held up while nothing is in his hands.
    const ownShare = playerMotion.enabled ? playerMotion.ownViewShare : firstPerson ? 1 : 0;
    // (At once: in the frame in which a gun is gone the cue does not know of it yet, and the hands set off for them.)
    const fists = presentation.phase !== "playing" ? 0 : !displayedGun && !holdsKnife ? 1 : playerMotion.punch.cue.fists;
    // Beside a knife the left one alone: the right one has that before his chin.
    const guards = presentation.phase === "playing" && !displayedGun && playerMotion.knife ? 1 : fists;
    if (guards > 0) {
      _guardBody.eye.copy(playerMotion.eyeSpot);
      _guardBody.turn.copy(camera.quaternion);
      _guardBody.yaw = controller.getAimYaw();
      _guardBody.pitch = controller.getPitch();
      _guardBody.own = ownShare;
      _guardBody.clips = !motionPosing;
      playerMotion.gunStep(_guardBody.step);
      _guardBody.dash = motionPosing ? playerMotion.dash : sprinting && grounded && !slideState.active ? 1 : 0;
      _guardBody.sliding = slideState.active;
      _guardBody.inAir = !grounded;
      _guardBody.verticalSpeed = controller.getVerticalVelocity();
      _guardBody.clears = playerMotion.knife && punches.view.active ? knifeHand.crosses : 0;
      _guardBody.nowMs = nowMs;
      _guardBody.dt = clampedDelta;
      _guardBody.scale = characterModelScale;
    }

    if (motionPosing && firstPerson && characterWeaponRef.current) {
      playerMotion.parkour.carryGun(
        characterWeaponRef.current, playerMotion.ownEye(camera, firstPerson), displayedGun?.rig.muzzle?.length() ?? 0.5, controller.getAdsLerp(),
      );
    }

    // Before the picture nods at a blow: what he strikes with goes by his aim.
    _knifeBody.turn.copy(camera.quaternion);
    _knifeBody.eye.copy(playerMotion.eyeSpot);
    _knifeBody.nowMs = nowMs;
    _knifeBody.dt = clampedDelta;
    if (live && presentation.phase === "playing") {
      const { wall, over } = mover.view;
      const { parkour } = playerMotion;
      _punchSituation.armed = weaponEquipped;
      _punchSituation.free = !switchState.active && !over.active && !wall.touching &&
        !(motionPosing && (parkour.handShare > HAND_ELSEWHERE || parkour.rightShare > HAND_ELSEWHERE));
      _punchSituation.inAir = isReallyInAir(mover.view, mover.footing.away);
      _punchSituation.body = mover.sim;
      _punchLook.firstPerson = firstPerson;
      mirrorPoint(_punchLook.from.copy(camera.position));
      mirrorWay(camera.getWorldDirection(_punchLook.way));
      // Not the camera: after V it is still on its way in.
      mirrorPoint(_punchLook.eye.copy(playerMotion.eyeSpot));
      if (bulletHittableMeshesDirtyRef.current && punches.view.active) {
        bulletHittableMeshesRef.current = collectBulletHittables(scene);
        bulletHittableMeshesDirtyRef.current = false;
      }
      if (punches.step(_punchSituation, _punchLook, nowMs)) {
        const { startedAt, row } = punches.melee;
        controller.alignBodyToAim(row.wholeMs);
        if (weaponEquipped && weapon.lendLeftHand(startedAt + row.fireMs, startedAt + row.wholeMs, nowMs)) {
          audio.cancelReload();
          audio.stopReloadCues();
        }
      }
      _knifeSituation.model = holdsKnife ? "there" : knifeModel === "loading" ? "loading" : "none";
      _knifeSituation.empty = stanceGun === null && !switchState.active;
      // The tricks go on in a run, a jump and a slide, and stop where a hand is needed on an edge.
      _knifeSituation.busy = !acceptsGameInput(getSession()) || over.active ||
        (motionPosing && (parkour.handShare > HAND_ELSEWHERE || parkour.rightShare > HAND_ELSEWHERE));
      _knifeSituation.strike = punches.view;
      const { stance } = _knifeBody;
      stance.crouched = crouched && !slideState.active;
      stance.sliding = slideState.active;
      stance.inAir = !grounded;
      stance.sprinting = sprinting && grounded && !slideState.active;
      stance.speed = planarSpeed;
      stance.verticalSpeed = grounded ? 0 : controller.getVerticalVelocity();
      stance.stride = playerMotion.stride;
      stance.step(clampedDelta);
      knifeState.step(_knifeSituation, nowMs);
      // From outside the left hand brings the knife; before his own eyes it is simply there.
      const { doing } = knifeState.view;
      const wanted = doing !== "away" && doing !== "going";
      if (firstPerson || !sheath) sheathDraw.settle(wanted);
      else {
        sheathDraw.step(
          wanted, holdsKnife && switchState.active && switchState.toSlot === null && switchState.lowered > LEFT_IS_FREE,
          doing === "striking" || doing === "looking" || playerMotion.parkour.handShare > HAND_ELSEWHERE, clampedDelta,
        );
        for (const cue of sheathDraw.cues) audio.playKnifeCue(cue);
      }
      knifeHand.has = sheathDraw.over;
      knifeHand.tricks.handed = !firstPerson && sheath !== null;
      if (knifeState.began && knifeState.view.cut) audio.stopKnifeCues();
      _fistSituation.bare = knifeModel === "none";
      _fistSituation.empty = _knifeSituation.empty;
      _fistSituation.busy = _knifeSituation.busy || sprinting || !grounded || slideState.active || movementAction.kind !== "none";
      _fistSituation.strike = punches.view;
      fistShow.step(_fistSituation, nowMs);
      if (fistShow.cut) audio.stopFistCues();
      for (const cue of fistShow.cues) audio.playFistCue(cue);
    }
    fistWays.step(fistShow.view, punches.view.active || displayedGun !== null, clampedDelta);
    // Null: no knife is in the picture.
    const knifeShown = knife && knifeHolds && holdsKnife && stanceSkeleton && playerChar && !restPoseOnly &&
        presentation.phase === "playing" && knifeState.view.doing !== "away"
      ? knife
      : null;
    if (knifeShown && knifeHolds) {
      _knifeBody.holds = knifeHolds;
      _knifeBody.rest = knifeShown.look.rest[characterId ?? ""];
      _knifeBody.doing = knifeState.view;
      _knifeBody.strike = punches.view;
      _knifeBody.row = punches.melee.row;
      _knifeBody.count = punches.count;
      _knifeBody.firstPerson = firstPerson;
      _knifeBody.softView = playerMotion.enabled;
      _knifeBody.own = playerMotion.enabled ? playerMotion.ownViewShare : firstPerson ? 1 : 0;
      _knifeBody.speed = grounded && !slideState.active ? planarSpeed : 0;
      _knifeBody.verticalSpeed = grounded ? 0 : controller.getVerticalVelocity();
      _knifeBody.tuck = motionPosing ? playerMotion.parkour.cue.tuck : 0;
      _knifeBody.atWall = motionPosing ? playerMotion.parkour.cue.gunUp : 0;
      _knifeBody.scale = characterModelScale;
    }
    // With a knife in the right one the left hand goes by its motions.
    guardHands.show = knifeShown ? knifeHand.left : fistWays;

    // ── Reload choreography: gun pose offset (here, before the arms are
    // solved), then the parts and left hand below ──
    const standing = displayedGun && stanceSlot
      ? standingParts(displayedGun.id, weapon.getNeed(stanceSlot))
      : null;
    // A bolt worked by hand after a normal shot; a switch cuts it like a reload.
    const boltElapsedMs = weapon.getBoltElapsedMs(nowMs);
    const boltStroke = displayedGun && !switchState.active && boltElapsedMs < Infinity
      ? strokeInputRef.current
      : null;
    if (boltStroke && displayedGun) {
      boltStroke.weaponId = displayedGun.id;
      boltStroke.elapsedMs = boltElapsedMs;
      boltStroke.ms = getWeapon(displayedGun.id).fireIntervalMs;
    }
    _inspectSituation.weaponId = displayedGun && presentation.phase === "playing" &&
        !switchState.active && weapon.getRaisedSlot() === stanceSlot
      ? displayedGun.id
      : null;
    _inspectSituation.look = displayedGun?.look;
    _inspectSituation.ready = !weapon.getFireState(nowMs).blocked;
    _inspectSituation.busy = (live && !acceptsGameInput(getSession())) || fireInputHeld || sprinting || !grounded ||
      controller.getAdsLerp() > 0 || slideState.active || movementAction.kind !== "none" || punches.view.active;
    const inspect = inspectRef.current.step(_inspectSituation, nowMs);
    reloadChoreoRef.current.look = displayedGun?.look ?? null;
    const reloadFrame = reloadChoreoRef.current.update(
      displayedGun &&
        weaponReload.weaponId === displayedGun.id &&
        !switchState.active &&
        weapon.getRaisedSlot() === stanceSlot
        ? weaponReload
        : inspect,
      weapon.getCompletedReloadSerial(),
      nowMs,
      boltStroke,
      standing ?? undefined,
    );
    reloadFrame.aimed = firstPerson ? controller.getAdsLerp() : 0;
    reloadLookRef.current = reloadFrame.active ? reloadFrame.weight : 0;
    for (const key of reloadFrame.cues) {
      if (reloadFrame.weaponId) {
        audio.playReloadCue(reloadFrame.weaponId, key.cue, key.gain, key.rate);
        feel.cue(key);
      }
    }
    const reloadPoseBasis = firstPerson
      ? camera.quaternion
      : _stancePlacement.chestQuaternion ?? playerChar?.quaternion ?? null;
    if (reloadFrame.active && characterWeaponRef.current && reloadPoseBasis) {
      inspectRestRef.current.position.copy(characterWeaponRef.current.position);
      inspectRestRef.current.quaternion.copy(characterWeaponRef.current.quaternion);
      applyReloadGunPose(
        characterWeaponRef.current,
        reloadFrame,
        reloadPoseBasis,
        firstPerson,
        characterModelScale,
        (firstPerson || pistolHeld ? 1 : 1 - playerMotion.keptShare) *
          // Up beside the shoulder at a wall there is no room to turn the gun into the pose as well.
          (motionPosing && firstPerson ? 1 - RELOAD_GIVES_AT_WALL * playerMotion.parkour.cue.gunUp : 1) *
          // While he aims nothing but a reload moves the sights.
          (isReload(reloadFrame) ? 1 : 1 - controller.getAdsLerp()),
        !firstPerson && !pistolHeld && isReload(reloadFrame),
      );
    }
    // Aiming puts the sights a few centimetres from the eye: pull the near
    // plane in so the rear sight and optic body are not clipped.
    const cameraNear = presentation.phase === "playing" &&
        controller.getAdsLerp() > 0.02
      ? ADS_CAMERA_NEAR
      : firstPersonBodyMaskBlend > 0.5
      ? FIRST_PERSON_BODY_NEAR
      : CANVAS_CAMERA.near;
    const perspective = camera as THREE.PerspectiveCamera;
    if (perspective.isPerspectiveCamera && perspective.near !== cameraNear) {
      perspective.near = cameraNear;
      perspective.updateProjectionMatrix();
    }
    // An A-pose hand cannot hold the weapon: show it only as the first-person view model.
    if (restPoseOnly && !firstPerson && characterWeaponRef.current) {
      characterWeaponRef.current.visible = false;
    }

    const weaponSprinting = slideState.active || (!weaponEquipped
      ? sprinting
      : nextAnimState === "rifleRun" ||
        nextAnimState === "rifleRunStart" ||
        nextAnimState === "rifleRunStop");
    weapon.setAiming(controller.getAdsLerp());
    const shots = weapon.update(clampedDelta, nowMs, realCamera(camera));
    if (firstPerson && reloadFrame.active && isReload(reloadFrame)) {
      camera.rotateZ((RELOAD_VIEW_TIP * reloadFrame.weight - RELOAD_VIEW_JOLT * reloadFrame.jolt) * (1 - controller.getAdsLerp()));
    }
    // The same for a head that leans or rolls while he plays with his fists.
    if (firstPerson && fistWays.trunk.view !== 0) camera.rotateZ(fistWays.trunk.view * ownShare);
    if (firstPerson && playerMotion.punch.cue.view !== 0) camera.rotateZ(playerMotion.punch.cue.view * ownShare);
    if (firstPerson && punches.view.active) {
      // The picture nods, the aim stays: every shot and every look has gone by the camera already.
      const nod = THREE.MathUtils.degToRad(MELEE.viewPush) * viewNod(playerMotion.punch.beat, punches.view);
      if (nod > 0) {
        camera.rotateX(nod * 0.75);
        camera.rotateZ(nod * (punches.view.hand === "left" ? -0.6 : 0.6));
      }
      const torn = playerMotion.knife ? THREE.MathUtils.degToRad(MELEE.viewPush) * viewTear(punches.view, punches.melee.row) : 0;
      if (torn > 0) {
        camera.rotateY(torn * 1.2);
        camera.rotateX(-torn * 0.9);
        camera.rotateZ(torn * 1.3);
      }
    }
    if (presentation.phase === "playing") {
      publishSpread(
        weapon.getRaisedWeaponId(),
        weapon.getCurrentSpreadDegrees(nowMs),
        controller.getAdsLerp(),
        (camera as THREE.PerspectiveCamera).fov,
        viewHeight,
        clampedDelta,
        controller.getLookAway(),
      );
    }
    // Dry fire: one click per trigger press on an empty magazine or mid-reload.
    const dryFires = weapon.getDryFireEvents();
    for (let i = 0; i < dryFires.length; i += 1) {
      audio.playDryFire(dryFires[i].weaponId);
      feel.dryFire(dryFires[i].weaponId);
    }
    const postUpdateLoadout = weapon.getLoadoutState();
    const postUpdateReload = weapon.getReloadState(nowMs);
    publishLoadoutHud(
      postUpdateLoadout,
      switchState,
      postUpdateReload,
      stanceTrackerRef.current.next(
        slideMotionActive,
        crouched,
        controller.isWalkToggled(),
        planarSpeed,
        nowMs,
      ),
      controller.isWalkToggled(),
      nowMs,
    );
    // Trigger, bolt, pump, cylinder, crane, cover and magazine of the gun in the hand.
    gunPartsRef.current.update(
      displayedGun?.parts ?? null,
      nowMs,
      shots,
      fireInputHeld,
      reloadFrame.active ? reloadFrame : null,
      dryFires,
      displayedGun && stanceSlot ? standingParts(displayedGun.id, weapon.getNeed(stanceSlot)) : null,
      weapon.getBoltElapsedMs(nowMs),
    );
    // The plates and the light of a collection.
    if (displayedGun?.lookMotion) {
      const { id, lookMotion } = displayedGun;
      lookMotion.step(nowMs, reloadFrame, fullness(postUpdateLoadout[stanceSlot ?? "slotA"]), shots.length > 0, controller.getAdsLerp());
      if (lookMotion.cue) audio.playReloadCue(id, lookMotion.cue);
    }
    gunsRef.current.slotA?.lookMotion?.sling(fullness(postUpdateLoadout.slotA));
    gunsRef.current.slotB?.lookMotion?.sling(fullness(postUpdateLoadout.slotB));

    // In a run the gun is off the aim and goes with the steps; a shot brings its barrel back in this frame.
    const { run } = playerMotion;
    const carried = motionPosing && !run.off && displayedGun !== null && characterWeaponRef.current !== null && !restPoseOnly;
    if (carried) {
      const held = characterWeaponRef.current!;
      const kind = pistolHeld ? "pistol" : displayedGun.stance === "heavy" ? "heavy" : "long";
      if (shots.length > 0) run.shoot(kind, firstPerson);
      runRestRef.current.position.copy(held.position);
      runRestRef.current.quaternion.copy(held.quaternion);
      const sight = displayedGun.eye.y + (isScope(displayedGun.sight) ? SCOPE_ABOVE_ITS_LINE : 0);
      run.placeOf(kind, firstPerson, _runPlace, sight);
      const share = 1 - controller.getAdsLerp();
      placeRunGun(held, _runPlace, firstPerson ? 1 : characterModelScale, share);
      if (firstPerson) runWallRef.current.reset();
      else {
        const { position, velocity } = playerMotion.twin;
        const volumes = mirrorVolumes(practiceMap.blockingVolumes ?? NO_VOLUMES);
        const back = runWallRef.current.step(held, displayedGun.muzzle, _runPlace.yaw, controller.getYaw(), position, velocity, volumes, clampedDelta);
        if (back > 0) {
          held.position.copy(runRestRef.current.position);
          held.quaternion.copy(runRestRef.current.quaternion);
          _runPlace.yaw -= back;
          placeRunGun(held, _runPlace, characterModelScale, share);
        }
      }
    } else runWallRef.current.reset();
    // The left fist is out: the gun makes room for it, and is on the aim again before it can fire.
    if (punches.view.active && punches.view.armed && displayedGun && characterWeaponRef.current && !restPoseOnly) {
      const kind = pistolHeld ? "pistol" : displayedGun.stance === "heavy" ? "heavy" : "long";
      gunAside(playerMotion.punch.beat, punches.view, kind, firstPerson ? 1 : 0, _punchPlace);
      placeRunGun(characterWeaponRef.current, _punchPlace, firstPerson ? 1 : characterModelScale, 1 - controller.getAdsLerp());
    }
    // A shot ends an inspect and leaves from where the muzzle would be without it, and so does one out of a run.
    const inspectShot = shots.length > 0 && reloadFrame.active && reloadFrame.kind === "inspect" && !!characterMuzzleRef.current;
    const cleanShot = inspectShot ? inspectRestRef.current
      : carried && shots.length > 0 && characterMuzzleRef.current ? runRestRef.current : null;
    if (shots.length > 0) inspectRef.current.stop();

    // ── Arms onto the gun: right palm on the grip, left on socket_hand_l ──
    const ikWeaponGroup = characterWeaponRef.current;
    if (
      stanceSkeleton &&
      weaponHandAttach &&
      displayedGun &&
      ikWeaponGroup &&
      !restPoseOnly
    ) {
      // Classic: out of empty arms the hands take their way to the gun from there.
      const handOver = motionPosing ? null : classicArmsRef.current?.handOver(controller, firstPerson, clampedDelta) ?? null;
      stanceBlend.right = handOver ?? THREE.MathUtils.damp(stanceBlend.right, 1, ARM_IK_BLEND_RATE, clampedDelta);
      const madeGrip = gripFingersRef.current?.get(displayedGun.id) ?? null;
      stanceBlend.left = stanceBlend.right *
        // In first person the left hand goes down with the gun: let go, it would hang in the view.
        THREE.MathUtils.lerp(1 - resolveSwitchPoseBlend(switchState), 1, motionPosing ? playerMotion.ownViewShare : firstPerson ? 1 : 0);
      const handReload = reloadFrame.active ? reloadFrame : null;
      setIkDebugTransient(switchState.active || reloadFrame.active);
      setIkDebugContext(firstPerson, controller.getAdsLerp(), leanValue, displayedGun.id);
      beginIkCorrections();
      const leftHolds = punches.view.active && punches.view.armed ? 1 - gunIsFree(playerMotion.punch.beat, punches.view) : 1;
      beginStanceFrame(clampedDelta, leftHolds);
      const drawn = !firstPerson && !motionPosing && switchState.active && playerChar !== null;
      // From outside the hand reaches to the gun in its holster and brings it, or takes it back there.
      const ownGrip = madeGrip;
      const byHand = !firstPerson && motionPosing && switchState.active && ownGrip !== null && stanceSkeleton.right !== null;
      if (byHand) stanceBlend.right = stanceBlend.left = 1;
      const pulledIn = displayedGun.stance === "heavy";
      if (drawn && pulledIn) drawnGunRef.current.keep(displayedGun, ikWeaponGroup, playerChar.position);
      if (cleanShot) {
        const longGun = isShoulderedStance(displayedGun.stance);
        const heavy = displayedGun.stance === "heavy";
        muzzleWithoutInspect(
          stanceSkeleton, displayedGun, ikWeaponGroup, weaponHandAttach, characterModelScale,
          cleanShot,
          firstPerson ? camera.quaternion : null,
          firstPerson
            ? { share: 1 - controller.getAdsLerp(), maxPull: playerMotion.enabled ? PEEK_MAX_PULL : Infinity, maxSwing: 0 }
            : {
              share: 1,
              maxPull: heavy ? HEAVY_HIP_MAX_PULL : THIRD_PERSON_MAX_PULL,
              reachShare: heavy ? undefined : THIRD_PERSON_REACH_SHARE,
              maxSwing: longGun ? THIRD_PERSON_MAX_SWING : 0,
            },
          characterMuzzleRef.current!,
          _gunHandTargets,
          cleanShot.muzzle,
        );
      }
      ikWeaponGroup.updateMatrixWorld(true);
      computeGunHandTargets(
        stanceSkeleton,
        displayedGun,
        ikWeaponGroup,
        weaponHandAttach,
        characterModelScale,
        handReload,
        _gunHandTargets,
      );
      const viewChange = motionPosing || !switchState.active ? viewChangeRef.current : null;
      if (!viewChange) viewChangeRef.current.forget();
      viewChange?.readChest(stanceSkeleton.chest);
      if (!firstPerson && displayedGun.stance === "heavy") {
        // The heavy's fore grip sits far forward: carried at the hip, the gun
        // slides back along its barrel until the left hand reaches it.
        _cameraForward.set(1, 0, 0).applyQuaternion(ikWeaponGroup.quaternion);
        fitGunToReach(
          stanceSkeleton,
          displayedGun,
          ikWeaponGroup,
          weaponHandAttach,
          characterModelScale,
          handReload,
          _cameraForward,
          1,
          _gunHandTargets,
          HEAVY_HIP_MAX_PULL,
        );
        swingGunToReach(
          stanceSkeleton,
          displayedGun,
          ikWeaponGroup,
          weaponHandAttach,
          characterModelScale,
          handReload,
          _gunHandTargets,
          THIRD_PERSON_MAX_SWING,
        );
      } else if (!firstPerson && isShoulderedStance(displayedGun.stance)) {
        // Third person the gun rides the clip's right hand; while the clips
        // cross-fade (a switch from the pistol, say) the handguard can drift
        // out of the left arm's reach: slide the gun back along its barrel
        // until it is in reach again (a no-op in the settled clips).
        _cameraForward.set(1, 0, 0).applyQuaternion(ikWeaponGroup.quaternion);
        fitGunToReach(
          stanceSkeleton,
          displayedGun,
          ikWeaponGroup,
          weaponHandAttach,
          characterModelScale,
          handReload,
          _cameraForward,
          1,
          _gunHandTargets,
          THIRD_PERSON_MAX_PULL,
          THIRD_PERSON_REACH_SHARE,
        );
        swingGunToReach(
          stanceSkeleton,
          displayedGun,
          ikWeaponGroup,
          weaponHandAttach,
          characterModelScale,
          handReload,
          _gunHandTargets,
          THIRD_PERSON_MAX_SWING,
        );
      } else if (!firstPerson) {
        // Pistols with a fore grip (the Hornet): the aimed arm's reach leaves
        // it past the left hand; slide the gun back along its barrel (a no-op
        // for the others, whose support hand cups the grip).
        _cameraForward.set(1, 0, 0).applyQuaternion(ikWeaponGroup.quaternion);
        fitGunToReach(
          stanceSkeleton,
          displayedGun,
          ikWeaponGroup,
          weaponHandAttach,
          characterModelScale,
          handReload,
          _cameraForward,
          1,
          _gunHandTargets,
          THIRD_PERSON_MAX_PULL,
          THIRD_PERSON_REACH_SHARE,
        );
      } else {
        _cameraForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
        if (playerMotion.enabled) {
          turnShouldersInPeek(
            stanceSkeleton,
            playerMotion.longGunOut * (1 - controller.getAdsLerp()),
            reloadLookRef.current,
          );
        }
        fitGunToReach(
          stanceSkeleton,
          displayedGun,
          ikWeaponGroup,
          weaponHandAttach,
          characterModelScale,
          handReload,
          _cameraForward,
          // A left hand on the edge of a block needs no gun within its reach.
          (1 - controller.getAdsLerp()) * playerMotion.parkour.reachPull(switchState.lowered),
          _gunHandTargets,
          playerMotion.enabled ? PEEK_MAX_PULL : Infinity,
          undefined,
          playerMotion.parkour.reloadRoom,
        );
        if (viewChange?.step(ikWeaponGroup, displayedGun, true, playerPosition, controller.getAimYaw(), controller.getAdsLerp(), clampedDelta, stanceSkeleton.right, _gunHandTargets.rightWrist)) {
          ikWeaponGroup.updateMatrixWorld(true);
          computeGunHandTargets(
            stanceSkeleton, displayedGun, ikWeaponGroup, weaponHandAttach, characterModelScale, handReload, _gunHandTargets,
          );
        }
        // Aiming the gun cannot move: the hidden chest turns instead.
        // (A pistol of the new motion hangs from the chest: that stays as posed.)
        if ((!handReload || !isReload(handReload)) && !(motionPosing && pistolHeld)) {
          turnChestForReach(stanceSkeleton, _gunHandTargets);
          if (motionPosing) tipShoulderToReach(stanceSkeleton, _gunHandTargets, leftHolds);
        }
      }
      if (
        !firstPerson && motionPosing && displayedGun.stance !== "heavy" && !pistolHeld &&
        playerMotion.parkour.clearShoulder(ikWeaponGroup, stanceSkeleton.right, _gunHandTargets.rightWrist)
      ) {
        ikWeaponGroup.updateMatrixWorld(true);
        computeGunHandTargets(
          stanceSkeleton, displayedGun, ikWeaponGroup, weaponHandAttach, characterModelScale, handReload, _gunHandTargets,
        );
      }
      const brings = byHand && stanceSlot !== null && getChestFrame(stanceSkeleton, _chestFramePos, _chestFrameQuat) &&
        resolveHolsterHandPose(
          stanceSlot, displayedGun, gunsRef.current[stanceSlot === "slotA" ? "slotB" : "slotA"], characterBackBoneRef.current,
          backWeaponAttachRef.current, stanceSkeleton.thigh, thighHolsterAttachRef.current, characterModelScale, _holsterPose,
        );
      if (
        !firstPerson && !brings &&
        viewChange?.step(ikWeaponGroup, displayedGun, false, playerPosition, controller.getAimYaw(), controller.getAdsLerp(), clampedDelta, stanceSkeleton.right, _gunHandTargets.rightWrist)
      ) {
        ikWeaponGroup.updateMatrixWorld(true);
        computeGunHandTargets(
          stanceSkeleton, displayedGun, ikWeaponGroup, weaponHandAttach, characterModelScale, handReload, _gunHandTargets,
        );
      }
      if (brings && ownGrip && stanceSkeleton.right) {
        const comes = switchState.toSlot === switchState.shownSlot;
        const nextSlot = comes ? null : switchState.toSlot;
        const nextGun = nextSlot ? gunsRef.current[nextSlot] : null;
        const nextGrip = nextGun ? gripFingersRef.current?.get(nextGun.id) ?? null : null;
        const next = nextSlot && nextGun && nextGrip && resolveHolsterHandPose(
          nextSlot, nextGun, displayedGun, characterBackBoneRef.current, backWeaponAttachRef.current, stanceSkeleton.thigh,
          thighHolsterAttachRef.current, characterModelScale, _nextHolster,
        ) ? nextGrip : null;
        const { lowered, lowerMs, raiseMs } = switchState;
        if (viewChange?.leaves(displayedGun)) gunDraw.setOff();
        const inTime = comes ? (lowered - 1 + HAND_ALONE) * raiseMs : (1 - lowered) * lowerMs + (next ? HAND_ALONE * raiseMs : 0);
        gunDraw.carry(
          ikWeaponGroup, _gunHandTargets, lowered, comes,
          _holsterPose, ownGrip, next ? _nextHolster : null, next,
          viewChange?.isOnWay(false) ? Math.max(LATE_MS, inTime) : inTime,
          stanceSkeleton.right, stanceSkeleton.left, _chestFramePos, _chestFrameQuat, clampedDelta,
        );
        // (After V the hand goes on from where it was, and here that is not where the gun would be held.)
        if (viewChange?.step(gunDraw.inHand, displayedGun, false, playerPosition, controller.getAimYaw(), 0, clampedDelta, stanceSkeleton.right, _gunHandTargets.rightWrist, gunDraw.anew)) {
          gunDraw.goAlong(ikWeaponGroup, _gunHandTargets);
        }
        ikWeaponGroup.updateMatrixWorld(true);
      } else gunDraw.rest();
      if (!firstPerson) restChestTurn();
      else ribRoomRef.current?.reset();
      viewChange?.keepChest(stanceSkeleton.chest);
      if (motionPosing) {
        const { parkour } = playerMotion;
        parkour.placeLeftHand(stanceSkeleton, _gunHandTargets, characterModelScale);
        // Off a gun that is put away, but not off the edge.
        stanceBlend.left = Math.max(stanceBlend.left, stanceBlend.right * parkour.handShare);
      }
      // Third person, the rifle clips bend the elbows for their own hold; a made one sets them.
      const keepClipElbows = !madeGrip && !firstPerson && isShoulderedStance(displayedGun.stance)
        ? displayedGun.stance === "heavy" ? 0.3 : 1
        : 0;
      if (knife) knifeHand.leave(stanceSkeleton, _knifeBody);
      guardHands.leave(stanceSkeleton, camera.quaternion, clampedDelta);
      applyStanceArmIK(
        stanceSkeleton,
        displayedGun.stance,
        _gunHandTargets,
        stanceBlend.right,
        stanceBlend.left,
        keepClipElbows,
        madeGrip && !firstPerson && isShoulderedStance(displayedGun.stance) ? SHOULDERED_ELBOW_OUT : undefined,
        firstPerson ? null : ribRoomRef.current,
        carried ? run : null,
        gunDraw.elbowUp,
        gunDraw.on,
      );
      if (motionPosing) playerMotion.parkour.keepHands(stanceSkeleton, displayedGun, firstPerson ? playerMotion.eyeSpot : null, gunDraw.on);
      viewChange?.keepElbows(stanceSkeleton, controller.getAimYaw(), clampedDelta, switchState.active, gunDraw.on);
      // The gun's made finger poses; the right index on the trigger while it is in use.
      const onTrigger = !handReload && !switchState.active && stanceBlend.sprint < 0.5 &&
        (fireInputHeld || nowMs - stanceBlend.lastShotMs < TRIGGER_FINGER_HOLD_MS || controller.getAdsLerp() > 0.6);
      if (drawn && !pulledIn) drawnGunRef.current.keep(displayedGun, ikWeaponGroup, playerChar.position);
      const gripFingers = gripFingersRef.current;
      gripFingers?.setFists(punchHand.closed[0], punchHand.closed[1], clampedDelta);
      if (!motionPosing) guardHands.giveToGun(stanceSkeleton, clampedDelta);
      if (gripFingers && madeGrip) {
          gripFingers.apply(
            madeGrip, handOver === null ? stanceBlend.right : 1, handOver === null || !firstPerson ? stanceBlend.left : 1,
            onTrigger, handReload, displayedGun.parts.reload, clampedDelta,
            playerMotion.parkour.fingers, 1 - gunDraw.rightHolds, 1 - gunDraw.leftHolds,
          );
      } else gripFingers?.release();
      gripFingers?.record(displayedGun.rig.root, stanceSkeleton.right?.hand ?? null, stanceSkeleton.left?.hand ?? null, clampedDelta);
    } else {
      stanceBlend.right = 0;
      stanceBlend.left = 0;
      const [leftShut, rightShut] = guardHands.closed;
      const leftFist = Math.max(punchHand.closed[0], leftShut * guards * (motionPosing ? 1 - playerMotion.parkour.handShare : 1));
      const rightFist = Math.max(punchHand.closed[1], rightShut * fists * (motionPosing ? 1 - playerMotion.parkour.rightShare : 1));
      gripFingersRef.current?.setFists(leftFist, rightFist, clampedDelta, punches.view.active && holdsKnife ? FLUNG_OPEN_SECONDS : undefined);
      if (motionPosing && stanceSkeleton && !displayedGun) {
        const { parkour } = playerMotion;
        playerChar?.updateMatrixWorld(true);
        viewChangeRef.current.putAway(stanceSkeleton.chest, clampedDelta);
        if (knifeShown) knifeHand.pose(knifeShown, _knifeBody, stanceSkeleton);
        guardHands.place(stanceSkeleton, playerMotion.punch.cue, _guardBody, guards, fists);
        parkour.placeFreeArms(stanceSkeleton, _gunHandTargets, characterModelScale, holdsKnife);
        if (knifeShown) knifeHand.reach(_knifeBody, ribRoomRef.current);
        parkour.keepHands(stanceSkeleton, null, firstPerson ? playerMotion.eyeSpot : null);
        viewChangeRef.current.keepElbows(stanceSkeleton, controller.getAimYaw(), clampedDelta);
        // A gun drawn now has the arms at once: `keepHands` takes them there.
        stanceBlend.right = 1;
        stanceBlend.left = 1;
        gripFingersRef.current?.loose(
          parkour.handShare, playerMotion.dash, 1 - playerMotion.keptShare, clampedDelta, knifeShown ? knifeHand.fingers : null,
        );
      } else {
        viewChangeRef.current.forget();
        // On Classic some clips hold a rifle that is not there.
        const own = displayedGun || motionPosing
          ? 0
          : classicArmsRef.current?.update(controller, presentation.phase === "playing", clampedDelta) ?? 0;
        if (guards > 0 && stanceSkeleton && !displayedGun) {
          playerChar?.updateMatrixWorld(true);
          if (knifeShown) knifeHand.pose(knifeShown, _knifeBody, stanceSkeleton);
          guardHands.place(stanceSkeleton, playerMotion.punch.cue, _guardBody, guards, fists);
        }
        if (knifeShown && stanceSkeleton) {
          playerChar?.updateMatrixWorld(true);
          if (guards <= 0) knifeHand.pose(knifeShown, _knifeBody, stanceSkeleton);
          knifeHand.reach(_knifeBody, ribRoomRef.current);
          guardHands.keepRight(stanceSkeleton);
        }
        if (own > 0 || leftFist + rightFist > 0 || knifeShown) {
          gripFingersRef.current?.loose(0, 0, own, clampedDelta, knifeShown ? knifeHand.fingers : null);
        } else gripFingersRef.current?.release();
      }
    }
    // On its way to the side while a gun has the hands.
    if (knifeShown && displayedGun && stanceSkeleton) knifeHand.pose(knifeShown, _knifeBody, stanceSkeleton);
    // (Empty hands move on: the next gun is fetched from where they are then, and without what the sheath wants of the left one, which comes over it.)
    if (!displayedGun) gunDraw.rest();
    if (stanceSkeleton?.right && stanceSkeleton.left && getChestFrame(stanceSkeleton, _chestFramePos, _chestFrameQuat)) {
      gunDraw.remember(stanceSkeleton.right.hand, stanceSkeleton.left.hand, _chestFramePos, _chestFrameQuat);
    }
    const sheathed = sheath && knife && knifeHolds && holdsKnife && !restPoseOnly && presentation.phase === "playing" && stanceSkeleton?.left && stanceSkeleton.right
      ? sheath
      : null;
    if (sheathed && knife && knifeHolds && stanceSkeleton?.left && stanceSkeleton.right) {
      const leaves = firstPerson && knifeState.view.doing === "going";
      sheathed.place(playerChar?.visible === true, sheathDraw.inSheath && !leaves);
      _sheathFrame.look = knife.look;
      _sheathFrame.holds = knifeHolds;
      _sheathFrame.left = stanceSkeleton.left;
      _sheathFrame.right = stanceSkeleton.right;
      _sheathFrame.at = sheathed.at;
      _sheathFrame.stands = sheathed.turn;
      getChestFrame(stanceSkeleton, _sheathFrame.chest, _sheathFrame.turn);
      const { at, turn } = knifeHand.out;
      _sheathFrame.goesTo.copy(at).applyQuaternion(_knifeBody.turn).add(_knifeBody.eye);
      _sheathFrame.lies.copy(_knifeBody.turn).multiply(turn);
      if (!firstPerson) {
        sheathDraw.place(_sheathFrame);
        if (motionPosing && sheathDraw.reach > 0) playerMotion.parkour.leftTaken(stanceSkeleton);
        gripFingersRef.current?.layLeft(sheathDraw.fingers, sheathDraw.hooked);
      }
    } else if (sheath) sheath.root.visible = false;
    if (fpBodyRef.current) leaveArmsOut(fpBodyRef.current, playerMotion.enabled ? playerMotion.parkour.emptied : 0);
    if (stanceSkeleton && !restPoseOnly) {
      _punchBody.eye.copy(playerMotion.eyeSpot);
      _punchBody.yaw = controller.getAimYaw();
      _punchBody.pitch = controller.getPitch();
      _punchBody.own = ownShare;
      _punchBody.drawn = viewModelScale.value;
      punchHand.place(stanceSkeleton, punches.view, punches.melee.row, _punchBody, clampedDelta);
    }
    if (firstPerson) {
      // A fist and a knife keep the size they have before his chin.
      const { parkour } = playerMotion;
      updateViewModelArms(motionPosing ? parkour.handShare : 0, motionPosing ? parkour.rightShare : 0);
      const fade = fpBodyRef.current?.armFade;
      // (Of his fists he sees hand and forearm. In a strike the other shoulder comes ahead too.)
      const sleeve = Math.max(punchHand.sleeve, displayedGun ? 0 : guards * ownShare, knifeShown ? knifeHand.sleeve : 0);
      if (fade && sleeve > fade.value) fade.value = sleeve;
    }
    if (knife) {
      knifeHand.draw(knife, _knifeBody, knifeShown !== null && playerChar?.visible === true);
      if (sheathed && !firstPerson) {
        sheathDraw.show(_sheathFrame, knife.model.root);
        if (sheathDraw.on) {
          knife.model.root.visible = !sheathDraw.inSheath && playerChar?.visible === true;
          knife.model.fan(Math.min(knifeHand.fan.opening, sheathDraw.opens));
        }
      }
      if (live && knifeShown) for (const cue of knifeHand.out.sounds) audio.playKnifeCue(cue);
    }

    if (shots.length > 0) {
      stanceBlendRef.current.lastShotMs = nowMs;
      controller.alignBodyToAim();
    }
    const debugShots = takeHitboxDebugShots();
    if ((shots.length > 0 || debugShots) && bulletHittableMeshesDirtyRef.current) {
      bulletHittableMeshesRef.current = collectBulletHittables(scene);
      bulletHittableMeshesDirtyRef.current = false;
    }

    const { sim } = mover;
    _leavings.gun = playerChar?.visible ? displayedGun : null;
    _leavings.held = characterWeaponRef.current;
    _leavings.muzzle = characterMuzzleRef.current;
    const drawnBy = realCamera(camera);
    _leavings.camera = drawnBy;
    _leavings.feet = realController.getPosition();
    _leavings.velocity.set(sim.state.vx, sim.state.vy, sim.state.vz);
    _leavings.world = sim.world;
    _leavings.reload = reloadFrame;
    _leavings.open = gunPartsRef.current.open;
    _leavings.triggerHeld = fireInputHeld;
    _leavings.aimed = gunAimT;
    const shotCount = shots.length + (debugShots?.length ?? 0);
    for (let shotIdx = 0; shotIdx < shotCount; shotIdx += 1) {
      // Dev (?hitboxes) test shots start exactly at their origin, with no muzzle.
      const debugShot = shotIdx >= shots.length ? debugShots![shotIdx - shots.length] : null;
      const shot = debugShot
        ? {
          ...(shots[0] ?? DEBUG_SHOT_TEMPLATE),
          weaponId: debugShot.weaponId,
          weaponType: getWeapon(debugShot.weaponId).model,
          origin: debugShot.origin,
          direction: debugShot.direction,
          firedAtMs: nowMs - (debugShot.agoMs ?? 0),
          pelletIndex: 0,
          kick: null,
        }
        : shots[shotIdx];
      if (shot.pelletIndex === 0 && !debugShot) {
        leavings.shot(shot.weaponId, _leavings, nowMs);
        audio.playGunShot(shot.weaponId, shot.weaponType, !shot.lastRound);
        feel.shot(shot.weaponId, shot.lastRound);
        shotVisuals.fire(shot.weaponId, nowMs);
      }
      if (shot.kick) controller.addRecoil(shot.kick);

      // From here on it is a bullet: what the crosshair is on decides where it
      // goes, and it lands when it gets there (runtime/bullets.ts).
      let shotMuzzle: THREE.Vector3 | null = null;
      if (!debugShot && characterMuzzleRef.current && playerChar?.visible) {
        shotMuzzle = tempMuzzleRef.current;
        if (cleanShot) shotMuzzle.copy(cleanShot.muzzle);
        else characterMuzzleRef.current.getWorldPosition(shotMuzzle);
        mirrorPoint(shotMuzzle);
      }
      gunfire.fire(shot, debugShot || firstPerson ? shot.origin : mirrorPoint(_shotEye.copy(playerMotion.eyeSpot)), shotMuzzle, drawnBy);
    }
    gunfire.holdTrails(displayedGun && playerChar?.visible ? characterMuzzleRef.current : null, drawnBy, nowMs);
    gunfire.step(nowMs);
    leavings.step(_leavings, live, audio, nowMs);
    if (live) {
      const { current: felt } = feltRef;
      felt.gun = displayedGun?.id ?? null;
      felt.blockedBy = preUpdateFireState.reason;
      felt.firing = fireInputHeld;
      felt.raise = controller.getAdsLerp();
      feel.step(nowMs, felt);
    }

    const worldState = weapon.getWorldState();
    const displayedSlot = resolveDisplayedSlot(switchState, forcedDisplaySlot);
    // On the way into the eye as long as the back they hang on is in the picture.
    const showBackSlots = presentation.phase === "playing" && (!firstPerson || viewLerp < BACK_GONE_FROM);
    const backWeaponAttach = backWeaponAttachRef.current;
    const slingBone = characterBackBoneRef.current;
    let backWeaponAnchor = backWeaponAnchorRef.current;
    if (slingBone) {
      slingBone.getWorldPosition(
        tempBackWeaponAnchorWorldRef.current,
      );
      slingBone.getWorldQuaternion(
        tempBackWeaponAnchorQuatRef.current,
      );
      if (!backWeaponAnchor) {
        backWeaponAnchor = {
          position: tempBackWeaponAnchorWorldRef.current,
          quaternion: tempBackWeaponAnchorQuatRef.current,
        };
        backWeaponAnchorRef.current = backWeaponAnchor;
      }
    } else {
      backWeaponAnchor = null;
    }

    // Holstered guns hang on the back only for bodies with a sling attach;
    // pistol-stance guns go in the thigh holster.
    const thighAttach = thighHolsterAttachRef.current;
    const thighBone = stanceSkeletonRef.current?.thigh ?? null;
    let thighAnchor: typeof _thighAnchor | null = null;
    if (thighBone && thighAttach) {
      thighBone.getWorldPosition(_thighAnchor.position);
      thighBone.getWorldQuaternion(_thighAnchor.quaternion);
      thighAnchor = _thighAnchor;
    }
    const slotAOnThigh = holstersOnThigh(gunsRef.current.slotA, thighAttach);
    const slotBOnThigh = holstersOnThigh(gunsRef.current.slotB, thighAttach);
    // The legs stay solid in first person (runtime/fp-body.ts), so the thigh
    // holster stays too; back slings would hang over the camera there.
    const showThigh = presentation.phase === "playing";
    const showBackSlotA =
      (slotAOnThigh ? showThigh : showBackSlots && backWeaponAttach !== null) &&
      worldState.loadout.slotA.hasWeapon &&
      displayedSlot !== "slotA";
    updateBackWeaponMesh(
      backSlotARef.current,
      showBackSlotA,
      gunsRef.current.slotA,
      slotAOnThigh ? thighAnchor : backWeaponAnchor,
      slotAOnThigh ? thighAttach : backWeaponAttach?.slotA,
      characterModelScale,
    );
    updateBackWeaponMesh(
      backSlotBRef.current,
      (slotBOnThigh ? showThigh : showBackSlots && backWeaponAttach !== null) &&
        worldState.loadout.slotB.hasWeapon &&
        displayedSlot !== "slotB",
      gunsRef.current.slotB,
      slotBOnThigh ? thighAnchor : backWeaponAnchor,
      slotBOnThigh ? thighAttach : backWeaponAttach?.slotB,
      characterModelScale,
      showBackSlotA && !slotAOnThigh && !slotBOnThigh,
    );

    shotVisuals.update(nowMs, gunAimT);
    swapCamera(camera, playerMotion.eyeSpot);
    // Everything above goes by the camera of the aim.
    controller.turnView();

    const equipped = weapon.isEquipped();
    if (lastWeaponEquippedRef.current !== equipped) {
      lastWeaponEquippedRef.current = equipped;
      weaponEquippedCallbackRef.current(equipped);
    }

    const currentActiveWeapon = weapon.getActiveWeapon();
    if (lastActiveWeaponRef.current !== currentActiveWeapon) {
      lastActiveWeaponRef.current = currentActiveWeapon;
      activeWeaponCallbackRef.current(currentActiveWeapon);
    }

    if (BEHAVIOUR_PROBE_ENABLED) {
      recordFrame("runtime", {
        clip: nextAnimState,
        lowerBody: lowerBodyOverlayState,
        upperBody: upperBodyOverlayState,
        actionClip: movementActionClip,
        runState,
        crouchState: crouchTransitionState,
        crouchPose,
        directionPause: directionChangePauseActive,
        speedScales: [
          movementProfileWalkScale,
          movementProfileJogScale,
          movementProfileRunScale,
        ],
        sprintCarry: weaponSprinting,
        fireInput: fireInputHeld,
        scoped: scopedView,
        reloadLook: reloadLookRef.current,
        stance: { ...stanceBlendRef.current, lastShotMs: null },
      });
    }
  });

  // The picture of his twin, turned round: from here on in every frame, also while the range stands.
  useFrame(() => mirrorRef.current?.on());
  useLayoutEffect(() => {
    const mirror = new GunMirror(mirrorGroupRef.current!);
    mirrorRef.current = mirror;
    return () => mirror.letGo();
  }, []);
  useLayoutEffect(() => {
    if (!mirrorRef.current?.take(gunHand, scene)) return;
    // The other hand: nothing he held or did before goes on from its place, and in the pause it is seen at once.
    playerMotion.reset();
    viewChangeRef.current.forget();
    knife?.trail.clear();
    settleStanding(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only for another hand
  }, [gunHand, scene]);

  return (
    <>
      {jumpPads.map((pad, index) => (
        <JumpPadFx
          key={`jump-pad-${index}-${pad.minX.toFixed(2)}-${pad.minZ.toFixed(2)}`}
          pad={pad}
          index={index}
          activatedAtMs={jumpPadActivatedAt[index] ?? Number.NEGATIVE_INFINITY}
        />
      ))}
      <group ref={mirrorGroupRef}>
      <group ref={playerCharacterRef}>
        {characterModel ? <primitive object={characterModel} /> : (
          <>
            <mesh position={[0, 1.0, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.4, 0.55, 0.25]} />
              <meshStandardMaterial
                color="#4a6b82"
                roughness={0.7}
                metalness={0.1}
              />
            </mesh>
            <mesh position={[0, 1.48, 0]} castShadow receiveShadow>
              <sphereGeometry args={[0.14, 12, 12]} />
              <meshStandardMaterial
                color="#e8c9a4"
                roughness={0.85}
                metalness={0}
              />
            </mesh>
            <mesh position={[-0.1, 0.3, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.14, 0.6, 0.16]} />
              <meshStandardMaterial
                color="#3a4d5c"
                roughness={0.8}
                metalness={0.05}
              />
            </mesh>
            <mesh position={[0.1, 0.3, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.14, 0.6, 0.16]} />
              <meshStandardMaterial
                color="#3a4d5c"
                roughness={0.8}
                metalness={0.05}
              />
            </mesh>
            <mesh position={[-0.28, 0.92, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.12, 0.48, 0.12]} />
              <meshStandardMaterial
                color="#4a6b82"
                roughness={0.7}
                metalness={0.1}
              />
            </mesh>
            <mesh position={[0.28, 0.92, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.12, 0.48, 0.12]} />
              <meshStandardMaterial
                color="#4a6b82"
                roughness={0.7}
                metalness={0.1}
              />
            </mesh>
          </>
        )}
      </group>

      <group ref={backSlotARef} visible={false}>
        {guns.slotA ? <primitive object={guns.slotA.back} /> : null}
      </group>
      <group ref={backSlotBRef} visible={false}>
        {guns.slotB ? <primitive object={guns.slotB.back} /> : null}
      </group>

      <group ref={characterWeaponRef} visible={false}>
        {guns.slotA ? <primitive object={guns.slotA.hand} /> : null}
        {guns.slotB ? <primitive object={guns.slotB.hand} /> : null}
        <mesh
          ref={characterMuzzleRef}
          geometry={muzzleFlashGeometry}
          material={muzzleFlashMaterial}
          visible={false}
          frustumCulled={false}
          renderOrder={9}
          dispose={null}
        />
      </group>

      {knife ? (
        <group>
          <primitive object={knife.model.root} />
          <primitive object={knife.trail.root} />
          {knife.sheath ? <primitive object={knife.sheath.root} /> : null}
        </group>
      ) : null}
      </group>

      <ShotEffects color={targetColor} />
    </>
  );
});
