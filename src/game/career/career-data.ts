import { CHALLENGE_IDS, type ChallengeId, getChallenge } from "../challenges/challenges";
import type { Device, OtherDevice } from "../input/hands";
import { ASSIST_STRENGTHS, type AssistStrength } from "../input/pad/pad-settings";
import { WEAPON_IDS, type WeaponId } from "../weapons/catalog";

/**
 * What the player's career is made of, how it is read from text and how it
 * grows. Plain data and pure functions: who keeps it, and where, is in
 * career-store.ts; what the page makes of it in career-numbers.ts.
 */

export const CAREER_KEY = "greytrace.career.v1";
/** A text that could not be read is put here, once. */
export const CAREER_BROKEN_KEY = "greytrace.career.broken";
export const CAREER_VERSION = 1;

/** Dummies stand, bots move, drones fly. Their accuracy is never put into one number. */
export type Kind = "standing" | "moving" | "air";
export const KINDS: readonly Kind[] = ["standing", "moving", "air"];

/**
 * One gun against one kind: shots, hits, head hits, kills; then of the clean
 * kills (from full health with one gun): how many, the hits they took, and the
 * hits they could have taken at best.
 */
export type Tally = [
  shots: number,
  hits: number,
  heads: number,
  kills: number,
  cleanKills: number,
  cleanHits: number,
  cleanBest: number,
];
export type GunTallies = Record<Kind, Tally>;
export type DayTally = { seconds: number; runs: number } & Record<Kind, [shots: number, hits: number]>;

export type RunScore = {
  score: number;
  kills: number;
  shots: number;
  hits: number;
  heads: number;
  /** Date of the run, ms since 1970. */
  at: number;
  seed: number;
  /** The aim assist it was played with. Never there for the mouse, which has none. */
  help?: AssistStrength;
};
/** `last`: scores, the newest at the end. */
export type GunRuns = { count: number; best: RunScore; last: number[] };
export type ChallengeRecord = {
  /** `rulesFor` the challenge and the device when these were played. */
  rules: number;
  guns: Partial<Record<WeaponId, GunRuns>>;
  /** With any gun, the newest at the end. */
  last: { gun: WeaponId; score: number }[];
};

export type CareerData = {
  version: typeof CAREER_VERSION;
  /** Day of the first counted shot or second. */
  since: string;
  /** On the range, without pauses. */
  seconds: number;
  guns: Partial<Record<WeaponId, GunTallies>>;
  /** By the player's own date, "2026-12-25". */
  days: Record<string, DayTally>;
  runs: Partial<Record<ChallengeId, ChallengeRecord>>;
};

export type FinishedRun = { challenge: ChallengeId; gun: WeaponId; day: string } & RunScore;
/** What came in since the last save. */
export type CareerDelta = Pick<CareerData, "seconds" | "guns" | "days"> & { runs: FinishedRun[] };

const MOST_DAYS = 400;
const LAST_OF_GUN = 20;
const LAST_OF_CHALLENGE = 10;

const newTally = (): Tally => [0, 0, 0, 0, 0, 0, 0];
const newGun = (): GunTallies => ({ standing: newTally(), moving: newTally(), air: newTally() });
const newDay = (): DayTally => ({ seconds: 0, runs: 0, standing: [0, 0], moving: [0, 0], air: [0, 0] });

export const emptyCareer = (day: string): CareerData => ({
  version: CAREER_VERSION,
  since: day,
  seconds: 0,
  guns: {},
  days: {},
  runs: {},
});
export const emptyDelta = (): CareerDelta => ({ seconds: 0, guns: {}, days: {}, runs: [] });

export const isEmptyDelta = ({ seconds, guns, days, runs }: CareerDelta) =>
  seconds === 0 && runs.length === 0 && Object.keys(guns).length === 0 && Object.keys(days).length === 0;

/** The player's own date. */
export function dayOf(date: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The date `days` later; negative: earlier. Noon keeps it clear of the clock change. */
export function shiftDay(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + days);
  return dayOf(date);
}

/** The tally of a gun, to be added to. */
export function tallyOf(guns: CareerData["guns"], gun: WeaponId, kind: Kind): Tally {
  return (guns[gun] ??= newGun())[kind];
}

export function dayTallyOf(days: CareerData["days"], day: string): DayTally {
  return days[day] ??= newDay();
}

/**
 * Raise a number when aim assist changes so much that the scores before it are
 * not fair any more. The mouse has none, so its scores never notice.
 */
const DEVICE_RULES: Record<OtherDevice, number> = { pad: 2, touch: 2 };

export function rulesFor(id: ChallengeId, device: Device): number {
  const { rules } = getChallenge(id);
  return device === "mouse" ? rules : rules * 1000 + DEVICE_RULES[device];
}

/** The scores of a challenge as it is played today; those under older rules do not count any more. */
export function getRecord(data: CareerData, id: ChallengeId, device: Device = "mouse"): ChallengeRecord | null {
  const record = data.runs[id];
  return record && record.rules === rulesFor(id, device) ? record : null;
}

/** There were runs, but under older rules: the page says why they are gone. The last time, on 1 January 2027, the guns had changed. */
export function wasReset(data: CareerData, id: ChallengeId, device: Device = "mouse"): boolean {
  return countRuns(data.runs[id] ?? null) > 0 && !getRecord(data, id, device);
}

/** All finished runs of a challenge. */
export function countRuns(record: ChallengeRecord | null): number {
  let count = 0;
  for (const runs of Object.values(record?.guns ?? {})) count += runs.count;
  return count;
}

/** The best of all guns. */
export function bestOf(record: ChallengeRecord | null): { gun: WeaponId; run: RunScore } | null {
  let best: { gun: WeaponId; run: RunScore } | null = null;
  for (const gun of WEAPON_IDS) {
    const runs = record?.guns[gun];
    if (runs && (!best || runs.best.score > best.run.score)) best = { gun, run: runs.best };
  }
  return best;
}

function addRun(data: CareerData, { challenge, gun, day, ...run }: FinishedRun, device: Device) {
  const record = data.runs[challenge] = getRecord(data, challenge, device) ??
    { rules: rulesFor(challenge, device), guns: {}, last: [] };
  const runs = record.guns[gun] ??= { count: 0, best: run, last: [] };
  runs.count += 1;
  if (run.score > runs.best.score) runs.best = run;
  runs.last = [...runs.last, run.score].slice(-LAST_OF_GUN);
  record.last = [...record.last, { gun, score: run.score }].slice(-LAST_OF_CHALLENGE);
  dayTallyOf(data.days, day).runs += 1;
}

/** `data` with everything of `delta` in it; both stay as they are. */
export function withDelta(data: CareerData, delta: CareerDelta, device: Device = "mouse"): CareerData {
  const next = structuredClone(data);
  next.seconds += delta.seconds;
  for (const gun of WEAPON_IDS) {
    const added = delta.guns[gun];
    if (!added) continue;
    for (const kind of KINDS) {
      const tally = tallyOf(next.guns, gun, kind);
      for (let i = 0; i < tally.length; i += 1) tally[i] += added[kind][i];
    }
  }
  for (const [day, added] of Object.entries(delta.days)) {
    const tally = dayTallyOf(next.days, day);
    tally.seconds += added.seconds;
    for (const kind of KINDS) {
      tally[kind][0] += added[kind][0];
      tally[kind][1] += added[kind][1];
    }
  }
  for (const run of delta.runs) addRun(next, run, device);
  dropOldDays(next);
  return next;
}

function dropOldDays(data: CareerData) {
  const days = Object.keys(data.days).sort();
  for (const day of days.slice(0, Math.max(0, days.length - MOST_DAYS))) delete data.days[day];
}

// ── Reading ─────────────────────────────────────────────────
// Field by field, so one bad number costs only its own gun, day or challenge.

type Fields = Record<string, unknown>;
const asFields = (value: unknown): Fields | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Fields : null;
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
/** Whole numbers from 0, hits never more than shots. */
const isCounts = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) && value.length === length && value.every(isCount) && value[1] <= value[0];

export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.getTime()) && dayOf(date) === value;
}

function readTally(value: unknown): Tally | null {
  if (!isCounts(value, 7)) return null;
  const [, hits, heads, kills, cleanKills, cleanHits] = value;
  return heads <= hits && cleanKills <= kills && cleanHits >= cleanKills ? value as Tally : null;
}

function readGun(value: unknown): GunTallies | null {
  const fields = asFields(value);
  if (!fields) return null;
  const gun = newGun();
  for (const kind of KINDS) gun[kind] = readTally(fields[kind]) ?? gun[kind];
  return KINDS.some((kind) => gun[kind].some((count) => count > 0)) ? gun : null;
}

function readDay(value: unknown): DayTally | null {
  const fields = asFields(value);
  if (!fields || !isCount(fields.seconds) || !isCount(fields.runs)) return null;
  const day = newDay();
  day.seconds = fields.seconds;
  day.runs = fields.runs;
  for (const kind of KINDS) {
    if (!isCounts(fields[kind], 2)) return null;
    day[kind] = fields[kind] as [number, number];
  }
  return day;
}

function readScore(value: unknown): RunScore | null {
  const fields = asFields(value);
  if (!fields) return null;
  const { score, kills, shots, hits, heads, at, seed } = fields;
  if (![score, kills, shots, hits, heads, at, seed].every(isCount)) return null;
  const run = { score, kills, shots, hits, heads, at, seed } as RunScore;
  const help = ASSIST_STRENGTHS.find((word) => word === fields.help);
  if (help) run.help = help;
  return run.hits <= run.shots && run.heads <= run.hits ? run : null;
}

function readRecord(value: unknown): ChallengeRecord | null {
  const fields = asFields(value);
  const guns = asFields(fields?.guns);
  if (!fields || !guns || !isCount(fields.rules)) return null;
  const record: ChallengeRecord = { rules: fields.rules, guns: {}, last: [] };
  for (const gun of WEAPON_IDS) {
    const runs = asFields(guns[gun]);
    const best = readScore(runs?.best);
    if (!runs || !best || !isCount(runs.count) || runs.count < 1) continue;
    const last = Array.isArray(runs.last) ? runs.last.filter(isCount).slice(-LAST_OF_GUN) : [];
    record.guns[gun] = { count: runs.count, best, last };
  }
  if (Object.keys(record.guns).length === 0) return null;
  for (const entry of Array.isArray(fields.last) ? fields.last : []) {
    const run = asFields(entry);
    const gun = WEAPON_IDS.find((id) => id === run?.gun);
    if (gun && isCount(run?.score)) record.last.push({ gun, score: run.score });
  }
  record.last = record.last.slice(-LAST_OF_CHALLENGE);
  return record;
}

export type CareerReading =
  | { state: "ok"; data: CareerData }
  /** No career in it at all. */
  | { state: "broken" }
  /** Written by a later version of the game. */
  | { state: "newer" };

export function readCareer(text: string, today: string): CareerReading {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { state: "broken" };
  }
  const fields = asFields(parsed);
  if (!fields || !isCount(fields.version) || fields.version < 1) return { state: "broken" };
  if (fields.version > CAREER_VERSION) return { state: "newer" };

  const data = emptyCareer(today);
  if (typeof fields.since === "string" && isDay(fields.since) && fields.since <= today) data.since = fields.since;
  if (isCount(fields.seconds)) data.seconds = fields.seconds;
  const guns = asFields(fields.guns);
  for (const id of WEAPON_IDS) {
    const gun = readGun(guns?.[id]);
    if (gun) data.guns[id] = gun;
  }
  for (const [day, value] of Object.entries(asFields(fields.days) ?? {})) {
    const tally = isDay(day) ? readDay(value) : null;
    if (tally) data.days[day] = tally;
  }
  dropOldDays(data);
  const runs = asFields(fields.runs);
  for (const id of CHALLENGE_IDS) {
    const record = readRecord(runs?.[id]);
    if (record) data.runs[id] = record;
  }
  return { state: "ok", data };
}
