import { MOVE } from "./tuning";

/**
 * What the body can touch, as plain numbers: boxes, ramps, floors, round
 * blockers, jump pads and the edge of the map. Boxes are named by their index,
 * so the movement state stays plain data. Nothing here makes an object per call.
 */

export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

export type MoveBox = Rect & {
  minY: number;
  maxY: number;
  /** Not climbed, and not gone over when it is higher than 1.1 above the ground. A bounce off it is fine. */
  noClimb?: boolean;
  /** Never gone over without a key (things with a control plate on them). */
  noAutoOver?: boolean;
};

/** A solid wedge: the surface runs from startY at the low end of the axis to endY at the high end. */
export type MoveRamp = Rect & { startY: number; endY: number; axis: "x" | "z" };
export type MoveFloor = Rect & { y: number };
/** Stands from the ground to the sky (a dummy). */
export type MoveCircle = { x: number; z: number; radius: number };
export type MovePad = Rect & { y: number; boostVelocity: number; launchPlanarSpeed?: number };

export type MoveWorld = {
  boxes: readonly MoveBox[];
  ramps: readonly MoveRamp[];
  floors: readonly MoveFloor[];
  pads: readonly MovePad[];
  /** May be replaced at any time: dummies come and go. */
  circles: readonly MoveCircle[];
  /** The middle of the body stays its radius inside this. */
  bounds: Rect | null;
  /** The lowest place with ground. */
  lowest: number;
};

/** The game's own map types fit this by their shape (map-layout.ts, types.ts). */
export type MapSource = {
  blockingVolumes?: readonly {
    center: readonly [number, number, number];
    size: readonly [number, number, number];
    noClimb?: boolean;
    noAutoOver?: boolean;
  }[];
  walkableSurfaces?: readonly (
    | (Rect & { kind: "slab"; y: number })
    | (Rect & { kind: "ramp"; startY: number; endY: number; axis: "x" | "z" })
  )[];
  /** Solid from below the ground to the sky. */
  collisionRects?: readonly Rect[];
  collisionCircles?: readonly MoveCircle[];
  jumpPads?: readonly MovePad[];
  bounds?: Rect | null;
  /** The height of an endless floor, for a map without walkable surfaces. */
  groundLevelY?: number;
};

const SKY = 1000;
const ENDLESS: Rect = { minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity };

const rectOf = ({ minX, maxX, minZ, maxZ }: Rect): Rect => ({ minX, maxX, minZ, maxZ });

/** Makes a world from the map's data; call it once per map, not per frame. */
export function createMoveWorld(source: MapSource): MoveWorld {
  const boxes: MoveBox[] = [];
  for (const { center, size, noClimb, noAutoOver } of source.blockingVolumes ?? []) {
    boxes.push({
      minX: center[0] - size[0] / 2, maxX: center[0] + size[0] / 2,
      minY: center[1] - size[1] / 2, maxY: center[1] + size[1] / 2,
      minZ: center[2] - size[2] / 2, maxZ: center[2] + size[2] / 2,
      noClimb: noClimb ?? false, noAutoOver: noAutoOver ?? false,
    });
  }
  for (const rect of source.collisionRects ?? []) {
    boxes.push({ ...rectOf(rect), minY: -SKY, maxY: SKY, noClimb: true, noAutoOver: true });
  }
  const ramps: MoveRamp[] = [];
  const floors: MoveFloor[] = [];
  for (const surface of source.walkableSurfaces ?? []) {
    if (surface.kind === "slab") floors.push({ ...rectOf(surface), y: surface.y });
    else ramps.push({ ...rectOf(surface), startY: surface.startY, endY: surface.endY, axis: surface.axis });
  }
  if (floors.length + ramps.length === 0) floors.push({ ...ENDLESS, y: source.groundLevelY ?? 0 });
  let lowest = Infinity;
  for (const floor of floors) lowest = Math.min(lowest, floor.y);
  for (const ramp of ramps) lowest = Math.min(lowest, ramp.startY, ramp.endY);
  return {
    boxes, ramps, floors, lowest,
    pads: source.jumpPads ?? [],
    circles: source.collisionCircles ?? [],
    bounds: source.bounds ?? null,
  };
}

// ---- small math ----

export const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));
export const lerp = (from: number, to: number, share: number) => from + (to - from) * share;
export const length = (x: number, z: number) => Math.sqrt(x * x + z * z);

export const inside = (rect: Rect, x: number, z: number) =>
  x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;

/** Distance from a point to a rectangle; inside it, minus the way to the nearest side. */
export function gapTo(rect: Rect, x: number, z: number): number {
  const dx = x - clamp(x, rect.minX, rect.maxX);
  const dz = z - clamp(z, rect.minZ, rect.maxZ);
  if (dx !== 0 || dz !== 0) return length(dx, dz);
  return -Math.min(x - rect.minX, rect.maxX - x, z - rect.minZ, rect.maxZ - z);
}

/** Wide enough to stand on. */
export const standable = (box: MoveBox) =>
  box.maxX - box.minX >= MOVE.topMin && box.maxZ - box.minZ >= MOVE.topMin;

// ---- ground ----

/** Height of a ramp's surface at the place on it nearest to (x, z). */
export function rampHeight(ramp: MoveRamp, x: number, z: number): number {
  const share = ramp.axis === "x"
    ? (clamp(x, ramp.minX, ramp.maxX) - ramp.minX) / (ramp.maxX - ramp.minX)
    : (clamp(z, ramp.minZ, ramp.maxZ) - ramp.minZ) / (ramp.maxZ - ramp.minZ);
  return lerp(ramp.startY, ramp.endY, share);
}

/** Highest ground under (x, z) at most `up` over `y`; -Infinity where there is none. */
export function groundAt(world: MoveWorld, x: number, z: number, y: number, up: number): number {
  const most = y + up;
  let best = -Infinity;
  const { ramps, boxes, floors } = world;
  for (let i = 0; i < floors.length; i += 1) {
    const floor = floors[i];
    if (floor.y > best && floor.y <= most && inside(floor, x, z)) best = floor.y;
  }
  for (let i = 0; i < ramps.length; i += 1) {
    const ramp = ramps[i];
    if (!inside(ramp, x, z)) continue;
    const height = rampHeight(ramp, x, z);
    if (height <= most && height > best) best = height;
  }
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    if (box.maxY > best && box.maxY <= most && inside(box, x, z) && standable(box)) best = box.maxY;
  }
  return best;
}

export function padAt(world: MoveWorld, x: number, z: number, y: number): number {
  const { pads } = world;
  for (let i = 0; i < pads.length; i += 1) {
    if (inside(pads[i], x, z) && Math.abs(y - pads[i].y) < 0.15) return i;
  }
  return -1;
}

// ---- room ----

/** Brushing something by less than this is not being under it. */
const BRUSH = 0.01;

/** The lowest underside over the body whose height is at least `from`; Infinity under the open sky. */
export function ceilingAt(world: MoveWorld, x: number, z: number, from: number): number {
  const { boxes } = world;
  let lowest = Infinity;
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    if (box.minY < from || box.minY >= lowest) continue;
    if (gapTo(box, x, z) < MOVE.radius - BRUSH) lowest = box.minY;
  }
  return lowest;
}

/** A crouched body with its feet at `y` can stand up. */
export const canStand = (world: MoveWorld, x: number, z: number, y: number) =>
  ceilingAt(world, x, z, y + MOVE.low - 0.05) >= y + MOVE.stand - 1e-4;

/** Nothing but `except` is in the way of a body of this height at this place; a step up is not. */
export function isFree(
  world: MoveWorld, x: number, z: number, y: number, height: number, except: number,
): boolean {
  const { boxes, bounds } = world;
  if (bounds && gapTo(bounds, x, z) > -MOVE.radius) return false;
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    if (i === except || box.minY >= y + height - 1e-4) continue;
    if (box.maxY <= y + (standable(box) ? MOVE.stepUp : 0.02)) continue;
    if (gapTo(box, x, z) < MOVE.radius - 0.05) return false;
  }
  return true;
}

// ---- faces ----

/** The face straight ahead, or beside the body. One of each is reused: read it at once. */
export type FaceHit = {
  /** Index of the box, -1 for nothing. */
  box: number;
  /** From the body to the face, and from its middle to the near and far side, along the way. */
  gap: number;
  edge: number;
  far: number;
  /** How straight on: 1 is head-on. */
  cos: number;
  nx: number;
  nz: number;
  width: number;
  /** From the place of the hit to the end of the face the body runs toward. */
  inset: number;
};

const front: FaceHit = { box: -1, gap: 0, edge: 0, far: 0, cos: 1, nx: 0, nz: 0, width: 0, inset: 0 };

/**
 * The nearest box on the middle line of the body along the unit direction
 * (dx, dz), its face within `reach` of the body. The middle line, not the
 * edge: brushing a corner is no hit. `below`: how far under the feet a top may
 * be and still count. `after`: only faces farther along than this.
 */
export function faceAhead(
  world: MoveWorld, x: number, y: number, z: number, dx: number, dz: number, reach: number, below: number,
  after = -Infinity,
): FaceHit {
  const { boxes } = world;
  front.box = -1;
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    if (box.maxY <= y - below || box.minY >= y + MOVE.stand * 0.6) continue;
    let enterX = -Infinity;
    let leaveX = Infinity;
    let enterZ = -Infinity;
    let leaveZ = Infinity;
    if (dx !== 0) {
      enterX = ((dx > 0 ? box.minX : box.maxX) - x) / dx;
      leaveX = ((dx > 0 ? box.maxX : box.minX) - x) / dx;
    } else if (x <= box.minX || x >= box.maxX) continue;
    if (dz !== 0) {
      enterZ = ((dz > 0 ? box.minZ : box.maxZ) - z) / dz;
      leaveZ = ((dz > 0 ? box.maxZ : box.minZ) - z) / dz;
    } else if (z <= box.minZ || z >= box.maxZ) continue;
    const enter = Math.max(enterX, enterZ);
    const leave = Math.min(leaveX, leaveZ);
    if (leave <= enter || leave <= 0 || enter <= after) continue;
    // Already over it: only a thin top at the feet is still to be crossed.
    if (enter < -0.01 && (standable(box) || box.maxY > y + 0.02)) continue;
    const alongX = enterX > enterZ;
    const nx = alongX ? -Math.sign(dx) : 0;
    const nz = alongX ? 0 : -Math.sign(dz);
    const cos = -(dx * nx + dz * nz);
    const gap = enter - MOVE.radius / Math.max(0.3, cos);
    if (gap > reach) continue;
    if (front.box >= 0 && gap >= front.gap) {
      // Of two blocks in one face, one on the other, the upper one counts if nobody fits between.
      const lower = boxes[front.box];
      if (gap > front.gap + 0.01 || box.maxY <= lower.maxY || box.minY - lower.maxY >= MOVE.low) continue;
    }
    front.box = i;
    front.gap = gap;
    front.edge = enter;
    front.far = leave;
    front.cos = cos;
    front.nx = nx;
    front.nz = nz;
    if (alongX) {
      const side = z + dz * enter;
      front.width = box.maxZ - box.minZ;
      front.inset = dz > 0 ? box.maxZ - side : side - box.minZ;
    } else {
      const side = x + dx * enter;
      front.width = box.maxX - box.minX;
      front.inset = dx > 0 ? box.maxX - side : side - box.minX;
    }
  }
  return front;
}

export type WallHit = { box: number; gap: number; nx: number; nz: number; x: number; z: number };

const beside: WallHit = { box: -1, gap: 0, nx: 0, nz: 0, x: 0, z: 0 };

/** The nearest wall the body touches: a face whose top is `wallTop` or more over the feet. */
export function wallBeside(world: MoveWorld, x: number, y: number, z: number): WallHit {
  const { boxes } = world;
  beside.box = -1;
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    if (box.minY > y + 0.3 || box.maxY < y + MOVE.wallTop) continue;
    const atX = clamp(x, box.minX, box.maxX);
    const atZ = clamp(z, box.minZ, box.maxZ);
    const dx = x - atX;
    const dz = z - atZ;
    const distance = length(dx, dz);
    if (distance < 1e-4 || distance - MOVE.radius > MOVE.wallReach) continue;
    if (beside.box >= 0 && distance >= beside.gap + MOVE.radius) continue;
    beside.box = i;
    beside.gap = distance - MOVE.radius;
    beside.nx = dx / distance;
    beside.nz = dz / distance;
    beside.x = atX;
    beside.z = atZ;
  }
  return beside;
}
