import { MAP_COLORS } from "../map-palette";
import { BOT_ARENA_VOLUMES, FIRING_LINE_Z, RANGE_DISTANCE_LINES } from "../playground/layout";
import {
  DOORWAY, DOORWAY_WALLS, FURNITURE, type Furniture, type Hall, HALL_BACK_Z, HALL_HEIGHT, HALL_WALL, HALLS, hallAt, LAMPS, lampLines, lampRows,
  middleOf, RUN_PIECES, type RunPiece, SWITCHES,
} from "./halls";
import { type Box, HallLight, type Vec3 } from "./hall-light";
import { type BoxOptions, type Face, HallMesh, type Look } from "./hall-mesh";
import { type Stencil, stencilNumber, stencilOf, writing, type WritingRect } from "./hall-writing";

/**
 * What the three halls are built of, piece by piece, as boxes and pipes with a
 * look each. Nothing here stands further out of a wall than 15 cm or lower than
 * 2.5 m without being a block of the map as well (playground/layout.ts), so what
 * one sees is what one bumps into.
 */

const STEEL = "#474b4d";
const DARK_STEEL = "#303335";
const BLACK = "#18191a";
const PALE_STEEL = "#8f9698";
const PLY = "#8b8170";

/** Height of the pale band, of the slats over it, and of the colored line. */
const PALE_TOP = 2.6;
const SLATS_TOP = 5.62;
const LINE_Y = 5.72;
/** From one steel post of the side walls to the next; the numbers stand between them. */
const POST_GAP = 10;

const NUMBER_SIZE = { width: 2.98, height: 2.3 } as const;
/** The near numbers also hang under the roof, at the edge of the first view. */
const HANGING = [10, 20, 30] as const;
const HANGING_ANGLE = (27 * Math.PI) / 180;

type Add = (look: Look, min: Vec3, max: Vec3, options?: BoxOptions) => void;

/** A box against a wall across x: from the wall (at `x`, looking along `side`) out by `out`. */
function onSide(add: Add, look: Look, x: number, side: 1 | -1, out: number, y0: number, y1: number, z0: number, z1: number, options: BoxOptions = {}) {
  const face: Face = side > 0 ? "x+" : "x-";
  add(look, [Math.min(x, x + side * out), y0, z0], [Math.max(x, x + side * out), y1, z1], {
    faces: out > 0.002 ? [face, "y+", "y-", "z+", "z-"] : [face], ...options,
  });
}

/** The parts of `from`..`to` that lie outside of the gaps. */
function without(from: number, to: number, gaps: readonly (readonly [number, number])[]): [number, number][] {
  const parts: [number, number][] = [];
  let at = from;
  for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) {
    if (b <= at || a >= to) continue;
    if (a > at) parts.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < to) parts.push([at, to]);
  return parts;
}

function sideWall(add: Add, hall: Hall, side: 1 | -1) {
  const x = side > 0 ? hall.minX : hall.maxX;
  const { minZ, maxZ } = hall;
  const isShared = DOORWAY_WALLS.some((wall) => Math.abs(wall - x) < 0.5);
  const door: [number, number] = [DOORWAY.minZ, DOORWAY.maxZ];
  const wall = { thin: true, fine: 3 };
  const face: Face = side > 0 ? "x+" : "x-";
  const sheet = (look: Look, y0: number, y1: number, z0: number, z1: number, options: BoxOptions = {}) =>
    onSide(add, look, x, side, 0.001, y0, y1, z0, z1, { ...wall, faces: [face], ...options });

  // The pale band, up to where the slats begin.
  for (const [a, b] of isShared ? without(minZ, maxZ, [door]) : [[minZ, maxZ] as [number, number]]) sheet("panel", 0, PALE_TOP, a, b);
  // The slats, with the distances painted on them on the range.
  const numbers = hall.id === "range" ? RANGE_DISTANCE_LINES.map(({ metres }) => metres) : [];
  const spots = numbers.map((metres) => [-metres - NUMBER_SIZE.width / 2, -metres + NUMBER_SIZE.width / 2] as const);
  const overDoor = isShared ? [[DOORWAY.minZ, DOORWAY.maxZ] as const] : [];
  for (const [a, b] of without(minZ, maxZ, [...spots, ...overDoor])) sheet("slats", PALE_TOP, SLATS_TOP, a, b);
  if (isShared) sheet("slats", DOORWAY.height, SLATS_TOP, ...door);
  numbers.forEach((metres, i) => {
    const [a, b] = spots[i];
    const low = PALE_TOP + 0.36;
    sheet("slats", PALE_TOP, low, a, b);
    sheet("slats", low, low + NUMBER_SIZE.height, a, b, { writing: writing.number(metres) });
    sheet("slats", low + NUMBER_SIZE.height, SLATS_TOP, a, b);
  });
  sheet("rear", SLATS_TOP, HALL_HEIGHT, minZ, maxZ);

  const steel = { color: STEEL, corners: true, thin: true };
  for (const [a, b] of isShared ? without(minZ, maxZ, [[door[0] - 0.2, door[1] + 0.2]]) : [[minZ, maxZ] as [number, number]]) {
    // Skirting, and the ledge with the light for the pale band under it.
    onSide(add, "steel", x, side, 0.03, 0, 0.13, a, b, { ...steel, color: DARK_STEEL });
    onSide(add, "steel", x, side, 0.07, PALE_TOP - 0.03, PALE_TOP + 0.07, a, b, steel);
    // Where the carts would scrape along the wall: a rail of dark rubber in a steel channel.
    onSide(add, "steel", x, side, 0.03, 0.62, 0.86, a, b, { ...steel, faces: [face, "y+", "y-"] });
    onSide(add, "rubber", x, side, 0.055, 0.66, 0.82, a, b, { corners: true, thin: true, color: DARK_STEEL });
  }
  // A channel of steel with the colored line in it.
  onSide(add, "steel", x, side, 0.09, LINE_Y - 0.12, LINE_Y - 0.035, minZ, maxZ, steel);
  onSide(add, "steel", x, side, 0.09, LINE_Y + 0.035, LINE_Y + 0.12, minZ, maxZ, steel);
  onSide(add, "glow", x, side, 0.05, LINE_Y - 0.035, LINE_Y + 0.035, minZ, maxZ, { thin: true, faces: [face] });
  for (let z = -POST_GAP / 2; z > minZ; z -= POST_GAP) post(add, x, side, z);
  if (!isShared) post(add, x, side, 5);
}

/** A steel post from floor to roof, with a foot and a cap plate. */
function post(add: Add, x: number, side: 1 | -1, z: number) {
  const steel = { color: STEEL, corners: true };
  onSide(add, "steel", x, side, 0.05, 0, HALL_HEIGHT, z - 0.15, z + 0.15, steel);
  onSide(add, "steel", x, side, 0.13, 0, HALL_HEIGHT, z - 0.05, z + 0.05, steel);
  onSide(add, "steel", x, side, 0.14, 0, 0.16, z - 0.2, z + 0.2, { ...steel, color: DARK_STEEL });
}

function trap(add: Add, { minX, maxX, minZ }: Hall) {
  const steel = { color: STEEL, corners: true };
  const z = minZ;
  const sheet = { faces: ["z+"] as Face[], thin: true, fine: 3 };
  add("trap", [minX, 0, z - 0.01], [maxX, 4.2, z], sheet);
  add("panel", [minX, 4.5, z - 0.01], [maxX, 6.2, z], sheet);
  add("rear", [minX, 6.2, z - 0.01], [maxX, HALL_HEIGHT, z], sheet);
  // The hood with the light of the trap, on arms; and the steel edge that keeps the crumbs in.
  add("steel", [minX, 4.42, z], [maxX, 4.52, z + 0.9], { ...steel, faces: ["y+", "y-", "z+"] });
  add("steel", [minX, 4.2, z + 0.84], [maxX, 4.46, z + 0.9], { ...steel, faces: ["z+", "z-", "y-"] });
  add("lamp", [minX + 0.3, 4.4, z + 0.62], [maxX - 0.3, 4.419, z + 0.74], { faces: ["y-"], thin: true });
  add("steel", [minX, 0, z], [maxX, 0.24, z + 0.12], { ...steel, faces: ["y+"], color: PALE_STEEL });
  add("warning", [minX, 0, z + 0.115], [maxX, 0.24, z + 0.12], { ...steel, faces: ["z+"], thin: true });
  for (let x = minX + 2.2; x < maxX - 1; x += 5.03) {
    add("steel", [x - 0.05, 0.24, z], [x + 0.05, 4.42, z + 0.09], { ...steel, faces: ["x-", "x+", "z+"] });
    add("steel", [x - 0.03, 4.52, z], [x + 0.03, 4.62, z + 0.8], { ...steel, thin: true });
  }
}

/** The wall behind the shooter: panels, a lit window, the canopy with the light over the switches. */
function rearWall(add: Add, hall: Hall) {
  const { minX, maxX, maxZ: z } = hall;
  const middle = middleOf(hall);
  const wall = { faces: ["z-"] as Face[], thin: true, fine: 3 };
  const steel = { color: STEEL, corners: true };
  const half = Math.min(21, (maxX - minX) / 2 - 1.2);
  add("rear", [minX, 0, z], [maxX, 3.4, z + 0.01], wall);
  add("rear", [minX, 5.3, z], [maxX, HALL_HEIGHT, z + 0.01], wall);
  add("rear", [minX, 3.4, z], [middle - half, 5.3, z + 0.01], wall);
  add("rear", [middle + half, 3.4, z], [maxX, 5.3, z + 0.01], wall);
  add("window", [middle - half, 3.4, z - 0.01], [middle + half, 5.3, z], { faces: ["z-"], corners: true });
  add("steel", [middle - half - 0.1, 3.3, z - 0.13], [middle + half + 0.1, 3.42, z], { ...steel, faces: ["y+", "y-", "z-"] });
  add("steel", [middle - half - 0.1, 5.24, z - 0.1], [middle + half + 0.1, 5.38, z], { ...steel, faces: ["y+", "y-", "z-"] });
  for (const at of [middle - half, middle + half]) add("steel", [at - 0.08, 3.42, z - 0.1], [at + 0.08, 5.24, z], steel);
  add("steel", [minX, 0, z - 0.03], [maxX, 0.13, z], { ...steel, color: DARK_STEEL, faces: ["y+", "z-"], thin: true });
  // The canopy: a shelf of steel on brackets.
  const wide = (maxX - minX) / 2 - 0.6;
  const from = middle - wide;
  add("steel", [from, 2.68, z - 0.7], [middle + wide, 2.76, z], { ...steel, faces: ["y+", "y-", "z-", "x-", "x+"] });
  add("lamp", [from + 0.2, 2.665, z - 0.6], [middle + wide - 0.2, 2.679, z - 0.5], { faces: ["y-"], thin: true });
  add("glow", [from, 2.7, z - 0.706], [middle + wide, 2.735, z - 0.7], { faces: ["z-"], thin: true });
  // Its brackets, one arm and a plate each. Halfway between the joints of the panels.
  for (let x = middle - Math.floor((wide - 1.3) / 5) * 5 - 1.25; x < middle + wide; x += 2.5) {
    if (x < from) continue;
    add("steel", [x - 0.02, 2.625, z - 0.66], [x + 0.02, 2.68, z], { ...steel, thin: true });
    add("steel", [x - 0.03, 2.4, z - 0.03], [x + 0.03, 2.625, z], { ...steel, thin: true });
  }
  outlets(add, hall);
  screen(add, middle + 5.4, z, writing.plan(hall.id));
  screen(add, middle - 5.4, z, writing.map);
}

/** Cables come down the wall in pipes: to the screens, to sockets, and to a grey box at each end. */
function outlets(add: Add, hall: Hall) {
  const middle = middleOf(hall);
  const z = hall.maxZ;
  const steel = { corners: true, thin: true, faces: ["x-", "x+", "y+", "y-", "z-"] as Face[] };
  const pipe = (x: number, y0: number, y1: number) => {
    add("steel", [x - 0.014, y0, z - 0.034], [x + 0.014, y1, z - 0.006], { ...steel, color: "#6d7375" });
    for (let y = y0 + 0.3; y < y1 - 0.05; y += 0.6) add("steel", [x - 0.03, y - 0.012, z - 0.038], [x + 0.03, y + 0.012, z], { ...steel, color: STEEL });
  };
  for (const side of [-1, 1]) {
    pipe(middle + side * 5.4, 2.46, 2.68);
    const socket = middle + side * 3.4;
    pipe(socket, 0.5, 2.68);
    add("steel", [socket - 0.06, 0.32, z - 0.055], [socket + 0.06, 0.5, z], { ...steel, color: PALE_STEEL });
    add("steel", [socket - 0.035, 0.36, z - 0.06], [socket + 0.035, 0.46, z - 0.055], { ...steel, color: BLACK });
    const box = middle + side * 18.2;
    pipe(box - 0.12, 1.86, 2.68);
    pipe(box + 0.12, 1.86, 2.68);
    add("locker", [box - 0.3, 1.02, z - 0.15], [box + 0.3, 1.86, z], { ...steel, color: "#6d7375" });
    add("warning", [box - 0.3, 0.96, z - 0.15], [box + 0.3, 1.02, z], { ...steel });
  }
}

function screen(add: Add, x: number, z: number, shown: WritingRect) {
  const [w, h] = [2.4, 1.35];
  add("steel", [x - w / 2 - 0.05, 1.02, z - 0.09], [x + w / 2 + 0.05, 1.02 + h + 0.1, z - 0.002], { color: BLACK, corners: true });
  add("screen", [x - w / 2, 1.07, z - 0.095], [x + w / 2, 1.07 + h, z - 0.09], { faces: ["z-"], thin: true, corners: true, writing: shown });
}

function roof(add: Add, mesh: HallMesh, hall: Hall) {
  const { minX, maxX, minZ, maxZ } = hall;
  const steel = { color: DARK_STEEL, corners: true, thin: true };
  add("deck", [minX, HALL_HEIGHT, minZ], [maxX, HALL_HEIGHT + 0.01, maxZ], { faces: ["y-"], fine: 1, thin: true });
  const rows = lampRows(hall);
  const firstEdge = LAMPS.firstZ + LAMPS.gapZ / 2;
  for (let i = 0; i <= rows; i += 1) {
    const z = firstEdge - i * LAMPS.gapZ;
    // Boards that swallow sound hang across the hall and carry the lamps; one flange below each.
    add("foam", [minX + 1.7, 6.26, z - 0.05], [maxX - 1.7, 6.9, z + 0.05], { color: "#33383b", corners: true, faces: ["z+", "z-", "x-", "x+"], thin: true });
    add("steel", [minX + 1.7, 6.2, z - 0.09], [maxX - 1.7, 6.26, z + 0.09], { ...steel, faces: ["z+", "z-", "y-", "x-", "x+"] });
  }
  const far = firstEdge - rows * LAMPS.gapZ;
  for (const x of lampLines(hall)) {
    add("steel", [x - 0.035, 6.1, far], [x + 0.035, 6.2, firstEdge], { ...steel, faces: ["x-", "x+"] });
    for (let row = 0; row < rows; row += 1) {
      const z = LAMPS.firstZ - row * LAMPS.gapZ;
      const [a, b] = [z - LAMPS.length / 2, z + LAMPS.length / 2];
      const wide = LAMPS.halfWidth + 0.025;
      add("steel", [x - wide, LAMPS.y, a - 0.03], [x + wide, 6.1, b + 0.03], { ...steel, color: STEEL, faces: ["x-", "x+", "y+", "z+", "z-"] });
      add("lamp", [x - LAMPS.halfWidth, LAMPS.y - 0.012, a], [x + LAMPS.halfWidth, LAMPS.y + 0.004, b], { faces: ["y-", "x-", "x+"], thin: true });
    }
  }
  // Air along both walls, over the colored line.
  for (const x of [minX + 0.85, maxX - 0.85]) {
    mesh.rod("duct", [x, 6.45, maxZ], [x, 6.45, minZ], 0.27, "#5c6163", 16);
    for (let z = maxZ - 1.5; z > minZ; z -= 5) add("steel", [x - 0.3, 6.43, z - 0.025], [x + 0.3, HALL_HEIGHT, z + 0.025], { ...steel, faces: ["z+", "z-"] });
  }
}

function hangingNumbers(add: Add) {
  for (const metres of HANGING) {
    for (const side of [-1, 1]) {
      const x = side * metres * Math.tan(HANGING_ANGLE);
      // Each a little lower and larger than the one before it, so none hides the next.
      const height = 0.92 + metres * 0.022;
      const width = height * 1.42;
      const top = metres === 10 ? 5.35 : 5.8;
      const z = -metres;
      add("sign", [x - width / 2, top - height, z - 0.03], [x + width / 2, top, z + 0.03], { color: BLACK, corners: true, faces: ["x-", "x+", "y+", "y-", "z-"] });
      const inner = height * 0.84;
      const wide = inner * 1.297;
      const middle = top - height / 2;
      add("sign", [x - width / 2, top - height, z + 0.029], [x + width / 2, top, z + 0.03], { color: BLACK, corners: true, faces: ["z+"], thin: true });
      add("sign", [x - wide / 2, middle - inner / 2, z + 0.03], [x + wide / 2, middle + inner / 2, z + 0.034], {
        color: BLACK, corners: true, faces: ["z+"], thin: true, writing: writing.number(metres),
      });
      for (const at of [-0.4, 0.4]) add("steel", [x + at * width - 0.012, top, z - 0.012], [x + at * width + 0.012, 7, z + 0.012], { color: STEEL, corners: true, thin: true });
    }
  }
}

function doorway(add: Add, wall: number) {
  const { minZ, maxZ, height } = DOORWAY;
  const [left, right] = [wall - HALL_WALL / 2, wall + HALL_WALL / 2];
  const steel = { color: DARK_STEEL, corners: true };
  // Lining of the way: a frame that stands out of the wall on both sides.
  add("steel", [left - 0.07, 0, minZ - 0.22], [right + 0.07, height + 0.2, minZ + 0.02], { ...steel, faces: ["x-", "x+", "z+", "z-", "y+"] });
  add("steel", [left - 0.07, 0, maxZ - 0.02], [right + 0.07, height + 0.2, maxZ + 0.22], { ...steel, faces: ["x-", "x+", "z+", "z-", "y+"] });
  add("steel", [left - 0.07, height - 0.02, minZ - 0.02], [right + 0.07, height + 0.2, maxZ + 0.02], { ...steel, faces: ["x-", "x+", "y+", "y-"] });
  add("glow", [wall - 0.05, height - 0.026, minZ + 0.1], [wall + 0.05, height - 0.02, maxZ - 0.1], { faces: ["y-"], thin: true });
  for (const [x, a, b] of [[left - 0.075, "x-", 1], [right + 0.075, "x+", 1]] as const) {
    void b;
    add("glow", [x - 0.004, height + 0.05, minZ + 0.1], [x + 0.004, height + 0.075, maxZ - 0.1], { faces: [a], thin: true });
  }
  add("steel", [left, -0.01, minZ], [right, 0.004, maxZ], { ...steel, color: STEEL, faces: ["y+"], thin: true });
  // Over it the name of the hall it leads to.
  const middle = (minZ + maxZ) / 2;
  for (const side of [-1, 1] as const) {
    const x = side < 0 ? left : right;
    const next = hallAt(x - side * 1);
    const face: Face = side < 0 ? "x-" : "x+";
    onSide(add, "sign", x, side, 0.08, height + 0.42, height + 1.12, middle - 1.42, middle + 1.42, { color: BLACK, corners: true });
    onSide(add, "sign", x + side * 0.08, side, 0.003, height + 0.47, height + 1.07, middle - 1.32, middle + 1.32, {
      color: BLACK, corners: true, thin: true, faces: [face], writing: writing.name(next.id),
    });
    onSide(add, "glow", x, side, 0.085, height + 0.42, height + 0.445, middle - 1.42, middle + 1.42, { faces: [face], thin: true });
  }
}

/** A cover block: sheets a little back in a frame of steel, on a foot. Bullets and the player meet the plain block. */
function cover(mesh: HallMesh, min: Vec3, max: Vec3, number: number) {
  const part: Box = { min, max };
  const color = MAP_COLORS.hallCover;
  const [t, back] = [0.055, 0.014];
  const FOOT = 0.09;
  const thin = { part, thin: true, corners: true };
  const sheet = { part, thin: true, fine: 9 };
  mesh.solid("cover", min, max);
  mesh.box("cover", [min[0] + back, FOOT, min[2] + back], [max[0] - back, max[1] - back, max[2] - back], {
    ...sheet, color, faces: ["x-", "x+", "z-", "z+", "y+"],
    // Its number low at the left, as one faces it.
    stencil: { on: ["z-", "z+"], which: stencilNumber(number), at: [-(max[0] - min[0]) / 2 + 0.52, (max[1] - FOOT) * -0.5 + 0.5], size: [0.44, 0.44] },
  });
  const frame = "#59646a";
  for (const x of [min[0], max[0] - t]) {
    for (const z of [min[2], max[2] - t]) mesh.box("cover", [x, FOOT, z], [x + t, max[1], z + t], { ...thin, color: frame, faces: ["x-", "x+", "z-", "z+", "y+"] });
  }
  for (const [y0, y1] of [[max[1] - t, max[1]], [FOOT, FOOT + t]]) {
    const top = y1 === max[1];
    for (const z of [min[2], max[2] - t]) {
      mesh.box("cover", [min[0] + t, y0, z], [max[0] - t, y1, z + t], { ...thin, color: frame, faces: top ? ["z-", "z+", "y+", "y-"] : ["z-", "z+", "y+"] });
    }
    for (const x of [min[0], max[0] - t]) {
      mesh.box("cover", [x, y0, min[2] + t], [x + t, y1, max[2] - t], { ...thin, color: frame, faces: top ? ["x-", "x+", "y+", "y-"] : ["x-", "x+", "y+"] });
    }
  }
  mesh.box("steel", [min[0] + 0.03, 0, min[2] + 0.03], [max[0] - 0.03, FOOT, max[2] - 0.03], { ...thin, color: BLACK, faces: ["x-", "x+", "z-", "z+"] });
  // Plates at the corners, bolted to the floor.
  for (const x of [min[0] + 0.02, max[0] - 0.18]) {
    for (const z of [min[2] + 0.02, max[2] - 0.18]) mesh.box("steel", [x - 0.02, 0, z - 0.02], [x + 0.18, 0.022, z + 0.18], { ...thin, color: STEEL, faces: ["x-", "x+", "z-", "z+", "y+"] });
  }
}

function furniture(add: Add, mesh: HallMesh, item: Furniture, index: number) {
  const { kind, minX, maxX, minZ, maxZ, height } = item;
  const part: Box = { min: [minX, 0, minZ], max: [maxX, height, maxZ] };
  const thin = { part, corners: true, thin: true };
  const seen: Face[] = ["x-", "x+", "y+", "z-"];
  mesh.solid(kind === "bench" || kind === "table" ? "wood" : "steel", part.min, part.max);
  if (kind === "cabinet") {
    add("steel", [minX + 0.04, 0, minZ + 0.05], [maxX - 0.04, 0.09, maxZ], { ...thin, color: BLACK, faces: ["x-", "x+", "z-"] });
    add("locker", [minX, 0.09, minZ + 0.02], [maxX, height - 0.04, maxZ], { ...thin, color: STEEL, faces: ["x-", "x+", "z-"] });
    add("steel", [minX - 0.02, height - 0.04, minZ], [maxX + 0.02, height, maxZ], { ...thin, color: PALE_STEEL, faces: seen });
    // The board the switches hang on.
    const top = SWITCHES.y + 0.62;
    add("steel", [minX, height, maxZ - 0.07], [maxX, top, maxZ], { ...thin, color: DARK_STEEL, faces: seen });
    add("glow", [minX, top - 0.006, maxZ - 0.076], [maxX, top + 0.018, maxZ - 0.07], { ...thin, faces: ["z-"] });
  } else if (kind === "bench") {
    for (let i = 0; i < 3; i += 1) {
      const z = minZ + 0.02 + i * 0.16;
      add("wood", [minX, height - 0.045, z], [maxX, height, z + 0.135], { ...thin, color: PLY, faces: ["x-", "x+", "y+", "z-", "z+"] });
    }
    for (const x of [minX + 0.3, (minX + maxX) / 2, maxX - 0.3]) {
      add("steel", [x - 0.03, height - 0.1, minZ + 0.04], [x + 0.03, height - 0.045, maxZ], { ...thin, color: DARK_STEEL });
      add("steel", [x - 0.03, 0, minZ + 0.04], [x + 0.03, height - 0.1, minZ + 0.09], { ...thin, color: DARK_STEEL });
      add("steel", [x - 0.06, 0, minZ], [x + 0.06, 0.012, minZ + 0.14], { ...thin, color: DARK_STEEL });
    }
    // Hooks over it.
    add("steel", [minX, 1.72, maxZ - 0.03], [maxX, 1.8, maxZ], { ...thin, color: DARK_STEEL, faces: seen });
    for (let x = minX + 0.2; x < maxX; x += 0.4) add("steel", [x - 0.012, 1.68, maxZ - 0.1], [x + 0.012, 1.74, maxZ - 0.03], { ...thin, color: PALE_STEEL });
  } else if (kind === "lockers") {
    add("steel", [minX, 0, minZ + 0.04], [maxX, 0.08, maxZ], { ...thin, color: BLACK, faces: ["x-", "x+", "z-"] });
    const color = index % 2 ? "#5b6265" : "#4d5356";
    add("locker", [minX, 0.08, minZ + 0.02], [maxX, height, maxZ], { ...thin, color, faces: ["x-", "x+", "y+"] });
    const doors = Math.round((maxX - minX) / 0.6);
    for (let i = 0; i < doors; i += 1) {
      const x = maxX - (i + 1) * 0.6;
      add("locker", [x, 0.08, minZ], [x + 0.6, height, minZ + 0.02], {
        ...thin, color, faces: ["z-"], stencil: { on: ["z-"], which: stencilNumber(((index * 5 + i) % 20) + 1), at: [0, 0.48], size: [0.15, 0.15] },
      });
    }
    add("crate", [minX + 0.2, height, minZ + 0.06], [minX + 1.0, height + 0.32, maxZ - 0.05], { ...thin, color: "#363b3c" });
  } else if (kind === "shelf") {
    for (const x of [minX, (minX + maxX) / 2 - 0.02, maxX - 0.04]) {
      for (const z of [minZ, maxZ - 0.05]) add("steel", [x, 0, z], [x + 0.04, height, z + 0.04], { ...thin, color: STEEL });
    }
    [0.12, 0.8, 1.46, height - 0.04].forEach((y, level) => {
      add("steel", [minX, y, minZ], [maxX, y + 0.04, maxZ], { ...thin, color: STEEL });
      if (level === 3) return;
      const boxes = [[0.08, 0.72, 0.4], [0.86, 0.44, 0.3], [1.5, 0.62, 0.46], [2.2, 0.5, 0.34]];
      boxes.forEach(([at, w, h], i) => {
        if ((level * 3 + i + index) % 5 === 0) return;
        const look: Look = (level + i) % 3 === 2 ? "wood" : "crate";
        const high = Math.min(h, 0.56);
        const color = look === "wood" ? "#96897a" : ["#505657", "#2d3032", "#777a70"][(level * 2 + i) % 3];
        const x0 = minX + at + ((level * 7 + i * 3) % 4) * 0.02;
        const text: Stencil = i === 0 ? "TARGETS" : "PARTS";
        const wide = w * (text === "TARGETS" ? 0.6 : 0.46);
        add(look, [x0, y + 0.04, minZ + 0.03 + (i % 2) * 0.04], [x0 + w, y + 0.04 + high, maxZ - 0.06], {
          ...thin, color,
          stencil: look === "crate" ? { on: ["z-"], which: stencilOf(text), at: [0, -0.05], size: [wide, wide * (text === "TARGETS" ? 0.237 : 0.321)] } : undefined,
        });
      });
    });
  } else {
    add("wood", [minX, height - 0.05, minZ], [maxX, height, maxZ], { ...thin, color: PLY });
    add("rubber", [minX + 0.5, height, minZ + 0.12], [maxX - 0.9, height + 0.008, maxZ - 0.12], { ...thin, color: "#25282a" });
    for (const x of [minX + 0.06, maxX - 0.14]) for (const z of [minZ + 0.06, maxZ - 0.14]) add("steel", [x, 0, z], [x + 0.08, height - 0.05, z + 0.08], { ...thin, color: DARK_STEEL });
    add("steel", [minX + 0.08, 0.22, minZ + 0.08], [maxX - 0.08, 0.25, maxZ - 0.08], { ...thin, color: STEEL });
    add("crate", [minX + 0.3, 0.25, minZ + 0.14], [minX + 1.2, 0.6, maxZ - 0.14], { ...thin, color: "#4a4f50" });
    add("crate", [maxX - 0.8, height, minZ + 0.2], [maxX - 0.2, height + 0.26, maxZ - 0.14], { ...thin, color: "#2d3032" });
  }
}

/** What he runs over and along is made like the cover, with rubber where hands and feet meet it. */
function runPiece(mesh: HallMesh, { kind, minX, maxX, minZ, maxZ, height }: RunPiece, number: number) {
  const [min, max]: [Vec3, Vec3] = [[minX, 0, minZ], [maxX, height, maxZ]];
  cover(mesh, min, max, number);
  const thin = { part: { min, max }, thin: true, corners: true, color: DARK_STEEL };
  if (kind === "wall") {
    // The same rails of rubber in a steel channel as along the walls of the hall.
    for (const y of [0.62, 1.5]) {
      for (const [z, out, face] of [[minZ, -1, "z-"], [maxZ, 1, "z+"]] as const) {
        const rail = (look: Look, deep: number, y0: number, y1: number, color: string) => mesh.box(
          look, [minX + 0.06, y0, Math.min(z, z + out * deep)], [maxX - 0.06, y1, Math.max(z, z + out * deep)],
          { ...thin, color, faces: [face, "y+", "y-", "x-", "x+"] },
        );
        rail("steel", 0.02, y, y + 0.24, STEEL);
        rail("rubber", 0.04, y + 0.04, y + 0.2, DARK_STEEL);
      }
    }
    return;
  }
  const inset = kind === "block" ? 0.2 : 0.07;
  mesh.box("rubber", [minX + inset, height - 0.02, minZ + inset], [maxX - inset, height + 0.008, maxZ - inset], { ...thin, faces: ["y+", "x-", "x+", "z-", "z+"] });
}

/** Blocks that throw a shade: cover, what stands at the back wall, and what he runs over. */
function shadingBoxes(): Box[] {
  return [
    ...BOT_ARENA_VOLUMES.map(({ center, size }): Box => ({
      min: [center[0] - size[0] / 2, center[1] - size[1] / 2, center[2] - size[2] / 2],
      max: [center[0] + size[0] / 2, center[1] + size[1] / 2, center[2] + size[2] / 2],
    })),
    ...[...FURNITURE, ...RUN_PIECES].map(({ minX, maxX, minZ, maxZ, height }): Box => ({ min: [minX, 0, minZ], max: [maxX, height, maxZ] })),
  ];
}

/** Builds all three halls. `fine`: how many texels of light a metre has, 1 for a PC, less for a phone. */
export function buildHalls(fine = 1) {
  const boxes = shadingBoxes();
  const lights = new Map(HALLS.map((hall) => [hall.id, new HallLight(hall, boxes)]));
  const mesh = new HallMesh((hall) => lights.get(hall.id) as HallLight);
  const add: Add = (look, min, max, options = {}) => mesh.box(look, min, max, { ...options, fine: options.fine ? options.fine * fine : undefined });
  for (const hall of HALLS) {
    const { minX, maxX, minZ } = hall;
    const flat = { faces: ["y+"] as Face[], thin: true };
    add("floor", [minX, -0.01, minZ], [maxX, 0, FIRING_LINE_Z], { ...flat, fine: hall.id === "bots" ? 5 : 3 });
    add("mat", [minX, -0.01, FIRING_LINE_Z], [maxX, 0, HALL_BACK_Z], { ...flat, fine: 4 });
    mesh.solid("floor", [minX - HALL_WALL, -0.4, minZ - HALL_WALL], [maxX + HALL_WALL, 0, FIRING_LINE_Z]);
    mesh.solid("mat", [minX - HALL_WALL, -0.4, FIRING_LINE_Z], [maxX + HALL_WALL, 0, HALL_BACK_Z + HALL_WALL]);
    sideWall(add, hall, 1);
    sideWall(add, hall, -1);
    trap(add, hall);
    rearWall(add, hall);
    roof(add, mesh, hall);
    // What a bullet meets of walls and roof.
    mesh.solid("trap", [minX, 0, minZ - 0.4], [maxX, 4.2, minZ]);
    mesh.solid("panel", [minX, 4.2, minZ - 0.4], [maxX, HALL_HEIGHT, minZ]);
    mesh.solid("panel", [minX, 0, HALL_BACK_Z], [maxX, HALL_HEIGHT, HALL_BACK_Z + 0.4]);
    mesh.solid("deck", [minX, HALL_HEIGHT, minZ], [maxX, HALL_HEIGHT + 0.3, HALL_BACK_Z]);
  }
  mesh.solid("panel", [HALLS[0].minX - 0.4, 0, HALLS[0].minZ], [HALLS[0].minX, HALL_HEIGHT, HALL_BACK_Z]);
  mesh.solid("panel", [HALLS[2].maxX, 0, HALLS[2].minZ], [HALLS[2].maxX + 0.4, HALL_HEIGHT, HALL_BACK_Z]);
  for (const x of DOORWAY_WALLS) {
    const [left, right] = [x - HALL_WALL / 2, x + HALL_WALL / 2];
    mesh.solid("panel", [left, 0, HALLS[1].minZ], [right, HALL_HEIGHT, DOORWAY.minZ]);
    mesh.solid("panel", [left, 0, DOORWAY.maxZ], [right, HALL_HEIGHT, HALL_BACK_Z]);
    mesh.solid("panel", [left, DOORWAY.height, DOORWAY.minZ], [right, HALL_HEIGHT, DOORWAY.maxZ]);
    doorway(add, x);
  }
  hangingNumbers(add);
  boxes.slice(0, BOT_ARENA_VOLUMES.length).forEach(({ min, max }, index) => cover(mesh, min, max, index + 1));
  FURNITURE.forEach((item, index) => furniture(add, mesh, item, index));
  RUN_PIECES.forEach((item, index) => runPiece(mesh, item, BOT_ARENA_VOLUMES.length + index + 1));
  return mesh.build();
}
