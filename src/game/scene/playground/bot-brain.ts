import type { RandomSource } from "../../../sim/contracts";
import { gameRandom } from "../../game-random";
import type { BotPattern, Rect } from "./layout";
import { yawFacing } from "./layout";

/**
 * Movement of one playground bot: plain state stepped each frame, no
 * allocation. Bots never shoot. Patterns:
 *
 * - adad: strafes across the observer's view, reversing after 0.25-0.8 s,
 *   with short stops (A-D spam).
 * - runline: runs to a random point 6-16 m away facing the run, stops,
 *   faces the observer, runs again.
 * - crouchpeek: from an anchor, strafes out 1.5-2.5 m, holds (often
 *   crouched), goes back (sometimes crouch-walking), holds, peeks the other way.
 * - mixed: switches between the three every 4-8 s.
 *
 * Speeds scale with the bot-speed setting (timings shrink by the same scale).
 * The difficulty setting (BotTuning) sets how often they change direction,
 * how long they hold still or stay peeked, and how fast they juke when hit.
 */

/** Per-difficulty behaviour (playground-store.ts BOT_DIFFICULTIES). */
export type BotTuning = {
  /** A-D strafe: time between direction changes (s). */
  strafeMinS: number;
  strafeMaxS: number;
  /** A-D strafe: chance of a short stop at each change. */
  holdChance: number;
  /** Scales every hold (stops, peeks, waits between runs). */
  holdScale: number;
  /** Time from taking a hit to a juke (s). */
  reactionS: number;
};

type ActivePattern = Exclude<BotPattern, "mixed">;

export type BotSim = {
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  crouch: boolean;
  basePattern: BotPattern;
  pattern: ActivePattern;
  holding: boolean;
  timer: number;
  dir: number;
  goalX: number;
  goalZ: number;
  hasGoal: boolean;
  anchorX: number;
  anchorZ: number;
  stage: number;
  /** Crouch-peek distance (m). */
  peek: number;
  faceMove: boolean;
  patternTimer: number;
  /** Planar speed this frame (for the animation). */
  speed: number;
  /** Seconds until a hit juke; < 0 when none is pending. */
  reactIn: number;
};

const STRAFE_SPEED = 4.2;
const RUN_SPEED = 5.4;
const PEEK_SPEED = 3.6;
const CROUCH_WALK_SPEED = 2.4;
const ACCEL = 30;
const TURN_RATE = 9;
const ACTIVE_PATTERNS: ActivePattern[] = ["adad", "runline", "crouchpeek"];

function rand(random: RandomSource, min: number, max: number) {
  return min + random() * (max - min);
}

function inRect(rect: Rect, x: number, z: number, margin = 0) {
  return x >= rect.minX + margin && x <= rect.maxX - margin && z >= rect.minZ + margin && z <= rect.maxZ - margin;
}

export function createBotSim(
  pattern: BotPattern,
  x: number,
  z: number,
  yaw: number,
  random: RandomSource = gameRandom,
): BotSim {
  const sim: BotSim = {
    x,
    z,
    vx: 0,
    vz: 0,
    yaw,
    crouch: false,
    basePattern: pattern,
    pattern: pattern === "mixed" ? "adad" : pattern,
    holding: false,
    timer: 0,
    dir: random() < 0.5 ? -1 : 1,
    goalX: x,
    goalZ: z,
    hasGoal: false,
    anchorX: x,
    anchorZ: z,
    stage: 0,
    peek: 2,
    faceMove: false,
    patternTimer: rand(random, 4, 8),
    speed: 0,
    reactIn: -1,
  };
  resetBotSim(sim, x, z, random);
  return sim;
}

/** Puts the bot at a new spot with its pattern restarted (spawn, respawn). */
export function resetBotSim(sim: BotSim, x: number, z: number, random: RandomSource = gameRandom) {
  sim.x = x;
  sim.z = z;
  sim.vx = 0;
  sim.vz = 0;
  sim.crouch = false;
  sim.holding = true;
  sim.timer = rand(random, 0.15, 0.5);
  sim.hasGoal = false;
  sim.anchorX = x;
  sim.anchorZ = z;
  sim.stage = 0;
  sim.faceMove = false;
  sim.speed = 0;
  sim.reactIn = -1;
  if (sim.basePattern === "mixed") {
    sim.pattern = ACTIVE_PATTERNS[Math.floor(random() * ACTIVE_PATTERNS.length)];
    sim.patternTimer = rand(random, 4, 8);
  }
}

/** A random spot in `roam`, at least `minGap` from the given points if it can find one. */
export function pickBotSpawn(
  roam: Rect,
  others: ReadonlyArray<{ x: number; z: number }>,
  minGap: number,
  out: { x: number; z: number },
  random: RandomSource = gameRandom,
) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    out.x = rand(random, roam.minX + 1.5, roam.maxX - 1.5);
    out.z = rand(random, roam.minZ + 1.5, roam.maxZ - 1.5);
    let clear = true;
    for (const other of others) {
      const dx = other.x - out.x;
      const dz = other.z - out.z;
      if (dx * dx + dz * dz < minGap * minGap) {
        clear = false;
        break;
      }
    }
    if (clear) return out;
  }
  return out;
}

/** The bot took a hit: it jukes after the difficulty's reaction time. */
export function notifyBotHit(sim: BotSim, tuning: BotTuning) {
  if (sim.reactIn < 0) sim.reactIn = tuning.reactionS;
}

/** The juke: break the current move the way a player would when shot. */
function juke(sim: BotSim, tuning: BotTuning, random: RandomSource) {
  switch (sim.pattern) {
    case "adad":
      sim.holding = false;
      sim.dir = -sim.dir;
      sim.timer = rand(random, tuning.strafeMinS, tuning.strafeMaxS);
      break;
    case "runline":
      // Cut the run (or the wait) short and break off in a new direction.
      sim.holding = false;
      sim.hasGoal = false;
      break;
    case "crouchpeek":
      // Peeked out: fall back to the anchor, standing.
      if (sim.stage === 0 || sim.stage === 1) {
        sim.stage = 2;
        sim.crouch = false;
        sim.timer = 0;
      }
      break;
  }
}

function wrapAngle(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function stepBotSim(
  sim: BotSim,
  dt: number,
  observerX: number,
  observerZ: number,
  speedScale: number,
  roam: Rect,
  tuning: BotTuning,
  random: RandomSource = gameRandom,
) {
  const step = Math.min(dt, 0.1);
  if (sim.reactIn >= 0) {
    sim.reactIn -= step;
    if (sim.reactIn < 0) juke(sim, tuning, random);
  }
  let tx = observerX - sim.x;
  let tz = observerZ - sim.z;
  const tl = Math.hypot(tx, tz) || 1;
  tx /= tl;
  tz /= tl;
  // Lateral axis across the observer's view.
  const lx = -tz;
  const lz = tx;

  if (sim.basePattern === "mixed") {
    sim.patternTimer -= step;
    if (sim.patternTimer <= 0) {
      const current = sim.pattern;
      do {
        sim.pattern = ACTIVE_PATTERNS[Math.floor(random() * ACTIVE_PATTERNS.length)];
      } while (sim.pattern === current);
      sim.patternTimer = rand(random, 4, 8);
      sim.holding = true;
      sim.timer = rand(random, 0.2, 0.6);
      sim.hasGoal = false;
      sim.stage = 0;
      sim.crouch = false;
      sim.anchorX = sim.x;
      sim.anchorZ = sim.z;
    }
  }

  let dvx = 0;
  let dvz = 0;
  sim.faceMove = false;
  sim.timer -= step * speedScale;

  switch (sim.pattern) {
    case "adad": {
      sim.crouch = false;
      if (sim.timer <= 0) {
        if (!sim.holding && random() < tuning.holdChance) {
          sim.holding = true;
          sim.timer = rand(random, 0.2, 0.55) * tuning.holdScale;
        } else {
          sim.holding = false;
          sim.dir = -sim.dir;
          sim.timer = rand(random, tuning.strafeMinS, tuning.strafeMaxS);
        }
      }
      if (!sim.holding) {
        if (!inRect(roam, sim.x + lx * sim.dir * 1.2, sim.z + lz * sim.dir * 1.2)) {
          sim.dir = -sim.dir;
        }
        dvx = lx * sim.dir * STRAFE_SPEED;
        dvz = lz * sim.dir * STRAFE_SPEED;
      }
      break;
    }
    case "runline": {
      sim.crouch = false;
      if (sim.holding) {
        if (sim.timer <= 0) {
          sim.holding = false;
          sim.hasGoal = false;
        }
        break;
      }
      if (!sim.hasGoal) {
        for (let attempt = 0; attempt < 10; attempt += 1) {
          const angle = rand(random, 0, Math.PI * 2);
          const distance = rand(random, 6, 16);
          sim.goalX = sim.x + Math.cos(angle) * distance;
          sim.goalZ = sim.z + Math.sin(angle) * distance;
          if (inRect(roam, sim.goalX, sim.goalZ, 1)) break;
        }
        sim.goalX = Math.min(roam.maxX - 1, Math.max(roam.minX + 1, sim.goalX));
        sim.goalZ = Math.min(roam.maxZ - 1, Math.max(roam.minZ + 1, sim.goalZ));
        sim.hasGoal = true;
      }
      const gx = sim.goalX - sim.x;
      const gz = sim.goalZ - sim.z;
      const gl = Math.hypot(gx, gz);
      if (gl < 0.4) {
        sim.holding = true;
        sim.timer = rand(random, 0.4, 1.2) * tuning.holdScale;
        break;
      }
      dvx = (gx / gl) * RUN_SPEED;
      dvz = (gz / gl) * RUN_SPEED;
      sim.faceMove = true;
      break;
    }
    case "crouchpeek": {
      // Stages: 0 out, 1 hold out, 2 back, 3 hold at the anchor.
      if (sim.stage === 0 || sim.stage === 2) {
        const outX = sim.anchorX + lx * sim.dir * sim.peek;
        const outZ = sim.anchorZ + lz * sim.dir * sim.peek;
        const aimX = sim.stage === 0 ? outX : sim.anchorX;
        const aimZ = sim.stage === 0 ? outZ : sim.anchorZ;
        const gx = aimX - sim.x;
        const gz = aimZ - sim.z;
        const gl = Math.hypot(gx, gz);
        const speed = sim.crouch ? CROUCH_WALK_SPEED : PEEK_SPEED;
        if (gl < 0.15 || sim.timer < -3) {
          sim.stage += 1;
          sim.crouch = random() < (sim.stage === 1 ? 0.65 : 0.4);
          sim.timer = (sim.crouch ? rand(random, 0.5, 1.1) : rand(random, 0.3, 0.7)) * tuning.holdScale;
        } else {
          dvx = (gx / gl) * speed;
          dvz = (gz / gl) * speed;
        }
      } else if (sim.timer <= 0) {
        if (sim.stage === 3) {
          sim.stage = 0;
          sim.dir = -sim.dir;
          sim.peek = rand(random, 1.5, 2.5);
          if (!inRect(roam, sim.anchorX + lx * sim.dir * 2.6, sim.anchorZ + lz * sim.dir * 2.6)) {
            sim.dir = -sim.dir;
          }
          sim.crouch = false;
        } else {
          sim.stage = 2;
          sim.crouch = random() < 0.4;
        }
        sim.timer = 0;
      }
      break;
    }
  }

  const scale = speedScale * (sim.crouch && sim.pattern !== "crouchpeek" ? 0.55 : 1);
  dvx *= scale;
  dvz *= scale;

  // Velocity toward the wanted one (snappy, like a player's ground accel).
  const ex = dvx - sim.vx;
  const ez = dvz - sim.vz;
  const el = Math.hypot(ex, ez);
  const maxChange = ACCEL * speedScale * step;
  if (el <= maxChange) {
    sim.vx = dvx;
    sim.vz = dvz;
  } else {
    sim.vx += (ex / el) * maxChange;
    sim.vz += (ez / el) * maxChange;
  }
  sim.x = Math.min(roam.maxX, Math.max(roam.minX, sim.x + sim.vx * step));
  sim.z = Math.min(roam.maxZ, Math.max(roam.minZ, sim.z + sim.vz * step));
  sim.speed = Math.hypot(sim.vx, sim.vz);

  const targetYaw = sim.faceMove && sim.speed > 1
    ? yawFacing(sim.vx, sim.vz)
    : yawFacing(tx, tz);
  const diff = wrapAngle(targetYaw - sim.yaw);
  const maxTurn = TURN_RATE * step;
  sim.yaw = wrapAngle(sim.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
}
