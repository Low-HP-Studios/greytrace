import { HAND_ACTIONS, type HandAction } from "../../input/actions";
import { ASSIST_STRENGTHS, type AssistStrength } from "../../input/pad/pad-settings";

/** What the player sets for play by touch, saved as `settings.touch`. Mouse and controller never read it. */

/** Shares of the thumb's (or the tilt's) speed by what he looks through: hip, irons and dots, then by zoom. 1 is equally fast on the screen. */
export type SightSpeeds = { hip: number; low: number; x2: number; x3: number; x4: number; x8: number };

/** A place on the glass: the stick, a second fire button, the sheet with the rest, or an action. */
export type TouchPlace = "stick" | "fireLeft" | "more" | HandAction;
/** The middle in millimetres from the nearest edges of the safe area, and its size across. */
export type TouchButton = {
  fromX: "left" | "right";
  x: number;
  fromY: "top" | "bottom";
  y: number;
  size: number;
  opacity: number;
  /** A finger that holds it also turns the view. */
  look: boolean;
  press: "tap" | "hold" | "mixed";
};
export type TouchLayout = Partial<Record<TouchPlace, TouchButton>>;
export type OwnLayout = "own1" | "own2" | "own3";

export type TouchSettings = {
  layout: "two" | "three" | "four" | OwnLayout;
  own: Record<OwnLayout, TouchLayout | null>;
  mirror: boolean;
  /** Of all buttons at once. */
  size: number;
  opacity: number;
  /** Degrees of view for one point of the finger's way, at the hip. */
  thumb: number;
  thumbBy: SightSpeeds;
  swipeBoost: boolean;
  invert: boolean;
  tilt: "off" | "aiming" | "always";
  /** Degrees of view for one degree of the phone. */
  tiltRatio: number;
  tiltBy: SightSpeeds;
  tiltInvert: boolean;
  assist: AssistStrength;
  holdJumpKicks: boolean;
  peekAims: boolean;
  fireOnRelease: boolean;
  vibration: boolean;
  playWhenSilent: boolean;
  /** The first page (fingers and tilt) was shown. */
  asked: boolean;
};

/** Lowest, highest. */
export const TOUCH_LIMITS = {
  size: [0.7, 1.6],
  opacity: [0.15, 1],
  thumb: [0.05, 1.5],
  tiltRatio: [0.5, 10],
  sightSpeed: [0.1, 3],
  /** Millimetres. */
  buttonSize: [5, 24],
  buttonX: 90,
  buttonY: 60,
} as const;

/** Nobody can play, or get out, without these. */
const NEEDED: readonly TouchPlace[] = ["stick", "fire", "aim", "pause"];
const PLACES: readonly TouchPlace[] = ["stick", "fireLeft", "more", ...(Object.keys(HAND_ACTIONS) as HandAction[])];
const LAYOUTS: readonly TouchSettings["layout"][] = ["two", "three", "four", "own1", "own2", "own3"];

const evenSpeeds = (): SightSpeeds => ({ hip: 1, low: 1, x2: 1, x3: 1, x4: 1, x8: 1 });

export const DEFAULT_TOUCH_SETTINGS: TouchSettings = {
  layout: "two",
  own: { own1: null, own2: null, own3: null },
  mirror: false,
  size: 1,
  opacity: 0.7,
  thumb: 0.35,
  thumbBy: evenSpeeds(),
  swipeBoost: false,
  invert: false,
  tilt: "off",
  tiltRatio: 3,
  tiltBy: evenSpeeds(),
  tiltInvert: false,
  assist: "standard",
  holdJumpKicks: true,
  peekAims: false,
  fireOnRelease: false,
  vibration: false,
  playWhenSilent: false,
  asked: false,
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function readNumber(value: unknown, [least, most]: readonly [number, number], fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : fallback;
}
const readFlag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const readWord = <T extends string>(value: unknown, words: readonly T[], fallback: T): T =>
  words.includes(value as T) ? value as T : fallback;

function readSpeeds(raw: unknown): SightSpeeds {
  const saved = isRecord(raw) ? raw : {};
  const speeds = evenSpeeds();
  for (const key of Object.keys(speeds) as (keyof SightSpeeds)[]) {
    speeds[key] = readNumber(saved[key], TOUCH_LIMITS.sightSpeed, speeds[key]);
  }
  return speeds;
}

/** One layout of his own; null when it cannot be played with. A button outside is put back at the edge. */
function readLayout(raw: unknown): TouchLayout | null {
  if (!isRecord(raw)) return null;
  const layout: TouchLayout = {};
  for (const place of PLACES) {
    const button = raw[place];
    if (!isRecord(button)) continue;
    const { x, y } = button;
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const size = readNumber(button.size, TOUCH_LIMITS.buttonSize, 9);
    layout[place] = {
      fromX: readWord(button.fromX, ["left", "right"], "right"),
      x: Math.min(TOUCH_LIMITS.buttonX, Math.max(size / 2, x)),
      fromY: readWord(button.fromY, ["top", "bottom"], "bottom"),
      y: Math.min(TOUCH_LIMITS.buttonY, Math.max(size / 2, y)),
      size,
      opacity: readNumber(button.opacity, TOUCH_LIMITS.opacity, DEFAULT_TOUCH_SETTINGS.opacity),
      look: readFlag(button.look, false),
      press: readWord(button.press, ["tap", "hold", "mixed"], "hold"),
    };
  }
  return NEEDED.every((place) => layout[place]) ? layout : null;
}

/** Whatever was saved, or nothing at all, becomes complete settings. */
export function readTouchSettings(raw: unknown): TouchSettings {
  const saved = isRecord(raw) ? raw : {};
  const start = DEFAULT_TOUCH_SETTINGS;
  const savedOwn = isRecord(saved.own) ? saved.own : {};
  const own = { own1: readLayout(savedOwn.own1), own2: readLayout(savedOwn.own2), own3: readLayout(savedOwn.own3) };
  const layout = readWord(saved.layout, LAYOUTS, start.layout);
  return {
    layout: layout in own && !own[layout as OwnLayout] ? start.layout : layout,
    own,
    mirror: readFlag(saved.mirror, start.mirror),
    size: readNumber(saved.size, TOUCH_LIMITS.size, start.size),
    opacity: readNumber(saved.opacity, TOUCH_LIMITS.opacity, start.opacity),
    thumb: readNumber(saved.thumb, TOUCH_LIMITS.thumb, start.thumb),
    thumbBy: readSpeeds(saved.thumbBy),
    swipeBoost: readFlag(saved.swipeBoost, start.swipeBoost),
    invert: readFlag(saved.invert, start.invert),
    tilt: readWord(saved.tilt, ["off", "aiming", "always"], start.tilt),
    tiltRatio: readNumber(saved.tiltRatio, TOUCH_LIMITS.tiltRatio, start.tiltRatio),
    tiltBy: readSpeeds(saved.tiltBy),
    tiltInvert: readFlag(saved.tiltInvert, start.tiltInvert),
    assist: readWord(saved.assist, ASSIST_STRENGTHS, start.assist),
    holdJumpKicks: readFlag(saved.holdJumpKicks, start.holdJumpKicks),
    peekAims: readFlag(saved.peekAims, start.peekAims),
    fireOnRelease: readFlag(saved.fireOnRelease, start.fireOnRelease),
    vibration: readFlag(saved.vibration, start.vibration),
    playWhenSilent: readFlag(saved.playWhenSilent, start.playWhenSilent),
    asked: readFlag(saved.asked, start.asked),
  };
}
