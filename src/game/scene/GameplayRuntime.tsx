import {
  forwardRef,
  type MutableRefObject,
  startTransition,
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
import { PerfSampler } from "./runtime/perf-sampler";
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
} from "../Targets";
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
} from "../Weapon";
import type {
  GameSettings,
  MovementProfileSettings,
  PerfMetrics,
  PlayerSnapshot,
  ScenePresentation,
  TargetState,
  WeaponAlignmentOffset,
} from "../types";
import {
  MOVEMENT_TUNING,
  resolveLocalPlanarVector,
  resolveTraversalGunDip,
  resolveTraversalHandPlant,
} from "../movement";
import type { MovementActionKind } from "../PlayerController";
import type { GtMovementActionClip } from "./character-clip-set";

import {
  type CharacterModelOverride,
  normalizeBoneName,
  resolveFootstepPlaybackRate,
  useCharacterModel,
} from "./CharacterModel";
import { BloodImpactMarks, BulletImpactMarks } from "./ImpactMarks";
import { type LoadedGun, useLoadoutGuns } from "./WeaponModels";
import { GunPartAnimator } from "../weapons/gun-parts";
import { ReloadChoreographer } from "../weapons/reload-choreography";
import {
  BLOOD_SPLAT_LIFETIME_MS,
  type BloodSplatMark,
  BULLET_HIT_EPSILON,
  BULLET_IMPACT_CLEANUP_INTERVAL_MS,
  BULLET_IMPACT_LIFETIME_MS,
  BULLET_IMPACT_MARK_SURFACE_OFFSET,
  type BulletImpactMark,
  CANVAS_CAMERA,
  CHARACTER_YAW_OFFSET,
  type CharacterAnimState,
  MAX_BLOOD_SPLAT_MARKS,
  MAX_BULLET_IMPACT_MARKS,
  MIN_TRACER_DISTANCE,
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
  ShotFiredState,
  GameplayRuntimeHandle,
} from "./runtime/types";
import {
  HEAD_YAW_AXIS,
  X_AXIS,
  HEAD_YAW_QUAT,
  HEAD_PITCH_QUAT,
  UPPER_TORSO_LEAN_QUAT,
  UPPER_TORSO_PITCH_QUAT,
  SLIDE_UPPER_TORSO_PITCH_QUAT,
  UPPER_TORSO_LEAN_ANGLE,
  LOWER_TORSO_LEAN_ANGLE,
  LOWER_TORSO_LEAN_QUAT,
  SLIDE_LOWER_TORSO_PITCH_QUAT,
  CROUCH_AIM_HEAD_LIFT_ANGLE,
  CROUCH_AIM_UPPER_TORSO_LIFT_ANGLE,
  SLIDE_UPPER_TORSO_BACK_ANGLE,
  SLIDE_LOWER_TORSO_BACK_ANGLE,
  SLIDE_CHARACTER_DROP,
  AIM_PITCH_TORSO_FRACTION,
  AIM_PITCH_HEAD_FRACTION,
  AIM_YAW_TORSO_FRACTION,
  RIFLE_READY_PITCH_TORSO_FRACTION,
  AIM_PITCH_TORSO_QUAT,
  AIM_PITCH_HEAD_QUAT,
  AIM_YAW_TORSO_QUAT,
  RIFLE_READY_YAW_OFFSET,
  RIFLE_READY_YAW_QUAT,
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
  SNIPER_HIDE_ADS_T,
  shouldShowBackWeapon,
  updateTracerMesh,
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
  type StanceSkeleton,
} from "./runtime/weapon-stance";
import { setIkDebugContext, setIkDebugTransient } from "./runtime/ik-debug";
import { beginIkCorrections } from "./runtime/ik-corrections";
import { applyFingerFit, recordHandJitter } from "./runtime/finger-fit";
import { isShoulderedStance } from "../weapons/stances";
import { resolveShotDamage, raycastBulletWorld } from "./runtime/ballistics";
import { getWeapon, type WeaponLoadout } from "../weapons/catalog";
import {
  CharacterVisibilityMaterialEntry,
  collectCharacterVisibilityMaterials,
  resolveFirstPersonVisibilityCategory,
  applyCharacterFirstPersonMask,
  ensureUpperArmAttribute,
  installUpperArmFade,
} from "./runtime/first-person-mask";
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
  SLIDE_ENTRY_VISUAL_SECONDS,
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
const TRAVERSAL_GUN_DIP_RAD = THREE.MathUtils.degToRad(MOVEMENT_TUNING.traversalGunDipDeg);
const _traversalDipAxis = new THREE.Vector3();
const _traversalDipQuat = new THREE.Quaternion();

export type {
  HitMarkerKind,
  AimingState,
  ShotFiredState,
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
  fov: number;
  weaponAlignment: WeaponAlignmentOffset;
  movement: MovementProfileSettings;
  loadout: WeaponLoadout;
  targets: TargetState[];
  targetVisualRegistryRef: MutableRefObject<Map<string, TargetVisualHandle>>;
  onTargetHit: (targetId: string, damage: number, nowMs: number) => void;
  onResetTargets: () => void;
  onPlayerSnapshot: (snapshot: PlayerSnapshot) => void;
  onPerfMetrics: (metrics: PerfMetrics) => void;
  onHitMarker: (kind: HitMarkerKind, damage: number, targetId: string) => void;
  onShotFired: (state: ShotFiredState) => void;
  onWeaponEquippedChange: (equipped: boolean) => void;
  onActiveWeaponChange: (weapon: WeaponKind) => void;
  onSniperRechamberChange: (state: SniperRechamberState) => void;
  onAimingStateChange: (state: AimingState) => void;
  onCriticalAssetsReadyChange?: (ready: boolean) => void;
  characterOverride?: CharacterModelOverride;
  onPauseMenuToggle?: () => void;
};

// Head joint position relative to the first-person camera, in the character's
// own frame (+Z forward), as it is in the standing aim pose (the camera's eye
// height is a little below the 1.65 m bodies' head joint).
const FIRST_PERSON_HEAD_FROM_CAMERA = new THREE.Vector3(0, 0.085, -0.07);
const _fpHeadLocal = new THREE.Vector3();
// Camera near plane while aiming: the eye point sits on the camera, and the
// nearest sight parts (rear blade, optic body, 2x reticle) are 6-8 cm ahead.
const ADS_CAMERA_NEAR = 0.04;
// How far into the ADS raise the magnified-optic view takes over.
const SCOPED_VIEW_ADS_T = 0.9;
const _fpShift = new THREE.Vector3();

// Per-weapon stances (runtime/weapon-stance.ts).
/** How far the heavy may slide back at the hip before the stock meets the body. */
const HEAVY_HIP_MAX_PULL = 0.25;
// Third person, shouldered guns: pull the gun back (at most this far, metres)
// only once a hand would have to reach past this share of the arm.
const THIRD_PERSON_MAX_PULL = 0.3;
const THIRD_PERSON_REACH_SHARE = 0.98;
// ... and, if that is not enough, swing it about the grip (at most this far).
const THIRD_PERSON_MAX_SWING = THREE.MathUtils.degToRad(50);
/**
 * Share of the chest twist taken out while holding a pistol. The pistol clips
 * are already square (so this measures ~0 over them); it still matters where a
 * rifle clip plays the whole body, as in the sprint.
 */
const PISTOL_TWIST_REDUCTION = 0.8;
/** How fast the stance blends follow their targets (1/s, THREE.MathUtils.damp). */
const STANCE_BLEND_RATE = 10;
const ARM_IK_BLEND_RATE = 14;
/** The pistol stays at eye line this long after a shot. */
const PISTOL_AIM_HOLD_MS = 900;
/** The trigger finger stays on the trigger this long after a shot (no on/off between taps). */
const TRIGGER_FINGER_HOLD_MS = 600;
/** Third person: how far the head tips down to watch the gun during a reload. */
const RELOAD_HEAD_DOWN_ANGLE = THREE.MathUtils.degToRad(22);
/** A weapon switch carries a pistol all the way to its thigh holster, a long gun part of the way to the back. */
const THIGH_HOLSTER_REACH = 1;
const BACK_HOLSTER_REACH = 0.45;
const _stancePlacement: WeaponStancePlacement = {
  pistolPose: null,
  chestQuaternion: null,
  holster: null,
};
const _pistolPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const _chestFramePos = new THREE.Vector3();
const _chestFrameQuat = new THREE.Quaternion();
const _holsterPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), reach: 1 };
const _holsterOffset = new THREE.Vector3();
const _thighAnchor = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const _cameraForward = new THREE.Vector3();
const _gunHandTargets = createGunHandTargets();
const _twistQuat = new THREE.Quaternion();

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

/** A world surface closer than this to the aim point does not block the bullet (m). */
const MUZZLE_BLOCK_MARGIN = 0.05;
/** Base fields for dev test shots (?hitboxes) fired when no real shot is in the frame. */
const DEBUG_SHOT_TEMPLATE: WeaponShotEvent = {
  timestamp: 0,
  shotIndex: 0,
  pelletIndex: 0,
  weaponId: "arc",
  weaponType: "rifle",
  origin: new THREE.Vector3(),
  direction: new THREE.Vector3(0, 0, -1),
  recoilPitchRadians: 0,
  recoilYawRadians: 0,
  recoveryMs: 0,
  recoveryDelayMs: 0,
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
  fov,
  weaponAlignment,
  movement,
  loadout,
  targets,
  targetVisualRegistryRef,
  onTargetHit,
  onResetTargets,
  onPlayerSnapshot,
  onPerfMetrics,
  onHitMarker,
  onShotFired,
  onWeaponEquippedChange,
  onActiveWeaponChange,
  onSniperRechamberChange,
  onAimingStateChange,
  onCriticalAssetsReadyChange,
  characterOverride,
  onPauseMenuToggle,
}: GameplayRuntimeProps, ref) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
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
    getFootstepSample,
  } = useCharacterModel(characterOverride);
  const restPoseOnly = characterModel?.userData.restPoseOnly === true;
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
  const characterModelScale = characterModel?.scale.x ?? 1;
  // This gun's own model for the primary (slot A) and sidearm (slot B).
  const guns = useLoadoutGuns(loadout);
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
  /** Last frame's reload pose weight: the head looks down at the gun (third person). */
  const reloadLookRef = useRef(0);
  const audioRef = useRef(sharedAudioManager);
  const controllerRef = useRef<PlayerControllerApi | null>(null);
  const targetsRef = useRef(targets);
  const targetRevealRef = useRef(presentation.targetReveal);
  targetRevealRef.current = presentation.targetReveal;
  const latestControllerSnapshotRef = useRef<PlayerSnapshot | null>(null);
  // Last HUD-relevant weapon values sent up (compared field by field, no
  // per-frame string building). [magA, reserveA, magB, reserveB, reloadActive,
  // reloadWeaponKind (0 none, 1 rifle, 2 sniper), reload progress %].
  const lastHudSyncRef = useRef<number[]>([-1, -1, -1, -1, -1, -1, -1]);
  const [impactMarks, setImpactMarks] = useState<BulletImpactMark[]>([]);
  const [bloodSplats, setBloodSplats] = useState<BloodSplatMark[]>([]);
  const [jumpPadActivatedAt, setJumpPadActivatedAt] = useState<number[]>(
    () => jumpPads.map(() => Number.NEGATIVE_INFINITY),
  );

  const playerSnapshotCallbackRef = useRef(onPlayerSnapshot);
  const perfCallbackRef = useRef(onPerfMetrics);
  const targetHitCallbackRef = useRef(onTargetHit);
  const resetTargetsCallbackRef = useRef(onResetTargets);
  const hitMarkerCallbackRef = useRef(onHitMarker);
  const shotFiredCallbackRef = useRef(onShotFired);
  const weaponEquippedCallbackRef = useRef(onWeaponEquippedChange);
  const activeWeaponCallbackRef = useRef(onActiveWeaponChange);
  const sniperRechamberCallbackRef = useRef(onSniperRechamberChange);
  const aimingStateCallbackRef = useRef(onAimingStateChange);

  const perfSamplerRef = useRef(new PerfSampler());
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
  const lastCharacterAnimStateRef = useRef<CharacterAnimState>("idle");

  const menuCharacterKeyLightRef = useRef<THREE.PointLight>(null);
  const menuCharacterRimLightRef = useRef<THREE.PointLight>(null);
  const playerCharacterRef = useRef<THREE.Group>(null);
  const backSlotARef = useRef<THREE.Group>(null);
  const backSlotBRef = useRef<THREE.Group>(null);
  const characterWeaponRef = useRef<THREE.Group>(null);
  const characterMuzzleRef = useRef<THREE.Mesh>(null);
  const tracerRef = useRef<THREE.Mesh>(null);

  const tempEndRef = useRef(new THREE.Vector3());
  const tempMidRef = useRef(new THREE.Vector3());
  const tempTracerDirRef = useRef(new THREE.Vector3());
  const tempLookDirRef = useRef(new THREE.Vector3());
  const tempAimPointRef = useRef(new THREE.Vector3());
  const tempFireDirectionRef = useRef(new THREE.Vector3());
  const tempTracerOriginRef = useRef(new THREE.Vector3());
  const tempImpactNormalRef = useRef(new THREE.Vector3());
  const tempImpactNormalMatrixRef = useRef(new THREE.Matrix3());
  const tempImpactQuaternionRef = useRef(new THREE.Quaternion());
  const tempImpactPositionRef = useRef(new THREE.Vector3());
  const tempBloodTangentRef = useRef(new THREE.Vector3());
  const tempBloodBitangentRef = useRef(new THREE.Vector3());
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
  const impactIdRef = useRef(0);
  const bloodSplatIdRef = useRef(0);
  const lastImpactCleanupAtRef = useRef(0);
  const lastSniperRechamberActiveRef = useRef<boolean | null>(null);
  const lastSniperRechamberProgressStepRef = useRef(-1);
  const characterOutlineMaterialRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const characterMeshOriginalMaterialsRef = useRef(
    new Map<THREE.Mesh, THREE.Material | THREE.Material[]>(),
  );
  const characterGloveMeshesRef = useRef(new Set<THREE.Mesh>());
  const lastReloadActiveRef = useRef<boolean | null>(null);
  const lastReloadWeaponKindRef = useRef<WeaponKind | null>(null);
  const characterWeaponAttachBoneRef = useRef<THREE.Bone | null>(null);
  const characterHeadBoneRef = useRef<THREE.Bone | null>(null);
  const characterUpperTorsoBoneRef = useRef<THREE.Bone | null>(null);
  const characterLowerTorsoBoneRef = useRef<THREE.Bone | null>(null);
  const characterHeadBaseQuatRef = useRef<THREE.Quaternion | null>(null);
  const characterUpperTorsoBaseQuatRef = useRef<THREE.Quaternion | null>(null);
  const characterLowerTorsoBaseQuatRef = useRef<THREE.Quaternion | null>(null);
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
  // Smoothed stance blends: pistol aim and sprint, the pistol's chest
  // twist correction, and the arm IK weights.
  const stanceBlendRef = useRef({
    aim: 0,
    sprint: 0,
    twist: 0,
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
  const characterVisibilityMaterialsRef = useRef<
    CharacterVisibilityMaterialEntry[]
  >([]);
  const footstepPhaseRef = useRef<FootstepPhaseTracker>({
    cycle: 0,
    lastNormalizedTime: 0,
    state: null,
  });
  const stepsBeforeSometimesRef = useRef(createSometimesStepWindow());
  const returningFreezePosRef = useRef(new THREE.Vector3());
  const returningFreezeLookRef = useRef(new THREE.Vector3());
  const lastPhaseRef = useRef(presentation.phase);


  useEffect(() => {
    targetsRef.current = targets;
  }, [targets]);

  // Dev (?hitboxes): place the player and read the camera, for scripted shots.
  useEffect(() => {
    if (!HITBOX_DEBUG_ENABLED) return undefined;
    const debug = hitboxDebugApi();
    debug.pose = (x: number, y: number, z: number, yaw: number, pitch = 0) => {
      controllerRef.current?.setPose(new THREE.Vector3(x, y, z), yaw, pitch);
    };
    debug.resetHp = () => resetTargetsCallbackRef.current();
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
  }, [camera, scene]);

  useEffect(() => {
    playerSnapshotCallbackRef.current = onPlayerSnapshot;
  }, [onPlayerSnapshot]);

  useEffect(() => {
    perfCallbackRef.current = onPerfMetrics;
  }, [onPerfMetrics]);

  useEffect(() => {
    targetHitCallbackRef.current = onTargetHit;
  }, [onTargetHit]);

  useEffect(() => {
    resetTargetsCallbackRef.current = onResetTargets;
  }, [onResetTargets]);

  useEffect(() => {
    hitMarkerCallbackRef.current = onHitMarker;
  }, [onHitMarker]);

  useEffect(() => {
    shotFiredCallbackRef.current = onShotFired;
  }, [onShotFired]);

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
      characterUpperTorsoBoneRef.current = null;
      characterLowerTorsoBoneRef.current = null;
      characterHeadBaseQuatRef.current = null;
      characterUpperTorsoBaseQuatRef.current = null;
      characterLowerTorsoBaseQuatRef.current = null;
      characterWeaponAnchorRef.current = null;
      backWeaponAnchorRef.current = null;
      characterBackBoneRef.current = null;
      backWeaponAttachRef.current = null;
      thighHolsterAttachRef.current = null;
      stanceSkeletonRef.current = null;
      characterVisibilityMaterialsRef.current = [];
      return;
    }

    let rightHandBone: THREE.Bone | null = null;
    let backBone: THREE.Bone | null = null;
    let headBone: THREE.Bone | null = null;
    let upperTorsoBone: THREE.Bone | null = null;
    let upperTorsoPriority = Number.POSITIVE_INFINITY;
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
      const torsoPriority =
        normalized === "upper_chest" || normalized === "upperchest"
          ? 0
          : normalized === "chest"
          ? 1
          : normalized === "spine"
          ? 2
          : Number.POSITIVE_INFINITY;
      if (torsoPriority < upperTorsoPriority) {
        upperTorsoBone = bone;
        upperTorsoPriority = torsoPriority;
      }
    });

    const resolvedRightHandBone = rightHandBone as THREE.Bone | null;
    const resolvedHeadBone = headBone as THREE.Bone | null;
    const resolvedUpperTorsoBone = upperTorsoBone as THREE.Bone | null;

    // Find lower torso bone (spine ancestor of the upper torso bone) for deeper lean.
    let resolvedLowerTorsoBone: THREE.Bone | null = null;
    if (resolvedUpperTorsoBone) {
      let ancestor = resolvedUpperTorsoBone.parent as THREE.Object3D | null;
      while (ancestor) {
        if ((ancestor as THREE.Bone).isBone) {
          const ancestorName = normalizeBoneName(ancestor.name).toLowerCase();
          if (
            ancestorName === "spine1" ||
            ancestorName === "spine_01" ||
            ancestorName === "spine"
          ) {
            resolvedLowerTorsoBone = ancestor as THREE.Bone;
            break;
          }
        }
        ancestor = ancestor.parent;
      }
    }

    // gt_rig bodies sling the holstered weapons from Spine2 (between the
    // shoulder blades); other rigs keep the upper torso bone and the tuned
    // back transforms.
    const resolvedBackBone = backBone as THREE.Bone | null;
    characterBackBoneRef.current = resolvedBackBone;
    backWeaponAttachRef.current = hasWeaponAttachFrame && resolvedBackBone
      ? createBackWeaponAttach(characterModel, resolvedBackBone)
      : null;
    // Stances: arm IK chains, chest and thigh (gt_rig bodies only).
    const stanceSkeleton = hasWeaponAttachFrame
      ? createStanceSkeleton(characterModel)
      : null;
    stanceSkeletonRef.current = stanceSkeleton;
    thighHolsterAttachRef.current = stanceSkeleton?.thigh
      ? createThighHolsterAttach(characterModel, stanceSkeleton.thigh)
      : null;
    if (stanceSkeleton && (!stanceSkeleton.right || !stanceSkeleton.left)) {
      console.warn("[Character] Arm bones for the weapon stances not found");
    }
    characterWeaponAttachBoneRef.current = resolvedRightHandBone;
    characterHeadBoneRef.current = resolvedHeadBone;
    characterUpperTorsoBoneRef.current = resolvedUpperTorsoBone;
    characterLowerTorsoBoneRef.current = resolvedLowerTorsoBone;
    if (resolvedHeadBone) {
      characterHeadBaseQuatRef.current = resolvedHeadBone.quaternion.clone();
    } else {
      characterHeadBaseQuatRef.current = null;
    }
    if (resolvedUpperTorsoBone) {
      characterUpperTorsoBaseQuatRef.current = resolvedUpperTorsoBone.quaternion
        .clone();
    } else {
      characterUpperTorsoBaseQuatRef.current = null;
    }
    if (resolvedLowerTorsoBone) {
      characterLowerTorsoBaseQuatRef.current = resolvedLowerTorsoBone.quaternion
        .clone();
    } else {
      characterLowerTorsoBaseQuatRef.current = null;
    }
    if (!resolvedRightHandBone) {
      console.warn(
        "[Character] Could not find right-hand bone for weapon attach",
      );
    }
  }, [characterModel, hasWeaponAttachFrame]);

  useEffect(() => {
    if (!characterModel) {
      characterVisibilityMaterialsRef.current = [];
      return;
    }

    const visibilityMaterials = collectCharacterVisibilityMaterials(
      characterModel,
    );
    characterVisibilityMaterialsRef.current = visibilityMaterials;
    applyCharacterFirstPersonMask(visibilityMaterials, 0, 1, 1, 1);

    return () => {
      applyCharacterFirstPersonMask(visibilityMaterials, 0, 1, 1, 1);
      characterVisibilityMaterialsRef.current = [];
    };
  }, [characterModel]);

  // Create a white DoubleSide material used for the Mirage-style body silhouette
  // when the player looks down in FPP instead of seeing inner mesh faces.
  useEffect(() => {
    if (!characterModel) {
      characterOutlineMaterialRef.current?.dispose();
      characterOutlineMaterialRef.current = null;
      characterMeshOriginalMaterialsRef.current = new Map();
      return;
    }

    const outlineMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    characterOutlineMaterialRef.current = outlineMaterial;

    const originalMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    const gloveMeshes = new Set<THREE.Mesh>();
    let outlineHasUpperBodyAttribute = false;
    characterModel.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        originalMaterials.set(mesh, mesh.material);
        // Track glove meshes so they keep their textures during the outline pass
        const mats = ([] as THREE.Material[]).concat(
          mesh.material as THREE.Material | THREE.Material[],
        );
        if (mats.some((m) =>
          resolveFirstPersonVisibilityCategory(m.name) === "glove"
        )) {
          gloveMeshes.add(mesh);
        } else if (
          (mesh as THREE.SkinnedMesh).isSkinnedMesh &&
          ensureUpperArmAttribute(mesh as THREE.SkinnedMesh)
        ) {
          outlineHasUpperBodyAttribute = true;
        }
      }
    });
    // Sleeves and torso sit right under the camera: the silhouette keeps only
    // what hangs below them.
    if (outlineHasUpperBodyAttribute) {
      installUpperArmFade(outlineMaterial, 1);
    }
    characterMeshOriginalMaterialsRef.current = originalMaterials;
    characterGloveMeshesRef.current = gloveMeshes;

    return () => {
      originalMaterials.forEach((original, mesh) => {
        mesh.material = original;
      });
      outlineMaterial.dispose();
      characterOutlineMaterialRef.current = null;
      characterMeshOriginalMaterialsRef.current = new Map();
      characterGloveMeshesRef.current = new Set();
    };
  }, [characterModel]);

  useEffect(() => {
    audioRef.current.setVolumes(audioVolumes);
  }, [audioVolumes]);

  useEffect(() => {
    setJumpPadActivatedAt(jumpPads.map(() => Number.NEGATIVE_INFINITY));
  }, [jumpPads, spawnPosition]);

  useEffect(() => {
    return () => {
      audioRef.current.cancelReload();
      audioRef.current.stopReloadCues();
      audioRef.current.cancelSniperShelling();
      audioRef.current.endGunRun(true);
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

  const pushImpactMark = useCallback(
    (point: THREE.Vector3, normal: THREE.Vector3) => {
      const safeNormal = tempImpactNormalRef.current;
      safeNormal.copy(normal);
      if (safeNormal.lengthSq() < 1e-6) {
        safeNormal.set(0, 1, 0);
      } else {
        safeNormal.normalize();
      }

      const position = tempImpactPositionRef.current
        .copy(point)
        .addScaledVector(safeNormal, BULLET_IMPACT_MARK_SURFACE_OFFSET);
      const quaternion = tempImpactQuaternionRef.current.setFromUnitVectors(
        Z_AXIS,
        safeNormal,
      );
      const nowMs = performance.now();
      const nextMark: BulletImpactMark = {
        id: impactIdRef.current,
        expiresAt: nowMs + BULLET_IMPACT_LIFETIME_MS,
        position: [position.x, position.y, position.z],
        quaternion: [quaternion.x, quaternion.y, quaternion.z, quaternion.w],
      };
      impactIdRef.current += 1;

      startTransition(() => {
        setImpactMarks((previous) => {
          const alive = previous.filter((mark) => mark.expiresAt > nowMs);
          if (alive.length >= MAX_BULLET_IMPACT_MARKS) {
            return [...alive.slice(1), nextMark];
          }
          return [...alive, nextMark];
        });
      });
    },
    [],
  );

  const pushBloodSpray = useCallback(
    (
      point: THREE.Vector3,
      normal: THREE.Vector3,
      hitType: "body" | "head" | "leg",
    ) => {
      const safeNormal = tempImpactNormalRef.current;
      safeNormal.copy(normal);
      if (safeNormal.lengthSq() < 1e-6) {
        safeNormal.set(0, 1, 0);
      } else {
        safeNormal.normalize();
      }

      const tangent = tempBloodTangentRef.current;
      tangent.set(
        Math.abs(safeNormal.y) > 0.9 ? 1 : 0,
        Math.abs(safeNormal.y) > 0.9 ? 0 : 1,
        0,
      );
      tangent.cross(safeNormal).normalize();
      const bitangent = tempBloodBitangentRef.current
        .copy(safeNormal)
        .cross(tangent)
        .normalize();

      const nowMs = performance.now();
      const splatCount = hitType === "head" ? 18 : hitType === "body" ? 10 : 6;
      const spraySpeed = hitType === "head"
        ? 3.5
        : hitType === "body"
        ? 2.2
        : 1.4;
      const spreadAngle = hitType === "head"
        ? 0.8
        : hitType === "body"
        ? 0.6
        : 0.4;
      const lifetimeMs = hitType === "head"
        ? BLOOD_SPLAT_LIFETIME_MS + 200
        : hitType === "body"
        ? BLOOD_SPLAT_LIFETIME_MS
        : BLOOD_SPLAT_LIFETIME_MS - 100;
      const nextSplats: BloodSplatMark[] = [];

      for (let i = 0; i < splatCount; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const coneSpread = Math.random() * spreadAngle;
        // Velocity: spray outward along the hit normal with randomized cone spread
        const speed = spraySpeed * (0.4 + Math.random() * 0.8);
        const vx = safeNormal.x * speed +
          tangent.x * Math.cos(angle) * coneSpread * speed +
          bitangent.x * Math.sin(angle) * coneSpread * speed;
        const vy = safeNormal.y * speed +
          tangent.y * Math.cos(angle) * coneSpread * speed +
          bitangent.y * Math.sin(angle) * coneSpread * speed +
          Math.random() * 1.2; // slight upward bias
        const vz = safeNormal.z * speed +
          tangent.z * Math.cos(angle) * coneSpread * speed +
          bitangent.z * Math.sin(angle) * coneSpread * speed;

        const quaternion = tempImpactQuaternionRef.current.set(
          Math.random() - 0.5,
          Math.random() - 0.5,
          Math.random() - 0.5,
          Math.random(),
        ).normalize();

        nextSplats.push({
          id: bloodSplatIdRef.current,
          createdAt: nowMs,
          expiresAt: nowMs + lifetimeMs + Math.random() * 120,
          position: [point.x, point.y, point.z],
          velocity: [vx, vy, vz],
          quaternion: [quaternion.x, quaternion.y, quaternion.z, quaternion.w],
          radius:
            (hitType === "head" ? 0.055 : hitType === "body" ? 0.04 : 0.03) *
            (0.5 + Math.random() * 0.8),
          opacity: hitType === "head"
            ? 0.95 - Math.random() * 0.15
            : 0.85 - Math.random() * 0.2,
        });
        bloodSplatIdRef.current += 1;
      }

      setBloodSplats((previous) => {
        const alive = previous.filter((splat) => splat.expiresAt > nowMs);
        const merged = [...alive, ...nextSplats];
        if (merged.length > MAX_BLOOD_SPLAT_MARKS) {
          return merged.slice(merged.length - MAX_BLOOD_SPLAT_MARKS);
        }
        return merged;
      });
    },
    [],
  );

  const emitPlayerSnapshot = useCallback((override?: PlayerSnapshot) => {
    const baseSnapshot = override ?? latestControllerSnapshotRef.current;
    if (!baseSnapshot) {
      return;
    }

    const nowMs = performance.now();
    playerSnapshotCallbackRef.current({
      ...baseSnapshot,
      weaponLoadout: weaponRef.current.getLoadoutState(),
      weaponReload: weaponRef.current.getReloadState(nowMs),
    });
  }, []);

  const handleAction = useCallback(
    (action: string) => {
      const weapon = weaponRef.current;
      if (action === "equipRifle") {
        audioRef.current.cancelReload();
        audioRef.current.stopReloadCues();
        audioRef.current.cancelSniperShelling();
        audioRef.current.endGunRun(true);
        weapon.setActiveSlot("slotA");
        emitPlayerSnapshot();
        return;
      }
      if (action === "equipSniper") {
        audioRef.current.cancelReload();
        audioRef.current.stopReloadCues();
        audioRef.current.cancelSniperShelling();
        audioRef.current.endGunRun(true);
        weapon.setActiveSlot("slotB");
        emitPlayerSnapshot();
        return;
      }
      if (action === "unarm") {
        audioRef.current.cancelReload();
        audioRef.current.stopReloadCues();
        audioRef.current.cancelSniperShelling();
        audioRef.current.endGunRun(true);
        weapon.unarm(performance.now());
        emitPlayerSnapshot();
        return;
      }
      if (action === "reload") {
        weapon.beginReload(performance.now());
        emitPlayerSnapshot();
        return;
      }
      if (action === "reset") {
        resetTargetsCallbackRef.current();
      }
    },
    [emitPlayerSnapshot],
  );

  const handlePlayerSnapshot = useCallback((snapshot: PlayerSnapshot) => {
    latestControllerSnapshotRef.current = snapshot;
    emitPlayerSnapshot(snapshot);
  }, [emitPlayerSnapshot]);

  useEffect(() => {
    const previous = loadoutRef.current;
    loadoutRef.current = loadout;
    const weapon = weaponRef.current;
    const loadoutState = weapon.getLoadoutState();
    if (!loadoutState.slotA.hasWeapon && !loadoutState.slotB.hasWeapon) {
      return;
    }
    if (previous.primary !== loadout.primary) {
      weapon.equipSlotWithWeapon("slotA", loadout.primary, { infiniteReserveAmmo: true });
    }
    if (previous.sidearm !== loadout.sidearm) {
      weapon.equipSlotWithWeapon("slotB", loadout.sidearm, { infiniteReserveAmmo: true });
    }
    emitPlayerSnapshot();
  }, [emitPlayerSnapshot, loadout]);

  const handleTriggerChange = useCallback((firing: boolean) => {
    rifleFireIntentRef.current = firing;
    if (!firing) {
      weaponRef.current.setTriggerHeld(false);
    }
  }, []);

  const handleUserGesture = useCallback(() => {
    audioRef.current.ensureStarted();
  }, []);

  const handleGetWeaponEquipped = useCallback(() => {
    return weaponRef.current.isEquipped();
  }, []);

  const handleGetActiveWeapon = useCallback(() => {
    return weaponRef.current.getActiveWeapon();
  }, []);

  const handleGetActiveWeaponAdsFov = useCallback(() => {
    const id = weaponRef.current.getActiveWeaponId();
    return id ? getWeapon(id).adsFov : [];
  }, []);

  const handleGetIsWeaponBusy = useCallback(() => {
    const nowMs = performance.now();
    const weapon = weaponRef.current;
    return weapon.isReloading(nowMs) ||
      weapon.getSniperRechamberState(nowMs).active ||
      weapon.getSwitchState(nowMs).active;
  }, []);

  const targetCollisionCircles = useMemo(
    () =>
      targets
        .filter((target) => !target.disabled)
        .map((target) => {
          const [x, , z] = target.position;
          return {
            x,
            z,
            radius: target.radius,
          };
        }),
    [targets],
  );

  const controller = usePlayerController({
    collisionRects: [...practiceMap.collisionRects],
    collisionCircles: targetCollisionCircles,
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
    onPlayerSnapshot: handlePlayerSnapshot,
    onTriggerChange: handleTriggerChange,
    onUserGesture: handleUserGesture,
    getWeaponEquipped: handleGetWeaponEquipped,
    getActiveWeapon: handleGetActiveWeapon,
    getActiveWeaponAdsFov: handleGetActiveWeaponAdsFov,
    getIsWeaponBusy: handleGetIsWeaponBusy,
    onPauseMenuToggle:
      presentation.phase === "playing" ? onPauseMenuToggle : undefined,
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
    setImpactMarks([]);
    setBloodSplats([]);
    impactIdRef.current = 0;
    bloodSplatIdRef.current = 0;
    lastImpactCleanupAtRef.current = performance.now();
    lastActiveWeaponRef.current = "rifle";
    lastADSRef.current = false;
    lastFirstPersonRef.current = false;
    lastSniperRechamberActiveRef.current = false;
    lastSniperRechamberProgressStepRef.current = 100;
    lastReloadActiveRef.current = false;
    lastReloadWeaponKindRef.current = null;
    reloadChoreoRef.current.reset();
    reloadLookRef.current = 0;
    lastHudSyncRef.current.fill(-1);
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
      state: null,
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
    latestControllerSnapshotRef.current = null;
    setJumpPadActivatedAt(jumpPads.map(() => Number.NEGATIVE_INFINITY));
  }, [
    jumpPads,
    spawnPitch,
    spawnPosition,
    spawnPositionVector,
    spawnYaw,
  ]);

  useEffect(() => {
    resetForMenu();
  }, [practiceMap.id, resetForMenu]);

  useImperativeHandle(ref, () => ({
    requestPointerLock: () => {
      controllerRef.current?.requestPointerLock();
    },
    releasePointerLock: () => {
      controllerRef.current?.releasePointerLock();
    },
    hasPointerLock: () => {
      return controllerRef.current?.hasPointerLock() ?? false;
    },
    resetForMenu,
  }), [resetForMenu]);

  useEffect(() => {
    if (lastPhaseRef.current === presentation.phase) {
      return;
    }
    if (presentation.phase === "returning") {
      returningFreezePosRef.current.copy(camera.position);
      camera.getWorldDirection(tempLookDirRef.current);
      returningFreezeLookRef.current
        .copy(camera.position)
        .addScaledVector(tempLookDirRef.current, 24);
    }
    lastPhaseRef.current = presentation.phase;
  }, [camera, presentation.phase]);

  useFrame((_, delta) => {
    const clampedDelta = Math.min(delta, 1 / 20);
    const nowMs = performance.now();
    const weapon = weaponRef.current;
    const audio = audioRef.current;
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
    const rifleFirePrepSpeedScale = Math.max(
      0.1,
      movementSettings.rifleFirePrepSpeedScale,
    );
    const crouchSpeedScale = THREE.MathUtils.clamp(
      movementSettings.crouchSpeedScale,
      0.2,
      1.2,
    );
    if (
      nowMs - lastImpactCleanupAtRef.current >=
        BULLET_IMPACT_CLEANUP_INTERVAL_MS
    ) {
      lastImpactCleanupAtRef.current = nowMs;
      setImpactMarks((previous) => {
        const alive = previous.filter((mark) => mark.expiresAt > nowMs);
        return alive.length === previous.length ? previous : alive;
      });
      setBloodSplats((previous) => {
        const alive = previous.filter((splat) => splat.expiresAt > nowMs);
        return alive.length === previous.length ? previous : alive;
      });
    }

    const sniperRechamber = weapon.getSniperRechamberState(nowMs);
    const sniperRechamberProgressStep = Math.floor(
      sniperRechamber.progress * 100,
    );
    const previousSniperRechamberActive = lastSniperRechamberActiveRef.current;
    if (
      previousSniperRechamberActive !== sniperRechamber.active ||
      lastSniperRechamberProgressStepRef.current !==
        sniperRechamberProgressStep
    ) {
      lastSniperRechamberActiveRef.current = sniperRechamber.active;
      lastSniperRechamberProgressStepRef.current = sniperRechamberProgressStep;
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
      audio.endGunRun();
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
    if (slideMotionActive && !previousSlideMotionActive) {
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
    const jumpPadLaunchIndex = !grounded && previousGrounded
      ? findJumpPadIndexAtXZ(jumpPads, playerPosition.x, playerPosition.z)
      : -1;
    wasGroundedRef.current = grounded;
    if (justLanded) {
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
    let crouchTransitionSeekNormalized: number | undefined;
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
      crouchTransitionSeekNormalized = undefined;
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
      crouchTransitionSeekNormalized = nextState === "enter"
        ? fromPose
        : 1 - fromPose;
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

    if (
      presentation.phase === "menu" ||
      presentation.phase === "bootReveal"
    ) {
      nextAnimState = "rifleIdle";
      lowerBodyOverlayState = null;
      upperBodyOverlayState = null;
      rifleReadyPoseActive = false;
    }

    const triggerHeldForWeapon = fireInputHeld;
    weapon.setTriggerHeld(triggerHeldForWeapon);

    const crouchPose = crouchTransitionState !== "idle"
      ? currentCrouchPose
      : crouched
      ? 1
      : 0;
    const crouchAimCompositePose = crouchAimCompositeActive ? crouchPose : 0;
    const standingWalkScale = !weaponEquipped
      ? UNARMED_WALK_SPEED_SCALE
      : firePrepIntent
      ? rifleFirePrepSpeedScale
      : rifleWalkSpeedScale;
    const standingJogScale = !weaponEquipped
      ? 1
      : firePrepIntent
      ? rifleFirePrepSpeedScale
      : rifleJogSpeedScale;
    const standingRunScale = !weaponEquipped
      ? 1
      : firePrepIntent
      ? rifleFirePrepSpeedScale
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
      crouchPose < CROUCH_SPRINT_RELEASE_POSE &&
      runState !== "stop";
    controller.setMovementProfile({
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

    setCharacterAnim(nextAnimState, {
      locomotionScale: characterLocomotionScale,
      groundSpeed: controller.getPlanarSpeed(),
      weaponEquipped,
      aiming: weaponEquipped && (adsActive || fireAnimationIntent),
      pistol: weaponEquipped && stanceBlendRef.current.pistolHeld,
      pistolRaised: stanceBlendRef.current.aim > 0.5,
      seekNormalizedTime: crouchTransitionSeekNormalized,
      desiredDurationSeconds:
        nextAnimState === "crouchEnter" || nextAnimState === "rifleCrouchEnter"
          ? CROUCH_ENTER_TRANSITION_MS / 1000
          : undefined,
      fadeDurationSeconds:
        nextAnimState === "crouchEnter" || nextAnimState === "rifleCrouchEnter"
          ? CROUCH_ENTER_BLEND_SECONDS
          : undefined,
      lowerBodyState: lowerBodyOverlayState,
      lowerBodyLocomotionScale: lowerBodyOverlayLocomotionScale,
      lowerBodySeekNormalizedTime: crouchTransitionSeekNormalized,
      lowerBodyDesiredDurationSeconds: slideEntryLowerBodyActive
        ? SLIDE_ENTRY_VISUAL_SECONDS
        : lowerBodyOverlayState === "crouchEnter" ||
            lowerBodyOverlayState === "rifleCrouchEnter"
        ? CROUCH_ENTER_TRANSITION_MS / 1000
        : undefined,
      lowerBodyFadeDurationSeconds: slideEntryLowerBodyActive
        ? SLIDE_LOWER_BODY_FADE_SECONDS
        : lowerBodyOverlayState === "crouchEnter" ||
            lowerBodyOverlayState === "rifleCrouchEnter"
        ? CROUCH_ENTER_BLEND_SECONDS
        : 0.12,
      upperBodyState: upperBodyOverlayState,
      upperBodyLocomotionScale: characterLocomotionScale,
      movementAction: movementActionClip,
      movementActionProgress: movementAction.progress,
    });
    lastCharacterAnimStateRef.current = nextAnimState;
    const footstepPlaybackRate = resolveFootstepPlaybackRate(
      audioAnimState,
      {
        locomotionScale: lowerBodyOverlayState
          ? lowerBodyOverlayLocomotionScale
          : characterLocomotionScale,
      },
    );

    // Looking through a magnified optic on a non-sniper gun (the Tally's
    // 2x): only the reticle is drawn and the HUD masks the rest. Sniper-class
    // guns keep the DOM scope overlay instead.
    const raisedSlot = weapon.getRaisedSlot();
    const raisedGun = raisedSlot ? gunsRef.current[raisedSlot] : null;
    const scopedView = adsActive &&
      presentation.phase === "playing" &&
      raisedGun !== null &&
      raisedGun.magnified &&
      raisedGun.handling !== "sniper" &&
      controller.getAdsLerp() > SCOPED_VIEW_ADS_T;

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
    const overallMaskBlend = Math.max(firstPersonBodyMaskBlend, headPartMaskBlend);
    const downLookAmount = THREE.MathUtils.smoothstep(
      -controller.getPitch(),
      0.58,
      1.04,
    );
    const shoeVisibility = firstPersonBodyMaskBlend *
      downLookAmount *
      (controller.isGrounded() ? 1 : 0);
    // In first person the arms are solved onto the camera-held gun
    // (weapon-stance.ts). Bodies without them (no stance rig) keep them hidden.
    // Sniper scopes hide the gun for the DOM overlay; the arms go with it.
    const sniperScoped = adsActive &&
      raisedGun?.handling === "sniper" &&
      controller.getAdsLerp() > SNIPER_HIDE_ADS_T;
    const gloveVisibility = stanceSkeletonRef.current?.right &&
        weaponHandAttach &&
        !restPoseOnly &&
        !sniperScoped
      ? 1
      : 0;
    const headVisibility = 1 - headPartMaskBlend;
    applyCharacterFirstPersonMask(
      characterVisibilityMaterialsRef.current,
      overallMaskBlend,
      gloveVisibility,
      shoeVisibility,
      headVisibility,
      // Looking down puts the shoulders and upper arms right under the camera.
      firstPersonBodyMaskBlend *
        THREE.MathUtils.smoothstep(-controller.getPitch(), 0.05, 0.35),
    );

    // When looking down in FPP, swap to a white Mirage-style silhouette so the
    // player sees an outer body shape instead of the hollow inner mesh faces.
    // Glove meshes are excluded so hands keep their original textures.
    const outlineBlend = overallMaskBlend * downLookAmount;
    const outlineMaterial = characterOutlineMaterialRef.current;
    const originalMaterialsMap = characterMeshOriginalMaterialsRef.current;
    const gloveMeshes = characterGloveMeshesRef.current;
    if (outlineMaterial && originalMaterialsMap.size > 0) {
      if (outlineBlend > 0.001) {
        outlineMaterial.opacity = Math.min(outlineBlend * 0.5, 0.4);
        originalMaterialsMap.forEach((_orig, mesh) => {
          if (!gloveMeshes.has(mesh) && mesh.material !== outlineMaterial) {
            mesh.material = outlineMaterial;
          }
        });
      } else {
        originalMaterialsMap.forEach((original, mesh) => {
          if (mesh.material !== original) {
            mesh.material = original;
          }
        });
      }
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
      // Bodies without animations stand in an A-pose: hide them in first person.
      playerChar.visible = !(firstPerson && restPoseOnly);
      playerChar.updateMatrixWorld(true);
    }

    if (characterModel) {
      const headBone = characterHeadBoneRef.current;
      const headBaseQuat = characterHeadBaseQuatRef.current;
      if (headBone && headBaseQuat) {
        headBone.quaternion.copy(headBaseQuat);
      }
      const upperTorsoBone = characterUpperTorsoBoneRef.current;
      const upperTorsoBaseQuat = characterUpperTorsoBaseQuatRef.current;
      if (upperTorsoBone && upperTorsoBaseQuat) {
        upperTorsoBone.quaternion.copy(upperTorsoBaseQuat);
      }
      const lowerTorsoBone = characterLowerTorsoBoneRef.current;
      const lowerTorsoBaseQuat = characterLowerTorsoBaseQuatRef.current;
      if (lowerTorsoBone && lowerTorsoBaseQuat) {
        lowerTorsoBone.quaternion.copy(lowerTorsoBaseQuat);
      }
      const mixer = characterModel.userData.__mixer as
        | THREE.AnimationMixer
        | undefined;
      if (mixer) {
        mixer.update(clampedDelta);
      }
      // Undo last frame's IK safety-net arm stretch before anything reads the arms.
      if (stanceSkeletonRef.current) resetStanceArmStretch(stanceSkeletonRef.current);
      const footstepTrigger = consumeFootstepTrigger(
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
        audio.playFootstep(footstepVariant, footstepPlaybackRate);
      }
      if (headBone) {
        if (!characterHeadBaseQuatRef.current) {
          characterHeadBaseQuatRef.current = headBone.quaternion.clone();
        } else {
          characterHeadBaseQuatRef.current.copy(headBone.quaternion);
        }
      }
      if (upperTorsoBone) {
        if (!characterUpperTorsoBaseQuatRef.current) {
          characterUpperTorsoBaseQuatRef.current = upperTorsoBone.quaternion
            .clone();
        } else {
          characterUpperTorsoBaseQuatRef.current.copy(
            upperTorsoBone.quaternion,
          );
        }
      }
      if (lowerTorsoBone) {
        if (!characterLowerTorsoBaseQuatRef.current) {
          characterLowerTorsoBaseQuatRef.current = lowerTorsoBone.quaternion
            .clone();
        } else {
          characterLowerTorsoBaseQuatRef.current.copy(
            lowerTorsoBone.quaternion,
          );
        }
      }
    }

    const headBone = characterHeadBoneRef.current;
    if (headBone) {
      headBone.scale.setScalar(1);
      if (presentation.phase === "playing" && !firstPerson) {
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
        if (weaponEquipped && !sprinting) {
          const aimPitch = controller.getPitch();
          const headPitchContrib = -aimPitch * AIM_PITCH_HEAD_FRACTION;
          if (Math.abs(headPitchContrib) > 0.001) {
            AIM_PITCH_HEAD_QUAT.setFromAxisAngle(X_AXIS, headPitchContrib);
            headBone.quaternion.premultiply(AIM_PITCH_HEAD_QUAT);
          }
        }
        // Reloading: look down at the gun.
        if (reloadLookRef.current > 0.001) {
          HEAD_PITCH_QUAT.setFromAxisAngle(X_AXIS, RELOAD_HEAD_DOWN_ANGLE * reloadLookRef.current);
          headBone.quaternion.premultiply(HEAD_PITCH_QUAT);
        }
      }
    }

    const leanValue = controller.getLeanValue();
    const upperTorsoBone = characterUpperTorsoBoneRef.current;
    if (upperTorsoBone && presentation.phase === "playing") {
      // Pistols are held square to the target: take most of the rifle clips'
      // chest twist out (about the spine), keeping the head where it looked.
      const stanceSkeleton = stanceSkeletonRef.current;
      const pistolTwist = stanceBlendRef.current.twist;
      if (stanceSkeleton && pistolTwist > 0.001) {
        _twistQuat.setFromAxisAngle(
          Y_AXIS,
          -measureChestYaw(stanceSkeleton) * PISTOL_TWIST_REDUCTION * pistolTwist,
        );
        upperTorsoBone.quaternion.premultiply(_twistQuat);
        headBone?.quaternion.premultiply(_twistQuat.invert());
      }
      if (crouchAimCompositePose > 0.001) {
        UPPER_TORSO_PITCH_QUAT.setFromAxisAngle(
          X_AXIS,
          -CROUCH_AIM_UPPER_TORSO_LIFT_ANGLE * crouchAimCompositePose,
        );
        upperTorsoBone.quaternion.premultiply(UPPER_TORSO_PITCH_QUAT);
      }
      // Keep the ready-pose from visually drifting the muzzle away from the crosshair.
      if (rifleReadyPoseActive && !firstPerson) {
        RIFLE_READY_YAW_QUAT.setFromAxisAngle(Y_AXIS, RIFLE_READY_YAW_OFFSET);
        upperTorsoBone.quaternion.premultiply(RIFLE_READY_YAW_QUAT);
      }
      // Aim follow: when the rifle ready-pose is code-driven, the upper torso needs
      // stronger tracking or the weapon visually points off-crosshair until firing.
      if (
        weaponEquipped && !sprinting && (!firstPerson || rifleReadyPoseActive)
      ) {
        const aimPitch = controller.getPitch();
        const torsoPitchFraction = rifleReadyPoseActive
          ? RIFLE_READY_PITCH_TORSO_FRACTION
          : AIM_PITCH_TORSO_FRACTION;
        const torsoPitchContrib = -aimPitch * torsoPitchFraction;
        if (Math.abs(torsoPitchContrib) > 0.001) {
          AIM_PITCH_TORSO_QUAT.setFromAxisAngle(X_AXIS, torsoPitchContrib);
          upperTorsoBone.quaternion.premultiply(AIM_PITCH_TORSO_QUAT);
        }
        // Yaw: rotate torso towards aim direction (offset from body facing)
        const aimBodyYawOffset = normalizeAngle(
          controller.getYaw() - controller.getBodyYaw(),
        );
        const torsoYawFraction = rifleReadyPoseActive
          ? 1.0
          : AIM_YAW_TORSO_FRACTION;
        const torsoYawContrib = aimBodyYawOffset * torsoYawFraction;
        if (Math.abs(torsoYawContrib) > 0.001) {
          AIM_YAW_TORSO_QUAT.setFromAxisAngle(Y_AXIS, torsoYawContrib);
          upperTorsoBone.quaternion.premultiply(AIM_YAW_TORSO_QUAT);
        }
      }
      if (proceduralSlideBlend > 0.001) {
        SLIDE_UPPER_TORSO_PITCH_QUAT.setFromAxisAngle(
          X_AXIS,
          -SLIDE_UPPER_TORSO_BACK_ANGLE * proceduralSlideBlend,
        );
        upperTorsoBone.quaternion.premultiply(SLIDE_UPPER_TORSO_PITCH_QUAT);
      }
      if (Math.abs(leanValue) > 0.001) {
        UPPER_TORSO_LEAN_QUAT.setFromAxisAngle(
          Z_AXIS,
          leanValue * UPPER_TORSO_LEAN_ANGLE,
        );
        upperTorsoBone.quaternion.premultiply(UPPER_TORSO_LEAN_QUAT);
      }
    }

    const lowerTorsoBoneForLean = characterLowerTorsoBoneRef.current;
    if (
      lowerTorsoBoneForLean &&
      presentation.phase === "playing"
    ) {
      if (proceduralSlideBlend > 0.001) {
        SLIDE_LOWER_TORSO_PITCH_QUAT.setFromAxisAngle(
          X_AXIS,
          -SLIDE_LOWER_TORSO_BACK_ANGLE * proceduralSlideBlend,
        );
        lowerTorsoBoneForLean.quaternion.premultiply(
          SLIDE_LOWER_TORSO_PITCH_QUAT,
        );
      }
      if (Math.abs(leanValue) > 0.001) {
        LOWER_TORSO_LEAN_QUAT.setFromAxisAngle(
          Z_AXIS,
          leanValue * LOWER_TORSO_LEAN_ANGLE,
        );
        lowerTorsoBoneForLean.quaternion.premultiply(LOWER_TORSO_LEAN_QUAT);
      }
    }

    // First person: the camera sits at a fixed eye height, but the animated
    // head leans and dips with the gait (and the crouch depth is the clip's).
    // Slide the body so its head stays just behind the camera; otherwise the
    // hand-held weapon sinks out of view whenever the torso leans.
    if (
      weaponHandAttach &&
      playerChar &&
      headBone &&
      firstPersonBodyMaskBlend > 0.001
    ) {
      headBone.getWorldPosition(_fpHeadLocal);
      playerChar.worldToLocal(_fpHeadLocal);
      _fpShift.copy(camera.position);
      playerChar.worldToLocal(_fpShift);
      _fpShift.add(FIRST_PERSON_HEAD_FROM_CAMERA).sub(_fpHeadLocal);
      // Sideways too: a peek moves the camera (and the camera-held gun) half a
      // metre out, and the strafe clips sway the torso; the shoulders must
      // come along or the arms cannot reach the gun.
      _fpShift.multiplyScalar(firstPersonBodyMaskBlend)
        .applyQuaternion(playerChar.quaternion);
      playerChar.position.add(_fpShift);
      playerChar.updateMatrixWorld(true);
    }

    const switchState = weapon.getSwitchState(nowMs);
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
    const forcedDisplaySlot: WeaponSlotId | null = presentation.phase === "menu" ||
        presentation.phase === "bootReveal"
      ? "slotA"
      : null;

    // ── Weapon stance: where the gun goes before the arms are solved ──
    const stanceSkeleton = stanceSkeletonRef.current;
    const stanceBlend = stanceBlendRef.current;
    const stanceSlot = resolveDisplayedSlot(weapon, switchState, forcedDisplaySlot);
    const stanceGun = stanceSlot ? gunsRef.current[stanceSlot] : null;
    const pistolHeld = stanceGun !== null && !isShoulderedStance(stanceGun.stance);
    stanceBlend.pistolHeld = pistolHeld;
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

    const displayedGun = updateCharacterWeaponMesh(
      characterWeaponRef.current,
      gunsRef.current,
      characterMuzzleRef.current,
      weapon,
      nowMs,
      switchState,
      characterWeaponAnchor,
      weaponAlignment,
      firstPerson,
      controller.getAdsLerp(),
      camera,
      forcedDisplaySlot,
      firstPerson,
      weaponHandAttach,
      characterModelScale,
      scopedView,
      stancePlacement,
    );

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

    // ── Reload choreography: gun pose offset (here, before the arms are
    // solved), then the parts and left hand below ──
    const reloadFrame = reloadChoreoRef.current.update(
      displayedGun &&
        weaponReload.weaponId === displayedGun.id &&
        !switchState.active &&
        weapon.getRaisedSlot() === stanceSlot
        ? weaponReload
        : null,
      weapon.getCompletedReloadSerial(),
    );
    reloadLookRef.current = reloadFrame.active ? reloadFrame.weight : 0;
    for (const cue of reloadFrame.cues) {
      if (reloadFrame.weaponId) {
        audio.playReloadCue(reloadFrame.weaponId, cue);
      }
    }
    const reloadPoseBasis = firstPerson
      ? camera.quaternion
      : _stancePlacement.chestQuaternion ?? playerChar?.quaternion ?? null;
    if (reloadFrame.active && characterWeaponRef.current && reloadPoseBasis) {
      applyReloadGunPose(
        characterWeaponRef.current,
        reloadFrame,
        reloadPoseBasis,
        firstPerson,
        characterModelScale,
      );
    }
    // Aiming puts the sights a few centimetres from the eye: pull the near
    // plane in so the rear sight and optic body are not clipped. Sniper-class
    // guns hide behind the DOM scope overlay and keep the normal near plane
    // (closer, the fading arms would show across the view).
    const cameraNear = presentation.phase === "playing" &&
        controller.getAdsLerp() > 0.02 &&
        raisedGun?.handling !== "sniper"
      ? ADS_CAMERA_NEAR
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
    weapon.setMovementState({
      planarSpeed: controller.getPlanarSpeed(),
      sprinting: weaponSprinting,
      crouched,
      grounded,
    });
    weapon.setAiming(controller.getAdsLerp() > 0.85);
    const shots = weapon.update(clampedDelta, nowMs, camera);
    // Dry fire: one click per trigger press on an empty magazine or mid-reload.
    const dryFires = weapon.getDryFireEvents();
    for (let i = 0; i < dryFires.length; i += 1) {
      audio.playDryFire(dryFires[i].weaponId);
    }
    const postUpdateLoadout = weapon.getLoadoutState();
    const postUpdateReload = weapon.getReloadState(nowMs);
    const displayedSlotAmmo = stanceSlot ? postUpdateLoadout[stanceSlot].magAmmo : 1;
    // Trigger, bolt, pump, cylinder, crane, cover and magazine of the gun in the hand.
    gunPartsRef.current.update(
      displayedGun?.parts ?? null,
      nowMs,
      shots,
      triggerHeldForWeapon,
      reloadFrame.active ? reloadFrame : null,
      dryFires,
      displayedSlotAmmo <= 0,
    );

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
      stanceBlend.left = stanceBlend.right * (1 - resolveSwitchPoseBlend(switchState)) *
        // The left hand plants on the ledge in third person only: in first
        // person it would leave the view and the gun with no hands.
        (firstPerson ? 1 : 1 - resolveTraversalHandPlant(movementAction.kind, movementAction.progress));
      const handReload = reloadFrame.active ? reloadFrame : null;
      setIkDebugTransient(switchState.active || reloadFrame.active);
      setIkDebugContext(firstPerson, controller.getAdsLerp(), leanValue, displayedGun.id);
      beginIkCorrections();
      beginStanceFrame(clampedDelta);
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
          handReload ? 1 - handReload.weight : 1,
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
          handReload ? 1 - handReload.weight : 1,
          THIRD_PERSON_REACH_SHARE,
        );
      } else {
        _cameraForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
        fitGunToReach(
          stanceSkeleton,
          displayedGun,
          ikWeaponGroup,
          weaponHandAttach,
          characterModelScale,
          handReload,
          _cameraForward,
          1 - controller.getAdsLerp(),
          _gunHandTargets,
          Infinity,
          handReload ? 1 - handReload.weight : 1,
        );
        // Aiming the gun cannot move: the hidden chest turns instead.
        if (!handReload) turnChestForReach(stanceSkeleton, _gunHandTargets);
      }
      // Third person, the rifle clips already bend the elbows right.
      const keepClipElbows = !firstPerson && isShoulderedStance(displayedGun.stance)
        ? displayedGun.stance === "heavy" ? 0.3 : 1
        : 0;
      applyStanceArmIK(
        stanceSkeleton,
        displayedGun.stance,
        _gunHandTargets,
        stanceBlend.right,
        stanceBlend.left,
        keepClipElbows,
      );
      // Fingers onto the gun's surfaces; the right index onto the trigger while it is in use.
      const onTrigger = !handReload && !switchState.active && stanceBlend.sprint < 0.5 &&
        (fireInputHeld || nowMs - stanceBlend.lastShotMs < TRIGGER_FINGER_HOLD_MS || controller.getAdsLerp() > 0.6);
      applyFingerFit(
        stanceSkeleton,
        displayedGun.collision,
        stanceBlend.right,
        stanceBlend.left,
        handReload ? 1 - handReload.weight : 1,
        onTrigger ? 1 : 0,
        clampedDelta,
      );
      recordHandJitter(stanceSkeleton, displayedGun.rig.root, clampedDelta);
    } else {
      stanceBlend.right = 0;
      stanceBlend.left = 0;
      if (stanceSkeleton) applyFingerFit(stanceSkeleton, null, 0, 0, 0, 0, clampedDelta);
    }

    const hudSync = lastHudSyncRef.current;
    const hudReloadKind = postUpdateReload.weaponKind === null
      ? 0
      : postUpdateReload.weaponKind === "sniper"
      ? 2
      : 1;
    const hudReloadProgress = Math.floor(postUpdateReload.progress * 100);
    if (
      hudSync[0] !== postUpdateLoadout.slotA.magAmmo ||
      hudSync[1] !== postUpdateLoadout.slotA.reserveAmmo ||
      hudSync[2] !== postUpdateLoadout.slotB.magAmmo ||
      hudSync[3] !== postUpdateLoadout.slotB.reserveAmmo ||
      hudSync[4] !== (postUpdateReload.active ? 1 : 0) ||
      hudSync[5] !== hudReloadKind ||
      hudSync[6] !== hudReloadProgress
    ) {
      hudSync[0] = postUpdateLoadout.slotA.magAmmo;
      hudSync[1] = postUpdateLoadout.slotA.reserveAmmo;
      hudSync[2] = postUpdateLoadout.slotB.magAmmo;
      hudSync[3] = postUpdateLoadout.slotB.reserveAmmo;
      hudSync[4] = postUpdateReload.active ? 1 : 0;
      hudSync[5] = hudReloadKind;
      hudSync[6] = hudReloadProgress;
      emitPlayerSnapshot();
    }

    if (shots.length > 0) {
      stanceBlendRef.current.lastShotMs = nowMs;
      controller.cancelSlide();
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
          recoilPitchRadians: 0,
          recoilYawRadians: 0,
        }
        : shots[shotIdx];
      if (shot.pelletIndex === 0 && !debugShot) {
        shotFiredCallbackRef.current({
          weaponType: shot.weaponType,
          shotCount: shot.shotIndex + 1,
          nowMs,
        });
        audio.playGunShot(shot.weaponId, shot.weaponType);
      }
      if (shot.recoilPitchRadians !== 0 || shot.recoilYawRadians !== 0) {
        controller.addRecoil(
          shot.recoilPitchRadians,
          shot.recoilYawRadians,
          shot.recoveryMs,
          shot.recoveryDelayMs,
        );
      }

      // What the crosshair is on decides the hit: the nearest target hitbox or
      // world surface along the camera ray. The bullet then flies from the
      // muzzle to that point; a world surface in between stops it. A target the
      // crosshair is not on is never hit (no third-person parallax hits).
      const cameraTargetHit = raycastVisibleTargets(
        shot.origin,
        shot.direction,
        targetsRef.current,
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
        muzzle.getWorldPosition(tracerOrigin);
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
        const targetBeforeHit = targetsRef.current.find((target) =>
          target.id === resolvedTargetHit.id
        );
        const killed = targetBeforeHit
          ? targetBeforeHit.hp - resolvedDamage <= 0
          : false;
        const hitType: "head" | "body" | "leg" = resolvedTargetHit.zone;
        if (HITBOX_DEBUG_ENABLED) {
          logHitboxDebugShot({
            weaponId: shot.weaponId,
            target: resolvedTargetHit.id,
            zone: resolvedTargetHit.zone,
            part: resolvedTargetHit.part,
            distance: resolvedTargetHit.distance,
            damage: resolvedDamage,
            hpBefore: targetBeforeHit?.hp ?? null,
            hpAfter: targetBeforeHit ? Math.max(0, targetBeforeHit.hp - resolvedDamage) : null,
            killed,
            blockedByWorld: false,
          });
        }

        // Immediately update targetsRef so subsequent shots in this frame
        // (and future frames before React re-renders) see the correct HP/disabled state.
        if (targetBeforeHit) {
          const newHp = Math.max(0, targetBeforeHit.hp - resolvedDamage);
          targetsRef.current = targetsRef.current.map((target) =>
            target.id === resolvedTargetHit.id
              ? { ...target, hp: newHp, disabled: newHp <= 0 }
              : target
          );
        }

        pushBloodSpray(
          resolvedTargetHit.point,
          resolvedTargetHit.normal,
          hitType,
        );
        targetHitCallbackRef.current(
          resolvedTargetHit.id,
          resolvedDamage,
          nowMs,
        );
        audio.playHit(hitType === "head" ? "head" : "body");
        const markerKind: HitMarkerKind = killed
          ? "kill"
          : hitType === "head"
          ? "head"
          : "body";
        hitMarkerCallbackRef.current(markerKind, resolvedDamage, resolvedTargetHit.id);
        if (killed) {
          audio.playKill();
        }
      } else if (blockedWorldHit) {
        tempEndRef.current.copy(blockedWorldHit.point);
        pushImpactMark(blockedWorldHit.point, blockedWorldHit.normal);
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

      const tracerDistance = tracerOrigin.distanceTo(tempEndRef.current);
      if (tracerDistance < MIN_TRACER_DISTANCE) {
        weapon.clearTracer();
        continue;
      }

      weapon.setTracer(tracerOrigin, tempEndRef.current, nowMs);
    }

    const worldState = weapon.getWorldState();
    const displayedSlot = resolveDisplayedSlot(
      weapon,
      switchState,
      forcedDisplaySlot,
    );
    const showBackSlots = presentation.phase === "playing" && !firstPerson;
    const backWeaponAttach = backWeaponAttachRef.current;
    const upperTorsoBoneForBack = backWeaponAttach
      ? characterBackBoneRef.current
      : characterUpperTorsoBoneRef.current;
    let backWeaponAnchor = backWeaponAnchorRef.current;
    if (upperTorsoBoneForBack) {
      upperTorsoBoneForBack.getWorldPosition(
        tempBackWeaponAnchorWorldRef.current,
      );
      upperTorsoBoneForBack.getWorldQuaternion(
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
    // The camera passes the body on its way into first person: a thigh
    // holster would float there once the legs fade, so it goes first.
    const showThigh = overallMaskBlend < 0.05;
    const showBackSlotA = showBackSlots &&
      (slotAOnThigh ? showThigh : backWeaponAttach !== null) &&
      worldState.loadout.slotA.hasWeapon &&
      shouldShowBackWeapon("slotA", displayedSlot, switchState);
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
      showBackSlots &&
        (slotBOnThigh ? showThigh : backWeaponAttach !== null) &&
        worldState.loadout.slotB.hasWeapon &&
        shouldShowBackWeapon("slotB", displayedSlot, switchState),
      switchState,
      1,
      slotBOnThigh ? thighAnchor : backWeaponAnchor,
      slotBOnThigh ? thighAttach : backWeaponAttach?.slotB,
      characterModelScale,
      showBackSlotA && !slotAOnThigh && !slotBOnThigh,
      slotBOnThigh ? 0 : 1,
    );

    updateTracerMesh(
      tracerRef.current,
      weapon,
      nowMs,
      tempMidRef.current,
      tempTracerDirRef.current,
    );

    updatePresentationCamera({
      camera,
      presentation,
      playerPosition: controller.getPosition(),
      aimYaw: controller.getAimYaw(),
      nowMs,
      delta: clampedDelta,
      gameplayFov: fov,
      keyLight: menuCharacterKeyLightRef.current,
      rimLight: menuCharacterRimLightRef.current,
      returningFreezePos: returningFreezePosRef.current,
      returningFreezeLook: returningFreezeLookRef.current,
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

    const perfMetrics = perfSamplerRef.current.sample(clampedDelta, gl);
    if (perfMetrics) {
      perfCallbackRef.current(perfMetrics);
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
        <mesh ref={characterMuzzleRef} position={[0, 0, 0]} visible={false}>
          <sphereGeometry args={[0.05, 8, 8]} />
          <meshBasicMaterial color="#ffd085" transparent opacity={0.9} />
        </mesh>
      </group>

      <mesh
        ref={tracerRef}
        visible={false}
        frustumCulled={false}
        renderOrder={8}
      >
        <boxGeometry args={[0.004, 0.004, 1]} />
        <meshBasicMaterial
          color="#ffeaba"
          transparent
          opacity={0.12}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      <BloodImpactMarks impacts={bloodSplats} />
      <BulletImpactMarks impacts={impactMarks} />
    </>
  );
});
