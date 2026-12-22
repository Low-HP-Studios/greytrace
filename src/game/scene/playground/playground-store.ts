import { gameNow } from "../../game-clock";
import { registerProbeSource } from "../runtime/behaviour-probe";
import type { BotTuning } from "./bot-brain";
import {
  COURSE_STORAGE_KEY,
  PLAYGROUND_SECTION_IDS,
  type PlaygroundAreaId,
  type PlaygroundSectionId,
} from "./layout";

/**
 * Playground HUD store. The scene side (PlaygroundController) writes it on
 * events only (course start, checkpoint, finish, key presses, sections on
 * and off), never per frame; the DOM HUD (PlaygroundHud) subscribes and
 * draws the running timer itself from `course.startMs`. The scene reads
 * `sections` to update and draw only the sections that are on; GameRoot
 * reads `gunPickerOpen` (the in-range gun picker, B).
 */

export type BotSpeedId = "slow" | "normal" | "fast";

export const BOT_SPEEDS: Record<BotSpeedId, { label: string; scale: number }> = {
  slow: { label: "Slow", scale: 0.65 },
  normal: { label: "Normal", scale: 1 },
  fast: { label: "Fast", scale: 1.3 },
};
const BOT_SPEED_ORDER: BotSpeedId[] = ["slow", "normal", "fast"];

export type BotDifficultyId = "easy" | "normal" | "hard";

/**
 * Bot difficulty: strafe frequency, hold / peek time and hit reaction. Normal
 * is the original behaviour; easy is slower to change and holds longer, hard
 * flicks direction often, barely stops and jukes almost at once when hit.
 */
export const BOT_DIFFICULTIES: Record<BotDifficultyId, { label: string; tuning: BotTuning }> = {
  easy: {
    label: "Easy",
    tuning: { strafeMinS: 0.6, strafeMaxS: 1.4, holdChance: 0.3, holdScale: 1.6, reactionS: 0.7 },
  },
  normal: {
    label: "Normal",
    tuning: { strafeMinS: 0.25, strafeMaxS: 0.8, holdChance: 0.18, holdScale: 1, reactionS: 0.35 },
  },
  hard: {
    label: "Hard",
    tuning: { strafeMinS: 0.14, strafeMaxS: 0.45, holdChance: 0.07, holdScale: 0.55, reactionS: 0.12 },
  },
};
const BOT_DIFFICULTY_ORDER: BotDifficultyId[] = ["easy", "normal", "hard"];

export type CourseStatus = "idle" | "ready" | "running" | "finished";

export type CourseHudState = {
  status: CourseStatus;
  /** Game time at the start of the run. */
  startMs: number;
  /** Final time of the last finished run. */
  lastMs: number | null;
  bestMs: number | null;
  newBest: boolean;
  checkpoint: number;
  checkpointCount: number;
};

export type PlaygroundSections = Readonly<Record<PlaygroundSectionId, boolean>>;

const ALL_SECTIONS_OFF: PlaygroundSections = { range: false, bots: false, drones: false };

export type PlaygroundHudState = {
  /** In gameplay (HUD and hotkeys live). */
  active: boolean;
  helpOpen: boolean;
  area: PlaygroundAreaId | null;
  botSpeed: BotSpeedId;
  botDifficulty: BotDifficultyId;
  course: CourseHudState;
  toast: { id: number; text: string; untilMs: number } | null;
  /** Which sections are on (targets updated, drawn and shootable). */
  sections: PlaygroundSections;
  /** The in-range gun picker is open (gameplay paused, pointer released). */
  gunPickerOpen: boolean;
};

const SETTINGS_KEY = "greytrace.playground.v1";

function readJson(key: string): Record<string, unknown> | null {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the value just is not kept.
  }
}

function loadBestMs(): number | null {
  const best = readJson(COURSE_STORAGE_KEY)?.bestMs;
  return typeof best === "number" && Number.isFinite(best) && best > 0 ? best : null;
}

function loadBotSpeed(): BotSpeedId {
  const speed = readJson(SETTINGS_KEY)?.botSpeed;
  return speed === "slow" || speed === "fast" ? speed : "normal";
}

function loadBotDifficulty(): BotDifficultyId {
  const difficulty = readJson(SETTINGS_KEY)?.botDifficulty;
  return difficulty === "easy" || difficulty === "hard" ? difficulty : "normal";
}

let state: PlaygroundHudState = {
  active: false,
  helpOpen: false,
  area: null,
  botSpeed: loadBotSpeed(),
  botDifficulty: loadBotDifficulty(),
  course: {
    status: "idle",
    startMs: 0,
    lastMs: null,
    bestMs: loadBestMs(),
    newBest: false,
    checkpoint: 0,
    checkpointCount: 0,
  },
  toast: null,
  sections: ALL_SECTIONS_OFF,
  gunPickerOpen: false,
};

const listeners = new Set<() => void>();
let toastCounter = 0;

function set(next: Partial<PlaygroundHudState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function subscribePlaygroundHud(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPlaygroundHud() {
  return state;
}

// Dev (?behaviour).
registerProbeSource("effects", "playground", () => {
  const { toast, course: { startMs, ...course }, ...rest } = state;
  return {
    ...rest,
    course: { ...course, elapsedMs: course.status === "running" ? gameNow() - startMs : 0 },
    toast: toast ? [toast.text, Math.max(0, toast.untilMs - gameNow())] : null,
  };
});

export function setPlaygroundActive(active: boolean) {
  if (state.active !== active) set({ active });
}

export function togglePlaygroundHelp() {
  set({ helpOpen: !state.helpOpen });
}

export function setPlaygroundArea(area: PlaygroundAreaId | null) {
  if (state.area !== area) set({ area });
}

export function showPlaygroundToast(text: string, durationMs = 1800) {
  toastCounter += 1;
  set({ toast: { id: toastCounter, text, untilMs: gameNow() + durationMs } });
}

export function setPlaygroundSection(id: PlaygroundSectionId, on: boolean) {
  if (state.sections[id] !== on) set({ sections: { ...state.sections, [id]: on } });
}

/** Turns every section off, then `only` on (play start: the spawn's section). */
export function resetPlaygroundSections(only: PlaygroundSectionId | null) {
  const sections = only ? { ...ALL_SECTIONS_OFF, [only]: true } : ALL_SECTIONS_OFF;
  if (PLAYGROUND_SECTION_IDS.some((id) => sections[id] !== state.sections[id])) set({ sections });
}

export function setGunPickerOpen(open: boolean) {
  if (state.gunPickerOpen !== open) set({ gunPickerOpen: open });
}

export function cycleBotSpeed(): BotSpeedId {
  const index = BOT_SPEED_ORDER.indexOf(state.botSpeed);
  const botSpeed = BOT_SPEED_ORDER[(index + 1) % BOT_SPEED_ORDER.length];
  writeJson(SETTINGS_KEY, { ...readJson(SETTINGS_KEY), botSpeed });
  set({ botSpeed });
  return botSpeed;
}

export function cycleBotDifficulty(): BotDifficultyId {
  const index = BOT_DIFFICULTY_ORDER.indexOf(state.botDifficulty);
  const botDifficulty = BOT_DIFFICULTY_ORDER[(index + 1) % BOT_DIFFICULTY_ORDER.length];
  writeJson(SETTINGS_KEY, { ...readJson(SETTINGS_KEY), botDifficulty });
  set({ botDifficulty });
  return botDifficulty;
}

export function setCourseHud(next: Partial<CourseHudState>) {
  set({ course: { ...state.course, ...next } });
}

/** Records a finished run; returns true for a new best (saved to localStorage). */
export function recordCourseTime(timeMs: number): boolean {
  const previous = state.course.bestMs;
  const newBest = previous === null || timeMs < previous;
  const bestMs = newBest ? timeMs : previous;
  if (newBest) {
    writeJson(COURSE_STORAGE_KEY, { bestMs: timeMs, savedAt: new Date().toISOString() });
  }
  setCourseHud({ status: "finished", lastMs: timeMs, bestMs, newBest });
  return newBest;
}

export function formatCourseTime(ms: number) {
  const totalCs = Math.max(0, Math.floor(ms / 10));
  const minutes = Math.floor(totalCs / 6000);
  const seconds = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}
