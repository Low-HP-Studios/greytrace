import type * as THREE from "three";
import { bedOf, type MovementMap } from "../../../sim/maps/moves/movement-map";
import { rampHeight, type MoveRamp } from "../../../sim/movement/world";
import { GREYBOX_SURFACE } from "../greybox-geometry";
import type { Box, Vec3 } from "../hall/hall-light";
import { type BoxOptions, type Face, FACES, HallMesh } from "../hall/hall-mesh";
import type { WritingRect } from "../hall/hall-writing";
import { MovesLight, ringsOf, ROOF_LAMPS, roofLamps, shadesOf, TEAL, WALL_LAMPS, wallRows } from "./moves-light";
import { pipeBoxes } from "./moves-map";
import { arrowsOf, EDGE, framesOf, type GateFrame, isShaft, type Plate, platesOf, type Sign, signsOf, type Solid, solidsOf, WALL_GAP } from "./moves-shape";

/** What a face of a movement map is made of (moves-shader.ts). */
export const MOVES_LOOK = {
  /** One runs on it: pale, with a white rim where it ends. */
  top: 0,
  /** Its sides, with a white lip along the top, and what is under it. */
  side: 1,
  /** A side hands go on: yellow along the top. */
  touch: 2,
  /** All yellow: what feet or hands are on everywhere. */
  yellow: 3,
  /** A wall on the way: one goes round it. */
  block: 4,
  /** The walls of the hall. */
  hall: 5,
  steel: 6,
  roof: 7,
  pipe: 8,
  lamp: 9,
  /** Teal light. `light.w`: 0 a line on the wall, else the checkpoint it belongs to and one more. */
  glow: 10,
} as const;
type Look = keyof typeof MOVES_LOOK;
type Mesh = HallMesh<Look>;

const HIT_AS: Partial<Record<Look, number>> = { yellow: GREYBOX_SURFACE.painted };

/** The sides of the slabs. */
export const SIDE_COLOR = "#858d8c";
const COLORS = {
  top: "#98a09f", side: SIDE_COLOR, under: "#6d7475", block: "#6f797c", yellow: "#e3a51f",
  hallPale: "#7f8888", hallDark: "#2b3236", shaft: "#5b6567", band: "#1a1f22", steel: "#2c3336", pier: "#4a5254", roof: "#232a2d", pipe: "#39454a",
} as const;

/** Under this line (metres over the water) the walls of a hall are pale, over it dark. */
export const PALE_HIGH = 6.9;
/** On a top: one slides down it, so arrows show the way. Over the bits of EDGE. */
export const SLIDES = 256;
/** What is written on a wall: in pale or in dark paint, or in teal (`light.w` of a face with writing). */
const INK = { pale: 1, dark: 2, teal: 3 } as const;
/** No block is thinner than this and still a place to stand. */
const THIN = 1.1;

/** Whether the way of a leg goes down it. */
function isSlide(map: MovementMap, { minX, maxX, minZ, maxZ, startY, endY, axis }: MoveRamp): boolean {
  const [x, z] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  return map.gates.slice(1).some(({ back: to }, i) => {
    const { back: from } = map.gates[i];
    const isBetween = x > Math.min(from.x, to.x) - 3 && x < Math.max(from.x, to.x) + 3 && z > Math.min(from.z, to.z) - 3 && z < Math.max(from.z, to.z) + 3;
    const way = axis === "x" ? to.x - from.x : to.z - from.z;
    return isBetween && (endY - startY) * way < 0;
  });
}

const addTo = (at: Vec3, n: Vec3, far: number): Vec3 => [at[0] + n[0] * far, at[1] + n[1] * far, at[2] + n[2] * far];

/** A share of less detail for a phone: texels of light a metre. */
type Build = { mesh: Mesh; map: MovementMap; fine: number };

function buildBlocks({ mesh, fine }: Build, solids: readonly Solid[], plates: readonly Plate[]) {
  for (const { of, face, at, w, h, edges, lip } of plates) {
    const { n, u, v } = FACES[face];
    const use = of.block?.use ?? "way";
    const isThin = Math.min(of.max[0] - of.min[0], of.max[2] - of.min[2]) < THIN;
    const isYellow = use === "bar" || (use === "touch" && (of.block?.noClimb || (isThin && face === "y+")));
    const look: Look = isYellow ? "yellow" : use === "wall" ? "block" : face === "y+" ? "top" : use === "touch" && lip ? "touch" : "side";
    const color = look === "yellow" || look === "touch" ? COLORS.yellow : look === "block" ? COLORS.block : look === "top" ? COLORS.top : face === "y-" ? COLORS.under : COLORS.side;
    mesh.plate(look, at, n, u, v, w, h, { color, large: true, fine: (face === "y+" ? 4 : 2.5) * fine, part: of, marks: face === "y+" ? edges : lip ? 1 : 0 });
  }
  for (const { min, max, block } of solids) {
    if (block) mesh.solid(block.use === "bar" || (block.use === "touch" && block.noClimb) ? "yellow" : "top", min, max);
  }
}

/** A slope is a solid wedge, as it is for his feet: its top, two sides and the end under its high side. */
function buildRamp({ mesh, map, fine }: Build, solid: Solid, ramp: MoveRamp) {
  const { min, max } = solid;
  const along = ramp.axis === "x" ? 0 : 2;
  const across = 2 - along;
  const [length, width, rise] = [max[along] - min[along], max[across] - min[across], ramp.endY - ramp.startY];
  const middle: Vec3 = [(min[0] + max[0]) / 2, (ramp.startY + ramp.endY) / 2, (min[2] + max[2]) / 2];
  const long = Math.hypot(length, rise);
  // Uphill, and the side to the right of it.
  const up = Math.sign(rise) || 1;
  const v: [number, number, number] = [0, Math.abs(rise) / long, 0];
  v[along] = (up * length) / long;
  const n: [number, number, number] = [0, length / long, 0];
  n[along] = (-up * Math.abs(rise)) / long;
  const u: Vec3 = [v[1] * n[2] - v[2] * n[1], v[2] * n[0] - v[0] * n[2], v[0] * n[1] - v[1] * n[0]];
  mesh.plate("top", middle, n, u, v, width, long, {
    color: COLORS.top, large: true, fine: 4 * fine, part: solid, marks: EDGE.left + EDGE.right + (isSlide(map, ramp) ? SLIDES : 0),
  });
  const high = max[1] - min[1];
  const heightAt = (value: number) => (rampHeight(ramp, value, value) - min[1]) / high;
  for (const face of (along === 0 ? ["z+", "z-"] : ["x+", "x-"]) as Face[]) {
    const way = FACES[face];
    const sign = way.n[across];
    const at: [number, number, number] = [middle[0], (min[1] + max[1]) / 2, middle[2]];
    at[across] = sign > 0 ? max[across] : min[across];
    const left = way.u[along] > 0 ? min[along] : max[along];
    const right = way.u[along] > 0 ? max[along] : min[along];
    mesh.plate("side", at, way.n, way.u, way.v, length, high, { color: COLORS.side, large: true, fine: 2.5 * fine, part: solid, marks: 1, taper: [heightAt(left), heightAt(right)] });
  }
  const end: Face = along === 0 ? (up > 0 ? "x+" : "x-") : up > 0 ? "z+" : "z-";
  const at: [number, number, number] = [middle[0], (min[1] + max[1]) / 2, middle[2]];
  at[along] = up > 0 ? max[along] : min[along];
  // The slab it leads up to hides the upper part of it.
  mesh.plate("side", at, FACES[end].n, FACES[end].u, FACES[end].v, width, high, { color: COLORS.under, large: true, fine: 2 * fine, part: solid });
  mesh.plate("side", [middle[0], min[1], middle[2]], FACES["y-"].n, FACES["y-"].u, FACES["y-"].v, max[0] - min[0], max[2] - min[2], { color: COLORS.under, large: true, fine: 2 * fine, part: solid });
  mesh.slope("top", { kind: "ramp", ...ramp });
}

/** What holds the slabs up, far enough in that nobody beside one touches it: piers in the water of a hall, beams from the wall of a shaft. */
function supportsOf(map: MovementMap, solids: readonly Solid[]): Box[] {
  const { hall, waterY } = map;
  const boxes: Box[] = [];
  const shaft = isShaft(map);
  for (const solid of solids) {
    const { min, max, block } = solid;
    if (min[1] < waterY + 0.3 || block?.use === "bar" || block?.use === "wall" || block?.noClimb) continue;
    const [wide, deep] = [max[0] - min[0], max[2] - min[2]];
    // It rests on another one.
    const [x, z] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
    if (solids.some((other) => other !== solid && x > other.min[0] && x < other.max[0] && z > other.min[2] && z < other.max[2] && other.max[1] > min[1] - 0.7 && other.max[1] < max[1])) continue;
    if (!shaft) {
      if (Math.min(wide, deep) < 2.5) continue;
      const inX = Math.min(1.2, wide * 0.3);
      const inZ = Math.min(1.2, deep * 0.3);
      boxes.push({ min: [min[0] + inX, waterY - 0.5, min[2] + inZ], max: [max[0] - inX, min[1], max[2] - inZ] });
      continue;
    }
    // From each wall it touches, along its longer side: two beams.
    const walls = [[0, min[0] < hall.minX, 1], [0, max[0] > hall.maxX, -1], [2, min[2] < hall.minZ, 1], [2, max[2] > hall.maxZ, -1]] as const;
    const from = walls.find(([axis, touches]) => touches && (axis === 0 ? wide : deep) > 2);
    if (!from) continue;
    const [axis, , way] = from;
    const other = axis === 0 ? 2 : 0;
    const reach = (max[axis] - min[axis]) - 1.3;
    const room = max[other] - min[other];
    for (const share of room > 3 ? [0.22, 0.78] : [0.5]) {
      const middle = min[other] + room * share;
      const a: [number, number, number] = [0, min[1] - 0.42, 0];
      const b: [number, number, number] = [0, min[1], 0];
      a[axis] = way > 0 ? min[axis] : max[axis] - reach;
      b[axis] = way > 0 ? min[axis] + reach : max[axis];
      a[other] = middle - 0.22;
      b[other] = middle + 0.22;
      boxes.push({ min: a, max: b });
    }
  }
  return boxes;
}

/** A bar over his head hangs between two posts that stand clear of the slab, unless it ends in something solid. */
function buildBars({ mesh, map }: Build, solids: readonly Solid[]) {
  const CLEAR = 0.55;
  for (const { min, max, block } of solids) {
    if (block?.use !== "bar") continue;
    const axis = max[0] - min[0] > max[2] - min[2] ? 0 : 2;
    const other = 2 - axis;
    const inMiddle = (min[other] + max[other]) / 2;
    const isHeld = solids.some((solid) => solid.block?.use === "wall" && solid.min[1] <= max[1] + 0.01 && solid.max[1] > max[1]
      && solid.min[0] < max[0] && solid.max[0] > min[0] && solid.min[2] < max[2] && solid.max[2] > min[2]);
    if (isHeld) continue;
    for (const side of [-1, 1]) {
      const end = side < 0 ? min[axis] : max[axis];
      const a: [number, number, number] = [0, (min[1] + max[1]) / 2 - 0.08, 0];
      const b: [number, number, number] = [0, (min[1] + max[1]) / 2 + 0.08, 0];
      a[axis] = Math.min(end, end + side * CLEAR);
      b[axis] = Math.max(end, end + side * CLEAR);
      a[other] = inMiddle - 0.08;
      b[other] = inMiddle + 0.08;
      mesh.box("steel", a, b, { color: COLORS.steel, thin: true });
      const post = end + side * (CLEAR + 0.12);
      const c: [number, number, number] = [0, map.waterY - 0.3, 0];
      const d: [number, number, number] = [0, max[1] + 0.25, 0];
      c[axis] = post - 0.12;
      d[axis] = post + 0.12;
      c[other] = inMiddle - 0.12;
      d[other] = inMiddle + 0.12;
      mesh.box("steel", c, d, { color: COLORS.steel, thin: true });
    }
  }
}

/** The frame of a checkpoint: steel with a line of light to both sides, its posts clear of the slab, and a line across the floor. */
function buildFrame({ mesh }: Build, { gate, axis, across, from, to, floorY, topY, outside }: GateFrame) {
  const CLEAR = 0.5;
  const STEEL = 0.07;
  const LIGHT = 0.035;
  const marks = gate + 1;
  // `a` runs along the frame, `c` through it.
  const point = (a: number, y: number, c: number): Vec3 => (axis === "x" ? [a, y, c] : [c, y, a]);
  const box = (look: Look, a0: number, a1: number, y0: number, y1: number, half: number, options: BoxOptions) =>
    mesh.box(look, point(a0, y0, across - half), point(a1, y1, across + half), { thin: true, ...options });
  const through: readonly Face[] = axis === "x" ? ["z+", "z-"] : ["x+", "x-"];
  // The line on the floor: thin enough to run over.
  box("glow", from, to, floorY, floorY + 0.008, gate === 0 ? 0.06 : 0.045, { marks, faces: ["y+"] });
  if (topY <= floorY) return;
  const ends = [outside[0] ? from - CLEAR : from + 0.03, outside[1] ? to + CLEAR : to - 0.03];
  const low = floorY - 0.42;
  for (const [i, at] of ends.entries()) {
    const foot = outside[i] ? low : floorY;
    const half = outside[i] ? STEEL : 0.03;
    box("steel", at - half, at + half, foot, topY + STEEL, half, { color: COLORS.steel });
    box("glow", at - Math.min(LIGHT, half * 0.8), at + Math.min(LIGHT, half * 0.8), floorY + 0.02, topY + LIGHT, half + 0.006, { marks, faces: through });
    // An arm to the side of the slab, under his feet.
    if (outside[i]) box("steel", Math.min(at, i === 0 ? from : to), Math.max(at, i === 0 ? from : to), low, low + 0.12, 0.05, { color: COLORS.steel });
  }
  box("steel", ends[0], ends[1], topY - STEEL, topY + STEEL, STEEL, { color: COLORS.steel });
  box("glow", ends[0], ends[1], topY - LIGHT, topY + LIGHT, STEEL + 0.006, { marks, faces: through });
}

/** Where there is room for writing on the walls, and how high it is. */
function roomForSigns(map: MovementMap) {
  if (!isShaft(map)) {
    const split = map.waterY + PALE_HIGH;
    return { rows: { name: [(split + map.hall.roofY - TEAL.underRoof) / 2], number: [split - 2.9] }, size: { name: 4.2, number: 3.2 } };
  }
  const rows = wallRows(map).map((y) => y - WALL_LAMPS.gap / 2).filter((y) => y > map.waterY + 1);
  return { rows: { name: rows, number: rows }, size: { name: 2.6, number: 2.4 } };
}

function buildHall({ mesh, map, fine }: Build, solids: readonly Solid[], signs: readonly Sign[]) {
  const { waterY, hall, pipes } = map;
  const { roofY } = hall;
  const [minX, maxX, minZ, maxZ] = [hall.minX - WALL_GAP, hall.maxX + WALL_GAP, hall.minZ - WALL_GAP, hall.maxZ + WALL_GAP];
  const foot = waterY - 1;
  const shaft = isShaft(map);
  const walls = [["x+", minX, minZ, maxZ], ["x-", maxX, minZ, maxZ], ["z+", minZ, minX, maxX], ["z-", maxZ, minX, maxX]] as const;
  const rows = wallRows(map);
  const split = waterY + PALE_HIGH;
  for (const [face, plane, from, to] of walls) {
    const { n, u, v } = FACES[face];
    const alongX = face[0] === "z";
    const at = (along: number, y: number): Vec3 => (alongX ? [along, y, plane] : [plane, y, along]);
    const middle = (from + to) / 2;
    const wallRow = (look: Look, color: string, y0: number, y1: number, detail: number) =>
      mesh.plate(look, at(middle, (y0 + y1) / 2), n, u, v, to - from, y1 - y0, { color, large: true, fine: detail * fine });
    /** Something on the wall, `deep` out of it. */
    const fixed = (look: Look, a0: number, a1: number, y0: number, y1: number, deep: number, options: BoxOptions) => {
      const a = at(a0, y0);
      const b = addTo(at(a1, y1), n, deep);
      mesh.box(look, [Math.min(a[0], b[0]), y0, Math.min(a[2], b[2])], [Math.max(a[0], b[0]), y1, Math.max(a[2], b[2])], { thin: true, faces: (Object.keys(FACES) as Face[]).filter((side) => FACES[side].n.some((part, i) => part * n[i] >= 0) && side !== opposite(face)), ...options });
    };
    if (shaft) {
      let y = foot;
      for (const row of [...rows, roofY + 0.15]) {
        wallRow("hall", COLORS.shaft, y, row - 0.15, 1.5);
        if (row > roofY) break;
        wallRow("steel", COLORS.band, row - 0.15, row + 0.15, 2);
        const count = Math.floor((to - from) / WALL_LAMPS.step);
        for (let i = 0; i < count; i += 1) {
          const along = middle + (i - (count - 1) / 2) * WALL_LAMPS.step;
          fixed("lamp", along - WALL_LAMPS.length / 2, along + WALL_LAMPS.length / 2, row - WALL_LAMPS.high / 2, row + WALL_LAMPS.high / 2, 0.06, {});
        }
        y = row + 0.15;
      }
      continue;
    }
    wallRow("hall", COLORS.hallPale, foot, split, 1);
    wallRow("hall", COLORS.hallDark, split, roofY, 1);
    fixed("steel", from, to, split - 0.08, split + 0.08, 0.08, { color: COLORS.band });
    fixed("glow", from, to, roofY - TEAL.underRoof - TEAL.high / 2, roofY - TEAL.underRoof + TEAL.high / 2, 0.06, {});
    // Posts of steel, flat where anybody could run into one.
    const gap = 7.5;
    const count = Math.floor((to - from - 1) / gap) + 1;
    for (let i = 0; i < count; i += 1) {
      const along = middle + (i - (count - 1) / 2) * gap;
      // Not through a word.
      if (signs.some((sign) => sign.face === face && Math.abs(sign.at[alongX ? 0 : 2] - along) < sign.width / 2 + 0.4)) continue;
      const isNear = solids.some(({ min, max }) => {
        const p = at(along, 0);
        return p[0] > min[0] - 2.5 && p[0] < max[0] + 2.5 && p[2] > min[2] - 2.5 && p[2] < max[2] + 2.5;
      });
      fixed("steel", along - 0.14, along + 0.14, foot, roofY, isNear ? 0.08 : 0.34, { color: COLORS.steel });
    }
  }

  // The roof: dark, with beams, and what hangs under it.
  const [midX, midZ] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  mesh.plate("roof", [midX, roofY, midZ], FACES["y-"].n, FACES["y-"].u, FACES["y-"].v, maxX - minX, maxZ - minZ, { color: COLORS.roof, large: true, fine: 0.5 * fine });
  const beams = Math.floor((maxZ - minZ - 1) / 5) + 1;
  for (let i = 0; i < beams; i += 1) {
    const z = midZ + (i - (beams - 1) / 2) * 5;
    mesh.box("steel", [minX, roofY - 0.5, z - 0.14], [maxX, roofY, z + 0.14], { color: COLORS.roof, thin: true, faces: ["y-", "z+", "z-"], corners: true });
  }
  const lamps = roofLamps(map);
  for (let i = 0; i < lamps.count; i += 1) {
    const x = lamps.first + i * lamps.gap;
    const count = Math.floor((maxZ - minZ) / ROOF_LAMPS.step);
    mesh.box("steel", [x - 0.16, lamps.y + 0.05, minZ + 0.5], [x + 0.16, lamps.y + 0.17, maxZ - 0.5], { color: COLORS.steel, thin: true, corners: true });
    for (let k = 0; k < count; k += 1) {
      const z = midZ + (k - (count - 1) / 2) * ROOF_LAMPS.step;
      mesh.box("lamp", [x - ROOF_LAMPS.halfWidth, lamps.y - 0.05, z - ROOF_LAMPS.length / 2], [x + ROOF_LAMPS.halfWidth, lamps.y + 0.05, z + ROOF_LAMPS.length / 2], { thin: true, faces: ["y-", "x+", "x-", "z+", "z-"] });
    }
  }

  // A pipe is clad in narrow sheets, its rings run round it.
  for (const { x, z, radius } of pipes) {
    const sheets = Math.round((radius * 2 * Math.PI) / 0.55 / 4) * 4;
    const width = 2 * radius * Math.sin(Math.PI / sheets);
    const ring = (look: Look, y0: number, y1: number, out: number, options: BoxOptions) => {
      for (let i = 0; i < sheets; i += 1) {
        const turn = ((i + 0.5) / sheets) * Math.PI * 2;
        const n: Vec3 = [Math.cos(turn), 0, Math.sin(turn)];
        const far = (radius + out) * Math.cos(Math.PI / sheets);
        mesh.plate(look, [x + n[0] * far, (y0 + y1) / 2, z + n[2] * far], n, [n[2], 0, -n[0]], [0, 1, 0], (width * (radius + out)) / radius, y1 - y0, options);
      }
    };
    ring("pipe", foot, roofY, 0, { color: COLORS.pipe, large: true, fine: 2 * fine });
    for (const y of ringsOf(map)) ring("glow", y - 0.05, y + 0.05, 0.012, {});
  }
}

const opposite = (face: Face): Face => `${face[0]}${face[1] === "+" ? "-" : "+"}` as Face;

function buildSigns({ mesh, map, fine }: Build, signs: readonly Sign[], arrows: readonly Sign[], rectOf: (text: string) => WritingRect) {
  const split = map.waterY + PALE_HIGH;
  const shaft = isShaft(map);
  for (const { text, face, at, width, height } of signs) {
    const { n, u, v } = FACES[face];
    const isPale = at[1] < split;
    // A sheet before the wall with the same look, so only the paint is seen of it.
    mesh.plate("hall", addTo(at, n, 0.03 - WALL_GAP), n, u, v, width, height, {
      color: shaft ? COLORS.shaft : isPale ? COLORS.hallPale : COLORS.hallDark, large: true, fine: 1.5 * fine, writing: rectOf(text), marks: isPale && !shaft ? INK.dark : INK.pale,
    });
  }
  for (const { text, face, at, width, height } of arrows) {
    const { n, u, v } = FACES[face];
    mesh.plate("block", addTo(at, n, 0.006), n, u, v, width, height, { color: COLORS.block, large: true, fine: 2.5 * fine, writing: rectOf(text), marks: INK.teal });
  }
}

/** Everything that is written on a map. */
export function textsOf(map: MovementMap): string[] {
  return [map.name.toUpperCase(), "FINISH", ...map.gates.slice(1).map((_, i) => String(i + 1)), ">", "<"];
}

export type MovesPieces = { geometry: THREE.BufferGeometry; light: THREE.DataTexture; hits: THREE.BufferGeometry; source: MovesLight };

/**
 * A whole movement map as one mesh with its light, and beside it the plain shape that fists, blades and
 * boots meet. Everything comes from the map's data. It stops now and then, so that no page waits for it.
 */
export function* buildMoves(map: MovementMap, rectOf: (text: string) => WritingRect, fine: number): Generator<void, MovesPieces> {
  const solids = solidsOf(map);
  const supports = supportsOf(map, solids);
  const source = new MovesLight(map, shadesOf(map, solids, supports));
  const mesh: Mesh = new HallMesh<Look>(() => source, MOVES_LOOK, HIT_AS);
  const build: Build = { mesh, map, fine };
  const { rows, size } = roomForSigns(map);
  const frames = framesOf(map, solids);
  const signs = signsOf(map, solids, frames, rows, size);
  buildHall(build, solids, signs);
  yield;
  buildBlocks(build, solids, platesOf(map, solids));
  for (const solid of solids) if (solid.ramp) buildRamp(build, solid, solid.ramp);
  const sides: readonly Face[] = ["x+", "x-", "z+", "z-"];
  for (const box of supports) mesh.box("side", box.min, box.max, { color: COLORS.pier, thin: true, faces: isShaft(map) ? [...sides, "y-"] : sides, part: box, fine: 2 * fine, large: true });
  buildBars(build, solids);
  for (const frame of frames) buildFrame(build, frame);
  yield;
  buildSigns(build, signs, arrowsOf(map, solids), rectOf);
  // The walls of the hall and the pipe stop a fist as well.
  const { hall } = map;
  const bed = bedOf(map);
  const [x0, x1, z0, z1] = [hall.minX - WALL_GAP, hall.maxX + WALL_GAP, hall.minZ - WALL_GAP, hall.maxZ + WALL_GAP];
  mesh.solid("hall", [x0 - 1, bed, z0 - 1], [x0, hall.roofY, z1 + 1]);
  mesh.solid("hall", [x1, bed, z0 - 1], [x1 + 1, hall.roofY, z1 + 1]);
  mesh.solid("hall", [x0, bed, z0 - 1], [x1, hall.roofY, z0]);
  mesh.solid("hall", [x0, bed, z1], [x1, hall.roofY, z1 + 1]);
  for (const { center: [x, y, z], size: [a, b, c] } of pipeBoxes(map)) mesh.solid("hall", [x - a / 2, y - b / 2, z - c / 2], [x + a / 2, y + b / 2, z + c / 2]);
  return { ...(yield* mesh.buildSlowly()), source };
}
