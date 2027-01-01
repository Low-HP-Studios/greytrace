import { type AudioVolumeSettings, DEFAULT_AUDIO_VOLUMES } from "../Audio";
import { DEFAULT_KILL_SOUND, readKillSound } from "../audio/kill-sounds";
import {
  DEFAULT_PRACTICE_MAP_ID,
  DEFAULT_AIM_SENSITIVITY_SETTINGS,
  DEFAULT_CHARACTER_MOTION,
  DEFAULT_CONTROL_BINDINGS,
  DEFAULT_CROSSHAIR_SETTINGS,
  DEFAULT_HUD_OVERLAY_TOGGLES,
  DEFAULT_WEAPON_ALIGNMENT,
  DEFAULT_MOVEMENT_SETTINGS,
  DEFAULT_SECOND_KEYS,
  DEFAULT_SIGHT_SETTINGS,
  DEFAULT_TARGET_COLOR,
  MAX_ADS_MULTIPLIER,
  PRACTICE_MAP_IDS,
  SIGHT_SIZE_RANGE,
  type ControlBindings,
  type CrosshairSettings,
  type FpsCap,
  type MapId,
  type WindowMode,
  type GameSettings,
  type HudOverlayToggles,
  type PixelRatioScale,
  type SightSettings,
  type StressModeCount,
} from "../types";
import { isPhone } from "../phone/phone-profile";
import { FIXED_KEYS } from "./key-conflicts";
import { PIXEL_RATIO_OPTIONS, STRESS_STEPS } from "./settings-constants";
import { isStatsBarMode } from "./stats-bar-mode";
import { DEFAULT_PAD_SETTINGS, readPadSettings } from "../input/pad/pad-settings";
import { DEFAULT_TOUCH_SETTINGS, readTouchSettings } from "./touch/touch-settings";
import {
  DEFAULT_GRAPHICS_PRESET,
  getPreset,
  listPresets,
  matchGraphicsPreset,
  DEFAULT_PHONE_FPS,
  PHONE_FPS_OPTIONS,
  type GraphicsPresetValues,
} from "./graphics-presets";
import { CROSSHAIR_COLOR_HEX } from "./crosshair-colors";
import { findReadyCrosshair, GREEN_LINES } from "./ready-crosshairs";
import { SIGHT_COLOR_HEX } from "./sight-colors";
import { readTargetColor } from "./target-colors";
import { DEFAULT_FOV, FOV_LIMITS, readPictureShape } from "./view-size";
import {
  DEFAULT_WEAPON_LOADOUT,
  PRIMARY_WEAPON_IDS,
  SIDEARM_WEAPON_IDS,
  isWeaponId,
  type WeaponFinishes,
  type WeaponId,
  type WeaponLoadout,
} from "../weapons/catalog";
import { canWearFinish } from "../weapons/collections";
import { DEFAULT_FINISH_ID } from "../weapons/finishes/catalog";
import { readMeleeLook } from "../weapons/melee-looks";
import { isOtherSight, type WeaponSights } from "../weapons/sight-choice";
import { DEFAULT_SUIT, readSuit } from "../suits/catalog";
import {
  DEFAULT_CHARACTER_ID,
  isCharacterId,
  normalizePlayableCharacterId,
} from "../characters";

const LEGACY_SETTINGS_STORAGE_KEY = "zerohour.settings.v1";
const PRE_RESET_SETTINGS_STORAGE_KEYS = [
  "greytrace.settings.v1",
  LEGACY_SETTINGS_STORAGE_KEY,
] as const;
export const SETTINGS_STORAGE_KEY = "greytrace.settings.v2";

/** Saved with the settings and with exported profiles, for the migrations below. */
export const SETTINGS_VERSIONS = {
  /**
   * 2: walk moved off Left Ctrl, where walking forward (Ctrl+W) closed the browser tab.
   * 3: inspect has a key.
   * 4: two places for every key, crouch on hold and on toggle are two actions, and the two for empty hands are one.
   * 5: melee has a key.
   * 6: the wheel goes forward (up) and jumps (down), where it was free.
   */
  keybindsVersion: 6,
  /** 1: the ADS multipliers count on top of the zoom (weapons/ads.ts). */
  aimVersion: 1,
  /**
   * 1: the dynamic crosshair shows the gun's real spread, and is on.
   * 2: the default is a round dot. The old one becomes it once; one the player made stays.
   */
  crosshairVersion: 2,
  /** 1: one colour and one size for the marks in all sights, instead of a red dot and a sniper dot over the picture. */
  sightVersion: 1,
  /** 1: the first settings of a controller, and of play by touch. */
  padVersion: 1,
  /** 1: the default is Real. Before that it was Mallet, saved by everybody who had not picked anything. */
  killVersion: 1,
  touchVersion: 1,
} as const;

/**
 * Saved on a phone only. Without it a save there is from before the phone's own preset, or a profile from a PC.
 * 2: the frame rate is a choice. Before that every phone had 60, which nobody had picked.
 */
const PHONE_VERSION = isPhone ? { phoneVersion: 2 } : {};
/** What is written beside the settings, here and in a copied profile. */
export const SAVED_VERSIONS = { ...SETTINGS_VERSIONS, ...PHONE_VERSION };

/** The old default walk key becomes Z, or the next free key if Z is taken. */
function migrateWalkBinding(
  walk: string,
  keybinds: Record<string, unknown>,
  version: unknown,
): string {
  if (walk !== "ControlLeft" || (typeof version === "number" && version >= 2)) {
    return walk;
  }
  const taken = Object.values(keybinds);
  return ["KeyZ", "KeyF", "KeyY", "KeyU"].find((code) => !taken.includes(code)) ?? "KeyZ";
}

/**
 * Saves from before 3 meant empty hands: 3, unless the player has put
 * something else on it. Then this place has no key (""), and X still does it.
 */
function readUnarmSlotBinding(keybinds: Record<string, unknown>): string {
  const { unarmSlot } = keybinds;
  if (typeof unarmSlot === "string") {
    return unarmSlot;
  }
  const { unarm: key } = DEFAULT_CONTROL_BINDINGS;
  return Object.values(keybinds).includes(key) ? "" : key;
}

/**
 * Saves from before the inspect: F, or the next free key if the player uses it
 * for something else (walk may have been put there by the migration above).
 */
function migrateInspectBinding(
  keybinds: Record<string, unknown>,
  walk: string,
  version: unknown,
): string {
  const { inspect } = keybinds;
  if (typeof inspect === "string") {
    return inspect;
  }
  if (typeof version === "number" && version >= 3) {
    return DEFAULT_CONTROL_BINDINGS.inspect;
  }
  const taken = [...Object.values(keybinds), walk];
  return ["KeyF", "KeyY", "KeyU", "KeyI"].find((code) => !taken.includes(code)) ?? "";
}

const BINDING_KEYS = Object.keys(DEFAULT_CONTROL_BINDINGS) as (keyof ControlBindings)[];

/** What is saved stands, also "" for a key the player took away. */
const readPlaces = (saved: Record<string, unknown>, fallback: ControlBindings): ControlBindings => {
  const keys = { ...fallback };
  for (const key of BINDING_KEYS) {
    const code = saved[key];
    if (typeof code === "string") keys[key] = code;
  }
  return keys;
};

/** Saves from before melee: G, or the next key that does nothing else for this player. */
function giveMeleeKey(saved: Record<string, unknown>, { keybinds, secondKeys }: ReadKeys): ReadKeys {
  if (typeof saved.melee === "string") return { keybinds, secondKeys };
  const taken = [
    ...Object.entries(keybinds).filter(([action]) => action !== "melee").map(([, code]) => code),
    ...Object.values(secondKeys), ...FIXED_KEYS.map(({ code }) => code),
  ];
  const melee = [DEFAULT_CONTROL_BINDINGS.melee, "KeyY", "KeyU", "KeyI"].find((code) => !taken.includes(code)) ?? "";
  return { keybinds: { ...keybinds, melee }, secondKeys };
}

/** Saves from before 6: each way of the wheel gets its work if it has none yet and the action has a place for it. */
function giveWheel({ keybinds, secondKeys }: ReadKeys, version: unknown): ReadKeys {
  if (typeof version === "number" && version >= 6) return { keybinds, secondKeys };
  const next = { keybinds: { ...keybinds }, secondKeys: { ...secondKeys } };
  for (const action of ["moveForward", "jump"] as const) {
    const code = DEFAULT_SECOND_KEYS[action];
    const isTaken = [next.keybinds, next.secondKeys].some((keys) => Object.values(keys).includes(code));
    if (!isTaken && next.secondKeys[action] === "") next.secondKeys[action] = code;
  }
  return next;
}

type ReadKeys = Pick<GameSettings, "keybinds" | "secondKeys">;

/** Both places of every action. A save without second keys is an old one, whatever version it names. */
function readKeys(settings: Record<string, unknown>, version: unknown): ReadKeys {
  const saved = isRecord(settings.keybinds) ? settings.keybinds : {};
  if (isRecord(settings.secondKeys)) {
    return giveWheel(giveMeleeKey(saved, {
      keybinds: readPlaces(saved, DEFAULT_CONTROL_BINDINGS),
      // A key that a save does not name is no key there: the wheel is given below, where it is free.
      secondKeys: readPlaces(settings.secondKeys, { ...DEFAULT_SECOND_KEYS, moveForward: "", jump: "" }),
    }), version);
  }
  // An old save never meant "" but for the two actions that could have no key.
  const written = Object.fromEntries(Object.entries(saved).filter(([, code]) => code !== ""));
  const keybinds = readPlaces(written, DEFAULT_CONTROL_BINDINGS);
  const secondKeys = { ...DEFAULT_SECOND_KEYS, moveForward: "", jump: "" };
  keybinds.walkModifier = migrateWalkBinding(keybinds.walkModifier, saved, version);
  keybinds.inspect = migrateInspectBinding(saved, keybinds.walkModifier, version);
  keybinds.peekLeft = readString(saved.peekLeft, readString(saved.shoulderLeft, keybinds.peekLeft));
  keybinds.peekRight = readString(saved.peekRight, readString(saved.shoulderRight, keybinds.peekRight));
  // v1 used KeyR for reset and had no reload binding; migrate reset off R.
  if (!readString(saved.reload, "") && keybinds.reset === "KeyR") keybinds.reset = DEFAULT_CONTROL_BINDINGS.reset;
  secondKeys.unarm = readString(saved.unarm, DEFAULT_SECOND_KEYS.unarm);
  keybinds.unarm = readUnarmSlotBinding(saved);
  if (keybinds.unarm === secondKeys.unarm) secondKeys.unarm = "";
  if (settings.crouchMode === "toggle") {
    keybinds.crouchToggle = keybinds.crouch;
    keybinds.crouch = "";
  }
  return giveWheel(giveMeleeKey(saved, { keybinds, secondKeys }), undefined);
}

/** Before aimVersion 1: default multiplier and ADS field of view per setting. */
const OLD_ADS = {
  rifleAds: { multiplier: 0.42, fov: 52 },
  sniperAds: { multiplier: 0.83, fov: 32 },
} as const;

/**
 * ADS multipliers used to be the whole slowdown. An untouched default becomes
 * the new default; a player's own value becomes the one that moves the aim
 * across the screen as fast as before. Converted values can pass 5, so only
 * saves from before the change may still hold percentages.
 */
function migrateAdsMultiplier(
  key: keyof typeof OLD_ADS,
  saved: unknown,
  hipFov: unknown,
  version: unknown,
): unknown {
  if (version === SETTINGS_VERSIONS.aimVersion) {
    return saved;
  }
  const value = migratePercent(saved);
  if (typeof value !== "number") {
    return value;
  }
  const old = OLD_ADS[key];
  if (Math.abs(value - old.multiplier) < 0.001) {
    return DEFAULT_AIM_SENSITIVITY_SETTINGS[key];
  }
  const halfTan = (fov: number) => Math.tan((fov * Math.PI) / 360);
  const hip = readClampedNumber(hipFov, FOV_LIMITS.min, FOV_LIMITS.max, DEFAULT_FOV);
  return Math.round(value * (halfTan(hip) / halfTan(old.fov)) * 100) / 100;
}

function cloneDefaultCrosshairSettings(): CrosshairSettings {
  return {
    ...DEFAULT_CROSSHAIR_SETTINGS,
    centerDot: { ...DEFAULT_CROSSHAIR_SETTINGS.centerDot },
    innerLines: { ...DEFAULT_CROSSHAIR_SETTINGS.innerLines },
    outerLines: { ...DEFAULT_CROSSHAIR_SETTINGS.outerLines },
    outline: { ...DEFAULT_CROSSHAIR_SETTINGS.outline },
    dynamic: { ...DEFAULT_CROSSHAIR_SETTINGS.dynamic },
  };
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  ...getPreset(DEFAULT_GRAPHICS_PRESET),
  graphicsPreset: DEFAULT_GRAPHICS_PRESET,
  dynamicResolution: true,
  showR3fPerf: false,
  sensitivity: { ...DEFAULT_AIM_SENSITIVITY_SETTINGS },
  keybinds: { ...DEFAULT_CONTROL_BINDINGS },
  secondKeys: { ...DEFAULT_SECOND_KEYS },
  characterMotion: DEFAULT_CHARACTER_MOTION,
  missRing: true,
  killSound: DEFAULT_KILL_SOUND,
  skinKillSounds: true,
  voice: true,
  fov: DEFAULT_FOV,
  pictureShape: "screen",
  weaponAlignment: { ...DEFAULT_WEAPON_ALIGNMENT },
  crosshair: cloneDefaultCrosshairSettings(),
  sight: { ...DEFAULT_SIGHT_SETTINGS },
  targetColor: DEFAULT_TARGET_COLOR,
  movement: { ...DEFAULT_MOVEMENT_SETTINGS },
  loadout: { ...DEFAULT_WEAPON_LOADOUT },
  suit: DEFAULT_SUIT,
  windowMode: "fullscreen",
  pad: DEFAULT_PAD_SETTINGS,
  touch: DEFAULT_TOUCH_SETTINGS,
};

export type PersistedSettings = {
  settings: GameSettings;
  hudPanels: HudOverlayToggles;
  stressCount: StressModeCount;
  audioVolumes: AudioVolumeSettings;
  selectedCharacterId: string;
  selectedMapId: MapId;
};

/**
 * A profile the player pasted, or null when the text holds no settings: then
 * nothing may change. Old profiles are the settings themselves, without a
 * `settings` round them.
 */
export function readSettingsProfile(text: string): PersistedSettings | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const hasSettings = (value: unknown) =>
    isRecord(value) && Object.keys(DEFAULT_GAME_SETTINGS).some((key) => key in value);
  if (isRecord(parsed) && hasSettings(parsed.settings)) return parsePersistedSettings(parsed);
  return hasSettings(parsed) ? parsePersistedSettings({ settings: parsed }) : null;
}

export function createDefaultPersistedSettings(): PersistedSettings {
  return {
    settings: {
      ...DEFAULT_GAME_SETTINGS,
      sensitivity: { ...DEFAULT_AIM_SENSITIVITY_SETTINGS },
      keybinds: { ...DEFAULT_CONTROL_BINDINGS },
      secondKeys: { ...DEFAULT_SECOND_KEYS },
      weaponAlignment: { ...DEFAULT_WEAPON_ALIGNMENT },
      crosshair: cloneDefaultCrosshairSettings(),
      sight: { ...DEFAULT_SIGHT_SETTINGS },
      movement: { ...DEFAULT_MOVEMENT_SETTINGS },
      loadout: { ...DEFAULT_WEAPON_LOADOUT },
      pad: readPadSettings(undefined),
      touch: readTouchSettings(undefined),
    },
    // The small screen of a phone has room for one number.
    hudPanels: { ...DEFAULT_HUD_OVERLAY_TOGGLES, ...(isPhone ? { statsBar: "fps" as const } : {}) },
    stressCount: 0,
    audioVolumes: { ...DEFAULT_AUDIO_VOLUMES },
    selectedCharacterId: DEFAULT_CHARACTER_ID,
    selectedMapId: DEFAULT_PRACTICE_MAP_ID,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readHudOverlayToggles(
  raw: unknown,
  defaults: HudOverlayToggles,
): HudOverlayToggles {
  const hud = isRecord(raw) ? raw : {};
  const saved = hud.statsBar ?? hud.performance;
  return {
    // Older saves have an on/off switch: on was the bar with everything in it.
    statsBar: typeof saved === "boolean"
      ? (saved ? "full" : "off")
      : isStatsBarMode(saved)
      ? saved
      : defaults.statsBar,
    stanceSign: readBoolean(hud.stanceSign, defaults.stanceSign),
  };
}

function readString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function readCharacterId(value: unknown, fallback: string): string {
  return normalizePlayableCharacterId(isCharacterId(value) ? value : fallback);
}

function readMapId(value: unknown, fallback: MapId): MapId {
  return PRACTICE_MAP_IDS.includes(value as MapId)
    ? (value as MapId)
    : fallback;
}

function readClampedNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

/** The oldest saves held sensitivities as percentages; no multiplier reached 5 then. */
function migratePercent(value: unknown): unknown {
  if (typeof value === "number" && Number.isFinite(value) && value >= 5) {
    return value / 100;
  }
  return value;
}

function readPixelRatioScale(
  value: unknown,
  fallback: PixelRatioScale,
): PixelRatioScale {
  if (value === 1.25) {
    return 1;
  }
  return PIXEL_RATIO_OPTIONS.some((option) => option.value === value)
    ? (value as PixelRatioScale)
    : fallback;
}

const MAX_PIXEL_RATIO_VALUES = [1, 1.5, 2] as const;

/**
 * Graphics values from a saved profile. Saves from before the presets (no
 * `graphicsPreset`) only had shadows, a pixel ratio scale and an fps cap that
 * was never applied: they start from the default preset and keep their
 * shadows and scale (which then reads as "custom" if changed).
 *
 * A save on a named preset gets that preset's current values: any hand change
 * is saved as "custom", so the name stands for exactly the preset, and an
 * update to a preset (Medium gaining cheap shadows) reaches existing players.
 *
 * On a phone only what was picked on a phone counts (`phoneVersion`). A phone's
 * profile on a PC keeps its values, as "custom": the PC has no such preset.
 */
export function readGraphicsSettings(
  settings: Record<string, unknown>,
  defaults: GameSettings,
  phoneVersion?: unknown,
  phone: boolean = isPhone,
): GraphicsPresetValues & Pick<GameSettings, "graphicsPreset"> {
  const version = typeof phoneVersion === "number" ? phoneVersion : 0;
  if (phone && version < 1) return { ...getPreset("phone", true), graphicsPreset: "phone" };
  const phoneFps = version >= 2 ? PHONE_FPS_OPTIONS.find(({ value }) => value === settings.fpsCap)?.value : undefined;
  const savedPreset = listPresets(phone).find((name) => name === settings.graphicsPreset);
  if (savedPreset) {
    const preset = getPreset(savedPreset, phone);
    return { ...preset, fpsCap: phone ? phoneFps ?? preset.fpsCap : preset.fpsCap, graphicsPreset: savedPreset };
  }
  const legacy = typeof settings.graphicsPreset !== "string";
  const base: GraphicsPresetValues = legacy
    ? { ...getPreset(DEFAULT_GRAPHICS_PRESET) }
    : {
      pixelRatioScale: defaults.pixelRatioScale,
      maxPixelRatio: defaults.maxPixelRatio,
      antialias: defaults.antialias,
      shadows: defaults.shadows,
      shadowQuality: defaults.shadowQuality,
      fpsCap: defaults.fpsCap,
    };
  const values: GraphicsPresetValues = {
    shadows: readBoolean(settings.shadows, base.shadows),
    pixelRatioScale: readPixelRatioScale(
      settings.pixelRatioScale,
      base.pixelRatioScale,
    ),
    maxPixelRatio: legacy
      ? base.maxPixelRatio
      : MAX_PIXEL_RATIO_VALUES.includes(
          settings.maxPixelRatio as (typeof MAX_PIXEL_RATIO_VALUES)[number],
        )
      ? (settings.maxPixelRatio as GameSettings["maxPixelRatio"])
      : base.maxPixelRatio,
    antialias: legacy
      ? base.antialias
      : readBoolean(settings.antialias, base.antialias),
    shadowQuality: !legacy &&
        (settings.shadowQuality === "low" || settings.shadowQuality === "high")
      ? settings.shadowQuality
      : base.shadowQuality,
    fpsCap: phone ? phoneFps ?? DEFAULT_PHONE_FPS : legacy ? base.fpsCap : readFpsCap(settings.fpsCap, base.fpsCap),
  };
  return { ...values, graphicsPreset: matchGraphicsPreset(values, phone) };
}

function readStressModeCount(
  value: unknown,
  fallback: StressModeCount,
): StressModeCount {
  return STRESS_STEPS.includes(value as StressModeCount)
    ? (value as StressModeCount)
    : fallback;
}

function readColor<T extends string>(value: unknown, colors: Record<T, string>, fallback: T): T {
  return typeof value === "string" && value in colors ? value as T : fallback;
}

function readCrosshair(value: unknown, savedVersion: unknown): CrosshairSettings {
  const version = typeof savedVersion === "number" ? savedVersion : 0;
  // What an older save does not name is as it was then.
  const defaults = version < 2 ? GREEN_LINES : DEFAULT_CROSSHAIR_SETTINGS;
  const saved = isRecord(value) ? value : {};
  const part = (key: string) => {
    const of = saved[key];
    return isRecord(of) ? of : {};
  };
  const lines = (key: "innerLines" | "outerLines", widestGap: number) => ({
    enabled: readBoolean(part(key).enabled, defaults[key].enabled),
    length: readClampedNumber(part(key).length, 1, 28, defaults[key].length),
    thickness: readClampedNumber(part(key).thickness, 1, 10, defaults[key].thickness),
    gap: readClampedNumber(part(key).gap, 0, widestGap, defaults[key].gap),
  });
  const center = part("centerDot");
  const outline = part("outline");
  const drawn = (["centerDot", "innerLines", "outerLines"] as const).some((key) => readBoolean(part(key).enabled, defaults[key].enabled));
  const crosshair: CrosshairSettings = {
    color: readColor(saved.color, CROSSHAIR_COLOR_HEX, defaults.color),
    centerDot: {
      enabled: readBoolean(center.enabled, defaults.centerDot.enabled),
      shape: center.shape === "round" || center.shape === "bars" ? center.shape : defaults.centerDot.shape,
      size: readClampedNumber(center.size, 1, 18, defaults.centerDot.size),
      thickness: readClampedNumber(center.thickness, 1, 12, defaults.centerDot.thickness),
    },
    innerLines: lines("innerLines", 28),
    outerLines: lines("outerLines", 36),
    outline: {
      enabled: readBoolean(outline.enabled, defaults.outline.enabled),
      thickness: readClampedNumber(outline.thickness, 0, 4, defaults.outline.thickness),
      opacity: readClampedNumber(outline.opacity, 0, 1, defaults.outline.opacity),
    },
    // Off was the default before version 1, of a made-up animation: everyone starts with the real spread once.
    dynamic: { enabled: version < 1 || readBoolean(part("dynamic").enabled, defaults.dynamic.enabled) },
    // Who had turned every part off before there was this switch wants none with these guns either.
    special: readBoolean(saved.special, drawn),
  };
  if (version >= 2) return crosshair;
  // A tab that still runs the old game saves the dot again without its shape.
  const isDot = findReadyCrosshair({ ...crosshair, centerDot: { ...crosshair.centerDot, shape: "round" } }) === "dot";
  return isDot || findReadyCrosshair(crosshair) === "green" ? cloneDefaultCrosshairSettings() : crosshair;
}

/** The sniper dot's old default: its size was in pixels. */
const OLD_SNIPER_DOT_SIZE = 6;

/**
 * The marks in the sights. A save from before had a dot for the red dot sight
 * and one for the sniper scope, red both: a colour the player chose himself is
 * kept, the sniper's first, and the sniper dot keeps its share of the old size.
 */
function readSight(settings: Record<string, unknown>, version: unknown): SightSettings {
  const { min, max } = SIGHT_SIZE_RANGE;
  if (version === SETTINGS_VERSIONS.sightVersion) {
    const sight = isRecord(settings.sight) ? settings.sight : {};
    return {
      color: readColor(sight.color, SIGHT_COLOR_HEX, DEFAULT_SIGHT_SETTINGS.color),
      size: readClampedNumber(sight.size, min, max, DEFAULT_SIGHT_SETTINGS.size),
    };
  }
  const crosshair = isRecord(settings.crosshair) ? settings.crosshair : {};
  const sniper = isRecord(crosshair.ads) ? crosshair.ads : {};
  const redDot = isRecord(crosshair.redDot) ? crosshair.redDot : {};
  const chosen = [sniper.sniperDotColor, redDot.color]
    .map((color) => readColor(color, CROSSHAIR_COLOR_HEX, "red"))
    .find((color) => color !== "red");
  const size = readClampedNumber(sniper.sniperDotSize, 1, 18, OLD_SNIPER_DOT_SIZE) / OLD_SNIPER_DOT_SIZE;
  return {
    color: chosen ?? DEFAULT_SIGHT_SETTINGS.color,
    size: Math.min(max, Math.max(min, Math.round(size * 10) / 10)),
  };
}

const FPS_CAP_VALUES: FpsCap[] = [0, 30, 60, 120, 144, 240];

function readFpsCap(value: unknown, fallback: FpsCap): FpsCap {
  return FPS_CAP_VALUES.includes(value as FpsCap) ? (value as FpsCap) : fallback;
}

function readWindowMode(value: unknown, fallback: WindowMode): WindowMode {
  // "borderless" was saved by the retired desktop build.
  if (value === "borderless") return "fullscreen";
  return value === "windowed" || value === "fullscreen" ? value : fallback;
}

export function parsePersistedSettings(value: unknown): PersistedSettings {
  const defaults = createDefaultPersistedSettings();
  if (!isRecord(value)) {
    return defaults;
  }

  const settings = isRecord(value.settings) ? value.settings : {};
  const sensitivity = isRecord(settings.sensitivity)
    ? settings.sensitivity
    : {};
  const weaponAlignment = isRecord(settings.weaponAlignment)
    ? settings.weaponAlignment
    : {};
  const movement = isRecord(settings.movement) ? settings.movement : {};
  const loadout = isRecord(settings.loadout) ? settings.loadout : {};
  const audioVolumes = isRecord(value.audioVolumes) ? value.audioVolumes : {};
  return {
    settings: {
      ...readGraphicsSettings(settings, defaults.settings, value.phoneVersion),
      dynamicResolution: readBoolean(
        settings.dynamicResolution,
        defaults.settings.dynamicResolution,
      ),
      showR3fPerf: readBoolean(
        settings.showR3fPerf,
        defaults.settings.showR3fPerf,
      ),
      fov: readClampedNumber(settings.fov, FOV_LIMITS.min, FOV_LIMITS.max, defaults.settings.fov),
      // Saves from before this setting: the picture fills the window as it did.
      pictureShape: readPictureShape(settings.pictureShape),
      // Saves from before this setting get the default colour.
      targetColor: readTargetColor(
        settings.targetColor,
        defaults.settings.targetColor,
      ),
      // Saves from before this setting get the default, the new motion.
      characterMotion: settings.characterMotion === "classic" ||
          settings.characterMotion === "new"
        ? settings.characterMotion
        : defaults.settings.characterMotion,
      missRing: readBoolean(settings.missRing, defaults.settings.missRing),
      killSound: readKillSound(value.killVersion === undefined && settings.killSound === "mallet" ? undefined : settings.killSound),
      skinKillSounds: readBoolean(settings.skinKillSounds, defaults.settings.skinKillSounds),
      voice: readBoolean(settings.voice, defaults.settings.voice),
      sensitivity: {
        look: readClampedNumber(
          migratePercent(sensitivity.look),
          0.05,
          3,
          defaults.settings.sensitivity.look,
        ),
        rifleAds: readClampedNumber(
          migrateAdsMultiplier(
            "rifleAds",
            sensitivity.rifleAds,
            settings.fov,
            value.aimVersion,
          ),
          0.05,
          MAX_ADS_MULTIPLIER,
          defaults.settings.sensitivity.rifleAds,
        ),
        sniperAds: readClampedNumber(
          migrateAdsMultiplier(
            "sniperAds",
            sensitivity.sniperAds,
            settings.fov,
            value.aimVersion,
          ),
          0.05,
          MAX_ADS_MULTIPLIER,
          defaults.settings.sensitivity.sniperAds,
        ),
        vertical: readClampedNumber(
          migratePercent(sensitivity.vertical),
          0.3,
          2,
          defaults.settings.sensitivity.vertical,
        ),
      },
      ...readKeys(settings, value.keybindsVersion),
      weaponAlignment: {
        posX: readClampedNumber(
          weaponAlignment.posX,
          -0.5,
          0.5,
          defaults.settings.weaponAlignment.posX,
        ),
        posY: readClampedNumber(
          weaponAlignment.posY,
          -0.5,
          0.5,
          defaults.settings.weaponAlignment.posY,
        ),
        posZ: readClampedNumber(
          weaponAlignment.posZ,
          -0.5,
          0.5,
          defaults.settings.weaponAlignment.posZ,
        ),
        rotX: readClampedNumber(
          weaponAlignment.rotX,
          -Math.PI,
          Math.PI,
          defaults.settings.weaponAlignment.rotX,
        ),
        rotY: readClampedNumber(
          weaponAlignment.rotY,
          -Math.PI,
          Math.PI,
          defaults.settings.weaponAlignment.rotY,
        ),
        rotZ: readClampedNumber(
          weaponAlignment.rotZ,
          -Math.PI,
          Math.PI,
          defaults.settings.weaponAlignment.rotZ,
        ),
      },
      crosshair: readCrosshair(settings.crosshair, value.crosshairVersion),
      sight: readSight(settings, value.sightVersion),
      movement: {
        rifleWalkSpeedScale: readClampedNumber(
          movement.rifleWalkSpeedScale,
          0.2,
          3,
          defaults.settings.movement.rifleWalkSpeedScale,
        ),
        rifleJogSpeedScale: readClampedNumber(
          movement.rifleJogSpeedScale,
          0.2,
          3,
          defaults.settings.movement.rifleJogSpeedScale,
        ),
        rifleRunSpeedScale: readClampedNumber(
          movement.rifleRunSpeedScale,
          0.5,
          3.5,
          defaults.settings.movement.rifleRunSpeedScale,
        ),
        crouchSpeedScale: readClampedNumber(
          movement.crouchSpeedScale,
          0.2,
          1.2,
          defaults.settings.movement.crouchSpeedScale,
        ),
      },
      loadout: {
        primary: readLoadoutWeapon(
          loadout.primary,
          PRIMARY_WEAPON_IDS,
          defaults.settings.loadout.primary,
        ),
        sidearm: readLoadoutWeapon(
          loadout.sidearm,
          SIDEARM_WEAPON_IDS,
          defaults.settings.loadout.sidearm,
        ),
        // Saves from before finishes have none: every gun keeps the factory look.
        finishes: readFinishes(loadout.finishes),
        // Nor a sight: every gun wears the one it ships with.
        sights: readSights(loadout.sights),
        // Nor a knife: no entry and any unknown one are the bare fists.
        ...readMelee(loadout.melee),
      },
      // Saves from before suits have none: the body looks as it did.
      suit: readSuit(settings.suit),
      windowMode: readWindowMode(settings.windowMode, defaults.settings.windowMode),
      // Saves from before controllers and touch have neither: all start values.
      pad: readPadSettings(settings.pad),
      touch: readTouchSettings(settings.touch),
    },
    hudPanels: readHudOverlayToggles(value.hudPanels, defaults.hudPanels),
    stressCount: readStressModeCount(value.stressCount, defaults.stressCount),
    selectedCharacterId: readCharacterId(
      value.selectedCharacterId,
      defaults.selectedCharacterId,
    ),
    selectedMapId: readMapId(value.selectedMapId, defaults.selectedMapId),
    audioVolumes: {
      master: readClampedNumber(
        audioVolumes.master,
        0,
        1,
        defaults.audioVolumes.master,
      ),
      gunshot: readClampedNumber(
        audioVolumes.gunshot,
        0,
        1,
        defaults.audioVolumes.gunshot,
      ),
      footsteps: readClampedNumber(
        audioVolumes.footsteps,
        0,
        1,
        defaults.audioVolumes.footsteps,
      ),
      hit: readClampedNumber(audioVolumes.hit, 0, 1, defaults.audioVolumes.hit),
      // Hits and kills had one volume before: an old save keeps it for both.
      kill: readClampedNumber(audioVolumes.kill ?? audioVolumes.hit, 0, 1, defaults.audioVolumes.kill),
      ui: readClampedNumber(audioVolumes.ui, 0, 1, defaults.audioVolumes.ui),
    },
  };
}

/** Nobody has saved anything in this browser yet. */
export function isNewPlayer(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(SETTINGS_STORAGE_KEY) === null;
  } catch {
    return false;
  }
}

export function loadPersistedSettings(): PersistedSettings {
  const fallback = createDefaultPersistedSettings();
  if (typeof window === "undefined") {
    return fallback;
  }

  try {
    const rawSettings = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (rawSettings) {
      return parsePersistedSettings(JSON.parse(rawSettings));
    }
  } catch {
    return fallback;
  }

  try {
    // v2 intentionally ignores older saved settings so shipped defaults win.
    for (const storageKey of PRE_RESET_SETTINGS_STORAGE_KEYS) {
      window.localStorage.removeItem(storageKey);
    }
  } catch {
    // Ignore storage cleanup failures and keep the app usable.
  }

  return fallback;
}

export function savePersistedSettings(settings: PersistedSettings) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ ...SAVED_VERSIONS, ...settings }),
    );
  } catch {
    // Ignore storage write failures (private mode/quota) and keep game usable.
  }
}

/** Keeps every known gun and every finish it can wear; another one falls back to the factory look. */
function readFinishes(value: unknown): WeaponFinishes {
  const finishes: WeaponFinishes = {};
  if (!isRecord(value)) return finishes;
  for (const [weapon, finish] of Object.entries(value)) {
    if (isWeaponId(weapon) && canWearFinish(weapon, finish) && finish !== DEFAULT_FINISH_ID) {
      finishes[weapon] = finish;
    }
  }
  return finishes;
}

/** Keeps a sight that its gun can wear; any other falls back to the one it ships with. */
function readSights(value: unknown): WeaponSights {
  const sights: WeaponSights = {};
  if (!isRecord(value)) return sights;
  for (const [weapon, sight] of Object.entries(value)) {
    if (isWeaponId(weapon) && isOtherSight(weapon, sight)) sights[weapon] = sight;
  }
  return sights;
}

function readMelee(value: unknown): Pick<WeaponLoadout, "melee"> {
  const look = readMeleeLook(value);
  return look ? { melee: look.id } : {};
}

function readLoadoutWeapon(
  value: unknown,
  allowed: readonly WeaponId[],
  fallback: WeaponId,
): WeaponId {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as WeaponId)
    : fallback;
}
