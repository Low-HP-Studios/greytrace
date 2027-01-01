import { type Medal, medalFor, type MovementMap, type MovementMapId } from "../../sim/maps/moves/movement-map";
import { MOVEMENT_MAPS } from "../../sim/maps/moves";
import { MOVES_RULES } from "../../sim/maps/moves/moves-run";

/**
 * What is kept of the runs on the movement maps, how it is read from text and
 * how it grows. Plain data and pure functions; moves-store.ts keeps it. Times
 * belong to one version of a map and of the rules: later ones start anew, and
 * what was there before is put aside in `before`, never thrown away.
 */

export const MOVES_DATA_VERSION = 1;

export type BestRun = {
  /** The time at every checkpoint after the start; the last one is that of the run (seconds). */
  splitsS: number[];
  falls: number;
  /** ms since 1970. */
  at: number;
  /** RunPath as text, or null when the run was too long for one. */
  path: string | null;
};

/** A best time of an older map or older rules. */
export type OldBest = { map: number; rules: number; timeS: number; at: number };

export type MapRecord = {
  map: number;
  rules: number;
  /** Runs that came to the end. */
  finished: number;
  best: BestRun;
  /** The quickest he ever was on each leg, in any finished run (seconds). */
  legsS: number[];
  before: OldBest[];
};

export type MovesData = {
  version: typeof MOVES_DATA_VERSION;
  maps: Partial<Record<MovementMapId, MapRecord>>;
};

export type FinishedRun = { map: MovementMapId; splitsS: readonly number[]; falls: number; at: number; path: string | null };

/** More of them would never be looked at. */
const MOST_BEFORE = 10;
const LONGEST_S = 24 * 3600;

export const emptyMoves = (): MovesData => ({ version: MOVES_DATA_VERSION, maps: {} });

/** The time of every leg, out of the times at the checkpoints. */
export const legsOf = (splitsS: readonly number[]): number[] => splitsS.map((s, i) => s - (splitsS[i - 1] ?? 0));

export const timeOf = ({ splitsS }: Pick<BestRun, "splitsS">): number => splitsS[splitsS.length - 1];

const isNow = (record: MapRecord, map: MovementMap) => record.map === map.version && record.rules === MOVES_RULES;

/** What counts for this map as it is now, or null. */
export function getMapRecord(data: MovesData, map: MovementMap): MapRecord | null {
  const record = data.maps[map.id];
  return record && isNow(record, map) ? record : null;
}

/** He has times here, but of an older map or older rules. */
export const wasReset = (data: MovesData, map: MovementMap): boolean => !!data.maps[map.id] && !getMapRecord(data, map);

export const bestTime = (record: MapRecord | null): number | null => (record ? timeOf(record.best) : null);

export function bestMedal(data: MovesData, map: MovementMap): Medal | null {
  const timeS = bestTime(getMapRecord(data, map));
  return timeS === null ? null : medalFor(map, timeS);
}

/** The data with this run in it. What was there stays as it is. */
export function withRun(data: MovesData, map: MovementMap, run: FinishedRun): MovesData {
  const record = data.maps[map.id];
  const now = getMapRecord(data, map);
  const legs = legsOf(run.splitsS);
  const before = record?.before ?? [];
  const mine: BestRun = { splitsS: run.splitsS.map(round), falls: run.falls, at: run.at, path: run.path };
  const next: MapRecord = now
    ? {
      ...now,
      finished: now.finished + 1,
      best: timeOf(mine) < timeOf(now.best) ? mine : now.best,
      legsS: now.legsS.map((s, i) => Math.min(s, round(legs[i]))),
    }
    : {
      map: map.version, rules: MOVES_RULES, finished: 1, best: mine, legsS: legs.map(round),
      before: record
        ? [...before, { map: record.map, rules: record.rules, timeS: timeOf(record.best), at: record.best.at }].slice(-MOST_BEFORE)
        : before,
    };
  return { ...data, maps: { ...data.maps, [map.id]: next } };
}

const round = (s: number) => Math.round(s * 1000) / 1000;

export type Reading = { state: "ok"; data: MovesData } | { state: "newer" } | { state: "broken" };

const isTime = (value: unknown): value is number => typeof value === "number" && value > 0 && value < LONGEST_S;
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** One map's record, or null when something in it is wrong. */
function readRecord(value: unknown, legs: number | null): MapRecord | null {
  if (!isObject(value) || !isObject(value.best)) return null;
  const { map, rules, finished, legsS, before, best } = value;
  const { splitsS, falls, at, path } = best;
  if (!isCount(map) || !isCount(rules) || !isCount(finished) || !isCount(falls) || typeof at !== "number") return null;
  if (!Array.isArray(splitsS) || !Array.isArray(legsS) || splitsS.length === 0 || splitsS.length !== legsS.length) return null;
  if (!splitsS.every((s, i) => isTime(s) && s >= (splitsS[i - 1] ?? 0)) || !legsS.every((s) => typeof s === "number" && s >= 0)) return null;
  // Of the map as it is now it has to have all of its legs.
  if (legs !== null && splitsS.length !== legs) return null;
  return {
    map, rules, finished, legsS: [...legsS],
    best: { splitsS: [...splitsS], falls, at, path: typeof path === "string" ? path : null },
    before: Array.isArray(before) ? before.filter((old): old is OldBest => isObject(old) && isCount(old.map) && isCount(old.rules) && isTime(old.timeS) && typeof old.at === "number") : [],
  };
}

export function readMoves(text: string): Reading {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { state: "broken" };
  }
  if (!isObject(value) || typeof value.version !== "number") return { state: "broken" };
  if (value.version > MOVES_DATA_VERSION) return { state: "newer" };
  if (!isObject(value.maps)) return { state: "broken" };
  const data = emptyMoves();
  // Maps this version does not know stay in the text that is saved again.
  Object.assign(data.maps, value.maps);
  for (const map of MOVEMENT_MAPS) {
    const stored = value.maps[map.id];
    if (stored === undefined) continue;
    const isOfNow = isObject(stored) && stored.map === map.version && stored.rules === MOVES_RULES;
    const record = readRecord(stored, isOfNow ? map.gates.length - 1 : null);
    if (!record) return { state: "broken" };
    data.maps[map.id] = record;
  }
  return { state: "ok", data };
}
