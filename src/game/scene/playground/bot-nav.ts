import { BOT_ARENA, BOT_ARENA_COVER, BOT_PAD, type BotCover, fromBotPad, type Rect } from "./layout";

/**
 * Where bots can stand and how they get there. The arena's cover blocks, grown
 * by the bot's body, are the obstacles: the same boxes that are drawn and that
 * stop bullets and the player. Routes go from block corner to block corner
 * (a shortest path over the corners that see each other, worked out once).
 */

/** Half the width of a standing bot with its elbows out. */
const BODY_RADIUS = 0.5;
/** A bot facing the pad holds its muzzle this far ahead of its middle. */
const MUZZLE_REACH = 1.05;
/** Height of the player's eyes on the pad, and of a standing bot's head. */
const EYE_HEIGHT = 1.4;
/** A low block may hide this much of a bot that stands "in the open" (its shins). */
const OPEN_MAX_HIDDEN = 0.6;
/** Route corners sit this much outside the grown blocks. */
const CORNER_GAP = 0.05;

type Obstacle = { body: Rect; tight: Rect; height: number };

function grow(rect: Rect, by: number): Rect {
  return { minX: rect.minX - by, maxX: rect.maxX + by, minZ: rect.minZ - by, maxZ: rect.maxZ + by };
}

const OBSTACLES: readonly Obstacle[] = BOT_ARENA_COVER.flatMap((cover) => cover.volumes).map(({ center, size }) => {
  const tight: Rect = {
    minX: center[0] - size[0] / 2,
    maxX: center[0] + size[0] / 2,
    minZ: center[2] - size[2] / 2,
    maxZ: center[2] + size[2] / 2,
  };
  return { tight, body: grow(tight, BODY_RADIUS), height: center[1] + size[1] / 2 };
});

function inside(rect: Rect, x: number, z: number) {
  return x > rect.minX && x < rect.maxX && z > rect.minZ && z < rect.maxZ;
}

/** How far along a to b (0..1) the line enters the rect; -1 when it misses it. */
function enters(rect: Rect, ax: number, az: number, bx: number, bz: number) {
  let from = 0;
  let to = 1;
  const dx = bx - ax;
  const dz = bz - az;
  if (Math.abs(dx) < 1e-9) {
    if (ax <= rect.minX || ax >= rect.maxX) return -1;
  } else {
    const p = (rect.minX - ax) / dx;
    const q = (rect.maxX - ax) / dx;
    from = Math.max(from, Math.min(p, q));
    to = Math.min(to, Math.max(p, q));
  }
  if (Math.abs(dz) < 1e-9) {
    if (az <= rect.minZ || az >= rect.maxZ) return -1;
  } else {
    const p = (rect.minZ - az) / dz;
    const q = (rect.maxZ - az) / dz;
    from = Math.max(from, Math.min(p, q));
    to = Math.min(to, Math.max(p, q));
  }
  return from < to - 1e-9 ? from : -1;
}

/** Whether a bot's body fits here, inside the roam area and clear of every block. */
export function botFits(x: number, z: number) {
  if (!inside(BOT_ARENA.roam, x, z)) return false;
  for (const obstacle of OBSTACLES) if (inside(obstacle.body, x, z)) return false;
  return true;
}

/** Whether a bot can stand here facing the pad without its gun in a block. */
export function botCanAim(x: number, z: number) {
  if (!botFits(x, z)) return false;
  const dx = BOT_PAD[0] - x;
  const dz = BOT_PAD[1] - z;
  const reach = MUZZLE_REACH / Math.hypot(dx, dz);
  for (const obstacle of OBSTACLES) {
    if (enters(obstacle.tight, x, z, x + dx * reach, z + dz * reach) >= 0) return false;
  }
  return true;
}

/** Height up to which blocks hide a bot at (x, z) from the player on the pad. */
export function hiddenHeight(x: number, z: number) {
  let hidden = 0;
  for (const obstacle of OBSTACLES) {
    const t = enters(obstacle.tight, BOT_PAD[0], BOT_PAD[1], x, z);
    if (t > 0) hidden = Math.max(hidden, EYE_HEIGHT + (obstacle.height - EYE_HEIGHT) / t);
  }
  return hidden;
}

/** Whether even the head of a standing bot is hidden from the pad. */
export function botIsHidden(x: number, z: number) {
  return hiddenHeight(x, z) > EYE_HEIGHT;
}

/** A spot to stand and move about in full view of the pad. */
export function botIsOpen(x: number, z: number) {
  return botCanAim(x, z) && hiddenHeight(x, z) < OPEN_MAX_HIDDEN;
}

/** Pushes a body out of any block it has run into; the velocity into the block is lost. */
export function keepBotOut(body: { x: number; z: number; vx: number; vz: number }) {
  for (const { body: rect } of OBSTACLES) {
    if (!inside(rect, body.x, body.z)) continue;
    const west = body.x - rect.minX;
    const east = rect.maxX - body.x;
    const north = body.z - rect.minZ;
    const south = rect.maxZ - body.z;
    const least = Math.min(west, east, north, south);
    if (least === west || least === east) {
      body.x = least === west ? rect.minX : rect.maxX;
      body.vx = 0;
    } else {
      body.z = least === north ? rect.minZ : rect.maxZ;
      body.vz = 0;
    }
  }
}

// ── Routes ───────────────────────────────────────────────────

/** Whether a bot can walk straight from a to b without running into a block. */
export function botLineIsClear(ax: number, az: number, bx: number, bz: number) {
  for (const obstacle of OBSTACLES) if (enters(obstacle.body, ax, az, bx, bz) >= 0) return false;
  return true;
}

const CORNERS: ReadonlyArray<readonly [number, number]> = OBSTACLES.flatMap(({ body }) => {
  const { minX, maxX, minZ, maxZ } = grow(body, CORNER_GAP);
  return [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]] as const;
}).filter(([x, z]) => botFits(x, z));

/** Distance between two corners in a straight clear line, otherwise Infinity. */
const CORNER_LINKS = CORNERS.map(([ax, az]) =>
  Float64Array.from(CORNERS, ([bx, bz]) => (botLineIsClear(ax, az, bx, bz) ? Math.hypot(bx - ax, bz - az) : Infinity))
);

const MAX_ROUTE_POINTS = 12;

/** Points still to walk to, in order; the last is the goal. Reused, never reallocated. */
export type BotRoute = { x: Float64Array; z: Float64Array; count: number; next: number };

export function createBotRoute(): BotRoute {
  return { x: new Float64Array(MAX_ROUTE_POINTS), z: new Float64Array(MAX_ROUTE_POINTS), count: 0, next: 0 };
}

const _cost = new Float64Array(CORNERS.length);
const _toGoal = new Float64Array(CORNERS.length);
const _after = new Int16Array(CORNERS.length);
const _done = new Uint8Array(CORNERS.length);

/** Writes the shortest way from (x, z) to the goal round the blocks. */
export function planBotRoute(route: BotRoute, x: number, z: number, goalX: number, goalZ: number) {
  route.next = 0;
  route.count = 0;
  if (!botLineIsClear(x, z, goalX, goalZ)) {
    // Dijkstra from the goal, so that following `_after` walks towards it.
    for (let i = 0; i < CORNERS.length; i += 1) {
      const [cx, cz] = CORNERS[i];
      _done[i] = 0;
      _after[i] = -1;
      _toGoal[i] = botLineIsClear(cx, cz, goalX, goalZ) ? Math.hypot(goalX - cx, goalZ - cz) : Infinity;
      _cost[i] = _toGoal[i];
    }
    for (;;) {
      let nearest = -1;
      for (let i = 0; i < CORNERS.length; i += 1) {
        if (!_done[i] && _cost[i] < Infinity && (nearest < 0 || _cost[i] < _cost[nearest])) nearest = i;
      }
      if (nearest < 0) break;
      _done[nearest] = 1;
      for (let i = 0; i < CORNERS.length; i += 1) {
        const cost = _cost[nearest] + CORNER_LINKS[nearest][i];
        if (cost < _cost[i]) {
          _cost[i] = cost;
          _after[i] = nearest;
        }
      }
    }
    let corner = -1;
    let best = Infinity;
    for (let i = 0; i < CORNERS.length; i += 1) {
      const [cx, cz] = CORNERS[i];
      const cost = _cost[i] + Math.hypot(cx - x, cz - z);
      if (cost < best && botLineIsClear(x, z, cx, cz)) {
        best = cost;
        corner = i;
      }
    }
    while (corner >= 0 && route.count < MAX_ROUTE_POINTS - 1) {
      route.x[route.count] = CORNERS[corner][0];
      route.z[route.count] = CORNERS[corner][1];
      route.count += 1;
      corner = _after[corner];
    }
  }
  route.x[route.count] = goalX;
  route.z[route.count] = goalZ;
  route.count += 1;
}

// ── Places to peek from ──────────────────────────────────────

/** How far inside the block's shadow a bot waits, and how far it steps out of it. */
const HIDE_MARGIN = 0.55;
export const PEEK_OUT_MIN = 0.35;
export const PEEK_OUT_MAX = 0.95;

export type BotPeekSpot = {
  /** Low cover is peeked by standing up, the others by stepping out sideways. */
  low: boolean;
  /** Sides it can be peeked from: -1 left, 1 right as seen from the pad. */
  sides: readonly number[];
  /** Waiting place for the left and right side, and the edge of the view there. */
  hideX: readonly [number, number];
  hideZ: readonly [number, number];
  edgeX: readonly [number, number];
  edgeZ: readonly [number, number];
  /** Unit step to the right as seen from the pad. */
  rightX: number;
  rightZ: number;
};

function peekSpot({ kind, front, leg }: BotCover): BotPeekSpot {
  const ahead = front.ahead + front.depth + MUZZLE_REACH;
  const low = kind === "low";
  const places = [-1, 1].map((side) => {
    const end = front.right + (side * front.width) / 2;
    // The line from the pad past the outermost of the block's two corners on this side.
    const edge = side * Math.max((side * end * ahead) / front.ahead, (side * end * ahead) / (front.ahead + front.depth));
    return { edge: fromBotPad(ahead, edge), hide: fromBotPad(ahead, low ? end - side * BODY_RADIUS : edge - side * HIDE_MARGIN) };
  });
  const [originX, originZ] = fromBotPad(0, 0);
  const [rightX, rightZ] = fromBotPad(0, 1);
  return {
    low,
    sides: leg ? [-leg] : [-1, 1],
    hideX: [places[0].hide[0], places[1].hide[0]],
    hideZ: [places[0].hide[1], places[1].hide[1]],
    edgeX: [places[0].edge[0], places[1].edge[0]],
    edgeZ: [places[0].edge[1], places[1].edge[1]],
    rightX: rightX - originX,
    rightZ: rightZ - originZ,
  };
}

/** One per cover block, in the order of BOT_ARENA_COVER. */
export const BOT_PEEK_SPOTS: readonly BotPeekSpot[] = BOT_ARENA_COVER.map(peekSpot);
