import type { Medal } from "../../sim/maps/moves/movement-map";

/** How times and medals of the movement maps are written, on their page, in play and on the card. */

export const MEDAL_NAMES: Readonly<Record<Medal, string>> = { bronze: "Bronze", silver: "Silver", gold: "Gold" };
/** From the first one up. */
export const MEDAL_ORDER: readonly Medal[] = ["bronze", "silver", "gold"];

/** In hundredths. Rounded up, so that a time just over a medal never reads like one that has it. */
const hundredths = (seconds: number) => Math.ceil(seconds * 100 - 1e-6);

const two = (value: number) => String(value).padStart(2, "0");

/** 0:14.62 */
export function runTime(seconds: number): string {
  const all = hundredths(seconds);
  return `${Math.floor(all / 6000)}:${two(Math.floor(all / 100) % 60)}.${two(all % 100)}`;
}

/** The clock while it runs: 0:14.6 */
export function clockTime(seconds: number): string {
  const all = Math.floor(seconds * 10 + 1e-6);
  return `${Math.floor(all / 600)}:${two(Math.floor(all / 10) % 60)}.${all % 10}`;
}

/** A time for a medal, in whole seconds: 0:17 */
export const medalTime = (seconds: number): string => `${Math.floor(seconds / 60)}:${two(seconds % 60)}`;

/** How much longer `seconds` are than `than`, with a real minus: +0.38 or −0.38. */
export function difference(seconds: number, than: number): string {
  const by = hundredths(seconds) - hundredths(than);
  return `${by > 0 ? "+" : by < 0 ? "−" : "±"}${(Math.abs(by) / 100).toFixed(2)}`;
}

/** 3.44 s: what is missing to a time. */
export const missing = (seconds: number, to: number): string => `${((hundredths(seconds) - hundredths(to)) / 100).toFixed(2)} s`;
