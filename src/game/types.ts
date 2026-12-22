import type { WeaponId, WeaponLoadout } from './weapons/catalog';
export type PixelRatioScale = 0.5 | 0.75 | 1;
export type StressModeCount = 0 | 50 | 100 | 200;
export type FpsCap = 0 | 30 | 60 | 120 | 144 | 240; // 0 = uncapped
export type GraphicsPreset = "low" | "medium" | "high" | "custom";
/** Upper limit for the device pixel ratio (HiDPI screens). */
export type MaxPixelRatio = 1 | 1.5 | 2;
export type ShadowQuality = "low" | "high";
/** Whether Play opens fullscreen. */
export type WindowMode = "windowed" | "fullscreen";
/**
 * "range" is the range map with the default spawn; "bots", "drones" and
 * "course" are the same map (with the playground) spawning in that area.
 */
export type MapId = "range" | "bots" | "drones" | "course";
export const DEFAULT_PRACTICE_MAP_ID: MapId = "range";
export const PRACTICE_MAP_IDS: readonly MapId[] = ["range", "bots", "drones", "course"];

export type ExperiencePhase = 'bootReveal' | 'menu' | 'entering' | 'playing' | 'returning';

export type AimSensitivitySettings = {
  look: number;
  rifleAds: number;
  sniperAds: number;
  vertical: number;
};

export const DEFAULT_AIM_SENSITIVITY_SETTINGS: AimSensitivitySettings = {
  look: 0.54,
  // On top of the zoom: 1 keeps the hip's on-screen mouse speed.
  rifleAds: 1,
  sniperAds: 1,
  vertical: 1,
};

/** Room for the largest old ADS multiplier once converted (2.5 at hip FOV 120 is 15.1). */
export const MAX_ADS_MULTIPLIER = 16;

export type ControlBindings = {
  moveForward: string;
  moveBackward: string;
  moveLeft: string;
  moveRight: string;
  sprint: string;
  /** Pressed once to walk, again to jog. */
  walkModifier: string;
  crouch: string;
  jump: string;
  unarm: string;
  reload: string;
  reset: string;
  equipRifle: string;
  equipSniper: string;
  toggleView: string;
  peekLeft: string;
  peekRight: string;
};

/** The camera starts in first person (toggleView switches to third person). */
export const DEFAULT_FIRST_PERSON = true;

export const DEFAULT_CONTROL_BINDINGS: ControlBindings = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  // No default uses Ctrl or Alt: with W, Ctrl closes the browser tab.
  walkModifier: 'KeyZ',
  crouch: 'KeyC',
  jump: 'Space',
  unarm: 'KeyX',
  reload: 'KeyR',
  reset: 'KeyT',
  equipRifle: 'Digit1',
  equipSniper: 'Digit2',
  toggleView: 'KeyV',
  peekLeft: 'KeyQ',
  peekRight: 'KeyE',
};

export type HudOverlayToggles = {
  statsBar: boolean;
};

export const DEFAULT_HUD_OVERLAY_TOGGLES: HudOverlayToggles = {
  statsBar: true,
};

export type WeaponAlignmentOffset = {
  posX: number;
  posY: number;
  posZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
};

export const DEFAULT_WEAPON_ALIGNMENT: WeaponAlignmentOffset = {
  posX: 0.15,
  posY: 0.24,
  posZ: 0.04,
  rotX: -2.96,
  rotY: 0.13,
  rotZ: -1.23,
};

export type CrosshairColor =
  | 'white'
  | 'green'
  | 'red'
  | 'yellow'
  | 'cyan'
  | 'magenta';

export type CrosshairCenterDotSettings = {
  enabled: boolean;
  size: number;
  thickness: number;
};

export type CrosshairLineSettings = {
  enabled: boolean;
  length: number;
  thickness: number;
  gap: number;
};

export type CrosshairOutlineSettings = {
  enabled: boolean;
  thickness: number;
  opacity: number;
};

export type CrosshairDynamicSettings = {
  /** The lines open to where the shots can land; off draws a fixed crosshair. */
  enabled: boolean;
};

export type CrosshairAdsSettings = {
  sniperDotSize: number;
  sniperDotColor: CrosshairColor;
};

export type RedDotCrosshairSettings = {
  color: CrosshairColor;
  centerDot: CrosshairCenterDotSettings;
  innerLines: CrosshairLineSettings;
  outerLines: CrosshairLineSettings;
  outline: CrosshairOutlineSettings;
};

export type CrosshairSettings = {
  color: CrosshairColor;
  centerDot: CrosshairCenterDotSettings;
  innerLines: CrosshairLineSettings;
  outerLines: CrosshairLineSettings;
  outline: CrosshairOutlineSettings;
  dynamic: CrosshairDynamicSettings;
  ads: CrosshairAdsSettings;
  redDot: RedDotCrosshairSettings;
};

export type MovementProfileSettings = {
  rifleWalkSpeedScale: number;
  rifleJogSpeedScale: number;
  rifleRunSpeedScale: number;
  rifleFirePrepSpeedScale: number;
  crouchSpeedScale: number;
  rifleRunForwardThreshold: number;
  rifleRunLateralThreshold: number;
};

export const DEFAULT_CROSSHAIR_SETTINGS: CrosshairSettings = {
  color: 'green',
  centerDot: {
    enabled: true,
    size: 3.5,
    thickness: 3,
  },
  innerLines: {
    enabled: true,
    length: 6.5,
    thickness: 1.5,
    gap: 3.5,
  },
  outerLines: {
    enabled: false,
    length: 7,
    thickness: 2,
    gap: 13,
  },
  outline: {
    enabled: true,
    thickness: 1,
    opacity: 0.85,
  },
  dynamic: {
    enabled: true,
  },
  ads: {
    sniperDotSize: 6,
    sniperDotColor: 'red',
  },
  redDot: {
    color: 'red',
    centerDot: {
      enabled: true,
      size: 3.5,
      thickness: 3,
    },
    innerLines: {
      enabled: false,
      length: 6.5,
      thickness: 1.5,
      gap: 8.5,
    },
    outerLines: {
      enabled: false,
      length: 7,
      thickness: 2,
      gap: 13,
    },
    outline: {
      enabled: true,
      thickness: 1,
      opacity: 0.85,
    },
  },
};

export const DEFAULT_MOVEMENT_SETTINGS: MovementProfileSettings = {
  rifleWalkSpeedScale: 0.2,
  rifleJogSpeedScale: 1.08,
  rifleRunSpeedScale: 1.13,
  rifleFirePrepSpeedScale: 0.37,
  crouchSpeedScale: 0.52,
  rifleRunForwardThreshold: 1,
  rifleRunLateralThreshold: 1,
};

export type CrouchMode = 'hold' | 'toggle';
export const DEFAULT_CROUCH_MODE: CrouchMode = 'hold';

/**
 * How the player's body moves: our own motion made by code (src/game/anim),
 * with its peek, eye height and slower sideways and backward steps, or the
 * animation clips and the movement the game had before.
 */
export type CharacterMotion = 'new' | 'classic';
export const DEFAULT_CHARACTER_MOTION: CharacterMotion = 'new';

/** Clothing colour of the range dummies and bots (settings/target-colors.ts). */
export type TargetColor = 'red' | 'purple' | 'blue';
export const DEFAULT_TARGET_COLOR: TargetColor = 'red';

export type GameSettings = {
  /** Which preset the graphics settings below match ("custom": none). */
  graphicsPreset: GraphicsPreset;
  shadows: boolean;
  /** Shadow map size: low 1024, high 2048. */
  shadowQuality: ShadowQuality;
  /** Render scale on top of the capped device pixel ratio. */
  pixelRatioScale: PixelRatioScale;
  maxPixelRatio: MaxPixelRatio;
  /** MSAA on the main canvas (changing it rebuilds the canvas). */
  antialias: boolean;
  /** Lower the render scale while frames run over budget, raise it again after. */
  dynamicResolution: boolean;
  showR3fPerf: boolean;
  sensitivity: AimSensitivitySettings;
  keybinds: ControlBindings;
  crouchMode: CrouchMode;
  characterMotion: CharacterMotion;
  fov: number;
  weaponAlignment: WeaponAlignmentOffset;
  crosshair: CrosshairSettings;
  targetColor: TargetColor;
  movement: MovementProfileSettings;
  loadout: WeaponLoadout;
  fpsCap: FpsCap;
  windowMode: WindowMode;
};

export type PerfMetrics = {
  fps: number;
  frameMs: number;
  cpuUtilPercent: number;
  gpuUtilPercent: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
};

export type MovementTier = 'walk' | 'jog' | 'run';

export type WeaponSnapshotKind = 'rifle' | 'sniper';

export type PlayerWeaponSlotSnapshot = {
  weaponId: WeaponId | null;
  weaponKind: WeaponSnapshotKind | null;
  hasWeapon: boolean;
  magAmmo: number;
  reserveAmmo: number;
  infiniteReserveAmmo: boolean;
  maxMagAmmo: number;
  maxReserveAmmo: number;
  maxPacks: number;
  packAmmo: number;
};

export type PlayerWeaponLoadoutSnapshot = {
  activeSlot: 'slotA' | 'slotB';
  weaponRaised: boolean;
  slotA: PlayerWeaponSlotSnapshot;
  slotB: PlayerWeaponSlotSnapshot;
};

export type PlayerWeaponReloadSnapshot = {
  active: boolean;
  weaponKind: WeaponSnapshotKind | null;
  progress: number;
  remainingMs: number;
};

export const DEFAULT_PERF_METRICS: PerfMetrics = {
  fps: 0,
  frameMs: 0,
  cpuUtilPercent: 0,
  gpuUtilPercent: 0,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
};

export type PlayerSnapshot = {
  x: number;
  y: number;
  z: number;
  speed: number;
  sprinting: boolean;
  movementTier: MovementTier;
  crouched: boolean;
  moving: boolean;
  grounded: boolean;
  pointerLocked: boolean;
  weaponLoadout: PlayerWeaponLoadoutSnapshot;
  weaponReload: PlayerWeaponReloadSnapshot;
};

export const DEFAULT_PLAYER_SNAPSHOT: PlayerSnapshot = {
  x: 0,
  y: 0,
  z: 6,
  speed: 0,
  sprinting: false,
  movementTier: 'jog',
  crouched: false,
  moving: false,
  grounded: true,
  pointerLocked: false,
  weaponLoadout: {
    activeSlot: 'slotA',
    weaponRaised: false,
    slotA: {
      weaponId: null,
      weaponKind: 'rifle',
      hasWeapon: false,
      magAmmo: 0,
      reserveAmmo: 0,
      infiniteReserveAmmo: false,
      maxMagAmmo: 30,
      maxReserveAmmo: 240,
      maxPacks: 8,
      packAmmo: 30,
    },
    slotB: {
      weaponId: null,
      weaponKind: 'rifle',
      hasWeapon: false,
      magAmmo: 0,
      reserveAmmo: 0,
      infiniteReserveAmmo: false,
      maxMagAmmo: 12,
      maxReserveAmmo: 96,
      maxPacks: 8,
      packAmmo: 12,
    },
  },
  weaponReload: {
    active: false,
    weaponKind: null,
    progress: 1,
    remainingMs: 0,
  },
};

export type CollisionRect = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

export type CollisionCircle = {
  x: number;
  z: number;
  radius: number;
};

export type WorldBounds = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

export type ScenePresentation = {
  phase: ExperiencePhase;
  phaseProgress: number;
  worldTheme: number;
  pickupReveal: number;
  targetReveal: number;
  inputEnabled: boolean;
};

export type TargetState = {
  id: string;
  position: [number, number, number];
  facingYaw: number;
  radius: number;
  hitUntil: number;
  disabled: boolean;
  hp: number;
  maxHp: number;
  /**
   * Who draws and moves the target. Unset (or "dummy"): a static range dummy
   * drawn by Targets. "bot" / "drone": playground targets drawn and moved by
   * their own systems (scene/playground); `position` is then only the spawn.
   */
  kind?: "dummy" | "bot" | "drone";
  /** Delay before a killed target comes back (default RESPAWN_DELAY_MS). */
  respawnMs?: number;
};
