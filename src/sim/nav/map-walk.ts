import type { RandomSource } from "../contracts";
import type { MoveWorld } from "../movement/world";
import { buildNavGrid, distancesTo, glideHeight, headingFor, type Heading, isStraight, type NavField, type NavGrid, NAV_STEP, nodeIn, nodeNear } from "./nav-grid";

/**
 * Bots that walk a whole map: from one named place to another down the fields of
 * nav-grid.ts, round corners, up and down steps. At a goal one stops for a moment
 * and looks where it goes next, or at the player if it sees him. A hit makes it
 * step from side to side before it runs on. They never shoot. Plain state stepped
 * each frame; nothing here makes an object per frame.
 */

export type WalkArena = {
  world: MoveWorld;
  nav: NavGrid;
  goals: readonly NavField[];
  /** Where they come back. */
  spawns: readonly { x: number; y: number; z: number }[];
};

/** Works out grid and fields, about 50 ms: behind the menu, not in play. */
export function createWalkArena(
  world: MoveWorld,
  goals: readonly (readonly [number, number, number])[],
  spawns: WalkArena["spawns"],
): WalkArena {
  const nav = buildNavGrid(world);
  return { world, nav, spawns, goals: goals.map(([x, y, z]) => distancesTo(nav, nodeNear(nav, x, y, z))) };
}

export type Walker = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  crouch: boolean;
  /** Runs where it looks; otherwise it holds its gun on what it looks at. */
  faceMove: boolean;
  speed: number;
  mind: WalkMind;
};

/** What a walker is about. */
export type WalkMind = {
  goal: number;
  /** Seconds it still stands. */
  wait: number;
  /** Where it looks while it stands and sees nobody. */
  lookYaw: number;
  look: number;
  /** Where it heads for, and when it looks for a new heading. */
  toX: number;
  toZ: number;
  plan: number;
  /** Sees the player, asked a few times a second. */
  sees: boolean;
  ask: number;
  /** Seconds until it answers a hit (below 0: none), side steps left, and the one it is in. */
  react: number;
  dodges: number;
  dodge: number;
  side: number;
  /** How long it has got nowhere. */
  held: number;
};

export type WalkTuning = {
  /** Of the running speed. */
  speed: number;
  /** Of every stop. */
  hold: number;
  reactS: number;
  /** One side step takes this long. */
  dodgeMinS: number;
  dodgeMaxS: number;
};

const RUN_SPEED = 5.4;
const DODGE_SPEED = 4.2;
/** The feet go up and down no faster than this, m/s. */
const RISE_SPEED = 3;
const ACCEL = 30;
const TURN_RATE = 9;
/** Cells of the field it looks ahead: 8 m. */
const LOOK_AHEAD = 16;
const PLAN_S = 0.15;
const ASK_S = 0.2;
/** It has arrived when the way left is this short. */
const ARRIVED = 0.8;
const STOP_MIN_S = 0.6;
const STOP_MAX_S = 2.2;
/** They start to go round each other here, and never come nearer than the second. */
const PASSING_GAP = 1.3;
const BODY_GAP = 0.6;
const CLOSING_RATE = 9;
const SIGHT_M = 45;
const EYE_Y = 1.55;
const CHEST_Y = 1.3;
/** Held up for this long it goes somewhere else. */
const GIVE_UP_S = 1.2;
const MAX_STEP_S = 1 / 30;

const between = (random: RandomSource, from: number, to: number) => from + random() * (to - from);
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export const createWalkMind = (): WalkMind => ({
  goal: 0, wait: 0, lookYaw: 0, look: 0, toX: 0, toZ: 0, plan: 0, sees: false, ask: 0, react: -1, dodges: 0, dodge: 0, side: 1, held: 0,
});

/** Whether nothing stands between two points. */
export function isInSight(world: MoveWorld, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const { boxes } = world;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    let from = 0;
    let to = 1;
    for (let axis = 0; axis < 3 && from < to; axis += 1) {
      const start = axis === 0 ? ax : axis === 1 ? ay : az;
      const way = axis === 0 ? dx : axis === 1 ? dy : dz;
      const low = axis === 0 ? box.minX : axis === 1 ? box.minY : box.minZ;
      const high = axis === 0 ? box.maxX : axis === 1 ? box.maxY : box.maxZ;
      if (Math.abs(way) < 1e-9) {
        if (start <= low || start >= high) to = -1;
        continue;
      }
      const a = (low - start) / way;
      const b = (high - start) / way;
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    }
    if (from < to) return false;
  }
  return true;
}

function chooseGoal(arena: WalkArena, walker: Walker, crowd: readonly Walker[], random: RandomSource) {
  const { mind } = walker;
  const node = nodeNear(arena.nav, walker.x, walker.y, walker.z);
  const count = arena.goals.length;
  let goal = mind.goal;
  // Not the one it is at, and rather one nobody else is on the way to: so they stay spread over the map.
  for (let i = 0; i < 12; i += 1) {
    goal = Math.floor(random() * count);
    const left = node < 0 ? Infinity : arena.goals[goal][node];
    if (goal === mind.goal || left < 6 || left === Infinity) continue;
    let taken = false;
    for (const other of crowd) if (other !== walker && other.mind.goal === goal) taken = true;
    if (!taken) break;
  }
  mind.goal = goal;
  mind.plan = 0;
  mind.held = 0;
}

/** Puts a walker somewhere new, with everything it was about forgotten. */
export function placeWalker(
  arena: WalkArena, walker: Walker, x: number, y: number, z: number, yaw: number, crowd: readonly Walker[], random: RandomSource,
) {
  Object.assign(walker.mind, createWalkMind());
  walker.x = walker.mind.toX = x;
  walker.y = y;
  walker.z = walker.mind.toZ = z;
  walker.vx = walker.vz = walker.speed = 0;
  walker.yaw = walker.mind.lookYaw = yaw;
  walker.crouch = walker.faceMove = false;
  walker.mind.wait = between(random, 0.2, 1);
  chooseGoal(arena, walker, crowd, random);
}

/** Where a fallen one comes back: far from the player and out of his sight, on a place that is free. */
export function pickWalkSpawn(
  arena: WalkArena, crowd: readonly Walker[], playerX: number, playerEyeY: number, playerZ: number, random: RandomSource,
): number {
  const { spawns, world } = arena;
  let best = 0;
  let most = -Infinity;
  for (let i = 0; i < spawns.length; i += 1) {
    const { x, y, z } = spawns[i];
    let worth = Math.hypot(x - playerX, z - playerZ) + random() * 8;
    if (isInSight(world, playerX, playerEyeY, playerZ, x, y + CHEST_Y, z)) worth -= 200;
    for (const other of crowd) if (Math.hypot(other.x - x, other.z - z) < 1.5) worth -= 100;
    if (worth > most) {
      most = worth;
      best = i;
    }
  }
  return best;
}

/** It took a hit: after its reaction time it steps aside. */
export function notifyWalkerHit({ mind }: Walker, tuning: WalkTuning) {
  if (mind.react < 0) mind.react = tuning.reactS;
}

/** The speed it wants, written by the parts below. */
const want = { x: 0, z: 0 };
const heading: Heading = { x: 0, z: 0, left: 0 };

/** Others are passed on the right, and nobody walks into them. */
function keepApart(walker: Walker, crowd: readonly Walker[]) {
  const speed = Math.hypot(want.x, want.z);
  if (speed === 0) return;
  for (const other of crowd) {
    if (other === walker || Math.abs(other.y - walker.y) > 1.5) continue;
    const dx = walker.x - other.x;
    const dz = walker.z - other.z;
    const distance = Math.hypot(dx, dz);
    if (distance >= PASSING_GAP || distance < 1e-3) continue;
    const push = (speed * (1 - distance / PASSING_GAP)) / distance;
    want.x += (dx - dz) * push;
    want.z += (dz + dx) * push;
  }
  const now = Math.hypot(want.x, want.z);
  if (now < 1e-3) return;
  want.x *= speed / now;
  want.z *= speed / now;
}

function keepOutOfOthers(walker: Walker, crowd: readonly Walker[]) {
  for (const other of crowd) {
    if (other === walker || Math.abs(other.y - walker.y) > 1.5) continue;
    const dx = other.x - walker.x;
    const dz = other.z - walker.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 2 || distance < 1e-3) continue;
    const over = (walker.vx * dx + walker.vz * dz) / distance - (distance - BODY_GAP) * CLOSING_RATE;
    if (over <= 0) continue;
    walker.vx -= (dx / distance) * over;
    walker.vz -= (dz / distance) * over;
  }
}

/** Goes there if it is not more than a step up or down; its feet follow at the end of the frame. */
function tryStep({ nav }: WalkArena, walker: Walker, x: number, z: number): boolean {
  const from = nodeNear(nav, walker.x, walker.y, walker.z);
  if (from < 0 || nodeIn(nav, x, nav.y[from], z, NAV_STEP) < 0) return false;
  walker.x = x;
  walker.z = z;
  return true;
}

function stepOnce(
  arena: WalkArena, walker: Walker, dt: number, playerX: number, playerEyeY: number, playerZ: number,
  tuning: WalkTuning, crowd: readonly Walker[], random: RandomSource,
) {
  const { nav, world, goals } = arena;
  const { mind } = walker;
  const toPlayerX = playerX - walker.x;
  const toPlayerZ = playerZ - walker.z;
  const distance = Math.hypot(toPlayerX, toPlayerZ) || 1;

  mind.ask -= dt;
  if (mind.ask <= 0) {
    mind.ask = ASK_S;
    mind.sees = distance < SIGHT_M && isInSight(world, walker.x, walker.y + EYE_Y, walker.z, playerX, playerEyeY, playerZ);
  }
  if (mind.react >= 0) {
    mind.react -= dt;
    if (mind.react < 0) {
      mind.dodges = 2 + Math.floor(random() * 2);
      mind.dodge = 0;
      mind.side = random() < 0.5 ? -1 : 1;
      mind.wait = 0;
      walker.crouch = false;
    }
  }

  want.x = want.z = 0;
  walker.faceMove = false;
  if (mind.dodges > 0) {
    // From side to side as the player sees it.
    mind.dodge -= dt;
    if (mind.dodge <= 0) {
      mind.dodges -= 1;
      mind.side = -mind.side;
      mind.dodge = between(random, tuning.dodgeMinS, tuning.dodgeMaxS);
      if (mind.dodges === 0) chooseGoal(arena, walker, crowd, random);
    }
    const acrossX = (-toPlayerZ / distance) * mind.side;
    const acrossZ = (toPlayerX / distance) * mind.side;
    if (!isStraight(nav, walker.x, walker.y, walker.z, walker.x + acrossX * 0.8, walker.z + acrossZ * 0.8)) mind.side = -mind.side;
    else {
      want.x = acrossX * DODGE_SPEED;
      want.z = acrossZ * DODGE_SPEED;
    }
  } else if (mind.wait > 0) {
    mind.wait -= dt;
    mind.look -= dt;
    if (mind.look <= 0) {
      // Where it goes next, then a look to either side of it.
      mind.look = between(random, 0.5, 1.1);
      if (headingFor(nav, goals[mind.goal], walker.x, walker.y, walker.z, LOOK_AHEAD, heading)) {
        mind.lookYaw = yawTo(heading.x - walker.x, heading.z - walker.z) + (random() - 0.5) * 1.6;
      }
    }
    if (mind.wait <= 0) walker.crouch = false;
  } else {
    walker.faceMove = true;
    mind.plan -= dt;
    if (mind.plan <= 0) {
      mind.plan = PLAN_S;
      const found = headingFor(nav, goals[mind.goal], walker.x, walker.y, walker.z, LOOK_AHEAD, heading);
      if (!found || heading.left === Infinity) chooseGoal(arena, walker, crowd, random);
      else if (heading.left < ARRIVED) {
        chooseGoal(arena, walker, crowd, random);
        mind.wait = between(random, STOP_MIN_S, STOP_MAX_S) * tuning.hold;
        mind.look = 0;
        walker.crouch = random() < 0.25;
      } else {
        mind.toX = heading.x;
        mind.toZ = heading.z;
      }
    }
    if (mind.wait <= 0) {
      const dx = mind.toX - walker.x;
      const dz = mind.toZ - walker.z;
      const gap = Math.hypot(dx, dz);
      if (gap > 0.05) {
        want.x = (dx / gap) * RUN_SPEED;
        want.z = (dz / gap) * RUN_SPEED;
      }
    }
  }
  keepApart(walker, crowd);

  const ex = want.x * tuning.speed - walker.vx;
  const ez = want.z * tuning.speed - walker.vz;
  const gap = Math.hypot(ex, ez);
  const change = gap > 0 ? Math.min(1, (ACCEL * tuning.speed * dt) / gap) : 0;
  walker.vx += ex * change;
  walker.vz += ez * change;
  keepOutOfOthers(walker, crowd);

  const wasX = walker.x;
  const wasZ = walker.z;
  const { vx, vz } = walker;
  const pace = Math.hypot(vx, vz);
  // Straight on; else along the wall; else to the middle of its own cell, where every way is open.
  if (
    !tryStep(arena, walker, wasX + vx * dt, wasZ + vz * dt) &&
    !(Math.abs(vx) > 0.3 && tryStep(arena, walker, wasX + Math.sign(vx) * pace * 0.7 * dt, wasZ)) &&
    !(Math.abs(vz) > 0.3 && tryStep(arena, walker, wasX, wasZ + Math.sign(vz) * pace * 0.7 * dt))
  ) {
    const node = nodeNear(nav, wasX, walker.y, wasZ);
    if (node >= 0) {
      const share = Math.min(1, dt * 6);
      walker.x += (nav.x[node] - wasX) * share;
      walker.z += (nav.z[node] - wasZ) * share;
    }
  }
  // Beside the foot of steps the ground changes at once; the body does not.
  const rise = glideHeight(nav, walker.x, walker.y, walker.z) - walker.y;
  walker.y += Math.max(-RISE_SPEED * dt, Math.min(RISE_SPEED * dt, rise));
  walker.vx = (walker.x - wasX) / dt;
  walker.vz = (walker.z - wasZ) / dt;
  walker.speed = Math.hypot(walker.vx, walker.vz);
  mind.held = walker.faceMove && mind.wait <= 0 && walker.speed < 1 ? mind.held + dt : 0;
  if (mind.held > GIVE_UP_S) chooseGoal(arena, walker, crowd, random);

  const yaw = walker.faceMove && walker.speed > 1
    ? yawTo(walker.vx, walker.vz)
    : mind.sees || mind.dodges > 0 ? yawTo(toPlayerX, toPlayerZ) : mind.lookYaw;
  const turn = wrap(yaw - walker.yaw);
  walker.yaw = wrap(walker.yaw + Math.max(-TURN_RATE * dt, Math.min(TURN_RATE * dt, turn)));
}

/** One frame of one walker. Longer frames are split, or it would jump over the place it heads for. */
export function stepWalker(
  arena: WalkArena, walker: Walker, dt: number, playerX: number, playerEyeY: number, playerZ: number,
  tuning: WalkTuning, crowd: readonly Walker[], random: RandomSource,
) {
  const total = Math.min(dt, 0.1);
  const steps = Math.ceil(total / MAX_STEP_S);
  for (let i = 0; i < steps; i += 1) stepOnce(arena, walker, total / steps, playerX, playerEyeY, playerZ, tuning, crowd, random);
}

