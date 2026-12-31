import { HAND_ACTIONS, type HandAction } from "../../input/actions";
import { ASSIST_STRENGTHS, type AssistStrength } from "../../input/pad/pad-settings";

/** What the player sets for play by touch, saved as `settings.touch`. Mouse and controller never read it. */

/** Shares of the thumb's (or the tilt's) speed by what he looks through: hip, irons and dots, then by zoom. 1 is equally fast on the screen. */
export type SightSpeeds = { hip: number; low: number; x2: number; x3: number; x4: number; x8: number };

/** A place on the glass: the stick, a second fire button, the sheet with the rest, both plates of the guns, or an action. */
export type TouchPlace = "stick" | "fireLeft" | "more" | "plates" | HandAction;
/** The middle in millimetres from the nearest edges of the safe area, and its size across. */
export type TouchButton = {
  fromX: "left" | "right";
  x: number;
  fromY: "top" | "bottom";
  y: number;
  size: number;
  /** Times the one of all buttons. The plates of the guns are only as clear as they say themselves. */
  opacity: number;
  /** A finger that holds it also turns the view. */
  look: boolean;
  press: "tap" | "hold" | "mixed";
};
export type TouchLayout = Partial<Record<TouchPlace, TouchButton>>;
export type ReadyLayout = "two" | "three" | "four";
export type OwnLayout = "own1" | "own2" | "own3";
export const READY_NAMES: readonly ReadyLayout[] = ["two", "three", "four"];
export const OWN_NAMES: readonly OwnLayout[] = ["own1", "own2", "own3"];
export const READY_LABELS: Record<ReadyLayout, string> = { two: "Two thumbs", three: "Three", four: "Four" };
/** `name`: "" as long as he has given none. `from`: the ready one it began with, for a reset. */
export type OwnAbout = Readonly<{ name: string; from: ReadyLayout }>;

export type TouchSettings = {
  layout: ReadyLayout | OwnLayout;
  own: Record<OwnLayout, TouchLayout | null>;
  ownAbout: Record<OwnLayout, OwnAbout>;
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
  stickSize: [14, 30],
  /** The height of the plates. */
  platesSize: [6, 12],
  /** Half of the largest tablet, also with small buttons. */
  buttonX: 170,
  buttonY: 125,
  /** Of one button, times the one of all: so it can be made clear while the others are faint. */
  buttonOpacity: [0.1, 7],
} as const;

export const getSizeLimits = (place: TouchPlace): readonly [number, number] =>
  place === "stick" ? TOUCH_LIMITS.stickSize : place === "plates" ? TOUCH_LIMITS.platesSize : TOUCH_LIMITS.buttonSize;

/** What the pictures on the buttons do not say. */
const BUTTON_HINT = "Hold the eye and slide to look around. Tap the gun in your hands to put it away.";
const HAS_MELEE = "Tap the fist button to strike. With empty hands, the aim button strikes harder.";
/** A layout he saved before there was such a button stays as it is. */
const LACKS_MELEE = "Your layout has no fist button. Add Melee under Edit buttons.";

/** Letters of a layout's name. */
export const LONGEST_LAYOUT_NAME = 14;

/** Nobody can play, or get out, without these. */
export const NEEDED_PLACES: readonly TouchPlace[] = ["stick", "fire", "aim", "pause"];
/** What can stay down by itself after a tap; all others last as long as the finger is there, or happen at once. */
export const LATCHING_PLACES: readonly TouchPlace[] = ["aim", "crouch", "peekLeft", "peekRight"];
export const TOUCH_PLACES: readonly TouchPlace[] = ["stick", "fireLeft", "more", "plates", ...(Object.keys(HAND_ACTIONS) as HandAction[])];
const LAYOUTS: readonly TouchSettings["layout"][] = [...READY_NAMES, ...OWN_NAMES];

const evenSpeeds = (): SightSpeeds => ({ hip: 1, low: 1, x2: 1, x3: 1, x4: 1, x8: 1 });

export const isOwnLayout = (layout: TouchSettings["layout"]): layout is OwnLayout => OWN_NAMES.includes(layout as OwnLayout);

export function getLayoutName({ ownAbout }: Pick<TouchSettings, "ownAbout">, layout: TouchSettings["layout"]): string {
  if (!isOwnLayout(layout)) return READY_LABELS[layout];
  return ownAbout[layout].name || `My layout ${OWN_NAMES.indexOf(layout) + 1}`;
}

/** Every text that names the fist button asks this: a layout of his own may be without it. */
export function hasFistButton({ layout, own }: Pick<TouchSettings, "layout" | "own">): boolean {
  const his = isOwnLayout(layout) ? own[layout] : null;
  return !his || his.melee !== undefined;
}

/** For the Touch tab and the pause. */
export const getButtonHint = (touch: Pick<TouchSettings, "layout" | "own">): string =>
  `${BUTTON_HINT} ${hasFistButton(touch) ? HAS_MELEE : LACKS_MELEE}`;

const NOTHING_ABOUT: OwnAbout = { name: "", from: "two" };

export const DEFAULT_TOUCH_SETTINGS: TouchSettings = {
  layout: "two",
  own: { own1: null, own2: null, own3: null },
  ownAbout: { own1: NOTHING_ABOUT, own2: NOTHING_ABOUT, own3: NOTHING_ABOUT },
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
  for (const place of TOUCH_PLACES) {
    const button = raw[place];
    if (!isRecord(button)) continue;
    const { x, y } = button;
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const size = readNumber(button.size, getSizeLimits(place), 9);
    layout[place] = {
      fromX: readWord(button.fromX, ["left", "right"], "right"),
      x: Math.min(TOUCH_LIMITS.buttonX, Math.max(size / 2, x)),
      fromY: readWord(button.fromY, ["top", "bottom"], "bottom"),
      y: Math.min(TOUCH_LIMITS.buttonY, Math.max(size / 2, y)),
      size,
      opacity: readNumber(button.opacity, TOUCH_LIMITS.buttonOpacity, 1),
      look: readFlag(button.look, false),
      press: readWord(button.press, ["tap", "hold", "mixed"], "hold"),
    };
  }
  return NEEDED_PLACES.every((place) => layout[place]) ? layout : null;
}

export const cleanLayoutName = (name: string): string => name.replace(/\s+/g, " ").trim().slice(0, LONGEST_LAYOUT_NAME).trim();

function readAbout(raw: unknown): OwnAbout {
  if (!isRecord(raw)) return NOTHING_ABOUT;
  const { name, from } = raw;
  return { name: typeof name === "string" ? cleanLayoutName(name) : "", from: readWord(from, READY_NAMES, "two") };
}

/** Whatever was saved, or nothing at all, becomes complete settings. */
export function readTouchSettings(raw: unknown): TouchSettings {
  const saved = isRecord(raw) ? raw : {};
  const start = DEFAULT_TOUCH_SETTINGS;
  const savedOwn = isRecord(saved.own) ? saved.own : {};
  const own = { own1: readLayout(savedOwn.own1), own2: readLayout(savedOwn.own2), own3: readLayout(savedOwn.own3) };
  const about = isRecord(saved.ownAbout) ? saved.ownAbout : {};
  const layout = readWord(saved.layout, LAYOUTS, start.layout);
  return {
    layout: layout in own && !own[layout as OwnLayout] ? start.layout : layout,
    own,
    ownAbout: { own1: readAbout(about.own1), own2: readAbout(about.own2), own3: readAbout(about.own3) },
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
