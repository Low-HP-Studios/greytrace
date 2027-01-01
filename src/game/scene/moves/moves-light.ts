import type { MovementMap } from "../../../sim/maps/moves/movement-map";
import { rampHeight } from "../../../sim/movement/world";
import { type Box, fromLine, isBlocked, type LightAt, type LightSource, type Line, type Vec3 } from "../hall/hall-light";
import { isShaft, type Solid, WALL_GAP } from "./moves-shape";

/**
 * The light of a movement map, worked out from its data while it loads: lines of lamps under
 * the roof of a hall, rows of them round the walls of a shaft, and a line of teal. How bright
 * all of it is hangs on nothing but the map: where he stands at the checkpoints is always 1.
 *
 * Four numbers a place (hall-light.ts): the lamps, what the water gives back from below, the
 * teal lines, and how open the corner is.
 */

/** Lamps of a hall: lines along z under the roof. Of every 5 m of it 4.7 shine. */
export const ROOF_LAMPS = { fromWall: 5, gap: 8.5, under: 1, length: 4.7, step: 5, halfWidth: 0.11 } as const;
/** Lamps of a shaft: a row round its four walls every 4 m, the first one just over the water. */
export const WALL_LAMPS = { overWater: 0.85, gap: 4, length: 4.6, step: 5, high: 0.13 } as const;
/** The line of teal round a hall, this far under its roof, and the rings round a pipe, halfway between two rows of lamps. */
export const TEAL = { underRoof: 1.4, high: 0.07 } as const;

/** Where the lines of roof lamps hang. In a shaft none do. */
export function roofLamps(map: MovementMap): { first: number; gap: number; count: number; y: number } {
  const { minX, maxX, roofY } = map.hall;
  const room = maxX - minX - ROOF_LAMPS.fromWall * 2;
  const count = isShaft(map) ? 0 : Math.floor(room / ROOF_LAMPS.gap) + 1;
  // Even about the middle, whatever is left over.
  const first = (minX + maxX) / 2 - ((count - 1) * ROOF_LAMPS.gap) / 2;
  return { first, gap: ROOF_LAMPS.gap, count, y: roofY - ROOF_LAMPS.under };
}

/** At which heights a shaft has lamps round its walls. */
export function wallRows(map: MovementMap): number[] {
  const rows: number[] = [];
  if (isShaft(map)) for (let y = map.waterY + WALL_LAMPS.overWater; y < map.hall.roofY - 1; y += WALL_LAMPS.gap) rows.push(y);
  return rows;
}

/** At which heights a pipe has a ring. */
export const ringsOf = (map: MovementMap) => (isShaft(map) ? wallRows(map).map((y) => y + WALL_LAMPS.gap / 2) : [map.hall.roofY - TEAL.underRoof]);

/** Light from walls and roof, the same everywhere. */
const BOUNCE = 0.2;
/** Things further off than this throw no shade worth looking at. */
const SHADE_REACH = 9;
/** A line is looked at in pieces this long where something may stand before it. */
const PIECE = 1.6;
const PIECES_REACH = 8;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** Corners get less light: by the metres to the next surface. */
const corner = (metres: number) => 1 - 0.26 * Math.exp(-Math.max(metres, 0) * 1.1) - 0.2 * Math.exp(-Math.max(metres, 0) * 7);

/** What throws shade: blocks, slopes in steps, and a pipe as a square a little inside it. */
export function shadesOf(map: MovementMap, solids: readonly Solid[], more: readonly Box[] = []): Box[] {
  const boxes: Box[] = [...more];
  for (const { min, max, ramp } of solids) {
    if (!ramp) {
      boxes.push({ min, max });
      continue;
    }
    const steps = 6;
    const axis = ramp.axis === "x" ? 0 : 2;
    for (let i = 0; i < steps; i += 1) {
      const from = min[axis] + ((max[axis] - min[axis]) * i) / steps;
      const to = min[axis] + ((max[axis] - min[axis]) * (i + 1)) / steps;
      const y = Math.min(rampHeight(ramp, from, from), rampHeight(ramp, to, to)) - 0.05;
      boxes.push(axis === 0 ? { min: [from, min[1], min[2]], max: [to, y, max[2]] } : { min: [min[0], min[1], from], max: [max[0], y, to] });
    }
  }
  for (const { x, z, radius } of map.pipes) {
    const half = radius * 0.8;
    boxes.push({ min: [x - half, map.waterY - 1, z - half], max: [x + half, map.hall.roofY, z + half] });
  }
  return boxes;
}

export class MovesLight implements LightSource {
  private readonly lines: Line[] = [];
  private readonly near: Box[] = [];
  private unit = 1;

  constructor(private readonly map: MovementMap, private readonly boxes: readonly Box[]) {
    const { minX, maxX, minZ, maxZ, roofY } = map.hall;
    const down: Vec3 = [0, -1, 0];
    const lamps = roofLamps(map);
    for (let i = 0; i < lamps.count; i += 1) {
      const lamp: Line = { axis: 2, at: [lamps.first + i * lamps.gap, lamps.y, 0], from: minZ + 0.6, to: maxZ - 0.6, way: down, strength: 1, channel: 0, shadows: true };
      this.lines.push(lamp, { ...lamp, way: [0, 1, 0], strength: 0.12, shadows: false });
    }
    const walls = (y: number, strength: number, channel: 0 | 2, lean: number, shadows: boolean) => {
      for (const side of [1, -1]) {
        this.lines.push(
          { axis: 2, at: [side > 0 ? minX - WALL_GAP / 2 : maxX + WALL_GAP / 2, y, 0], from: minZ, to: maxZ, way: [side * Math.sqrt(1 - lean * lean), lean, 0], strength, channel, shadows },
          { axis: 0, at: [0, y, side > 0 ? minZ - WALL_GAP / 2 : maxZ + WALL_GAP / 2], from: minX, to: maxX, way: [0, lean, side * Math.sqrt(1 - lean * lean)], strength, channel, shadows },
        );
      }
    };
    const rows = wallRows(map);
    // Each row shines down more than up.
    for (const y of rows) {
      walls(y, 1, 0, -0.55, true);
      walls(y, 0.35, 0, 0.6, false);
    }
    if (rows.length === 0) walls(roofY - TEAL.underRoof, 0.5, 2, -0.3, false);
    for (const { x, z, radius } of map.pipes) {
      for (const y of ringsOf(map)) {
        for (const side of [1, -1]) {
          const half = radius * 0.7;
          this.lines.push(
            { axis: 2, at: [x + side * (radius + 0.03), y, 0], from: z - half, to: z + half, way: [side, 0, 0], strength: 1.1, channel: 2 },
            { axis: 0, at: [0, y, z + side * (radius + 0.03)], from: x - half, to: x + half, way: [0, 0, side], strength: 1.1, channel: 2 },
          );
        }
      }
    }
    const at = map.gates.map(({ back }) => {
      const p: Vec3 = [back.x, back.y + 0.02, back.z];
      return this.at(p, [0, 1, 0])[0] - BOUNCE * 0.9;
    });
    this.unit = at.length / Math.max(1e-6, at.reduce((sum, value) => sum + value, 0));
  }

  /** The light at `p` on a surface that looks along `n`. */
  at(p: Vec3, n: Vec3, skip: Box | null = null, out: LightAt = [0, 0, 0, 1]): LightAt {
    const { hall, waterY, pipes } = this.map;
    const { near } = this;
    near.length = 0;
    for (const box of this.boxes) {
      if (box === skip) continue;
      if (p[0] < box.min[0] - SHADE_REACH || p[0] > box.max[0] + SHADE_REACH || p[2] < box.min[2] - SHADE_REACH || p[2] > box.max[2] + SHADE_REACH) continue;
      near.push(box);
    }
    let [lamps, teal] = [0, 0];
    for (const line of this.lines) {
      const offset = p[line.axis];
      const from = line.from - offset;
      const to = line.to - offset;
      let light = fromLine(line, p, n, from, to);
      if (light <= 0) continue;
      // What is this weak needs no shade of its own.
      if (line.shadows && light * this.unit > 0.03) light -= this.lost(line, p, n, Math.max(from, -PIECES_REACH), Math.min(to, PIECES_REACH));
      if (line.channel === 0) lamps += light * line.strength;
      else teal += light * line.strength;
    }
    let open = 1;
    if (Math.abs(n[1]) < 0.5) open *= corner(hall.roofY - p[1]);
    if (Math.abs(n[0]) < 0.5) open *= corner(p[0] - hall.minX + WALL_GAP) * corner(hall.maxX + WALL_GAP - p[0]);
    if (Math.abs(n[2]) < 0.5) open *= corner(p[2] - hall.minZ + WALL_GAP) * corner(hall.maxZ + WALL_GAP - p[2]);
    for (const { min, max } of near) {
      let ahead = 0;
      let metres = 0;
      for (let axis = 0; axis < 3; axis += 1) {
        ahead += Math.max(0, n[axis]) * (max[axis] - p[axis]) + Math.max(0, -n[axis]) * (p[axis] - min[axis]);
        metres += Math.max(min[axis] - p[axis], 0, p[axis] - max[axis]) ** 2;
      }
      // Only what stands before the surface.
      if (ahead < 0.02 || metres > 9) continue;
      metres = Math.sqrt(metres);
      open *= 1 - clamp(ahead / 0.5, 0, 1) * (0.4 * Math.exp(-metres * 7) + 0.2 * Math.exp(-metres * 1.7));
    }
    for (const pipe of pipes) {
      const metres = Math.hypot(p[0] - pipe.x, p[2] - pipe.z) - pipe.radius;
      if (metres > 0.05) open *= corner(metres);
    }
    out[0] = (lamps * this.unit + BOUNCE * (0.8 + 0.2 * n[1])) * open;
    // The water shines back on walls and undersides near it.
    out[1] = Math.exp(-Math.max(0, p[1] - waterY) / 3.2) * (0.5 - 0.5 * n[1]) * open;
    out[2] = teal * 0.5 * open;
    out[3] = open;
    return out;
  }

  /** What of a line the things beside `p` keep away. */
  private lost(line: Line, p: Vec3, n: Vec3, from: number, to: number): number {
    const { near } = this;
    if (to <= from || near.length === 0) return 0;
    const pieces = Math.ceil((to - from) / PIECE);
    const step = (to - from) / pieces;
    const lamp: [number, number, number] = [...line.at];
    let lost = 0;
    let last = near[0];
    for (let i = 0; i < pieces; i += 1) {
      const a = from + i * step;
      lamp[line.axis] = p[line.axis] + a + step / 2;
      // What stood before the last piece mostly stands before this one too.
      let blocked = isBlocked(p, lamp, last);
      for (let k = 0; !blocked && k < near.length; k += 1) {
        if (near[k] === last || !isBlocked(p, lamp, near[k])) continue;
        last = near[k];
        blocked = true;
      }
      if (blocked) lost += fromLine(line, p, n, a, a + step);
    }
    return lost;
  }
}
