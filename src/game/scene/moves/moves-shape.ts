import type { MapBlock, MovementMap } from "../../../sim/maps/moves/movement-map";
import { rampHeight, type MoveRamp } from "../../../sim/movement/world";
import type { Vec3 } from "../hall/hall-light";
import { type Face, FACES } from "../hall/hall-mesh";

/**
 * What of a movement map is seen, worked out from its data alone: which parts of which
 * faces, where a top ends in a drop, where the frames of the checkpoints stand and what is
 * written on which wall. No three, no picture: moves-pieces.ts builds from it. A new map needs
 * nothing here.
 */

/** Something that stands there. With `ramp` its top is a slope. */
export type Solid = { min: Vec3; max: Vec3; block: MapBlock | null; ramp: MoveRamp | null };

/** The walls of the hall stand this much behind the edge he can get to (movement-map.ts): what is that thin is never touched. */
export const WALL_GAP = 0.1;
/** A ramp goes on this far under its lower end, like the slabs it joins. */
const RAMP_THICK = 0.6;
const EYE = 1.62;

/** Higher than wide: lit from its walls, with slabs that hang on them. Else a hall with lamps under its roof and slabs on piers. */
export const isShaft = ({ hall, waterY }: MovementMap) =>
  hall.roofY - waterY > 0.6 * Math.min(hall.maxX - hall.minX, hall.maxZ - hall.minZ);

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;

/** Blocks and ramps. What ends at the edge of the map is drawn on to the wall behind it. */
export function solidsOf(map: MovementMap): Solid[] {
  const { minX, maxX, minZ, maxZ } = map.hall;
  const low = (value: number, edge: number) => (near(value, edge) ? edge - WALL_GAP : value);
  const high = (value: number, edge: number) => (near(value, edge) ? edge + WALL_GAP : value);
  return [
    ...map.blocks.map((block): Solid => ({
      min: [low(block.minX, minX), block.minY, low(block.minZ, minZ)], max: [high(block.maxX, maxX), block.maxY, high(block.maxZ, maxZ)], block, ramp: null,
    })),
    ...map.ramps.map((ramp): Solid => ({
      min: [ramp.minX, Math.min(ramp.startY, ramp.endY) - RAMP_THICK, ramp.minZ], max: [ramp.maxX, Math.max(ramp.startY, ramp.endY), ramp.maxZ], block: null, ramp,
    })),
  ];
}

/** Whether a place lies in it; on its skin is outside. */
export function isIn({ min, max, ramp }: Solid, x: number, y: number, z: number): boolean {
  if (x <= min[0] || x >= max[0] || y <= min[1] || y >= max[1] || z <= min[2] || z >= max[2]) return false;
  return !ramp || y < rampHeight(ramp, x, z);
}

/** Sides of a face where its top ends in a drop, and corners round which the edge of a neighbour goes on. */
export const EDGE = { left: 1, right: 2, low: 4, high: 8, leftLow: 16, rightLow: 32, rightHigh: 64, leftHigh: 128 } as const;

/** A rectangle of a face that is really seen. */
export type Plate = {
  of: Solid;
  face: Face;
  at: Vec3;
  w: number;
  h: number;
  /** Tops only (EDGE). */
  edges: number;
  /** Sides only: it goes up to the top of its solid, and there one stands. */
  lip: boolean;
};

const axisOf = (way: Vec3) => way.findIndex((part) => part !== 0);

/** This far beyond an edge and under it the ground has to go on, or it is a drop. */
const BEYOND = 0.2;
const UNDER = 0.22;

/** All of the boxes that is not inside or behind something else. Slopes are not in it (`rampOf` in moves-pieces.ts). */
export function platesOf(map: MovementMap, solids: readonly Solid[]): Plate[] {
  const { hall } = map;
  const plates: Plate[] = [];
  const goesOn = (x: number, y: number, z: number) =>
    x < hall.minX || x > hall.maxX || z < hall.minZ || z > hall.maxZ || solids.some((solid) => isIn(solid, x, y, z));
  for (const [index, solid] of solids.entries()) {
    if (solid.ramp) continue;
    for (const face of Object.keys(FACES) as Face[]) {
      const { n, u, v } = FACES[face];
      const [an, au, av] = [axisOf(n), axisOf(u), axisOf(v)];
      const sign = n[an];
      const plane = sign > 0 ? solid.max[an] : solid.min[an];
      // Against the wall of the hall nobody sees it.
      if (an !== 1 && (plane < (an === 0 ? hall.minX : hall.minZ) || plane > (an === 0 ? hall.maxX : hall.maxZ))) continue;
      // Cut where anything else begins or ends that lies against this face.
      const cuts = (axis: number) => {
        const [from, to] = [solid.min[axis], solid.max[axis]];
        const all = [from, to];
        for (const other of solids) {
          if (other === solid || other.min[an] > plane + 0.3 || other.max[an] < plane - 0.3) continue;
          for (const value of [other.min[axis], other.max[axis]]) if (value > from + 1e-3 && value < to - 1e-3) all.push(value);
        }
        return [...new Set(all.map((value) => Math.round(value * 1e4) / 1e4))].sort((a, b) => a - b);
      };
      const [us, vs] = [cuts(au), cuts(av)];
      const isSeen = (a: number, b: number) => {
        const p: [number, number, number] = [0, 0, 0];
        p[an] = plane + sign * 0.02;
        p[au] = a;
        p[av] = b;
        return solids.every((other, i) => {
          if (other === solid) return true;
          if (isIn(other, ...p)) return false;
          // Two that lie in each other with one face: the first one has it.
          const same = !other.ramp && near(sign > 0 ? other.max[an] : other.min[an], plane);
          return !(same && i < index && a > other.min[au] && a < other.max[au] && b > other.min[av] && b < other.max[av]);
        });
      };
      const middleOf = (list: number[], i: number) => (list[i] + list[i + 1]) / 2;
      const isTop = face === "y+";
      for (let j = 0; j + 1 < vs.length; j += 1) {
        for (let i = 0; i + 1 < us.length; i += 1) {
          if (!isSeen(middleOf(us, i), middleOf(vs, j))) continue;
          let last = i;
          // Sides are one piece as far as they go; tops stay cut, because their edges differ.
          while (!isTop && last + 2 < us.length && isSeen(middleOf(us, last + 1), middleOf(vs, j))) last += 1;
          const [a0, a1, b0, b1] = [us[i], us[last + 1], vs[j], vs[j + 1]];
          const at: [number, number, number] = [0, 0, 0];
          at[an] = plane;
          at[au] = (a0 + a1) / 2;
          at[av] = (b0 + b1) / 2;
          const plate: Plate = { of: solid, face, at, w: a1 - a0, h: b1 - b0, edges: 0, lip: !isTop && an !== 1 && near(b1, solid.max[1]) };
          if (isTop) plate.edges = edgesOf(a0, a1, b0, b1, (x, z) => !goesOn(x, plane - UNDER, z));
          plates.push(plate);
          i = last;
        }
      }
    }
  }
  return plates;
}

/** A top between x0 and x1, z0 and z1. Its `v` goes toward -Z, so its high side is z0. */
function edgesOf(x0: number, x1: number, z0: number, z1: number, isDrop: (x: number, z: number) => boolean): number {
  const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const left = isDrop(x0 - BEYOND, z);
  const right = isDrop(x1 + BEYOND, z);
  const low = isDrop(x, z1 + BEYOND);
  const high = isDrop(x, z0 - BEYOND);
  const corner = (a: boolean, b: boolean, px: number, pz: number) => !a && !b && isDrop(px, pz);
  return (left ? EDGE.left : 0) | (right ? EDGE.right : 0) | (low ? EDGE.low : 0) | (high ? EDGE.high : 0)
    | (corner(left, low, x0 - BEYOND, z1 + BEYOND) ? EDGE.leftLow : 0) | (corner(right, low, x1 + BEYOND, z1 + BEYOND) ? EDGE.rightLow : 0)
    | (corner(right, high, x1 + BEYOND, z0 - BEYOND) ? EDGE.rightHigh : 0) | (corner(left, high, x0 - BEYOND, z0 - BEYOND) ? EDGE.leftHigh : 0);
}

// ── Checkpoints ────────────────────────────────────────────

/** The frame of a checkpoint across the way into it. It stands along `axis` from `from` to `to`, at `across` on the other one. */
export type GateFrame = {
  gate: number;
  axis: "x" | "z";
  across: number;
  from: number;
  to: number;
  floorY: number;
  topY: number;
  /** Whether a post stands beside the slab, out of his way, or against a wall. */
  outside: readonly [boolean, boolean];
  /** The middles of the two posts. */
  posts: readonly [number, number];
};

const FRAME_HIGH = 3.4;
/** The frame stands this far inside the edge he comes in over, the second only where a post would be in his way on the slab before it. */
const FRAME_IN = [0.25, 0.5] as const;
/** So far beside the slab stand its posts, and so near may nothing be that he stands on. */
const POST_CLEAR = 0.5;
const POST_ROOM = 0.44;

/** On which side a way from (x0, z0) to the middle of the area comes into it. */
function sideOf({ minX, maxX, minZ, maxZ }: MovementMap["gates"][number], x0: number, z0: number) {
  const dx = (minX + maxX) / 2 - x0;
  const dz = (minZ + maxZ) / 2 - z0;
  const byX = dx > 0 ? (minX - x0) / dx : dx < 0 ? (maxX - x0) / dx : -1;
  const byZ = dz > 0 ? (minZ - z0) / dz : dz < 0 ? (maxZ - z0) / dz : -1;
  return byX > byZ ? { axis: "z" as const, at: dx > 0 ? minX : maxX, inward: Math.sign(dx) } : { axis: "x" as const, at: dz > 0 ? minZ : maxZ, inward: Math.sign(dz) };
}

/** The frames of all checkpoints after the start, and the line across the floor where the clock begins (`topY` is its floor). */
export function framesOf(map: MovementMap, solids: readonly Solid[]): GateFrame[] {
  const { gates, hall } = map;
  const frameAt = (gate: MovementMap["gates"][number], index: number, far: number): GateFrame => {
    // The start is left, the others are entered.
    const from = index === 0 ? gates[1].back : gates[index - 1].back;
    const { axis, at, inward } = sideOf(gate, from.x, from.z);
    const floorY = gate.back.y;
    const stands = (across: number, along: number, y = floorY - 0.1) =>
      solids.some((solid) => (axis === "x" ? isIn(solid, along, y, across) : isIn(solid, across, y, along)));
    const [low, high] = axis === "x" ? [gate.minX, gate.maxX] : [gate.minZ, gate.maxZ];
    const middle = (low + high) / 2;
    const across = index === 0 ? at - inward * 0.02 : at + inward * far;
    // The widest free part of that side: a wall may stand on it.
    const step = 0.1;
    let best = { from: middle, to: middle };
    let start = low;
    for (let along = low; along <= high + step / 2; along += step) {
      const open = along < high - step / 2 && stands(across, along + step / 2) && !stands(across, along + step / 2, floorY + 1);
      if (open) continue;
      if (along - start > best.to - best.from) best = { from: start, to: along };
      start = along + step;
    }
    const round = (value: number) => Math.round(value * 100) / 100;
    const ends = [round(best.from), round(best.to)] as const;
    const isFree = (along: number) => !stands(across, along, floorY + 1) && along > (axis === "x" ? hall.minX : hall.minZ) && along < (axis === "x" ? hall.maxX : hall.maxZ);
    let topY = floorY + FRAME_HIGH;
    for (let y = floorY + 1; y < topY; y += 0.1) if (stands(across, (ends[0] + ends[1]) / 2, y)) topY = y - 0.15;
    const sides = [-1, 1].map((side, i) => {
      // Beside something lower than the frame it stands behind that, or its upper part is in his way on top of it.
      let edge = ends[i];
      if (!isFree(edge + side * 0.1) && !stands(across, edge + side * 0.1, topY - 0.1)) {
        for (let out = 0.1; out < 2; out += 0.1) {
          if (!isFree(ends[i] + side * (out + 0.05))) continue;
          edge = round(ends[i] + side * out);
          break;
        }
      }
      const isOutside = isFree(edge + side * 0.1);
      return { isOutside, at: isOutside ? edge + side * POST_CLEAR : edge - side * 0.03 };
    });
    return {
      gate: index, axis, across, from: ends[0], to: ends[1], floorY, topY: index === 0 ? floorY : topY,
      outside: [sides[0].isOutside, sides[1].isOutside], posts: [sides[0].at, sides[1].at],
    };
  };
  const isInWay = ({ axis, across, floorY, outside, posts }: GateFrame) =>
    posts.some((along, i) => outside[i] && solids.some(({ min, max, block }) => {
      const [x, z] = axis === "x" ? [along, across] : [across, along];
      return block?.use !== "wall" && Math.abs(max[1] - floorY) < 1.5 && Math.hypot(Math.max(min[0] - x, x - max[0], 0), Math.max(min[2] - z, z - max[2], 0)) < POST_ROOM;
    }));
  return gates.map((gate, index) => {
    const near = frameAt(gate, index, FRAME_IN[0]);
    return isInWay(near) ? frameAt(gate, index, FRAME_IN[1]) : near;
  });
}

// ── Writing ────────────────────────────────────────────────

/** Words on a wall of the hall, or an arrow on a block. `at` is the middle, on the wall. */
export type Sign = { text: string; face: Face; at: Vec3; width: number; height: number };

/** How wide the writing is, by its height (moves-writing.ts draws it into these). */
export const signShare = (text: string) => (/^\d$/.test(text) ? 0.62 : text === "FINISH" ? 2.35 : 0.44 * text.length + 0.1);

/** Which wall looks which way into the hall. */
const WALLS: readonly Face[] = ["z+", "x-", "z-", "x+"];

/** Whether the way from `p` to `q` is free. */
function isClear({ pipes }: MovementMap, solids: readonly Solid[], p: Vec3, q: Vec3): boolean {
  const steps = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / 0.25);
  for (let i = 1; i < steps; i += 1) {
    const s = i / steps;
    const [x, y, z] = [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, p[2] + (q[2] - p[2]) * s];
    if (solids.some((solid) => isIn(solid, x, y, z)) || pipes.some((pipe) => Math.hypot(x - pipe.x, z - pipe.z) < pipe.radius)) return false;
  }
  return true;
}

const overlaps = (a: Sign, b: Sign) => a.face === b.face
  && Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2]) < (a.width + b.width) / 2 + 1 && Math.abs(a.at[1] - b.at[1]) < (a.height + b.height) / 2 + 0.3;

/** The best place for a sign: seen whole by somebody who stands at `back` and looks toward `to`, near the way there. `high`: so much over the way, if it can be. `reach`: how soon it is too far off. */
function placeSign(map: MovementMap, solids: readonly Solid[], taken: readonly Sign[], text: string, height: number, rows: readonly number[], back: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, high: number, reach: number): Sign | null {
  const { minX, maxX, minZ, maxZ } = map.hall;
  const eye: Vec3 = [back.x, back.y + EYE, back.z];
  const width = height * signShare(text);
  const [wayX, wayZ] = [to.x - back.x, to.z - back.z];
  const way = Math.hypot(wayX, wayZ) || 1;
  const wantY = (back.y + to.y) / 2 + high;
  let best: Sign | null = null;
  let most = -Infinity;
  for (const face of WALLS) {
    const alongX = face[0] === "z";
    const plane = face === "z+" ? minZ : face === "z-" ? maxZ : face === "x+" ? minX : maxX;
    const [from, until] = alongX ? [minX, maxX] : [minZ, maxZ];
    const { n } = FACES[face];
    for (let along = from + width / 2 + 1; along <= until - width / 2 - 1; along += 0.5) {
      for (const y of rows) {
        const at: Vec3 = alongX ? [along, y, plane] : [plane, y, along];
        const sign: Sign = { text, face, at, width, height };
        if (taken.some((other) => overlaps(sign, other))) continue;
        const [dx, dy, dz] = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
        const far = Math.hypot(dx, dy, dz);
        const ahead = (dx * wayX + dz * wayZ) / (Math.hypot(dx, dz) * way);
        const faces = -(dx * n[0] + dz * n[2]) / far;
        // Nobody looks there from the start of the leg, or it is seen from the side only.
        if (ahead < 0.84 || faces < 0.25) continue;
        const score = ahead * 4 + faces - far / reach - Math.abs(y - wantY) / 4;
        if (score <= most) continue;
        const ends = [-0.5, -0.3, -0.1, 0.1, 0.3, 0.5].flatMap((a) => [[a, -0.5], [a, 0.5]]).map(([a, b]): Vec3 => {
          const s = a * (width + 0.4);
          return alongX ? [at[0] + s, y + b * (height + 0.3), plane + n[2] * 0.15] : [plane + n[0] * 0.15, y + b * (height + 0.3), at[2] + s];
        });
        if (!ends.every((end) => isClear(map, solids, eye, end))) continue;
        most = score;
        best = sign;
      }
    }
  }
  return best;
}

/** The name of the map, the number of every leg and the word at the end. `rows`: at which heights there is room for writing on a wall. */
export function signsOf(map: MovementMap, solids: readonly Solid[], frames: readonly GateFrame[], rows: { name: readonly number[]; number: readonly number[] }, size: { name: number; number: number }): Sign[] {
  const signs: Sign[] = [];
  const { gates } = map;
  const put = (sign: Sign | null) => {
    if (sign) signs.push(sign);
  };
  const middle = (i: number) => ({ x: (gates[i].minX + gates[i].maxX) / 2, y: gates[i].back.y, z: (gates[i].minZ + gates[i].maxZ) / 2 });
  /** As high as his eyes come on top of the last thing in his way. */
  const lifted = (at: { x: number; y: number; z: number }) => ({ ...at, y: at.y + 2.4 });
  // The frames must not stand before the name as he sees it from the start.
  const posts = frames.flatMap(({ axis, across, posts: [from, to], floorY, topY }) => {
    const box = (a0: number, a1: number, y0: number, y1: number): Solid =>
      ({ min: axis === "x" ? [a0, y0, across - 0.3] : [across - 0.3, y0, a0], max: axis === "x" ? [a1, y1, across + 0.3] : [across + 0.3, y1, a1], block: null, ramp: null });
    return [box(from - 0.3, from + 0.3, floorY, topY), box(to - 0.3, to + 0.3, floorY, topY), box(from, to, topY - 0.2, topY + 0.2)];
  });
  put(placeSign(map, [...solids, ...posts], signs, map.name.toUpperCase(), size.name, rows.name, gates[0].back, middle(1), 7, 60));
  const finish = (things: readonly Solid[]) =>
    placeSign(map, things, signs, "FINISH", size.number, [...rows.name, ...rows.number], lifted(gates[gates.length - 2].back), middle(gates.length - 1), 4, 60);
  put(finish([...solids, ...posts]) ?? finish(solids));
  for (let leg = 1; leg < gates.length; leg += 1) {
    const from = gates[leg - 1].back;
    const to = middle(leg);
    // Where something hides all walls from the checkpoint, the number stands behind it.
    for (const share of [0, 0.25, 0.5]) {
      const at = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, z: from.z + (to.z - from.z) * share };
      const sign = placeSign(map, solids, signs, String(leg), size.number, rows.number, at, to, 2, 25);
      if (!sign) continue;
      signs.push(sign);
      break;
    }
  }
  return signs;
}

/** An arrow on a wall that stands right before his eyes at a checkpoint: toward its free end. */
export function arrowsOf(map: MovementMap, solids: readonly Solid[]): Sign[] {
  const arrows: Sign[] = [];
  const size = 1.5;
  for (const { back } of map.gates.slice(0, -1)) {
    const yaw = (back.yaw * Math.PI) / 180;
    const [dx, dz] = [-Math.sin(yaw), -Math.cos(yaw)];
    for (let far = 0.5; far < 9; far += 0.05) {
      const p: Vec3 = [back.x + dx * far, back.y + EYE, back.z + dz * far];
      const hit = solids.find((solid) => isIn(solid, ...p));
      if (!hit) continue;
      if (!hit.block || hit.block.use !== "wall") break;
      const alongX = Math.abs(dz) > Math.abs(dx);
      const axis = alongX ? 0 : 2;
      const face: Face = alongX ? (dz < 0 ? "z+" : "z-") : dx < 0 ? "x+" : "x-";
      const [edge0, edge1] = alongX ? [map.hall.minX, map.hall.maxX] : [map.hall.minZ, map.hall.maxZ];
      const [freeLow, freeHigh] = [hit.min[axis] > edge0, hit.max[axis] < edge1];
      if (freeLow === freeHigh) break;
      const end = freeHigh ? hit.max[axis] : hit.min[axis];
      const along = end + (freeHigh ? -1 : 1) * (size / 2 + 0.45);
      const plane = FACES[face].n[alongX ? 2 : 0] > 0 ? hit.max[alongX ? 2 : 0] : hit.min[alongX ? 2 : 0];
      const toRight = (FACES[face].u[axis] > 0) === freeHigh;
      arrows.push({ text: toRight ? ">" : "<", face, at: alongX ? [along, p[1] + 0.1, plane] : [plane, p[1] + 0.1, along], width: size, height: size * 0.75 });
      break;
    }
  }
  return arrows;
}
