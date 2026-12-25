import type * as THREE from "three";
import type { TargetState } from "../../types";
import { type BotSim, createBotSim, notifyBotHit, pickBotSpawn, resetBotSim, stepBotSim } from "./bot-brain";
import { BOT_ARENA, BOT_PAD, PLAYGROUND_BOTS } from "./layout";
import { BOT_DIFFICULTIES, BOT_SPEEDS, getPlaygroundHud } from "./playground-store";

/** Where a bot is and what its body does: all that is drawn of it comes from this. */
export type BotBody = {
  x: number;
  /** The ground under it; left out where everything is flat. */
  y?: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  crouch: boolean;
  faceMove: boolean;
};

/**
 * How bots move on one kind of map. PlaygroundBots.tsx draws the same bodies on
 * every map and leaves everything else to this.
 */
export type BotArena<Body extends BotBody = BotBody> = {
  /** The bodies are kept under it (kept-play.ts). */
  name: string;
  /** Counts how often all bots were put somewhere else at once. */
  readonly placed: number;
  /** Every mounted bot. */
  crowd: Body[];
  make(target: TargetState): Body;
  /** One frame; `eye` is the player's. */
  step(bot: Body, delta: number, eye: THREE.Vector3): void;
  /** Hit, and still standing. */
  hit(bot: Body): void;
  /** Killed before: a new life somewhere else. */
  respawn(bot: Body, eye: THREE.Vector3): void;
};

const SPAWN_GAP_M = 5;
const PATTERN_BY_ID = new Map(PLAYGROUND_BOTS.map((bot) => [bot.id, bot.pattern]));
const _spawn = { x: 0, z: 0 };

/** The bot range: they stay before the pad and play to it (bot-brain.ts). */
export const RANGE_BOTS: BotArena<BotSim> = {
  name: "bot",
  placed: 0,
  crowd: [],
  make: ({ id, position: [x, , z], facingYaw }) => createBotSim(PATTERN_BY_ID.get(id) ?? "adad", x, z, facingYaw),
  step(bot, delta) {
    const hud = getPlaygroundHud();
    stepBotSim(
      bot,
      delta,
      BOT_PAD[0],
      BOT_PAD[1],
      BOT_SPEEDS[hud.botSpeed].scale,
      BOT_ARENA.roam,
      BOT_DIFFICULTIES[hud.botDifficulty].tuning,
      this.crowd,
    );
  },
  hit: (bot) => notifyBotHit(bot, BOT_DIFFICULTIES[getPlaygroundHud().botDifficulty].tuning),
  respawn(bot) {
    pickBotSpawn(BOT_ARENA.roam, this.crowd.filter((other) => other !== bot), SPAWN_GAP_M, _spawn);
    resetBotSim(bot, _spawn.x, _spawn.z);
  },
};
