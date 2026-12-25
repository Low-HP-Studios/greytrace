import { createSalternWorld, PAN_Y, SALTERN_GOALS, SALTERN_SPAWNS } from "../../../sim/maps/saltern";
import {
  createWalkArena, createWalkMind, notifyWalkerHit, pickWalkSpawn, placeWalker, stepWalker, type Walker, type WalkPlayer,
  type WalkSpawn, type WalkTuning,
} from "../../../sim/nav/map-walk";
import { gameRandom } from "../../game-random";
import { TARGET_HEALTH } from "../../target-health";
import type { TargetState } from "../../types";
import type { BotArena } from "../playground/bot-arena";
import { PLAYGROUND_BOTS } from "../playground/layout";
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
const BOT_IDS = [
  ...PLAYGROUND_BOTS.map(({ id }) => id),
  ...Array.from({ length: BOT_COUNT - PLAYGROUND_BOTS.length }, (_, i) => `walker${i + 1}`),
];

/**
 * Where they are at the start of a run, each by its number: all over the map and
 * far from each other, none within 35 m of the player's own place or in sight of it.
 */
const STARTS: readonly WalkSpawn[] = ([
  [26, 0, -3], [10, PAN_Y, -16], [18, 0, 20], [4, 2.4, -2], [36, 0, 5], [26, PAN_Y, -16], [7, 0, 22], [-6, 0, 20],
] as const).map(([x, y, z]) => ({ x, y, z, yaw: Math.PI / 2 }));

/** Where they come back: the places of both teams, and those in the lanes on both sides. */
export const SALTERN_RETURNS: readonly WalkSpawn[] = [
  ...SALTERN_SPAWNS,
  ...STARTS.filter(({ x }) => x > 0),
  ...STARTS.filter(({ x }) => x > 0).map(({ x, y, z }) => ({ x: -x, y, z: y > 0 ? -z : z, yaw: -Math.PI / 2 })),
];

/** `others`: the targets of the range, of which the bots are taken over with the return time of this map; the rest stays as it is, switched off. */
export function createSalternTargets(others: readonly TargetState[]): TargetState[] {
  const missing = BOT_COUNT - others.filter(({ kind }) => kind === "bot").length;
  return [
    ...others.map((target) => (target.kind === "bot" ? { ...target, respawnMs: RESPAWN_MS } : target)),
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
  const arena = createWalkArena(createSalternWorld(), SALTERN_GOALS, SALTERN_RETURNS);
  const crowd: Walker[] = [];
  /** By number: the crowd is in another order, and empty while the first ones are made. */
  const starts = new Map<Walker, WalkSpawn>();
  const player: WalkPlayer = { x: 0, y: 0, z: 0, eyeY: 0, vx: 0, vz: 0 };
  let isPlayerKnown = false;
  let placed = 0;
  const put = (bot: Walker, { x, y, z, yaw }: WalkSpawn) => placeWalker(arena, bot, x, y, z, yaw, crowd, gameRandom);
  return {
    name: "saltern.bot",
    crowd,
    get placed() {
      return placed;
    },
    make({ id }) {
      const bot: Walker = { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, speed: 0, crouch: false, faceMove: false, mind: createWalkMind() };
      const start = STARTS[BOT_IDS.indexOf(id)] ?? STARTS[0];
      starts.set(bot, start);
      put(bot, start);
      return bot;
    },
    restart() {
      placed += 1;
      isPlayerKnown = false;
      for (const bot of crowd) put(bot, starts.get(bot) ?? STARTS[0]);
    },
    meet({ x, y, z }, eyeY, delta) {
      const wentX = x - player.x;
      const wentZ = z - player.z;
      // Put somewhere else he did not run there.
      const ran = isPlayerKnown && delta > 0 && Math.hypot(wentX, wentZ) < 1;
      player.vx = ran ? wentX / delta : 0;
      player.vz = ran ? wentZ / delta : 0;
      player.x = x;
      player.y = y;
      player.z = z;
      // From behind the shoulder the camera is not his eye.
      player.eyeY = Math.min(y + 1.7, Math.max(y + 0.6, eyeY));
      isPlayerKnown = true;
    },
    step: (bot, delta) => stepWalker(arena, bot, delta, isPlayerKnown ? player : null, tuning(), crowd, gameRandom),
    hit: (bot) => notifyWalkerHit(bot, tuning()),
    respawn(bot, eye) {
      put(bot, SALTERN_RETURNS[pickWalkSpawn(arena, crowd, eye.x, eye.y, eye.z, gameRandom)]);
    },
  };
}
