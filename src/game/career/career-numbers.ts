import { hitsToKill, WEAPON_IDS, type WeaponId } from "../weapons/catalog";
import { type CareerData, type GunRuns, type Kind, shiftDay, type Tally } from "./career-data";

/**
 * What the Career page may say about the numbers, and from how many shots on.
 * A share of a few shots is luck, so it is left out until there are enough.
 */

/** The big accuracy of a kind. */
export const ENOUGH_FOR_KIND = 50;
/** A gun's accuracy; below `ENOUGH_FOR_KIND` it is dimmed. */
const ENOUGH_FOR_GUN = 20;
const ENOUGH_HITS = 20;
const ENOUGH_CLEAN_KILLS = 5;
/** A dot in the chart; below `ENOUGH_FOR_KIND` it is hollow and not on the line. */
const ENOUGH_FOR_DAY = 10;
export const CHART_DAYS = 14;
const ENOUGH_FOR_WEEK = 200;
const LEAST_CHANGE = 0.02;
const RUNS_FOR_USUAL = 3;
const USUAL_OF_LAST = 5;

/**
 * Pellets have no one place, so the Breach has no head hits. A drone's bright ball
 * is its head, but the shots a career has at drones are mostly from the time when
 * they had none (before 31 December 2026): a share of all of them would say nothing.
 */
const countsHeads = (gun: WeaponId, kind: Kind) => kind !== "air" && gun !== "breach";

export type TallyNumbers = {
  shots: number;
  kills: number;
  /** Shares from 0 to 1; null: too few shots to say. */
  accuracy: number | null;
  heads: number | null;
  hitsToKill: number | null;
  bestPossible: number | null;
};

export type GunRow = TallyNumbers & {
  gun: WeaponId;
  /** The accuracy is there but from few shots. */
  few: boolean;
};

/** Every gun that was fired at this kind, most shots first. */
export function gunRows(data: CareerData, kind: Kind): GunRow[] {
  return WEAPON_IDS.flatMap((gun): GunRow[] => {
    const tally = data.guns[gun]?.[kind];
    if (!tally || tally[0] === 0) return [];
    const numbers = tallyNumbers(tally, ENOUGH_FOR_GUN, countsHeads(gun, kind));
    // It shows what the gun can do from the first shot, at the range where most of these stand.
    const bestPossible = numbers.bestPossible ?? hitsToKill(gun, "head", 20);
    return [{ gun, few: tally[0] < ENOUGH_FOR_KIND, ...numbers, bestPossible }];
  }).sort((a, b) => b.shots - a.shots);
}

function tallyNumbers(
  [shots, hits, heads, kills, cleanKills, cleanHits, cleanBest]: Tally,
  enoughShots: number,
  withHeads: boolean,
): TallyNumbers {
  const clean = hits >= ENOUGH_HITS && cleanKills >= ENOUGH_CLEAN_KILLS;
  return {
    shots,
    kills,
    accuracy: shots >= enoughShots ? hits / shots : null,
    heads: withHeads && hits >= ENOUGH_HITS ? heads / hits : null,
    hitsToKill: clean ? cleanHits / cleanKills : null,
    bestPossible: clean ? cleanBest / cleanKills : null,
  };
}

/** All guns together against one kind. The Breach's hits are left out of the head hits. */
export function kindNumbers(data: CareerData, kind: Kind): TallyNumbers {
  const sum: Tally = [0, 0, 0, 0, 0, 0, 0];
  let heads = 0;
  let hitsWithHeads = 0;
  for (const gun of WEAPON_IDS) {
    const tally = data.guns[gun]?.[kind];
    if (!tally) continue;
    for (let i = 0; i < sum.length; i += 1) sum[i] += tally[i];
    if (!countsHeads(gun, kind)) continue;
    hitsWithHeads += tally[1];
    heads += tally[2];
  }
  const numbers = tallyNumbers(sum, ENOUGH_FOR_KIND, false);
  return { ...numbers, heads: hitsWithHeads >= ENOUGH_HITS ? heads / hitsWithHeads : null };
}

/** The kind looked at first: the one with the most shots. */
export function favouriteKind(data: CareerData): Kind {
  const shots = (kind: Kind) => kindNumbers(data, kind).shots;
  return shots("moving") > shots("standing")
    ? shots("air") > shots("moving") ? "air" : "moving"
    : shots("air") > shots("standing") ? "air" : "standing";
}

export type Trend = "up" | "down" | "same" | "few" | null;

/** The last seven days against the seven before; null: nothing to compare in the first week. */
export function weekTrend(data: CareerData, kind: Kind, today: string): { trend: Trend; points: number } {
  if (shiftDay(data.since, 7) > today) return { trend: null, points: 0 };
  const sum = (from: number) => {
    let shots = 0;
    let hits = 0;
    for (let back = from; back < from + 7; back += 1) {
      const day = data.days[shiftDay(today, -back)]?.[kind];
      if (!day) continue;
      shots += day[0];
      hits += day[1];
    }
    return { shots, share: shots > 0 ? hits / shots : 0 };
  };
  const now = sum(0);
  const before = sum(7);
  if (now.shots < ENOUGH_FOR_WEEK || before.shots < ENOUGH_FOR_WEEK) return { trend: "few", points: 0 };
  const change = now.share - before.share;
  const noise = Math.sqrt(
    (now.share * (1 - now.share)) / now.shots + (before.share * (1 - before.share)) / before.shots,
  );
  if (Math.abs(change) < LEAST_CHANGE || Math.abs(change) <= 2 * noise) return { trend: "same", points: 0 };
  return { trend: change > 0 ? "up" : "down", points: Math.round(Math.abs(change) * 100) };
}

export type ChartDay = { day: string; shots: number; share: number; few: boolean };
export type Chart = {
  /** Places from 0 (the oldest) to CHART_DAYS - 1 (today). */
  dots: (ChartDay & { place: number })[];
  /** The scale in percent, in steps of 20. */
  low: number;
  high: number;
};

/** The last 14 days; null before there are two days with a dot. */
export function dayChart(data: CareerData, kind: Kind, today: string): Chart | null {
  const dots: Chart["dots"] = [];
  for (let place = 0; place < CHART_DAYS; place += 1) {
    const day = shiftDay(today, place - CHART_DAYS + 1);
    const tally = data.days[day]?.[kind];
    if (!tally || tally[0] < ENOUGH_FOR_DAY) continue;
    dots.push({ day, place, shots: tally[0], share: tally[1] / tally[0], few: tally[0] < ENOUGH_FOR_KIND });
  }
  if (dots.length < 2) return null;
  const values = dots.map(({ share }) => share * 100);
  const least = Math.min(...values);
  const most = Math.max(...values);
  // 40 points that hold all dots, their middle as near the middle of the scale as it goes.
  const middle = (least + most) / 2;
  let low = -1;
  for (const from of [0, 20, 40, 60]) {
    if (least < from || most > from + 40) continue;
    if (low < 0 || Math.abs(from + 20 - middle) < Math.abs(low + 20 - middle)) low = from;
  }
  return low < 0 ? { dots, low: 0, high: 100 } : { dots, low, high: low + 40 };
}

/** What the player makes on an ordinary day: the middle of the last runs with this gun. */
export function usualScore(runs: GunRuns | null | undefined): number | null {
  if (!runs || runs.last.length < RUNS_FOR_USUAL) return null;
  const last = runs.last.slice(-USUAL_OF_LAST).sort((a, b) => a - b);
  const middle = last.length >> 1;
  return last.length % 2 === 1 ? last[middle] : Math.round((last[middle - 1] + last[middle]) / 2);
}

// ── Words ───────────────────────────────────────────────────

export const count = (value: number) => value.toLocaleString("en-US");
export const percent = (share: number) => `${Math.round(share * 100)}%`;
/** 2.6, and 1 for exactly one. */
export const tenths = (value: number) => String(Math.round(value * 10) / 10);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Dec 18" */
export const shortDay = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8))}`;
/** "December 12", with the year when it is another one. */
export const longDay = (day: string, today: string) =>
  `${FULL_MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8))}${day.slice(0, 4) === today.slice(0, 4) ? "" : `, ${day.slice(0, 4)}`}`;

/** "6 h 20 min" */
export function playTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return seconds > 0 ? "Under a minute" : "0 min";
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes} min` : `${count(hours)} h ${minutes % 60} min`;
}

/** Before the numbers of a file take the place of those that are here. */
export function askToReplace({ seconds }: CareerData, whose = ""): string {
  const played = seconds === 0 ? "" : seconds < 60 ? ", from under a minute of play" : `, from ${playTime(seconds)} of play`;
  return `Replace your ${whose}numbers here with those in the file${played}?`;
}

/** Days with anything on them. */
export const daysPlayed = (data: CareerData) => Object.keys(data.days).length;
