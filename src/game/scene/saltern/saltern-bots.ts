import { createSalternWorld, PAN_Y, SALTERN_GOALS, SALTERN_SPAWNS } from "../../../sim/maps/saltern";
import {
  createWalkArena, createWalkMind, notifyWalkerHit, pickWalkSpawn, placeWalker, stepWalker, type Walker, type WalkTuning,
} from "../../../sim/nav/map-walk";
import { gameRandom } from "../../game-random";
import { TARGET_HEALTH } from "../../target-health";
import type { TargetState } from "../../types";
import type { BotArena } from "../playground/bot-arena";
import { type BotDifficultyId, getPlaygroundHud } from "../playground/playground-store";

/**
 * The bots of Saltern: the bodies of the bot range, walked over the whole map by
 * sim/nav/map-walk.ts. The bot level (N) sets how fast they run and how long they
 * stand; the speed plate of the range has no say here.
 */
export const WALK_TUNING: Record<BotDifficultyId, WalkTuning> = {
  easy: { speed: 0.75, hold: 1.7, reactS: 0.7, dodgeMinS: 0.6, dodgeMaxS: 1.1 },
  normal: { speed: 1, hold: 1, reactS: 0.35, dodgeMinS: 0.3, dodgeMaxS: 0.7 },
  hard: { speed: 1.15, hold: 0.45, reactS: 0.12, dodgeMinS: 0.2, dodgeMaxS: 0.45 },
};
const tuning = () => WALK_TUNING[getPlaygroundHud().botDifficulty];

const RESPAWN_MS = 2500;
/** How many walk here; the first ones are the bodies of the bot range, which rest there meanwhile. */
const BOT_COUNT = 8;

/** Where they are at the start of a run: the far team's places, then the lanes. All out of sight of the player's own. */
const STARTS: readonly (readonly [x: number, y: number, z: number])[] = [
  ...SALTERN_SPAWNS.filter(({ team }) => team === 1).map(({ x, y, z }) => [x, y, z] as const),
  [18, 0, 20], [10, PAN_Y, -16], [4, 2.4, -2],
];

/** `others`: the targets of the range, of which the bots are taken over and the rest stays as it is, switched off. */
export function createSalternTargets(others: readonly TargetState[]): TargetState[] {
  const missing = BOT_COUNT - others.filter(({ kind }) => kind === "bot").length;
  return [
    ...others,
    ...Array.from({ length: missing }, (_, i): TargetState => ({
      id: `walker${i + 1}`,
      kind: "bot",
      position: [0, 0, 0],
      facingYaw: 0,
      radius: 0,
      hitUntil: 0,
      disabled: false,
      hp: TARGET_HEALTH,
      maxHp: TARGET_HEALTH,
      respawnMs: RESPAWN_MS,
    })),
  ];
}

export type SalternBots = BotArena<Walker> & {
  /** Everybody back to the start, for a new run. */
  restart(): void;
};

/** Works out the ways over the map too: made when the map is picked in the menu. */
export function createSalternBots(): SalternBots {
  const arena = createWalkArena(createSalternWorld(), SALTERN_GOALS, SALTERN_SPAWNS);
  const crowd: Walker[] = [];
  let placed = 0;
  const put = (bot: Walker, [x, y, z]: readonly [number, number, number], yaw: number) =>
    placeWalker(arena, bot, x, y, z, yaw, crowd, gameRandom);
  return {
    name: "saltern.bot",
    crowd,
    get placed() {
      return placed;
    },
    make() {
      const bot: Walker = { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, speed: 0, crouch: false, faceMove: false, mind: createWalkMind() };
      put(bot, STARTS[crowd.length % STARTS.length], Math.PI / 2);
      return bot;
    },
    restart() {
      placed += 1;
      crowd.forEach((bot, i) => put(bot, STARTS[i % STARTS.length], Math.PI / 2));
    },
    step: (bot, delta, eye) => stepWalker(arena, bot, delta, eye.x, eye.y, eye.z, tuning(), crowd, gameRandom),
    hit: (bot) => notifyWalkerHit(bot, tuning()),
    respawn(bot, eye) {
      const { x, y, z, yaw } = SALTERN_SPAWNS[pickWalkSpawn(arena, crowd, eye.x, eye.y, eye.z, gameRandom)];
      put(bot, [x, y, z], yaw);
    },
  };
}
