import type { BotPattern, PlaygroundAreaId } from "../scene/playground/layout";

/**
 * The timed challenges as data. Each is 45 seconds in one of the practice
 * areas, with one gun and only the targets named here. How a run goes is in
 * run-store.ts and RunDirector.tsx, whom First shot brings up in first-shot.ts.
 */

export type ChallengeId = "first-shot" | "strafers" | "peekers" | "drone-hunt";

export type Challenge = {
  id: ChallengeId;
  name: string;
  /** Where it is played; map and spawn come from the area. */
  area: Extract<PlaygroundAreaId, "range" | "bots" | "drones">;
  /** One line in the list. */
  what: string;
  /** Under the count, one short sentence. */
  task: string;
  /** What a target is called in a sentence. */
  target: "target" | "bot" | "drone";
  /**
   * Raise it when the targets or the score change: scores made before are then
   * no longer shown as the best.
   */
  rules: number;
  /** All of them are there at once; First shot has none, it brings up one after the other. */
  cast: readonly string[];
  pattern?: BotPattern;
  /**
   * Runs go through these in turn, so no order can be learned by heart. Picked
   * by scripts/challenges/pick-seeds.mjs from 200: all are about equally hard.
   */
  seeds: readonly number[];
};

export const RUN_MS = 45_000;
export const RUN_SECONDS = RUN_MS / 1000;
/** A bot or drone is back this soon after it was hit. */
export const RUN_RESPAWN_MS = 500;

export const CHALLENGES: readonly Challenge[] = [
  {
    id: "first-shot",
    name: "First shot",
    area: "range",
    what: "One target stands up at a time, 10 to 50 m away. Find it, hit it, find the next.",
    task: "Find the target that stands up.",
    target: "target",
    rules: 1,
    cast: [],
    seeds: [99, 87, 135, 189, 63, 78, 70, 114, 94, 178, 161, 176],
  },
  {
    id: "strafers",
    name: "Strafers",
    area: "bots",
    what: "Three bots that never stop changing direction.",
    task: "Keep your aim on them as they turn.",
    target: "bot",
    rules: 1,
    cast: ["bot1", "bot2", "bot5"],
    pattern: "adad",
    seeds: [8, 53, 99, 107, 136, 165, 188, 200, 65, 25, 19, 193],
  },
  {
    id: "peekers",
    name: "Peekers",
    area: "bots",
    what: "Three bots that show themselves for a moment from behind cover.",
    task: "Be on them when they come out.",
    target: "bot",
    rules: 1,
    cast: ["bot1", "bot2", "bot5"],
    pattern: "peek",
    seeds: [1, 24, 90, 126, 150, 155, 163, 55, 45, 73, 82, 47],
  },
  {
    id: "drone-hunt",
    name: "Drone hunt",
    area: "drones",
    what: "Four small drones that wander, dive and dash. One hit each.",
    task: "One hit breaks a drone.",
    target: "drone",
    // 2: they fly under the roof of their hall.
    rules: 2,
    cast: ["drone3", "drone4", "drone5", "drone7"],
    seeds: [158, 146, 144, 121, 18, 64, 41, 131, 108, 58, 68, 96],
  },
];

export const CHALLENGE_IDS: readonly ChallengeId[] = CHALLENGES.map(({ id }) => id);

export function getChallenge(id: ChallengeId): Challenge {
  return CHALLENGES.find((challenge) => challenge.id === id) ?? CHALLENGES[0];
}

/** The seed of the next run, after `runs` finished ones. */
export function seedForRun({ seeds }: Challenge, runs: number): number {
  return seeds[runs % seeds.length];
}

/** 100 points a kill, times the share of the shots that hit. `kills` counts a hurt target by its share. */
export function scoreRun(kills: number, hits: number, shots: number): number {
  return shots > 0 ? Math.round((100 * kills * hits) / shots) : 0;
}
