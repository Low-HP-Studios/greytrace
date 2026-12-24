import {
  forwardRef,
  type MutableRefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { updatePresentationCamera } from "./runtime/presentation-camera";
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
  recordShot,
  registerProbeReset,
  registerProbeSource,
} from "./runtime/behaviour-probe";
import { type AudioVolumeSettings, sharedAudioManager } from "../Audio";
import {
  type PlayerControllerApi,
  type RunFacingPhase,
  usePlayerController,
} from "../PlayerController";
import {
  raycastVisibleTargets,
  type TargetRaycastHit,
  type TargetVisualHandle,
} from "../target-logic";
import { type TargetStore, useTargetBlockers } from "../targets/target-store";
import {
  HITBOX_DEBUG_ENABLED,
  hitboxDebugApi,
  logHitboxDebugShot,
  takeHitboxDebugShots,
} from "./hitbox-debug";
import {
  type SniperRechamberState,
  type WeaponKind,
  type WeaponSlotId,
  type WeaponShotEvent,
  WeaponSystem,
  type WeaponSwitchState,
} from "../Weapon";
import type {
  GameSettings,
  MovementProfileSettings,
  ScenePresentation,
  TargetColor,
  WeaponAlignmentOffset,
} from "../types";
import {
  MOVEMENT_TUNING,
  resolveLocalPlanarVector,
  resolveTraversalGunDip,
  resolveTraversalHandPlant,
} from "../movement";
import type { MovementActionKind } from "../PlayerController";
import { gameNow } from "../game-clock";
import type { GtMovementActionClip } from "./character-clip-set";

import {
  type CharacterModelOverride,
  normalizeBoneName,
  resolveFootstepPlaybackRate,
  useCharacterModel,
} from "./CharacterModel";
import { ShotEffects } from "./ShotEffects";
import { type LoadedGun, useLoadoutGuns } from "./WeaponModels";
import { GunPartAnimator } from "../weapons/gun-parts";
import { type ForcedPlan, isReload, ReloadChoreographer, standingParts, type StrokeInput } from "../weapons/reload-choreography";
import { getPlan } from "../weapons/reloads";
import { GunInspect, type InspectSituation } from "../weapons/inspect";
import { DrawnGun } from "./runtime/drawn-gun";
import { muzzleWithoutInspect } from "./runtime/inspect-shot";
import { MAG } from "../weapons/reloads/plan";
import {
  BULLET_HIT_EPSILON,
  CANVAS_CAMERA,
  CHARACTER_YAW_OFFSET,
  type CharacterAnimState,
  RIFLE_RUN_START_MS,
  RIFLE_RUN_STOP_MS,
  TRACER_CAMERA_START_OFFSET,
  TRACER_DISTANCE,
  TRACER_MUZZLE_FORWARD_OFFSET,
  Z_AXIS,
} from "./scene-constants";
import type { PracticeMapDefinition } from "./practice-maps";
import {
  HitMarkerKind,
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
import { EMPTY_JUMP_PADS, findJumpPadIndexAtXZ } from "./runtime/jump-pads";
import { JumpPadFx } from "./runtime/JumpPadFx";
import {
  createWeaponHandAttach,
  updateBackWeaponMesh,
  createBackWeaponAttach,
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
  resetStanceArmStretch,
  swingGunToReach,
  turnChestForReach,
  getChestFrame,
  measureChestYaw,
  SHOULDERED_ELBOW_OUT,
  type StanceSkeleton,
} from "./runtime/weapon-stance";
import { IK_DEBUG_ENABLED, setIkDebugContext, setIkDebugTransient } from "./runtime/ik-debug";
import { beginIkCorrections } from "./runtime/ik-corrections";
import { GripFingers } from "./runtime/grip-fingers";
import { isShoulderedStance } from "../weapons/stances";
import { SightWindow } from "./runtime/sight-glass";
import { setMuzzleFlashSight } from "./runtime/shot-fx/muzzle-flash";
import { toViewModelPoint, updateViewModelScale, viewModelScale } from "./runtime/view-model";
import { muzzleFlashGeometry, muzzleFlashMaterial } from "./runtime/shot-fx/muzzle-flash";
import { shotVisuals } from "./runtime/shot-visuals";
import { PEEK_MAX_PULL, shoulderOutOfView, tipShoulderToReach, turnShouldersInPeek } from "./runtime/peek-shoulders";
import { PlayerMotion } from "./runtime/player-motion";
import { registerShadowCaster } from "./runtime/shadow-casters";
import {
  bendSpine,
  captureSpine,
  createSpineChain,
  restoreSpine,
  type SpineChain,
} from "./runtime/spine-pose";
import { notifyBulletHit, resolveShotDamage, raycastBulletWorld } from "./runtime/ballistics";
import { footstepSurfaceAt } from "./beach/beach-layout";
import { showHit } from "../hud/hit-events";
import { publishSpread } from "../hud/spread-readout";
import { publishLoadoutHud } from "../hud/loadout-hud-store";
import { publishSlideWait } from "../hud/slide-wait";
import { StanceTracker } from "../hud/stance";
import { TARGET_RULES } from "../target-health";
import { ADS_READY_T } from "../weapons/ads";
import { compileForPlay } from "./runtime/compile-for-play";
import type { SuitChoice } from "../suits/catalog";
import { getWeapon, type WeaponLoadout } from "../weapons/catalog";
import {
  type FirstPersonBody,
  createFirstPersonBody,
  disposeFirstPersonBody,
  placeFirstPersonBody,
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
  CROUCH_SPRINT_RELEASE_POSE,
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
  mantle: "rifleMantle",
  vault: "rifleVault",
  wallKick: "rifleWallKick",
  land: "rifleLand",
};
const VAULT_BODY_SINK = 0.9;
const TRAVERSAL_GUN_DIP_RAD = THREE.MathUtils.degToRad(MOVEMENT_TUNING.traversalGunDipDeg);
const _traversalDipAxis = new THREE.Vector3();
const _traversalDipQuat = new THREE.Quaternion();

export type {
  HitMarkerKind,
  AimingState,
  GameplayRuntimeHandle,
} from "./runtime/types";

type GameplayRuntimeProps = {
  practiceMap: PracticeMapDefinition;
  audioVolumes: AudioVolumeSettings;
  presentation: ScenePresentation;
  gameplayInputEnabled: boolean;
  sensitivity: GameSettings["sensitivity"];
  keybinds: GameSettings["keybinds"];
  crouchMode: GameSettings["crouchMode"];
  characterMotion: GameSettings["characterMotion"];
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
/** The pistol stays at eye line this long after a shot. */
const PISTOL_AIM_HOLD_MS = 900;
/** The trigger finger stays on the trigger this long after a shot (no on/off between taps). */
const TRIGGER_FINGER_HOLD_MS = 600;
/** Third person: how far the head tips down to watch the gun during a reload. */
const RELOAD_HEAD_DOWN_ANGLE = THREE.MathUtils.degToRad(22);
/** First person: how far the head tips to the magazine in a reload, and its share of a knock on the gun. About the line of sight: the aim stays. */
const RELOAD_VIEW_TIP = THREE.MathUtils.degToRad(0.45);
const RELOAD_VIEW_JOLT = 0.12;
/** First person, `?move2`: how much of a reload's pose the gun gives up while it is held up at a wall. */
const RELOAD_GIVES_AT_WALL = 0.75;
/** A weapon switch carries a pistol all the way to its thigh holster, a long gun part of the way to the back. */
const THIGH_HOLSTER_REACH = 1;
const BACK_HOLSTER_REACH = 0.45;
const _stancePlacement: WeaponStancePlacement = {
  pistolPose: null,
  chestQuaternion: null,
  holster: null,
  firstPersonSprint: 0,
};
const _pistolPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const _chestFramePos = new THREE.Vector3();
const _chestFrameQuat = new THREE.Quaternion();
const _holsterPose = {
  position: new THREE.Vector3(),
  quaternion: new THREE.Quaternion(),
  reach: 1,
  turn: new THREE.Quaternion(0, 0, 0, 0),
};
const _holsterOffset = new THREE.Vector3();
const _thighAnchor = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const _cameraForward = new THREE.Vector3();
const _gunHandTargets = createGunHandTargets();
const _torsoBend = new THREE.Quaternion();
const _torsoPart = new THREE.Quaternion();
/** Adds a turn to this frame's torso bend. */
function turnTorso(axis: THREE.Vector3, angle: number) {
  _torsoBend.premultiply(_torsoPart.setFromAxisAngle(axis, angle));
}
/** Easing (1/s) of the ready pose and the aim follow on the torso. */
const TORSO_BLEND_RATE = 14;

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
  backBone: THREE.Bone | null,
  backAttach: BackWeaponAttach | null,
  thighBone: THREE.Bone | null,
  thighAttach: BackWeaponPose | null,
  scale: number,
  out: { position: THREE.Vector3; quaternion: THREE.Quaternion; reach: number },
): boolean {
  const onThigh = holstersOnThigh(gun, thighAttach);
  const bone = onThigh ? thighBone : backBone;
  const attach = onThigh ? thighAttach : backAttach?.[slot] ?? null;
  if (!bone || !attach) return false;
  bone.matrixWorld.decompose(_thighAnchor.position, _thighAnchor.quaternion, _holsterOffset);
  const stacked = !onThigh && slot === "slotB" && otherGun !== null &&
    !holstersOnThigh(otherGun, thighAttach);
  computeHolsterPose(_thighAnchor, attach, scale, stacked, out.position, out.quaternion);
  // The hand instance has its origin on the grip; the holstered one is centred.
  _holsterOffset.copy(gun.centre).applyQuaternion(out.quaternion);
  out.position.sub(_holsterOffset);
  out.reach = onThigh ? THIGH_HOLSTER_REACH : BACK_HOLSTER_REACH;
  return true;
}

/** A shot from a sprint ends it; it goes on this long after the last one. */
const SPRINT_AFTER_SHOT_MS = 300;
/** A world surface closer than this to the aim point does not block the bullet (m). */
const MUZZLE_BLOCK_MARGIN = 0.05;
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

export const GameplayRuntime = forwardRef<
  GameplayRuntimeHandle,
  GameplayRuntimeProps
>(function GameplayRuntime({
  practiceMap,
  audioVolumes,
  presentation,
  gameplayInputEnabled,
  sensitivity,
  keybinds,
  crouchMode,
  characterMotion,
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
    setAnimState: setCharacterAnim,
    updateAnimation: updateCharacterAnimation,
    releaseClips: releaseCharacterClips,
    getFootstepSample,
  } = useCharacterModel(characterOverride);
  const restPoseOnly = characterModel?.userData.restPoseOnly === true;
  // "Character motion: New" (runtime/player-motion.ts); the controller steps it.
  const [playerMotion] = useState(() => new PlayerMotion());
  playerMotion.enabled = characterMotion === "new";
  useEffect(
    () =>
      characterModel && characterOverride
        ? playerMotion.attach(characterModel, characterOverride, releaseCharacterClips)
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
  const guns = useLoadoutGuns(loadout, presentation.phase === "playing");
  const gunsRef = useRef(guns);
  gunsRef.current = guns;

  const weaponRef = useRef<WeaponSystem>(new WeaponSystem());
  const gunPartsRef = useRef(new GunPartAnimator());
  useEffect(() => {
    const gunParts = gunPartsRef.current;
    // The loaded guns are cached across mounts: leave them at rest.
    return () => gunParts.reset();
  }, []);
  // Per-gun reload timeline: gun pose, left hand, parts and sound cues.
  const reloadChoreoRef = useRef(new ReloadChoreographer());
  const drawnGunRef = useRef(new DrawnGun());
  const inspectRef = useRef(new GunInspect());
  /** The weapon group's place without the inspect, and the muzzle of a shot that ends one. */
  const inspectRestRef = useRef({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), muzzle: new THREE.Vector3() });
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
  const wasCrouchedRef = useRef(false);
  const wasGroundedRef = useRef(true);
  const wasSlideMotionActiveRef = useRef(false);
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
  const lastCharacterAnimStateRef = useRef<CharacterAnimState>("idle");

  const menuCharacterKeyLightRef = useRef<THREE.PointLight>(null);
  const menuCharacterRimLightRef = useRef<THREE.PointLight>(null);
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

  const tempEndRef = useRef(new THREE.Vector3());
  const tempAimPointRef = useRef(new THREE.Vector3());
  const tempFireDirectionRef = useRef(new THREE.Vector3());
  const tempTracerOriginRef = useRef(new THREE.Vector3());
  const tempImpactNormalRef = useRef(new THREE.Vector3());
  const tempImpactNormalMatrixRef = useRef(new THREE.Matrix3());
  const raycasterRef = useRef(new THREE.Raycaster());
  const cameraTargetHitRef = useRef<TargetRaycastHit>({
    id: "",
    zone: "body",
    part: null,
    point: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 1, 0),
    distance: 0,
  });
  const bulletHittableMeshesRef = useRef<THREE.Object3D[]>([]);
  const bulletHittableMeshesDirtyRef = useRef(true);
  const lastSniperRechamberActiveRef = useRef<boolean | null>(null);
  /** The switch state of the last frame. */
  const lastSwitchRef = useRef<WeaponSwitchState>({
    active: false,
    shownSlot: null,
    toSlot: null,
    lowered: 0,
    remainingMs: 0,
  });
  const lastReloadActiveRef = useRef<boolean | null>(null);
  const lastReloadWeaponKindRef = useRef<WeaponKind | null>(null);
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
  const gripFingersRef = useRef<GripFingers | null>(null);
  // Smoothed stance blends: pistol aim and sprint, the pistol's chest
  // twist correction, and the arm IK weights.
  const stanceBlendRef = useRef({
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
  }, [camera, characterModel, guns.slotA, guns.slotB, playerMotion]);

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
    gripFingersRef.current = stanceSkeleton && new GripFingers(characterModel, stanceSkeleton.grips);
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

  // Starts building the body's shaders side by side; the first frame would build them one after another.
  useEffect(() => {
    if (characterModel) compileForPlay(gl, characterModel, camera, scene, sunCasts);
  }, [camera, characterModel, gl, scene, sunCasts]);

  // Only values of a shader the body always has, so a change in the menu costs nothing.
  useEffect(() => {
    fpBodyRef.current?.suit.wear(suit);
  }, [characterModel, suit]);

  useEffect(() => {
    audioRef.current.setVolumes(audioVolumes);
  }, [audioVolumes]);

  useEffect(() => {
    setJumpPadActivatedAt(jumpPads.map(() => Number.NEGATIVE_INFINITY));
  }, [jumpPads, spawnPosition]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio.cancelReload();
      audio.stopReloadCues();
      audio.cancelSniperShelling();
      audio.endGunRun(true);
    };
  }, []);

  // Each gun's own sounds: load the loadout's two sets in the background.
  useEffect(() => {
    audioRef.current.preloadGunSounds([loadout.primary, loadout.sidearm]);
  }, [loadout.primary, loadout.sidearm]);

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
  }, []);

  const handleAction = useCallback(
    (action: string) => {
      const weapon = weaponRef.current;
      if (action === "equipRifle" || action === "equipSniper" || action === "unarm") {
        switchGun((guns, nowMs) =>
          action === "unarm"
            ? guns.unarm(nowMs)
            : guns.setActiveSlot(action === "equipRifle" ? "slotA" : "slotB", nowMs));
        return;
      }
      if (action === "reload") {
        weapon.beginReload(gameNow());
        return;
      }
      if (action === "inspect") {
        inspectRef.current.ask();
        return;
      }
      if (action === "reset") {
        targetStore.reset();
      }
    },
    [switchGun, targetStore],
  );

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
  }, [loadout]);

  const handleTriggerChange = useCallback((firing: boolean) => {
    rifleFireIntentRef.current = firing;
    if (firing) {
      weaponRef.current.pressTrigger(gameNow());
    } else {
      weaponRef.current.releaseTrigger();
    }
  }, []);

  const handleTriggerCancel = useCallback(() => {
    rifleFireIntentRef.current = false;
    weaponRef.current.cancelTrigger();
  }, []);

  const handleUserGesture = useCallback(() => {
    audioRef.current.ensureStarted();
  }, []);

  const handleGetWeaponEquipped = useCallback(() => {
    return weaponRef.current.isEquipped();
  }, []);

  useEffect(() => {
    playerMotion.armed = () => weaponRef.current.isArmed();
  }, [playerMotion]);

  const handleGetActiveWeapon = useCallback(() => {
    return weaponRef.current.getActiveWeapon();
  }, []);

  const handleGetActiveGun = useCallback(() => {
    const id = weaponRef.current.getActiveWeaponId();
    return id ? getWeapon(id) : null;
  }, []);

  const handleGetIsAimBlocked = useCallback(() => {
    const nowMs = gameNow();
    const weapon = weaponRef.current;
    // The aim comes back up at the very end of a reload, a frame early, so a
    // held aim (and a buffered click) is exact once the gun can fire.
    const raiseMs = handleGetActiveGun()?.raiseMs ?? 0;
    return weapon.getReloadState(nowMs).remainingMs > raiseMs + 20 ||
      weapon.getSwitchState(nowMs).active;
  }, [handleGetActiveGun]);

  const targetBlockers = useTargetBlockers(targetStore);

  const controller = usePlayerController({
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
    keybinds,
    crouchMode,
    fov,
    inputEnabled: presentation.inputEnabled,
    gameplayInputEnabled,
    cameraEnabled: presentation.phase === "playing",
    onAction: handleAction,
    onTriggerChange: handleTriggerChange,
    onTriggerCancel: handleTriggerCancel,
    onUserGesture: handleUserGesture,
    getWeaponEquipped: handleGetWeaponEquipped,
    getActiveWeapon: handleGetActiveWeapon,
    getActiveGun: handleGetActiveGun,
    getIsAimBlocked: handleGetIsAimBlocked,
    motion: playerMotion,
  });

  controllerRef.current = controller;

  const resetForMenu = useCallback(() => {
    audioRef.current.cancelReload();
    audioRef.current.stopReloadCues();
    audioRef.current.cancelSniperShelling();
    audioRef.current.endGunRun(true);
    weaponRef.current.reset();
    controllerRef.current?.setPose(
      spawnPositionVector,
      spawnYaw,
      spawnPitch,
    );
    shotVisuals.clear(gameNow());
    lastActiveWeaponRef.current = "rifle";
    lastADSRef.current = false;
    lastFirstPersonRef.current = false;
    lastSniperRechamberActiveRef.current = false;
    lastReloadActiveRef.current = false;
    lastReloadWeaponKindRef.current = null;
    reloadChoreoRef.current.reset();
    inspectRef.current.stop();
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
    wasGroundedRef.current = true;
    wasSlideMotionActiveRef.current = false;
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
    controllerRef.current?.setMovementProfile({
      walkScale: 1,
      jogScale: 1,
      sprintScale: 1,
      allowSprint: true,
    });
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
    lastWeaponEquippedRef.current = true;
    weaponEquippedCallbackRef.current(true);
    setJumpPadActivatedAt(jumpPads.map(() => Number.NEGATIVE_INFINITY));
  }, [
    jumpPads,
    spawnPitch,
    spawnPositionVector,
    spawnYaw,
  ]);

  useEffect(() => {
    resetForMenu();
  }, [practiceMap.id, resetForMenu]);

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
    takeInHand: (slot, gunId) =>
      switchGun((weapon, nowMs) =>
        gunId
          ? weapon.takeInHand(slot, gunId, nowMs, { infiniteReserveAmmo: true })
          : weapon.setActiveSlot(slot, nowMs)),
    getSlotInHand: () => weaponRef.current.getSwitchState(gameNow()).toSlot,
  }), [resetForMenu, switchGun]);

  useFrame((_, delta) => {
    const clampedDelta = Math.min(delta, 1 / 20);
    const nowMs = gameNow();
    const weapon = weaponRef.current;
    const audio = audioRef.current;
    // A gun is not up before its model is there. One that failed to load is not waited for.
    if (presentation.phase === "playing") {
      if (guns.slotA || !guns.ready) weapon.waitForModel("slotA", guns.slotA?.id ?? null, nowMs);
      if (guns.slotB || !guns.ready) weapon.waitForModel("slotB", guns.slotB?.id ?? null, nowMs);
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
    /** The new movement (`?move2`) says itself what happened; else it is told from two frames. */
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
    const previousSlideMotionActive = wasSlideMotionActiveRef.current;
    if (!mover && slideMotionActive && !previousSlideMotionActive) {
      audio.playSlide();
    }
    wasSlideMotionActiveRef.current = slideMotionActive;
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
    const previousGrounded = wasGroundedRef.current;
    const justLanded = grounded && !previousGrounded;
    let landed = justLanded;
    let jumpPadLaunchIndex = -1;
    if (mover) {
      landed = false;
      const { items, count } = mover.events;
      for (let i = 0; i < count; i += 1) {
        const event = items[i];
        if (event.type === "landed") landed = true;
        else if (event.type === "padLaunched") jumpPadLaunchIndex = event.index;
        // After a drop the same slide goes on, and so does its sound.
        else if (event.type === "slideStarted" && !event.goesOn) audio.playSlide(event.pushed);
      }
      if (presentation.phase === "playing" && gameplayInputEnabled) publishSlideWait(mover.view.slideReady);
      if (mover.fellOut) controller.teleport(spawnPositionVector, spawnYaw, spawnPitch);
    } else if (!grounded && previousGrounded) {
      jumpPadLaunchIndex = findJumpPadIndexAtXZ(jumpPads, playerPosition.x, playerPosition.z);
    }
    wasGroundedRef.current = grounded;
    if (landed) {
      audio.playLanding();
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
      crouchExited && crouchKeyStillHeld && crouchMode === "hold";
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
    const movementProfileAllowSprint = !adsActive &&
      !firePrepIntent &&
      nowMs - stanceBlendRef.current.lastShotMs > SPRINT_AFTER_SHOT_MS &&
      crouchPose < CROUCH_SPRINT_RELEASE_POSE &&
      runState !== "stop";
    mover?.setFromGame(
      movement,
      firePrepIntent || nowMs - stanceBlendRef.current.lastShotMs <= SPRINT_AFTER_SHOT_MS,
    );
    if (!mover) controller.setMovementProfile({
      walkScale: movementProfileWalkScale,
      jogScale: movementProfileJogScale,
      sprintScale: movementProfileRunScale,
      allowSprint: movementProfileAllowSprint,
    });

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
      raisedGun.magnified &&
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
    // Head fades earlier than body to prevent camera clipping through face geometry
    const headPartMaskBlend = presentation.phase === "playing"
      ? THREE.MathUtils.smoothstep(viewLerp, 0.2, 0.5)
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
        ),
      );
    }

    const playerChar = playerCharacterRef.current;
    if (playerChar) {
      playerChar.position.set(
        playerPosition.x,
        playerPosition.y -
          SLIDE_CHARACTER_DROP * proceduralSlideBlend,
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
        updateCharacterAnimation(clampedDelta);
      }
      // Undo last frame's IK safety-net arm stretch before anything reads the arms.
      if (stanceSkeletonRef.current) resetStanceArmStretch(stanceSkeletonRef.current);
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
        audio.playFootstep(footstepVariant, footstepPlaybackRate, footstepSurfaceAt(playerPosition.y));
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
    if (fpBody && playerChar) {
      placeFirstPersonBody(
        fpBody,
        playerChar,
        camera,
        controller.getPitch(),
        weaponHandAttach ? firstPersonBodyMaskBlend : 0,
        // Over a vault the view stays low while the feet go up: the body goes down
        // with it, or the arms could not reach the gun.
        playerMotion.enabled && playerMotion.overObstacle ? VAULT_BODY_SINK : undefined,
        mover?.view.eyeSoft,
      );
      updateFirstPersonHeadPivot(fpBody);
    }
    playerMotion.keepFeetUp();

    const switchState = weapon.getSwitchState(nowMs);
    // A pump still sounding stops as its gun leaves the hands.
    const gunSwapped = switchState.shownSlot !== lastSwitchRef.current.shownSlot;
    if (gunSwapped) audio.endGunRun(true);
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
    playerMotion.gunBusy = Math.max(controller.getAdsLerp(), fireInputHeld ? 1 : 0);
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
    // First person: the gun swings into the sprint carry a little slower than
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
            stanceBlend.aim,
            stanceBlend.sprint,
            characterModelScale,
            _pistolPose.position,
            _pistolPose.quaternion,
          )
        ? _pistolPose
        : null;
      _stancePlacement.holster = switchState.active && stanceSlot &&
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
      playerMotion.gunHolder(camera, firstPersonBodyMaskBlend, gunAimT),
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
      displayedGun ? getWeapon(displayedGun.id).adsGunFov : fov,
      sightRaised,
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

    // First person, mantle and vault: a short dip of the camera-held gun
    // (both hands stay on it; the arms are solved onto it below).
    const traversalGunDip = firstPerson && characterWeaponRef.current
      ? resolveTraversalGunDip(movementAction.kind, movementAction.progress) *
        (1 - controller.getAdsLerp())
      : 0;
    if (traversalGunDip > 0.001 && characterWeaponRef.current) {
      const gunGroup = characterWeaponRef.current;
      _traversalDipAxis.set(0, 1, 0).applyQuaternion(camera.quaternion);
      gunGroup.position.addScaledVector(
        _traversalDipAxis,
        -MOVEMENT_TUNING.traversalGunDropM * traversalGunDip,
      );
      _traversalDipAxis.set(1, 0, 0).applyQuaternion(camera.quaternion);
      _traversalDipQuat.setFromAxisAngle(
        _traversalDipAxis,
        -TRAVERSAL_GUN_DIP_RAD * traversalGunDip,
      );
      gunGroup.quaternion.premultiply(_traversalDipQuat);
    }

    if (mover && motionPosing && firstPerson && characterWeaponRef.current) {
      playerMotion.parkour.carryGun(
        characterWeaponRef.current, camera, displayedGun?.rig.muzzle?.length() ?? 0.5, controller.getAdsLerp(),
      );
    }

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
    _inspectSituation.ready = !weapon.getFireState(nowMs).blocked;
    _inspectSituation.busy = !gameplayInputEnabled || fireInputHeld || sprinting || !grounded ||
      controller.getAdsLerp() > 0 || slideState.active || movementAction.kind !== "none";
    const inspect = inspectRef.current.step(_inspectSituation, nowMs);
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
    for (const { cue, gain, rate } of reloadFrame.cues) {
      if (reloadFrame.weaponId) {
        audio.playReloadCue(reloadFrame.weaponId, cue, gain, rate);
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
          (mover && motionPosing && firstPerson ? 1 - RELOAD_GIVES_AT_WALL * playerMotion.parkour.cue.gunUp : 1) *
          // While he aims nothing but a reload moves the sights.
          (isReload(reloadFrame) ? 1 : 1 - controller.getAdsLerp()),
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
    const shots = weapon.update(clampedDelta, nowMs, camera);
    if (firstPerson && reloadFrame.active && isReload(reloadFrame)) {
      camera.rotateZ((RELOAD_VIEW_TIP * reloadFrame.weight - RELOAD_VIEW_JOLT * reloadFrame.jolt) * (1 - controller.getAdsLerp()));
    }
    if (presentation.phase === "playing") {
      publishSpread(
        weapon.getCurrentSpreadDegrees(nowMs),
        controller.getAdsLerp(),
        (camera as THREE.PerspectiveCamera).fov,
        viewHeight,
        clampedDelta,
      );
    }
    // Dry fire: one click per trigger press on an empty magazine or mid-reload.
    const dryFires = weapon.getDryFireEvents();
    for (let i = 0; i < dryFires.length; i += 1) {
      audio.playDryFire(dryFires[i].weaponId);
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

    // A shot ends an inspect and leaves from where the muzzle would be without it.
    const inspectShot = shots.length > 0 && reloadFrame.active && reloadFrame.kind === "inspect" && !!characterMuzzleRef.current;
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
      stanceBlend.right = THREE.MathUtils.damp(stanceBlend.right, 1, ARM_IK_BLEND_RATE, clampedDelta);
      const madeGrip = gripFingersRef.current?.get(displayedGun.id) ?? null;
      stanceBlend.left = stanceBlend.right *
        // In first person the left hand goes down with the gun: let go, it would hang in the view.
        (firstPerson ? 1 : 1 - resolveSwitchPoseBlend(switchState)) *
        // The left hand plants on the ledge in third person only: in first
        // person it would leave the view and the gun with no hands.
        (firstPerson ? 1 : 1 - resolveTraversalHandPlant(movementAction.kind, movementAction.progress));
      const handReload = reloadFrame.active ? reloadFrame : null;
      setIkDebugTransient(switchState.active || reloadFrame.active);
      setIkDebugContext(firstPerson, controller.getAdsLerp(), leanValue, displayedGun.id);
      beginIkCorrections();
      beginStanceFrame(clampedDelta);
      const drawn = !firstPerson && !motionPosing && switchState.active && playerChar !== null;
      const pulledIn = displayedGun.stance === "heavy";
      if (drawn && pulledIn) drawnGunRef.current.keep(displayedGun, ikWeaponGroup, playerChar.position);
      if (inspectShot) {
        const longGun = isShoulderedStance(displayedGun.stance);
        const heavy = displayedGun.stance === "heavy";
        muzzleWithoutInspect(
          stanceSkeleton, displayedGun, ikWeaponGroup, weaponHandAttach, characterModelScale,
          inspectRestRef.current,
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
          inspectRestRef.current.muzzle,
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
          (1 - controller.getAdsLerp()) * (mover ? playerMotion.parkour.reachPull(switchState.lowered) : 1),
          _gunHandTargets,
          playerMotion.enabled ? PEEK_MAX_PULL : Infinity,
          undefined,
          mover ? playerMotion.parkour.reloadRoom : 1,
        );
        // Aiming the gun cannot move: the hidden chest turns instead.
        // (A pistol of the new motion hangs from the chest: that stays as posed.)
        if ((!handReload || !isReload(handReload)) && !(motionPosing && pistolHeld)) {
          turnChestForReach(stanceSkeleton, _gunHandTargets);
          if (motionPosing) tipShoulderToReach(stanceSkeleton, _gunHandTargets);
        }
      }
      if (mover && motionPosing) {
        const { parkour } = playerMotion;
        parkour.placeLeftHand(stanceSkeleton, _gunHandTargets, characterModelScale);
        // Off a gun that is put away, but not off the edge.
        stanceBlend.left = Math.max(stanceBlend.left, stanceBlend.right * parkour.handShare);
      }
      // Third person, the rifle clips bend the elbows for their own hold; a made one sets them.
      const keepClipElbows = !madeGrip && !firstPerson && isShoulderedStance(displayedGun.stance)
        ? displayedGun.stance === "heavy" ? 0.3 : 1
        : 0;
      applyStanceArmIK(
        stanceSkeleton,
        displayedGun.stance,
        _gunHandTargets,
        stanceBlend.right,
        stanceBlend.left,
        keepClipElbows,
        madeGrip && !firstPerson && isShoulderedStance(displayedGun.stance) ? SHOULDERED_ELBOW_OUT : undefined,
      );
      if (mover && motionPosing) playerMotion.parkour.keepHands(stanceSkeleton, displayedGun, firstPerson ? camera.position : null);
      // The gun's made finger poses; the right index on the trigger while it is in use.
      const onTrigger = !handReload && !switchState.active && stanceBlend.sprint < 0.5 &&
        (fireInputHeld || nowMs - stanceBlend.lastShotMs < TRIGGER_FINGER_HOLD_MS || controller.getAdsLerp() > 0.6);
      if (drawn && !pulledIn) drawnGunRef.current.keep(displayedGun, ikWeaponGroup, playerChar.position);
      const gripFingers = gripFingersRef.current;
      if (gripFingers && madeGrip) {
          gripFingers.apply(
            madeGrip, stanceBlend.right, stanceBlend.left, onTrigger, handReload, displayedGun.parts.reload, clampedDelta,
            playerMotion.parkour.fingers,
          );
      } else gripFingers?.release();
      gripFingers?.record(displayedGun.rig.root, stanceSkeleton.right?.hand ?? null, stanceSkeleton.left?.hand ?? null, clampedDelta);
    } else {
      stanceBlend.right = 0;
      stanceBlend.left = 0;
      if (mover && motionPosing && stanceSkeleton && !displayedGun) {
        const { parkour } = playerMotion;
        const own = 1 - playerMotion.keptShare;
        parkour.placeFreeArms(stanceSkeleton, _gunHandTargets, characterModelScale, own);
        parkour.keepHands(stanceSkeleton, null, firstPerson ? camera.position : null);
        // The arms are solved as they are for a gun: one drawn now has them at once.
        stanceBlend.right = own;
        stanceBlend.left = own;
        gripFingersRef.current?.loose(parkour.handShare, own, clampedDelta);
      } else gripFingersRef.current?.release();
    }

    if (shots.length > 0) {
      stanceBlendRef.current.lastShotMs = nowMs;
      controller.alignBodyToAim();
    }
    const debugShots = takeHitboxDebugShots();
    if ((shots.length > 0 || debugShots) && bulletHittableMeshesDirtyRef.current) {
      const meshes: THREE.Object3D[] = [];
      scene.traverse((child) => {
        if (
          (child as THREE.Mesh).isMesh &&
          child.userData?.bulletHittable === true
        ) {
          meshes.push(child);
        }
      });
      bulletHittableMeshesRef.current = meshes;
      bulletHittableMeshesDirtyRef.current = false;
    }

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
          pelletIndex: 0,
          kick: null,
        }
        : shots[shotIdx];
      if (shot.pelletIndex === 0 && !debugShot) {
        audio.playGunShot(shot.weaponId, shot.weaponType, !shot.lastRound);
        shotVisuals.fire(shot.weaponId, nowMs);
      }
      if (shot.kick) controller.addRecoil(shot.kick);

      // What the crosshair is on decides the hit: the nearest target hitbox or
      // world surface along the camera ray. The bullet then flies from the
      // muzzle to that point; a world surface in between stops it. A target the
      // crosshair is not on is never hit (no third-person parallax hits).
      const cameraTargetHit = raycastVisibleTargets(
        shot.origin,
        shot.direction,
        targetStore.getShootable(),
        targetVisualRegistryRef.current,
        Number.POSITIVE_INFINITY,
        cameraTargetHitRef.current,
      );
      const cameraWorldHit = raycastBulletWorld(
        bulletHittableMeshesRef.current,
        shot.origin,
        shot.direction,
        raycasterRef.current,
        tempImpactNormalRef.current,
        tempImpactNormalMatrixRef.current,
      );

      const tracerOrigin = tempTracerOriginRef.current;
      const muzzle = characterMuzzleRef.current;
      const usedMuzzle = !debugShot && !!muzzle && !!playerChar?.visible;
      if (usedMuzzle) {
        if (inspectShot) tracerOrigin.copy(inspectRestRef.current.muzzle);
        else muzzle.getWorldPosition(tracerOrigin);
      } else {
        tracerOrigin.copy(shot.origin);
      }

      const cameraTargetVisible = !!cameraTargetHit &&
        (!cameraWorldHit ||
          cameraTargetHit.distance <=
            cameraWorldHit.distance + BULLET_HIT_EPSILON);

      const aimPoint = tempAimPointRef.current;
      if (cameraTargetHit && cameraTargetVisible) {
        aimPoint.copy(cameraTargetHit.point);
      } else if (cameraWorldHit) {
        aimPoint.copy(cameraWorldHit.point);
      } else {
        aimPoint.copy(shot.origin).addScaledVector(
          shot.direction,
          TRACER_DISTANCE,
        );
      }

      const fireDirection = tempFireDirectionRef.current;
      fireDirection.copy(aimPoint).sub(tracerOrigin);
      let fireDistance = fireDirection.length();
      if (fireDistance > BULLET_HIT_EPSILON) {
        fireDirection.multiplyScalar(1 / fireDistance);
      } else {
        fireDirection.copy(shot.direction);
        fireDistance = TRACER_DISTANCE;
      }

      if (usedMuzzle) {
        tracerOrigin.addScaledVector(
          fireDirection,
          TRACER_MUZZLE_FORWARD_OFFSET,
        );
        fireDirection.copy(aimPoint).sub(tracerOrigin);
        fireDistance = fireDirection.length();
        if (fireDistance > BULLET_HIT_EPSILON) {
          fireDirection.multiplyScalar(1 / fireDistance);
        } else {
          fireDirection.copy(shot.direction);
          fireDistance = TRACER_DISTANCE;
        }
      }

      // World between the muzzle and the aim point (stopping just short of it,
      // so the surface the crosshair is on does not count as a blocker).
      const worldHit = raycastBulletWorld(
        bulletHittableMeshesRef.current,
        tracerOrigin,
        fireDirection,
        raycasterRef.current,
        tempImpactNormalRef.current,
        tempImpactNormalMatrixRef.current,
        Math.max(0, fireDistance - MUZZLE_BLOCK_MARGIN),
      );
      const resolvedTargetHit = cameraTargetHit && cameraTargetVisible && !worldHit
        ? cameraTargetHit
        : null;
      if (resolvedTargetHit) {
        // Damage range: from the muzzle (the player), not the third-person camera.
        resolvedTargetHit.distance = tracerOrigin.distanceTo(resolvedTargetHit.point);
      }
      const blockedWorldHit = worldHit ?? (resolvedTargetHit ? null : cameraWorldHit);
      recordShot(shot, resolvedTargetHit, worldHit !== null, blockedWorldHit?.point ?? null, targetStore.getShootable());
      if (HITBOX_DEBUG_ENABLED && !resolvedTargetHit) {
        logHitboxDebugShot({
          weaponId: shot.weaponId,
          target: null,
          zone: null,
          part: null,
          distance: null,
          damage: 0,
          hpBefore: null,
          hpAfter: null,
          killed: false,
          blockedByWorld: !!worldHit || (!!cameraTargetHit && !cameraTargetVisible),
        });
      }

      if (resolvedTargetHit) {
        tempEndRef.current.copy(resolvedTargetHit.point);
        const resolvedDamage = resolveShotDamage(shot, resolvedTargetHit);
        const hitResult = targetStore.hit(resolvedTargetHit.id, resolvedDamage, nowMs);
        const killed = hitResult?.killed ?? false;
        const hitType: "head" | "body" | "leg" = resolvedTargetHit.zone;
        if (HITBOX_DEBUG_ENABLED) {
          logHitboxDebugShot({
            weaponId: shot.weaponId,
            target: resolvedTargetHit.id,
            zone: resolvedTargetHit.zone,
            part: resolvedTargetHit.part,
            distance: resolvedTargetHit.distance,
            damage: resolvedDamage,
            hpBefore: hitResult?.hpBefore ?? null,
            hpAfter: hitResult?.hpAfter ?? null,
            killed,
            blockedByWorld: false,
          });
        }

        shotVisuals.hitTarget(shot.weaponId, resolvedTargetHit, hitResult?.kind === "drone", nowMs);
        audio.playHit(hitType === "head" ? "head" : "body");
        const markerKind: HitMarkerKind = killed
          ? "kill"
          : hitType === "head"
          ? "head"
          : "body";
        showHit(markerKind, resolvedDamage, resolvedTargetHit.id);
        if (killed) {
          audio.playKill();
        }
      } else if (blockedWorldHit) {
        tempEndRef.current.copy(blockedWorldHit.point);
        shotVisuals.hitWorld(shot.weaponId, blockedWorldHit, nowMs);
        notifyBulletHit(blockedWorldHit);
      } else {
        tempEndRef.current.copy(aimPoint);
      }

      if (
        !usedMuzzle &&
        tracerOrigin.distanceToSquared(tempEndRef.current) >
          (TRACER_CAMERA_START_OFFSET + 0.04) ** 2
      ) {
        tracerOrigin.addScaledVector(fireDirection, TRACER_CAMERA_START_OFFSET);
      }

      // The tracer leaves the muzzle where the zoomed view draws it.
      if (usedMuzzle) toViewModelPoint(tracerOrigin, camera);
      shotVisuals.tracer(shot.weaponId, tracerOrigin, tempEndRef.current, nowMs);
    }

    const worldState = weapon.getWorldState();
    const displayedSlot = resolveDisplayedSlot(switchState, forcedDisplaySlot);
    const showBackSlots = presentation.phase === "playing" && !firstPerson;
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
      switchState,
      -1,
      slotAOnThigh ? thighAnchor : backWeaponAnchor,
      slotAOnThigh ? thighAttach : backWeaponAttach?.slotA,
      characterModelScale,
      false,
      slotAOnThigh ? 0 : 1,
    );
    updateBackWeaponMesh(
      backSlotBRef.current,
      (slotBOnThigh ? showThigh : showBackSlots && backWeaponAttach !== null) &&
        worldState.loadout.slotB.hasWeapon &&
        displayedSlot !== "slotB",
      switchState,
      1,
      slotBOnThigh ? thighAnchor : backWeaponAnchor,
      slotBOnThigh ? thighAttach : backWeaponAttach?.slotB,
      characterModelScale,
      showBackSlotA && !slotAOnThigh && !slotBOnThigh,
      slotBOnThigh ? 0 : 1,
    );

    shotVisuals.update(nowMs, gunAimT);

    updatePresentationCamera({
      camera,
      presentation,
      playerPosition: controller.getPosition(),
      aimYaw: controller.getAimYaw(),
      nowMs,
      delta: clampedDelta,
      keyLight: menuCharacterKeyLightRef.current,
      rimLight: menuCharacterRimLightRef.current,
    });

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
          movementProfileAllowSprint,
        ],
        sprintCarry: weaponSprinting,
        fireInput: fireInputHeld,
        scoped: scopedView,
        reloadLook: reloadLookRef.current,
        stance: { ...stanceBlendRef.current, lastShotMs: null },
      });
    }
  });

  return (
    <>
      <pointLight
        ref={menuCharacterKeyLightRef}
        position={[0, 0, 0]}
        intensity={0}
        distance={9}
        decay={1.55}
        color="#ffe7c8"
      />
      <pointLight
        ref={menuCharacterRimLightRef}
        position={[0, 0, 0]}
        intensity={0}
        distance={12}
        decay={2}
        color="#8eb5ff"
      />
      {jumpPads.map((pad, index) => (
        <JumpPadFx
          key={`jump-pad-${index}-${pad.minX.toFixed(2)}-${pad.minZ.toFixed(2)}`}
          pad={pad}
          index={index}
          activatedAtMs={jumpPadActivatedAt[index] ?? Number.NEGATIVE_INFINITY}
        />
      ))}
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

      <ShotEffects color={targetColor} />
    </>
  );
});
