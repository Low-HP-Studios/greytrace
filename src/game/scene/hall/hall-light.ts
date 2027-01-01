import { DOORWAY, DOORWAY_WALLS, type Hall, HALL_HEIGHT, LAMPS, lampLines, lampRows, middleOf } from "./halls";

/**
 * How much light a place in a hall gets from its lamps, worked out from their
 * real places while the range loads and kept in a texture (hall-atlas.ts) or at
 * the corners of small things. Every lamp here is a line of light, so its share
 * has a closed form; only beside cover and furniture pieces of the line are
 * looked at one by one, which gives the soft shadows.
 *
 * Four numbers a place: the lamps (1 is the open floor of the big hall), what
 * stays on when they go off, the line of colored light on the walls, and how
 * open the corner is.
 */

export type Vec3 = readonly [number, number, number];
export type Box = { min: Vec3; max: Vec3 };
export type LightAt = [lamps: number, steady: number, accent: number, open: number];
/** Whoever says how much light a place gets: a hall of the range, or a movement map (scene/moves/moves-light.ts). */
export type LightSource = {
  at(p: Vec3, n: Vec3, skip?: Box | null, out?: LightAt): LightAt;
};

/** A line of light along x (axis 0) or z (axis 2). It shines to the side of `way`, a direction across the line. */
export type Line = { axis: 0 | 2; at: Vec3; from: number; to: number; way: Vec3; strength: number; channel: 0 | 1 | 2; shadows?: boolean };

/** Light that comes back from walls and floor, the same everywhere in a hall. */
const BOUNCE = 0.34;
/** Look at a line of lamps in pieces this long where something may stand in its way, and this far. */
const PIECE = 1.25;
const PIECES_REACH = 11;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * What a place `p` that looks along `n` gets from the part of a line between `a` and `b`, measured along it from
 * the place: the integral of cos * cos / r² for a source that shines most straight ahead.
 */
export function fromLine(line: Pick<Line, "axis" | "at" | "way">, p: Vec3, n: Vec3, a: number, b: number): number {
  const { axis, at, way } = line;
  const across = axis === 0 ? 2 : 0;
  const dy = at[1] - p[1];
  const dw = at[across] - p[across];
  const out = -(way[1] * dy + way[across] * dw);
  if (out <= 0) return 0;
  const facing = n[1] * dy + n[across] * dw;
  const along = n[axis];
  if (Math.abs(along) > 0.5) {
    // It looks along the line: only what lies before it counts.
    if (along > 0) a = Math.max(a, 0);
    else b = Math.min(b, 0);
  } else if (facing <= 0) return 0;
  if (b <= a) return 0;
  const q = dy * dy + dw * dw + 0.01;
  const root = Math.sqrt(q);
  const inverse = (s: number) => s / (2 * q * (q + s * s)) + Math.atan(s / root) / (2 * q * root);
  const slope = (s: number) => -1 / (2 * (q + s * s));
  return out * (Math.max(0, facing) * (inverse(b) - inverse(a)) + along * (slope(b) - slope(a)));
}

/** Whether the way from `p` to `q` goes through a box. */
export function isBlocked(p: Vec3, q: Vec3, { min, max }: Box): boolean {
  let from = 0;
  let to = 1;
  for (let axis = 0; axis < 3; axis += 1) {
    const way = q[axis] - p[axis];
    if (Math.abs(way) < 1e-9) {
      if (p[axis] < min[axis] || p[axis] > max[axis]) return false;
      continue;
    }
    const a = (min[axis] - p[axis]) / way;
    const b = (max[axis] - p[axis]) / way;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
    if (from >= to) return false;
  }
  return true;
}

/** Corners get less light: by the metres to the next surface. */
const corner = (metres: number) => 1 - 0.3 * Math.exp(-Math.max(metres, 0) * 1.1) - 0.22 * Math.exp(-Math.max(metres, 0) * 7);

export class HallLight implements LightSource {
  private readonly lines: Line[] = [];
  private readonly near: Box[] = [];
  private readonly unit: number;

  constructor(readonly hall: Hall, private readonly boxes: readonly Box[]) {
    const { minX, maxX, minZ, maxZ } = hall;
    const middle = middleOf(hall);
    const end = LAMPS.firstZ - (lampRows(hall) - 1) * LAMPS.gapZ - LAMPS.length / 2;
    const down: Vec3 = [0, -1, 0];
    const lamp = (x: number): Line => ({
      axis: 2, at: [x, LAMPS.y, 0], from: end, to: LAMPS.firstZ + LAMPS.length / 2, way: down, strength: 1, channel: 0, shadows: true,
    });
    const lamps = lampLines(hall).map(lamp);
    // One is the middle of an endless hall with these lamps.
    this.unit = 1 / Array.from({ length: 40 }, (_, i) => fromLine(lamp((i - 19.5) * LAMPS.gapX), [0, 0, 0], [0, 1, 0], -500, 500))
      .reduce((sum, value) => sum + value, 0);
    this.lines.push(...lamps);
    // A little of it goes up to the roof.
    this.lines.push(...lamps.map((it): Line => ({ ...it, way: [0, 1, 0], strength: 0.1, shadows: false })));
    // Behind the shooter: a strip over the switches, one over the benches, and the window, which stays lit.
    const rear: Omit<Line, "at" | "strength" | "channel"> = { axis: 0, from: minX + 0.6, to: maxX - 0.6, way: [0, -0.8, -0.6] };
    this.lines.push(
      { ...rear, at: [0, 2.62, maxZ - 0.55], way: [0, -0.94, 0.34], strength: 0.5, channel: 0 },
      { ...rear, at: [0, 4.3, maxZ - 0.1], from: middle - 21, to: middle + 21, strength: 0.5, channel: 1 },
      { ...rear, at: [0, 6.3, maxZ - 2.2], way: [0, -1, 0], strength: 1.3, channel: 0, shadows: true },
    );
    // Under the hood of the bullet trap, and up along the pale wall over it.
    const trap: Omit<Line, "at" | "way"> = { axis: 0, from: minX, to: maxX, strength: 0.64, channel: 0 };
    this.lines.push(
      { ...trap, at: [0, 4.3, minZ + 0.75], way: [0, -0.94, -0.34] },
      { ...trap, at: [0, 4.5, minZ + 0.75], way: [0, 0.94, -0.34], strength: 0.3 },
    );
    // Over the pale band of the side walls, and the colored line above the slats.
    for (const [x, side] of [[minX, 1], [maxX, -1]]) {
      this.lines.push({ axis: 2, at: [x + side * 0.42, 2.95, 0], from: minZ, to: maxZ, way: [-side * 0.35, -0.94, 0], strength: 0.2, channel: 0 });
      this.lines.push({ axis: 2, at: [x + side * 0.12, 5.72, 0], from: minZ, to: maxZ, way: [side * 0.7, -0.7, 0], strength: 0.1, channel: 2 });
      this.lines.push({ axis: 2, at: [x + side * 0.12, 5.72, 0], from: minZ, to: maxZ, way: [side * 0.7, 0.7, 0], strength: 0.05, channel: 2 });
    }
    // The frames of the ways through.
    for (const x of DOORWAY_WALLS) {
      if (x < minX - 1 || x > maxX + 1) continue;
      this.lines.push({ axis: 2, at: [x, DOORWAY.height - 0.05, 0], from: DOORWAY.minZ, to: DOORWAY.maxZ, way: down, strength: 0.16, channel: 2 });
    }
  }

  /** Things near enough to `p` to shade it, without the one it is a part of. */
  private gather(p: Vec3, skip: Box | null, reach: number) {
    this.near.length = 0;
    for (const box of this.boxes) {
      if (box === skip) continue;
      if (p[0] < box.min[0] - reach || p[0] > box.max[0] + reach || p[2] < box.min[2] - reach || p[2] > box.max[2] + reach) continue;
      this.near.push(box);
    }
  }

  /** The light at `p` on a surface that looks along `n`, one of the six directions. */
  at(p: Vec3, n: Vec3, skip: Box | null = null, out: LightAt = [0, 0, 0, 1]): LightAt {
    const { minX, maxX, minZ, maxZ } = this.hall;
    this.gather(p, skip, 5);
    const { near } = this;
    const sums = [0, 0, 0];
    for (const line of this.lines) {
      const offset = p[line.axis];
      const from = line.from - offset;
      const to = line.to - offset;
      let light = fromLine(line, p, n, from, to);
      if (light <= 0) continue;
      if (line.shadows && near.length > 0 && Math.abs(line.at[line.axis === 0 ? 2 : 0] - p[line.axis === 0 ? 2 : 0]) < 14) {
        light -= this.lost(line, p, n, Math.max(from, -PIECES_REACH), Math.min(to, PIECES_REACH));
      }
      sums[line.channel] += light * line.strength * this.unit;
    }
    let open = 1;
    if (Math.abs(n[1]) < 0.5) open *= corner(p[1]) * corner(HALL_HEIGHT - p[1]);
    if (Math.abs(n[0]) < 0.5) open *= corner(p[0] - minX) * corner(maxX - p[0]);
    if (Math.abs(n[2]) < 0.5) open *= corner(p[2] - minZ) * corner(maxZ - p[2]);
    for (const { min, max } of near) {
      // Only what stands before the surface.
      const ahead = [0, 1, 2].reduce((most, axis) => most + Math.max(0, n[axis]) * (max[axis] - p[axis]) + Math.max(0, -n[axis]) * (p[axis] - min[axis]), 0);
      if (ahead < 0.02) continue;
      const metres = Math.hypot(...[0, 1, 2].map((axis) => Math.max(min[axis] - p[axis], 0, p[axis] - max[axis])));
      const weight = clamp(ahead / 0.5, 0, 1);
      open *= 1 - weight * (0.42 * Math.exp(-metres * 7) + 0.2 * Math.exp(-metres * 1.7));
    }
    // The pale wall over the trap, lit from its hood, gives the floor before it a glow.
    const trap = Math.exp(-(p[2] - minZ) / 7);
    const bounce = BOUNCE * (0.8 + 0.2 * n[1]) + 0.24 * trap * clamp(0.6 - n[2], 0, 1);
    out[0] = (sums[0] + bounce) * open;
    out[1] = (sums[1] + 0.05) * open;
    out[2] = sums[2] * open;
    out[3] = open;
    return out;
  }

  /** What of a line the things beside `p` keep away. */
  private lost(line: Line, p: Vec3, n: Vec3, from: number, to: number): number {
    if (to <= from) return 0;
    const pieces = Math.ceil((to - from) / PIECE);
    const step = (to - from) / pieces;
    const lamp: [number, number, number] = [...line.at];
    let lost = 0;
    for (let i = 0; i < pieces; i += 1) {
      const a = from + i * step;
      lamp[line.axis] = p[line.axis] + a + step / 2;
      for (const box of this.near) {
        if (!isBlocked(p, lamp, box)) continue;
        lost += fromLine(line, p, n, a, a + step);
        break;
      }
    }
    return lost;
  }
}
