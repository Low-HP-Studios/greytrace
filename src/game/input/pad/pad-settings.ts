import type { HandAction } from "../actions";
import { PAD_BUTTONS, type PadButton } from "./pad-state";

/** What the player sets for his controller, saved as `settings.pad`. What is no setting is in `pad-numbers.ts`. */

/** The rows of the button list: what one button can be given. The others go along with one of these, or are fixed. */
export type PadAction = Exclude<HandAction, "primary" | "sidearm" | "unarm" | "zoom" | "view" | "pause" | "help" | "lookAround">;
export type PadLayout = Record<PadAction, PadButton>;

export type AssistStrength = "off" | "light" | "standard" | "strong";
export const ASSIST_STRENGTHS: readonly AssistStrength[] = ["off", "light", "standard", "strong"];
export const strongerAssist = (one: AssistStrength, other: AssistStrength): AssistStrength =>
  ASSIST_STRENGTHS.indexOf(other) > ASSIST_STRENGTHS.indexOf(one) ? other : one;

export type PadSettings = {
  /** Button pictures; "auto" goes by the controller's name. */
  pictures: "auto" | "letters" | "shapes" | "dots";
  /** Degrees a second at the rim, and up and down as a share of it. */
  turn: number;
  upDown: number;
  feel: "fine" | "normal" | "quick" | "straight";
  /** Shares of the turn speed with the sight up, before the zoom; `scoped` on top of it from 2x on. */
  aimed: number;
  scoped: number;
  invert: boolean;
  swapSticks: boolean;
  deadLeft: number;
  deadRight: number;
  assist: AssistStrength;
  sprint: "press" | "push";
  crouch: "tap" | "hold";
  layout: "standard" | "thumbs" | "own";
  /** Always complete; it counts only with the layout "own". */
  buttons: PadLayout;
  /** 0 to 1. */
  vibration: number;
  felt: { shots: boolean; kills: boolean; reload: boolean; movement: boolean; hits: boolean };
  /** The push back of a PS5 controller's triggers, once it is connected. */
  triggers: "off" | "light" | "full";
};

/** Pausing is always on Menu, and the sticks are no buttons of the list. */
export const PAUSE_BUTTON: PadButton = "menu";

const STANDARD: PadLayout = {
  fire: "r2",
  aim: "l2",
  sprint: "l3",
  jump: "south",
  crouch: "east",
  reload: "west",
  otherGun: "north",
  peekLeft: "l1",
  peekRight: "r1",
  zoomOrView: "r3",
  inspect: "up",
  reset: "down",
  melee: "left",
  botLevel: "right",
  guns: "view",
};

/** The ready layouts. In "thumbs" neither jump nor crouch takes the thumb off the right stick. */
export const PAD_LAYOUTS: Record<"standard" | "thumbs", PadLayout> = {
  standard: STANDARD,
  thumbs: { ...STANDARD, peekLeft: "south", peekRight: "east", jump: "l1", zoomOrView: "r1", crouch: "r3" },
};
export const PAD_ACTIONS = Object.keys(STANDARD) as PadAction[];

/** Lowest, highest. */
export const PAD_LIMITS = {
  turn: [60, 500],
  upDown: [0.3, 1],
  aimed: [0.2, 1.5],
  scoped: [0.2, 2],
  deadLeft: [0.02, 0.3],
  deadRight: [0.02, 0.3],
  vibration: [0, 1],
} as const;

export const DEFAULT_PAD_SETTINGS: PadSettings = {
  pictures: "auto",
  turn: 240,
  upDown: 0.7,
  feel: "normal",
  aimed: 0.55,
  scoped: 1,
  invert: false,
  swapSticks: false,
  deadLeft: 0.12,
  deadRight: 0.08,
  assist: "standard",
  sprint: "press",
  crouch: "tap",
  layout: "standard",
  buttons: STANDARD,
  vibration: 0.6,
  felt: { shots: true, kills: true, reload: true, movement: true, hits: false },
  triggers: "full",
};

/** The buttons in use. */
export const getPadLayout = ({ layout, buttons }: PadSettings): PadLayout =>
  layout === "own" ? buttons : PAD_LAYOUTS[layout];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isFreeForAll = (value: unknown): value is PadButton =>
  value !== PAUSE_BUTTON && PAD_BUTTONS.includes(value as PadButton);

/**
 * The player's own buttons. An action the save does not know yet (it came with a
 * later version) gets its standard button, or the first free one. A button used twice,
 * one that cannot be used, or a broken block gives null. In saves from before melee the
 * help had a button, which is melee's now: all buttons are taken, so there is no other.
 */
function readButtons(raw: unknown): PadLayout | null {
  if (!isRecord(raw)) return null;
  const taken = new Set<PadButton>();
  const layout = {} as PadLayout;
  for (const action of PAD_ACTIONS) {
    const button = action === "melee" && raw.melee === undefined ? raw.help : raw[action];
    if (button === undefined) continue;
    if (!isFreeForAll(button) || taken.has(button)) return null;
    taken.add(button);
    layout[action] = button;
  }
  // Half a list is no layout: only what is new may be missing.
  if (taken.size === 0) return null;
  for (const action of PAD_ACTIONS) {
    if (layout[action]) continue;
    const button = !taken.has(STANDARD[action])
      ? STANDARD[action]
      : PAD_BUTTONS.find((free) => isFreeForAll(free) && !taken.has(free));
    if (!button) return null;
    taken.add(button);
    layout[action] = button;
  }
  return layout;
}

/** Whatever was saved, or nothing at all, becomes complete settings. Unknown words give the start value. */
export function readPadSettings(raw: unknown): PadSettings {
  const saved = isRecord(raw) ? raw : {};
  const start = DEFAULT_PAD_SETTINGS;
  const word = <T extends string>(value: unknown, words: readonly T[], fallback: T): T =>
    words.includes(value as T) ? value as T : fallback;
  const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
  const number = (key: keyof typeof PAD_LIMITS) => {
    const value = saved[key];
    if (typeof value !== "number" || !Number.isFinite(value)) return start[key];
    const [least, most] = PAD_LIMITS[key];
    return Math.min(most, Math.max(least, value));
  };
  const felt = isRecord(saved.felt) ? saved.felt : {};
  const buttons = readButtons(saved.buttons);
  const layout = word(saved.layout, ["standard", "thumbs", "own"], start.layout);
  return {
    pictures: word(saved.pictures, ["auto", "letters", "shapes", "dots"], start.pictures),
    turn: number("turn"),
    upDown: number("upDown"),
    feel: word(saved.feel, ["fine", "normal", "quick", "straight"], start.feel),
    aimed: number("aimed"),
    scoped: number("scoped"),
    invert: flag(saved.invert, start.invert),
    swapSticks: flag(saved.swapSticks, start.swapSticks),
    deadLeft: number("deadLeft"),
    deadRight: number("deadRight"),
    assist: word(saved.assist, ASSIST_STRENGTHS, start.assist),
    sprint: word(saved.sprint, ["press", "push"], start.sprint),
    crouch: word(saved.crouch, ["tap", "hold"], start.crouch),
    layout: buttons ? layout : layout === "own" ? "standard" : layout,
    buttons: buttons ?? { ...STANDARD },
    vibration: number("vibration"),
    felt: {
      shots: flag(felt.shots, start.felt.shots),
      kills: flag(felt.kills, start.felt.kills),
      reload: flag(felt.reload, start.felt.reload),
      movement: flag(felt.movement, start.felt.movement),
      hits: flag(felt.hits, start.felt.hits),
    },
    triggers: word(saved.triggers, ["off", "light", "full"], start.triggers),
  };
}
