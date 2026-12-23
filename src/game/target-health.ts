import { INTERNAL_CONTENT } from "./internal";

const DEFAULT_HEALTH = 100;
/** What `?hp=` takes: three kill times to compare by reloading the page. */
const TRIAL_HEALTH = [75, DEFAULT_HEALTH, 125];

export function healthTrial(search: string, allowed: boolean): number {
  const wanted = Number(new URLSearchParams(search).get("hp"));
  return allowed && TRIAL_HEALTH.includes(wanted) ? wanted : DEFAULT_HEALTH;
}

/** Health of every dummy, bot and large drone. */
export const TARGET_HEALTH = healthTrial(
  typeof window === "undefined" ? "" : window.location.search,
  INTERNAL_CONTENT,
);
