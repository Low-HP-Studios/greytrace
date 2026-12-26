import type { RandomSource } from "../../../sim/contracts";
import { gameRandom } from "../../game-random";
import type { BotPattern, Rect } from "./layout";
import { yawFacing } from "./layout";
import {
  BOT_PEEK_SPOTS,
  botCanAim,
  botIsHidden,
  botIsOpen,
  botLineIsClear,
  type BotRoute,
  createBotRoute,
  keepBotOut,
  PEEK_OUT_MAX,
  PEEK_OUT_MIN,
  planBotRoute,
} from "./bot-nav";

/**
 * Movement of one playground bot: plain state stepped each frame, no
 * allocation. Bots never shoot. Patterns:
 *
 * - adad: strafes across the observer's view, reversing after 0.25-0.8 s,
 *   with short stops (A-D spam). Out of sight behind a block it keeps going,
 *   and with no room to strafe it runs to another spot.
 * - runline: runs to an open spot 6-16 m away facing the run, stops, faces
 *   the observer, runs again.
 * - peek: runs to a free cover block, waits behind it for a moment, shows
 *   itself (a step out to the side, or standing up behind low cover), goes
 *   back; after two or three peeks it runs to another block.
 * - mixed: switches between the three every few seconds.
 *
 * Runs go round the cover blocks (bot-nav.ts). Speeds scale with the
 * bot-speed setting (timings shrink by the same scale). The difficulty
 * setting (BotTuning) sets how often they change direction, how long they
 * hold still or stay peeked, and how fast they juke when hit.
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

/** Steps of a peek, in order; after `back` the bot waits again. */
type PeekStage = "travel" | "wait" | "out" | "show" | "back";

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
  route: BotRoute;
  hasRoute: boolean;
  /** Index of the cover block this bot uses (BOT_PEEK_SPOTS), -1 for none. */
  cover: number;
  stage: PeekStage;
  /** Side it peeks from: -1 left, 1 right as seen from the pad. */
  side: number;
  /** Where the step out ends. */
  outX: number;
  outZ: number;
  peeksLeft: number;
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
/** A strafing bot turns round when a block or the edge of the arena is this near. */
const STRAFE_LOOK_AHEAD = 1.2;
/** Without this much room on the other side it leaves instead of pacing in a gap. */
const STRAFE_ROOM = 2.4;
/** A bot turns for the next point of its route this near a corner. */
const CORNER_REACH = 0.4;
/** A run not done after this long is given up (s at normal speed; the longest take 7). */
const RUN_LIMIT_S = 9;
/** Bots choose between this many of the nearest free blocks. */
const COVER_CHOICES = 4;
/** Moving bots start to go round each other at this distance. */
const PASSING_GAP = 1.6;
/** And before that, when they would meet within this time (s) nearer than this (m). */
const MEET_S = 0.8;
const MEET_GAP = 1;
/** Two bodies never stand nearer than this (m), and slow down towards it (m/s for each metre left). */
const BODY_GAP = 0.6;
const CLOSING_RATE = 9;
const ACTIVE_PATTERNS: ActivePattern[] = ["adad", "runline", "peek"];

function rand(random: RandomSource, min: number, max: number) {
  return min + random() * (max - min);
}

function patternTime(pattern: ActivePattern, random: RandomSource) {
  // Getting to a block takes a few seconds of its own.
  return pattern === "peek" ? rand(random, 8, 12) : rand(random, 4, 8);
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
    route: createBotRoute(),
    hasRoute: false,
    cover: -1,
    stage: "travel",
    side: 1,
    outX: x,
    outZ: z,
    peeksLeft: 0,
    faceMove: false,
    patternTimer: 0,
    speed: 0,
    reactIn: -1,
  };
  resetBotSim(sim, x, z, random);
  return sim;
}

function startPattern(sim: BotSim, pattern: ActivePattern, holdS: number, random: RandomSource) {
  sim.pattern = pattern;
  sim.patternTimer = patternTime(pattern, random);
  sim.holding = true;
  sim.timer = holdS;
  sim.crouch = false;
  sim.hasRoute = false;
  sim.cover = -1;
  sim.stage = "travel";
}

/** Puts the bot at a new spot with its pattern restarted (spawn, respawn). */
export function resetBotSim(sim: BotSim, x: number, z: number, random: RandomSource = gameRandom) {
  sim.x = x;
  sim.z = z;
  sim.vx = 0;
  sim.vz = 0;
  sim.faceMove = false;
  sim.speed = 0;
  sim.reactIn = -1;
  const pattern = sim.basePattern === "mixed"
    ? ACTIVE_PATTERNS[Math.floor(random() * ACTIVE_PATTERNS.length)]
    : sim.basePattern;
  startPattern(sim, pattern, rand(random, 0.15, 0.5), random);
}

/**
 * A life in a challenge: also the side it strafes to first comes from the life's own random numbers,
 * or a run would depend on where the bot was going before it. In free play it just goes on.
 */
export function resetBotSimForRun(sim: BotSim, x: number, z: number, random: RandomSource) {
  resetBotSim(sim, x, z, random);
  if (sim.pattern === "adad") sim.dir = random() < 0.5 ? -1 : 1;
}

/** A random open spot in `roam`, at least `minGap` from the given points if it can find one. */
export function pickBotSpawn(
  roam: Rect,
  others: ReadonlyArray<{ x: number; z: number }>,
  minGap: number,
  out: { x: number; z: number },
  random: RandomSource = gameRandom,
) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const x = rand(random, roam.minX + 1.5, roam.maxX - 1.5);
    const z = rand(random, roam.minZ + 1.5, roam.maxZ - 1.5);
    if (!botIsOpen(x, z)) continue;
    out.x = x;
    out.z = z;
    let clear = true;
    for (const other of others) {
      const dx = other.x - x;
      const dz = other.z - z;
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
      if (sim.hasRoute) break;
      sim.holding = false;
      sim.dir = -sim.dir;
      sim.timer = rand(random, tuning.strafeMinS, tuning.strafeMaxS);
      break;
    case "runline":
      // Cut the run (or the wait) short and break off in a new direction.
      sim.holding = false;
      sim.hasRoute = false;
      break;
    case "peek":
      // Caught in the open: back behind the block.
      if (sim.stage === "out" || sim.stage === "show") sim.stage = "back";
      break;
  }
}

function wrapAngle(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** Velocity wanted this frame, written by the patterns. */
const _want = { x: 0, z: 0 };

/** Heads for a point; true once the bot is there. */
function moveTo(sim: BotSim, x: number, z: number, speed: number, reach: number) {
  const dx = x - sim.x;
  const dz = z - sim.z;
  const distance = Math.hypot(dx, dz);
  if (distance < reach) return true;
  _want.x = (dx / distance) * speed;
  _want.z = (dz / distance) * speed;
  return false;
}

/**
 * Runs along the planned route; true once at its end. The bot only ever heads
 * for a point it can walk straight to: against a block it would stand still
 * for good.
 */
function followRoute(sim: BotSim) {
  const { route } = sim;
  if (!botLineIsClear(sim.x, sim.z, route.x[route.next], route.z[route.next])) {
    // Shoved off its line by another bot: a new way from here.
    planBotRoute(route, sim.x, sim.z, route.x[route.count - 1], route.z[route.count - 1]);
  }
  while (moveTo(sim, route.x[route.next], route.z[route.next], RUN_SPEED, CORNER_REACH)) {
    if (route.next >= route.count - 1) return true;
    if (!botLineIsClear(sim.x, sim.z, route.x[route.next + 1], route.z[route.next + 1])) {
      // Cutting this corner would end at the block: all the way to it first.
      moveTo(sim, route.x[route.next], route.z[route.next], RUN_SPEED, 1e-3);
      break;
    }
    route.next += 1;
  }
  sim.faceMove = true;
  return false;
}

function planRunToOpenSpot(sim: BotSim, random: RandomSource) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const angle = rand(random, 0, Math.PI * 2);
    const distance = rand(random, 6, 16);
    const x = sim.x + Math.cos(angle) * distance;
    const z = sim.z + Math.sin(angle) * distance;
    if (!botIsOpen(x, z)) continue;
    planBotRoute(sim.route, sim.x, sim.z, x, z);
    sim.timer = RUN_LIMIT_S;
    return true;
  }
  return false;
}

/** Whether a bot can strafe STRAFE_ROOM metres in this direction (a unit vector). */
function hasStrafeRoom(sim: BotSim, dirX: number, dirZ: number) {
  for (let ahead = 0.3; ahead <= STRAFE_ROOM; ahead += 0.3) {
    if (!botCanAim(sim.x + dirX * ahead, sim.z + dirZ * ahead)) return false;
  }
  return true;
}

function isTaken(cover: number, sim: BotSim, crowd: readonly BotSim[]) {
  for (const other of crowd) if (other !== sim && other.cover === cover) return true;
  return false;
}

/** Picks one of the nearest cover blocks no other bot uses and plans the run there. */
function planRunToCover(sim: BotSim, crowd: readonly BotSim[], random: RandomSource) {
  let chosen = -1;
  let skip = Math.floor(random() * COVER_CHOICES);
  let nearerThan = 0;
  for (;;) {
    let nearest = -1;
    let nearestDistance = Infinity;
    for (let i = 0; i < BOT_PEEK_SPOTS.length; i += 1) {
      if (i === sim.cover || isTaken(i, sim, crowd)) continue;
      const spot = BOT_PEEK_SPOTS[i];
      const distance = Math.hypot(spot.edgeX[0] - sim.x, spot.edgeZ[0] - sim.z);
      if (distance > nearerThan && distance < nearestDistance) {
        nearest = i;
        nearestDistance = distance;
      }
    }
    if (nearest < 0) break;
    chosen = nearest;
    nearerThan = nearestDistance;
    if (skip === 0) break;
    skip -= 1;
  }
  if (chosen < 0) return false;
  sim.cover = chosen;
  const spot = BOT_PEEK_SPOTS[chosen];
  sim.side = spot.sides[Math.floor(random() * spot.sides.length)];
  sim.peeksLeft = random() < 0.5 ? 2 : 3;
  const index = sim.side < 0 ? 0 : 1;
  planBotRoute(sim.route, sim.x, sim.z, spot.hideX[index], spot.hideZ[index]);
  sim.timer = RUN_LIMIT_S;
  return true;
}

function stepPeek(sim: BotSim, tuning: BotTuning, crowd: readonly BotSim[], random: RandomSource) {
  if (sim.stage === "travel") {
    if (!sim.hasRoute) {
      if (sim.timer > 0) return;
      sim.crouch = false;
      sim.hasRoute = planRunToCover(sim, crowd, random);
      if (!sim.hasRoute) return;
    }
    if (followRoute(sim)) {
      sim.hasRoute = false;
      wait(sim, tuning, random);
    }
    return;
  }
  const spot = BOT_PEEK_SPOTS[sim.cover];
  const speed = sim.crouch ? CROUCH_WALK_SPEED : PEEK_SPEED;
  switch (sim.stage) {
    case "wait":
      if (sim.timer > 0) return;
      if (sim.peeksLeft === 0) {
        // Seen enough of this block: off to another one.
        sim.stage = "travel";
        return;
      }
      sim.peeksLeft -= 1;
      if (spot.sides.length > 1 && random() < (spot.low ? 0.65 : 0.35)) {
        // Behind a high block that is a longer way in hiding, so not crouched.
        sim.side = -sim.side;
        sim.crouch = false;
      }
      sim.stage = "out";
      if (spot.low) {
        // Up, and along the wall to its other end.
        sim.crouch = false;
        const index = sim.side < 0 ? 0 : 1;
        sim.outX = spot.hideX[index];
        sim.outZ = spot.hideZ[index];
      } else {
        const index = sim.side < 0 ? 0 : 1;
        const out = sim.side * rand(random, PEEK_OUT_MIN, PEEK_OUT_MAX);
        sim.outX = spot.edgeX[index] + spot.rightX * out;
        sim.outZ = spot.edgeZ[index] + spot.rightZ * out;
      }
      return;
    case "out":
      if (!moveTo(sim, sim.outX, sim.outZ, speed, 0.12)) return;
      sim.stage = "show";
      if (!spot.low) sim.crouch = random() < 0.5;
      sim.timer = rand(random, 0.5, 1.1) * tuning.holdScale;
      return;
    case "show":
      if (sim.timer <= 0) sim.stage = "back";
      return;
    case "back": {
      if (!spot.low) {
        const index = sim.side < 0 ? 0 : 1;
        if (!moveTo(sim, spot.hideX[index], spot.hideZ[index], speed, 0.12)) return;
      }
      wait(sim, tuning, random);
      return;
    }
  }
}

/** A bot on the move passes the others on its right instead of walking through them. */
function keepApart(sim: BotSim, crowd: readonly BotSim[]) {
  const speed = Math.hypot(_want.x, _want.z);
  if (speed === 0) return;
  let pushX = 0;
  let pushZ = 0;
  for (const other of crowd) {
    if (other === sim) continue;
    const dx = sim.x - other.x;
    const dz = sim.z - other.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-3) continue;
    const rx = sim.vx - other.vx;
    const rz = sim.vz - other.vz;
    const meetS = -(dx * rx + dz * rz) / Math.max(1e-6, rx * rx + rz * rz);
    if (meetS > 0 && meetS < MEET_S) {
      const gap = Math.hypot(dx + rx * meetS, dz + rz * meetS);
      if (gap < MEET_GAP) {
        const push = (speed * (1 - gap / MEET_GAP) * (1 - meetS / MEET_S)) / distance;
        pushX -= dz * push;
        pushZ += dx * push;
      }
    }
    if (distance >= PASSING_GAP) continue;
    const push = (speed * (1 - distance / PASSING_GAP)) / distance;
    pushX += (dx - dz) * push;
    pushZ += (dz + dx) * push;
  }
  // Only sideways: pushed back as well, two bots by a wall would hold each other there.
  const along = Math.min(0, (pushX * _want.x + pushZ * _want.z) / (speed * speed));
  const x = _want.x + pushX - along * _want.x;
  const z = _want.z + pushZ - along * _want.z;
  const scale = speed / Math.hypot(x, z);
  _want.x = x * scale;
  _want.z = z * scale;
}

/** Takes out of his speed what would carry him into another bot; he slides along it instead. */
function keepOutOfOthers(sim: BotSim, crowd: readonly BotSim[]) {
  // Twice: beside two others the second one must not push him back into the first.
  for (let round = 0; round < 2; round += 1) {
    for (const other of crowd) {
      if (other === sim) continue;
      const dx = other.x - sim.x;
      const dz = other.z - sim.z;
      const distance = Math.hypot(dx, dz);
      if (distance > 2 || distance < 1e-3) continue;
      const most = (distance - BODY_GAP) * CLOSING_RATE;
      const over = (sim.vx * dx + sim.vz * dz) / distance - most;
      if (over <= 0) continue;
      sim.vx -= (dx / distance) * over;
      sim.vz -= (dz / distance) * over;
    }
  }
}

/** Down behind the block. Never for long: an easier bot shows itself longer, it does not hide longer. */
function wait(sim: BotSim, tuning: BotTuning, random: RandomSource) {
  sim.stage = "wait";
  sim.crouch = BOT_PEEK_SPOTS[sim.cover].low || random() < 0.4;
  sim.timer = rand(random, 0.3, 0.8) * Math.min(1, tuning.holdScale);
}

/** Longer frames are split, or a bot would jump back and forth over the spot it heads for. */
const MAX_STEP_S = 1 / 30;

export function stepBotSim(
  sim: BotSim,
  dt: number,
  observerX: number,
  observerZ: number,
  speedScale: number,
  roam: Rect,
  tuning: BotTuning,
  crowd: readonly BotSim[],
  random: RandomSource = gameRandom,
) {
  const total = Math.min(dt, 0.1);
  const steps = Math.ceil(total / MAX_STEP_S);
  for (let i = 0; i < steps; i += 1) {
    stepOnce(sim, total / steps, observerX, observerZ, speedScale, roam, tuning, crowd, random);
  }
}

function stepOnce(
  sim: BotSim,
  step: number,
  observerX: number,
  observerZ: number,
  speedScale: number,
  roam: Rect,
  tuning: BotTuning,
  crowd: readonly BotSim[],
  random: RandomSource,
) {
  if (sim.reactIn >= 0) {
    sim.reactIn -= step;
    if (sim.reactIn < 0) juke(sim, tuning, random);
  }
  let tx = observerX - sim.x;
  let tz = observerZ - sim.z;
  const tl = Math.hypot(tx, tz) || 1;
  tx /= tl;
  tz /= tl;

  if (sim.basePattern === "mixed") {
    sim.patternTimer -= step;
    if (sim.patternTimer <= 0) {
      let pattern: ActivePattern;
      do {
        pattern = ACTIVE_PATTERNS[Math.floor(random() * ACTIVE_PATTERNS.length)];
      } while (pattern === sim.pattern);
      startPattern(sim, pattern, rand(random, 0.2, 0.6), random);
    }
  }

  _want.x = 0;
  _want.z = 0;
  sim.faceMove = false;
  sim.timer -= step * speedScale;
  // Others stand where it wants to go and it circles them: somewhere else, then.
  if (sim.hasRoute && sim.timer <= 0) sim.hasRoute = false;

  switch (sim.pattern) {
    case "adad": {
      if (sim.hasRoute) {
        if (followRoute(sim)) {
          sim.hasRoute = false;
          sim.timer = 0;
        }
        break;
      }
      const hidden = botIsHidden(sim.x, sim.z);
      if (hidden) {
        sim.holding = false;
        // Well out into view, or it turns back in the moment it shows.
        sim.timer = tuning.strafeMaxS;
      } else if (sim.timer <= 0) {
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
        // Across the observer's view.
        const ahead = sim.dir * STRAFE_LOOK_AHEAD;
        if (!botCanAim(sim.x - tz * ahead, sim.z + tx * ahead)) {
          sim.dir = -sim.dir;
          // Too little room on the other side as well: strafe somewhere else.
          if (!hasStrafeRoom(sim, -tz * sim.dir, tx * sim.dir)) sim.hasRoute = planRunToOpenSpot(sim, random);
        }
        _want.x = -tz * sim.dir * STRAFE_SPEED;
        _want.z = tx * sim.dir * STRAFE_SPEED;
      }
      break;
    }
    case "runline":
      if (sim.holding) {
        if (sim.timer <= 0) sim.holding = false;
        break;
      }
      if (!sim.hasRoute) sim.hasRoute = planRunToOpenSpot(sim, random);
      if (sim.hasRoute && followRoute(sim)) {
        sim.hasRoute = false;
        sim.holding = true;
        sim.timer = rand(random, 0.4, 1.2) * tuning.holdScale;
      }
      break;
    case "peek":
      stepPeek(sim, tuning, crowd, random);
      break;
  }

  keepApart(sim, crowd);

  // Velocity toward the wanted one (snappy, like a player's ground accel).
  const ex = _want.x * speedScale - sim.vx;
  const ez = _want.z * speedScale - sim.vz;
  const el = Math.hypot(ex, ez);
  const change = el > 0 ? Math.min(1, (ACCEL * speedScale * step) / el) : 0;
  sim.vx += ex * change;
  sim.vz += ez * change;
  keepOutOfOthers(sim, crowd);
  sim.x = Math.min(roam.maxX, Math.max(roam.minX, sim.x + sim.vx * step));
  sim.z = Math.min(roam.maxZ, Math.max(roam.minZ, sim.z + sim.vz * step));
  keepBotOut(sim);
  sim.speed = Math.hypot(sim.vx, sim.vz);

  const targetYaw = sim.faceMove && sim.speed > 1
    ? yawFacing(sim.vx, sim.vz)
    : yawFacing(tx, tz);
  const diff = wrapAngle(targetYaw - sim.yaw);
  const maxTurn = TURN_RATE * step;
  sim.yaw = wrapAngle(sim.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
}
