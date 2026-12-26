import { type MoveWorld, rampHeight, standable } from "../movement/world";

/**
 * Where a walker on foot can go on a map, also one with floors over each other:
 * a grid of half metres with a place (node) for every height one can stand at,
 * and for each goal one field, the metres on foot to it from everywhere. A
 * walker goes where the number falls. Worked out once per map, then only read:
 * nothing here makes an object while it is asked.
 */

export const NAV_CELL = 0.5;
/** Half a body and a bit of air. */
const ROOM = 0.45;
/** The highest step a walker takes. */
export const NAV_STEP = 0.32;
const HEIGHT = 1.8;
/** A place this much higher or lower is on another level. */
const LEVEL = 0.7;

export type NavGrid = {
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  /** Per node. */
  count: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** The first node of each cell; those of one cell follow each other. */
  first: Int32Array;
  /** Eight neighbours of each node, in the order of DIRECTIONS; -1 for none. */
  links: Int32Array;
};
export type NavField = Float32Array;

/** The straight ones first. The opposite of a direction is beside it: 0 and 1, 2 and 3. */
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

const holds = (r: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) =>
  x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;

/** All heights one can stand at here, the highest first. Of two within a step only the upper one: that is where he stands. */
function heightsAt(world: MoveWorld, x: number, z: number): number[] {
  const heights: number[] = [];
  let floor = -Infinity;
  for (const it of world.floors) if (holds(it, x, z)) floor = Math.max(floor, it.y);
  if (floor > -Infinity) heights.push(floor);
  for (const ramp of world.ramps) if (holds(ramp, x, z)) heights.push(rampHeight(ramp, x, z));
  // Also a closed one: nobody climbs its sides, but its top may lie level with a floor beside it.
  for (const box of world.boxes) if (standable(box) && holds(box, x, z)) heights.push(box.maxY);
  heights.sort((a, b) => b - a);
  return heights.filter((y, i) => i === 0 || heights[i - 1] - y > NAV_STEP);
}

function hasRoom(world: MoveWorld, x: number, y: number, z: number): boolean {
  for (const box of world.boxes) {
    if (box.minY >= y + HEIGHT || box.maxY <= y + NAV_STEP) continue;
    const dx = Math.max(box.minX - x, 0, x - box.maxX);
    const dz = Math.max(box.minZ - z, 0, z - box.maxZ);
    if (dx * dx + dz * dz < ROOM * ROOM) return false;
  }
  for (const ramp of world.ramps) if (holds(ramp, x, z) && rampHeight(ramp, x, z) > y + NAV_STEP) return false;
  const { bounds } = world;
  return !bounds || (x > bounds.minX + ROOM && x < bounds.maxX - ROOM && z > bounds.minZ + ROOM && z < bounds.maxZ - ROOM);
}

export function buildNavGrid(world: MoveWorld): NavGrid {
  const { bounds } = world;
  if (!bounds) throw new Error("A grid needs a map with an edge.");
  const cols = Math.round((bounds.maxX - bounds.minX) / NAV_CELL);
  const rows = Math.round((bounds.maxZ - bounds.minZ) / NAV_CELL);
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const first = new Int32Array(cols * rows + 1);
  for (let cell = 0; cell < cols * rows; cell += 1) {
    first[cell] = xs.length;
    const x = bounds.minX + ((cell % cols) + 0.5) * NAV_CELL;
    const z = bounds.minZ + (Math.floor(cell / cols) + 0.5) * NAV_CELL;
    for (const y of heightsAt(world, x, z)) {
      if (!hasRoom(world, x, y, z)) continue;
      xs.push(x);
      ys.push(y);
      zs.push(z);
    }
  }
  first[cols * rows] = xs.length;

  const count = xs.length;
  const links = new Int32Array(count * 8).fill(-1);
  for (let cell = 0; cell < cols * rows; cell += 1) {
    for (let node = first[cell]; node < first[cell + 1]; node += 1) {
      DIRECTIONS.forEach(([dx, dz], direction) => {
        const column = (cell % cols) + dx;
        const row = Math.floor(cell / cols) + dz;
        if (column < 0 || row < 0 || column >= cols || row >= rows) return;
        const other = row * cols + column;
        for (let to = first[other]; to < first[other + 1]; to += 1) {
          if (Math.abs(ys[to] - ys[node]) > NAV_STEP) continue;
          links[node * 8 + direction] = to;
          break;
        }
      });
    }
  }
  // No cutting of corners: a way across needs both sides, seen from either end.
  const opposite = [1, 0, 3, 2, 7, 6, 5, 4];
  const across: readonly (readonly [number, number, number])[] = [[4, 0, 2], [5, 0, 3], [6, 1, 2], [7, 1, 3]];
  for (let node = 0; node < count; node += 1) {
    for (const [direction, a, b] of across) {
      if (links[node * 8 + a] < 0 || links[node * 8 + b] < 0) links[node * 8 + direction] = -1;
    }
  }
  for (let link = 0; link < links.length; link += 1) {
    const to = links[link];
    if (to >= 0 && links[to * 8 + opposite[link % 8]] !== Math.floor(link / 8)) links[link] = -1;
  }
  return { minX: bounds.minX, minZ: bounds.minZ, cols, rows, count, x: Float32Array.from(xs), y: Float32Array.from(ys), z: Float32Array.from(zs), first, links };
}

/** The node of the very cell at this place whose height is within `most` of `y`, or -1. */
export function nodeIn(nav: NavGrid, x: number, y: number, z: number, most = LEVEL): number {
  const column = Math.floor((x - nav.minX) / NAV_CELL);
  const row = Math.floor((z - nav.minZ) / NAV_CELL);
  if (column < 0 || row < 0 || column >= nav.cols || row >= nav.rows) return -1;
  const cell = row * nav.cols + column;
  let best = -1;
  let least = most;
  for (let node = nav.first[cell]; node < nav.first[cell + 1]; node += 1) {
    const gap = Math.abs(nav.y[node] - y);
    if (gap <= least) {
      least = gap;
      best = node;
    }
  }
  return best;
}

/** The node nearest to this place on its level, not further than two metres; -1 for none. */
export function nodeNear(nav: NavGrid, x: number, y: number, z: number): number {
  const here = nodeIn(nav, x, y, z);
  if (here >= 0) return here;
  let best = -1;
  let least = Infinity;
  for (let dx = -4; dx <= 4; dx += 1) {
    for (let dz = -4; dz <= 4; dz += 1) {
      const node = nodeIn(nav, x + dx * NAV_CELL, y, z + dz * NAV_CELL);
      if (node < 0) continue;
      const gap = Math.hypot(nav.x[node] - x, nav.z[node] - z, (nav.y[node] - y) * 3);
      if (gap < least) {
        least = gap;
        best = node;
      }
    }
  }
  return best;
}

/** How fine the distances are sorted, metres. */
const GRAIN = 0.05;

/** Metres on foot from every node to the goal; Infinity where there is no way. */
export function distancesTo(nav: NavGrid, goal: number): NavField {
  const field = new Float32Array(nav.count).fill(Infinity);
  if (goal < 0) return field;
  field[goal] = 0;
  const waiting: number[][] = [[goal]];
  for (let near = 0; near < waiting.length; near += 1) {
    const nodes = waiting[near];
    if (!nodes) continue;
    // It may grow while it is read.
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (Math.floor(field[node] / GRAIN) < near) continue;
      for (let direction = 0; direction < 8; direction += 1) {
        const to = nav.links[node * 8 + direction];
        if (to < 0) continue;
        const metres = field[node] + (direction < 4 ? NAV_CELL : NAV_CELL * Math.SQRT2);
        if (metres >= field[to] - 1e-5) continue;
        field[to] = metres;
        (waiting[Math.floor(metres / GRAIN)] ??= []).push(to);
      }
    }
  }
  return field;
}

/**
 * Whether a walker gets straight from one place to another, up and down steps too.
 * Every cell on the line is asked, also one it only clips: a way that is a few
 * millimetres too near to a corner would end there.
 */
export function isStraight(nav: NavGrid, x: number, y: number, z: number, toX: number, toZ: number): boolean {
  const { minX, minZ } = nav;
  const dx = toX - x;
  const dz = toZ - z;
  let column = Math.floor((x - minX) / NAV_CELL);
  let row = Math.floor((z - minZ) / NAV_CELL);
  const toColumn = Math.floor((toX - minX) / NAV_CELL);
  const toRow = Math.floor((toZ - minZ) / NAV_CELL);
  const right = dx > 0 ? 1 : 0;
  const down = dz > 0 ? 1 : 0;
  let height = y;
  for (let left = Math.abs(toColumn - column) + Math.abs(toRow - row); left > 0; left -= 1) {
    /** How much of the way it is to the next column and the next row. */
    const across = column === toColumn ? Infinity : ((column + right) * NAV_CELL + minX - x) / dx;
    const along = row === toRow ? Infinity : ((row + down) * NAV_CELL + minZ - z) / dz;
    if (across < along) column += right * 2 - 1;
    else row += down * 2 - 1;
    const node = nodeIn(nav, minX + (column + 0.5) * NAV_CELL, height, minZ + (row + 0.5) * NAV_CELL, NAV_STEP);
    if (node < 0) return false;
    height = nav.y[node];
  }
  return true;
}

/** Where to head for, and how far it is to the goal. Used again. */
export type Heading = { x: number; z: number; left: number };

/** The farthest place down the field, `cells` steps at most, that can be walked to straight. */
export function headingFor(nav: NavGrid, field: NavField, x: number, y: number, z: number, cells: number, out: Heading): boolean {
  let node = nodeNear(nav, x, y, z);
  if (node < 0) return false;
  out.left = field[node];
  out.x = nav.x[node];
  out.z = nav.z[node];
  const height = nav.y[node];
  for (let i = 0; i < cells; i += 1) {
    let next = -1;
    let least = field[node];
    for (let direction = 0; direction < 8; direction += 1) {
      const to = nav.links[node * 8 + direction];
      if (to >= 0 && field[to] < least) {
        least = field[to];
        next = to;
      }
    }
    if (next < 0) break;
    node = next;
    // The first step is always his: he may stand off the middle of his own cell.
    if (i > 0 && !isStraight(nav, x, height, z, nav.x[node], nav.z[node])) break;
    out.x = nav.x[node];
    out.z = nav.z[node];
  }
  return true;
}

/** The height of the ground under a walker as a slope from step to step, so he glides over them. `y`: where he was. */
export function glideHeight(nav: NavGrid, x: number, y: number, z: number): number {
  const own = nodeIn(nav, x, y, z);
  if (own < 0) return y;
  const column = (x - nav.minX) / NAV_CELL - 0.5;
  const row = (z - nav.minZ) / NAV_CELL - 0.5;
  const left = Math.floor(column);
  const top = Math.floor(row);
  let height = 0;
  for (let i = 0; i < 4; i += 1) {
    const dx = i % 2;
    const dz = i >> 1;
    const node = nodeIn(nav, nav.minX + (left + dx + 0.5) * NAV_CELL, nav.y[own], nav.minZ + (top + dz + 0.5) * NAV_CELL, NAV_STEP);
    height += (dx ? column - left : 1 - column + left) * (dz ? row - top : 1 - row + top) * nav.y[node < 0 ? own : node];
  }
  return height;
}
