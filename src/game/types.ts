import type { KillSoundId } from './audio/kill-sounds';
import type { PadSettings } from './input/pad/pad-settings';
import type { TouchSettings } from './settings/touch/touch-settings';
import type { SuitChoice } from './suits/catalog';
import type { WeaponLoadout } from './weapons/catalog';
export type PixelRatioScale = 0.5 | 0.75 | 1;
export type StressModeCount = 0 | 50 | 100 | 200;
export type FpsCap = 0 | 30 | 60 | 90 | 120 | 144 | 240; // 0 = uncapped
/** "phone" is there only on a phone or tablet (settings/graphics-presets.ts). */
export type GraphicsPreset = "phone" | "low" | "medium" | "high" | "custom";
/** Upper limit for the device pixel ratio (HiDPI screens). */
export type MaxPixelRatio = 1 | 1.5 | 2;
export type ShadowQuality = "low" | "high";
/** Whether Play opens fullscreen. */
export type WindowMode = "windowed" | "fullscreen";

/** The shape of the 3D picture; all but "screen" are stretched over the window (settings/view-size.ts). */
export type PictureShape = "screen" | "16:10" | "4:3" | "5:4";
/**
 * "range" is the range with the default spawn; "bots" and "drones" are the same
 * map spawning in that area. "lab" is the movement map, "saltern" the salt works (practice-maps.ts).
 */
export type MapId = "range" | "bots" | "drones" | "lab" | "saltern";
export const DEFAULT_PRACTICE_MAP_ID: MapId = "range";
export const PRACTICE_MAP_IDS: readonly MapId[] = ["range", "bots", "drones", "lab", "saltern"];

export type ExperiencePhase = 'menu' | 'playing';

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
  /** Low while it is held ... */
  crouch: string;
  /** ... and low or up on every press. Both can be used side by side. */
  crouchToggle: string;
  jump: string;
  /** Empty hands. */
  unarm: string;
  reload: string;
  /** A look at the gun in the hands. */
  inspect: string;
  /** A punch, whatever is in the right hand. In the air it is a flying one. */
  melee: string;
  reset: string;
  equipRifle: string;
  equipSniper: string;
  toggleView: string;
  /** The next zoom of a sight with several: for players with something else on the wheel. */
  zoom: string;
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
  crouchToggle: '',
  jump: 'Space',
  unarm: 'Digit3',
  reload: 'KeyR',
  inspect: 'KeyF',
  melee: 'KeyG',
  reset: 'KeyT',
  equipRifle: 'Digit1',
  equipSniper: 'Digit2',
  toggleView: 'KeyV',
  zoom: '',
  peekLeft: 'KeyQ',
  peekRight: 'KeyE',
};

export const DEFAULT_SECOND_KEYS: ControlBindings = {
  moveForward: '',
  moveBackward: '',
  moveLeft: '',
  moveRight: '',
  sprint: '',
  walkModifier: '',
  crouch: '',
  crouchToggle: '',
  jump: '',
  unarm: 'KeyX',
  reload: '',
  inspect: '',
  melee: '',
  reset: '',
  equipRifle: '',
  equipSniper: '',
  toggleView: '',
  zoom: '',
  peekLeft: '',
  peekRight: '',
};

/** The performance numbers in the top right corner. */
export type StatsBarMode = 'off' | 'fps' | 'full';

export type HudOverlayToggles = {
  statsBar: StatsBarMode;
  /** The stance figure, lower left (hud/StanceSign.tsx). */
  stanceSign: boolean;
};

export const DEFAULT_HUD_OVERLAY_TOGGLES: HudOverlayToggles = {
  statsBar: 'full',
  stanceSign: true,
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
  /** `bars` is a small plus of two bars, the only center there was before the round one. */
  shape: 'round' | 'bars';
  size: number;
  /** Of the two bars; a round dot has only its size. */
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

export type CrosshairSettings = {
  color: CrosshairColor;
  centerDot: CrosshairCenterDotSettings;
  innerLines: CrosshairLineSettings;
  outerLines: CrosshairLineSettings;
  outline: CrosshairOutlineSettings;
  dynamic: CrosshairDynamicSettings;
  /** Some guns have a crosshair of their own (hud/gun-crosshairs.ts); off, every gun has this one. */
  special: boolean;
};

/** Lime by default: no suit and nothing on the range has it. */
export type SightColor = CrosshairColor | 'lime';

/** The mark one aims with, on every iron sight and in every optic (scene/runtime/sight-look.ts). */
export type SightSettings = {
  color: SightColor;
  /** 1 is the size it was made for. */
  size: number;
};

export const DEFAULT_SIGHT_SETTINGS: SightSettings = { color: 'lime', size: 1 };
/** Smallest, largest and step of `SightSettings.size`. */
export const SIGHT_SIZE_RANGE = { min: 0.5, max: 3, step: 0.1 } as const;

export type MovementProfileSettings = {
  rifleWalkSpeedScale: number;
  rifleJogSpeedScale: number;
  rifleRunSpeedScale: number;
  crouchSpeedScale: number;
};

/** A white dot in a dark edge: white was the easiest to see on hall, bullet trap, sand, sky and every target. */
export const DEFAULT_CROSSHAIR_SETTINGS: CrosshairSettings = {
  color: 'white',
  centerDot: {
    enabled: true,
    shape: 'round',
    size: 5,
    thickness: 3,
  },
  innerLines: {
    enabled: false,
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
    thickness: 1.5,
    opacity: 0.85,
  },
  dynamic: {
    enabled: true,
  },
  special: true,
};

export const DEFAULT_MOVEMENT_SETTINGS: MovementProfileSettings = {
  rifleWalkSpeedScale: 0.2,
  rifleJogSpeedScale: 1.08,
  rifleRunSpeedScale: 1.13,
  crouchSpeedScale: 0.52,
};


/**
 * How bodies move: our own motion made by code (src/game/anim), with its peek
 * and eye height, or the animation clips. Where the player goes is the same.
 */
export type CharacterMotion = 'new' | 'classic';
export const DEFAULT_CHARACTER_MOTION: CharacterMotion = 'new';

/** The hand that holds the gun, in both views (scene/runtime/gun-side.ts). */
export type GunHand = 'right' | 'left';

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
  /** A second key for every action (`settings/bindings.ts`). */
  secondKeys: ControlBindings;
  characterMotion: CharacterMotion;
  gunHand: GunHand;
  /** A thin ring where a bullet went past a target it did not hit. */
  missRing: boolean;
  /** What a kill sounds like (audio/kill-sounds.ts). */
  killSound: KillSoundId;
  /** A gun in a skin with a kill sound of its own plays that one (weapons/collections/). */
  skinKillSounds: boolean;
  /** The body he plays is heard when he punches (audio/fight-voice.ts). */
  voice: boolean;
  /** Up and down, in degrees; the settings show it from side to side (settings/view-size.ts). */
  fov: number;
  pictureShape: PictureShape;
  weaponAlignment: WeaponAlignmentOffset;
  crosshair: CrosshairSettings;
  sight: SightSettings;
  targetColor: TargetColor;
  movement: MovementProfileSettings;
  loadout: WeaponLoadout;
  /** What the player's body wears; cosmetic. */
  suit: SuitChoice;
  fpsCap: FpsCap;
  windowMode: WindowMode;
  /** For a controller only, and for the fingers only: neither changes anything for the mouse. */
  pad: PadSettings;
  touch: TouchSettings;
};

export type MovementTier = 'walk' | 'jog' | 'run';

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
  worldTheme: number;
  targetReveal: number;
  inputEnabled: boolean;
};

export { TARGET_HEALTH } from './target-health';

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
