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
   * Raise it when the targets, the guns or the score change: scores made before
   * are then no longer shown as the best. The last time for the
   * faster bullets and the quicker Anvil of 1 January 2027.
   */
  rules: number;
  /** All of them are there at once; First shot has none, it brings up one after the other. */
  cast: readonly string[];
  pattern?: BotPattern;
  /** Comes back this long after it fell; without it `RUN_RESPAWN_MS`. Drones wait longer, so that one has to go on to the next. */
  respawnMs?: number;
  /**
   * Runs go through these in turn, so no order can be learned by heart. Picked
   * by scripts/challenges/pick-seeds.mjs from 200: all are about equally hard.
   */
  seeds: readonly number[];
};

export const RUN_MS = 45_000;
export const RUN_SECONDS = RUN_MS / 1000;
/** A target is back this soon after it fell. */
export const RUN_RESPAWN_MS = 500;

export const CHALLENGES: readonly Challenge[] = [
  {
    id: "first-shot",
    name: "First shot",
    area: "range",
    what: "One robot stands up at a time, 10 to 50 m away. Find it, hit it, find the next.",
    task: "Find the target that stands up.",
    target: "target",
    rules: 3,
    cast: [],
    seeds: [99, 87, 135, 189, 63, 78, 70, 114, 94, 178, 161, 176],
  },
  {
    id: "strafers",
    name: "Strafers",
    area: "bots",
    what: "Three robots that never stop changing direction.",
    task: "Keep your aim on them as they turn.",
    target: "bot",
    rules: 3,
    cast: ["bot1", "bot2", "bot5"],
    pattern: "adad",
    seeds: [8, 53, 99, 107, 136, 165, 188, 200, 65, 25, 19, 193],
  },
  {
    id: "peekers",
    name: "Peekers",
    area: "bots",
    what: "Three robots that show themselves for a moment from behind cover.",
    task: "Be on them when they come out.",
    target: "bot",
    rules: 3,
    cast: ["bot1", "bot2", "bot5"],
    pattern: "peek",
    seeds: [1, 24, 90, 126, 150, 155, 163, 55, 45, 73, 82, 47],
  },
  {
    id: "drone-hunt",
    name: "Drone hunt",
    area: "drones",
    what: "Eight drones that hang or glide. Go from one to the next without letting go.",
    task: "Go from drone to drone. The bright ball is the head.",
    target: "drone",
    rules: 4,
    cast: ["drone1", "drone2", "drone3", "drone4", "drone5", "drone6", "drone7", "drone8"],
    respawnMs: 2500,
    seeds: [28, 194, 145, 179, 48, 188, 195, 118, 86, 11, 152, 178],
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
