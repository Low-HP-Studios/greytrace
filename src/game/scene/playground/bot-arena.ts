import type * as THREE from "three";
import type { RandomSource } from "../../../sim/contracts";
import type { CastPlay } from "../../targets/target-store";
import type { TargetState } from "../../types";
import { type BotSim, createBotSim, notifyBotHit, pickBotSpawn, resetBotSim, resetBotSimForRun, stepBotSim } from "./bot-brain";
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

/** The life a bot is living. */
export type BotLife = {
  /** Its target's. */
  id: string;
  /** Counted from 0, its first in a challenge. */
  number: number;
  random: RandomSource;
  /** How a challenge wants it to move; null in free play. */
  play: CastPlay | null;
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
  /** Where the player is, his feet and the height of his eye, told once per frame: only maps where bots meet him ask for it. */
  meet?(feet: THREE.Vector3, eyeY: number, delta: number): void;
  /** One frame; `eye` is the player's. */
  step(bot: Body, delta: number, eye: THREE.Vector3, life: BotLife): void;
  /** Hit, and still standing. */
  hit(bot: Body, play: CastPlay | null): void;
  /** Killed before, or a challenge begins or is over: a new life somewhere else. */
  respawn(bot: Body, eye: THREE.Vector3, life: BotLife): void;
};

const SPAWN_GAP_M = 5;
const PATTERN_BY_ID = new Map(PLAYGROUND_BOTS.map((bot) => [bot.id, bot.pattern]));
const _spawn = { x: 0, z: 0 };

/** The bot range: they stay before the pad and play to it (bot-brain.ts). A challenge has its own speed and level. */
export const RANGE_BOTS: BotArena<BotSim> = {
  name: "bot",
  placed: 0,
  crowd: [],
  make: ({ id, position: [x, , z], facingYaw }) => createBotSim(PATTERN_BY_ID.get(id) ?? "adad", x, z, facingYaw),
  step(bot, delta, _eye, { play, random }) {
    const hud = getPlaygroundHud();
    stepBotSim(
      bot,
      delta,
      BOT_PAD[0],
      BOT_PAD[1],
      BOT_SPEEDS[play ? "normal" : hud.botSpeed].scale,
      BOT_ARENA.roam,
      BOT_DIFFICULTIES[play ? "normal" : hud.botDifficulty].tuning,
      this.crowd,
      random,
    );
  },
  hit: (bot, play) => notifyBotHit(bot, BOT_DIFFICULTIES[play ? "normal" : getPlaygroundHud().botDifficulty].tuning),
  respawn(bot, _eye, { id, number, random, play }) {
    bot.basePattern = play?.pattern ?? PATTERN_BY_ID.get(id) ?? "adad";
    // At a challenge's start the others that have no place yet still stand where they stood before.
    const others = play && number === 0
      ? this.crowd.slice(0, this.crowd.indexOf(bot))
      : this.crowd.filter((other) => other !== bot);
    pickBotSpawn(BOT_ARENA.roam, others, SPAWN_GAP_M, _spawn, random);
    if (play) resetBotSimForRun(bot, _spawn.x, _spawn.z, random);
    else resetBotSim(bot, _spawn.x, _spawn.z, random);
  },
};
