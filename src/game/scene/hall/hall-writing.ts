import * as THREE from "three";
import { BOT_ARENA_COVER, RANGE_DISTANCE_LINES, RANGE_DUMMIES } from "../playground/layout";
import { getHall, type HallId, HALLS, middleOf } from "./halls";

/**
 * All writing in the halls on one picture of a single channel: the distances,
 * the names over the ways through, the two screens of each hall and the small
 * stencils. How bright a place is says how much paint it has; on a screen up to
 * 0.6 is the plan and more the words (hall-shader.ts).
 */

export const HALL_FONT = "800 100px 'Big Shoulders Display'";
const DISPLAY = "'Big Shoulders Display', 'Archivo Variable', 'Arial Narrow', sans-serif";
const TEXT = "'Archivo Variable', 'Segoe UI', Arial, sans-serif";

const WIDTH = 2048;
const HEIGHT = 1024;

/** Left, top, width and height in pixels. */
type Spot = readonly [number, number, number, number];
/** u0, v0, u1, v1 of a face, from its lower left to its upper right. */
export type WritingRect = readonly [number, number, number, number];

const NUMBERS = RANGE_DISTANCE_LINES.map(({ metres }, i) => ({ metres, spot: [i * 400 + 8, 6, 384, 296] as Spot }));
const NAMES: readonly { id: HallId; text: string; spot: Spot }[] = [
  { id: "drones", text: "DRONE RANGE", spot: [8, 312, 660, 150] },
  { id: "range", text: "TARGET RANGE", spot: [692, 312, 660, 150] },
  { id: "bots", text: "BOT RANGE", spot: [1376, 312, 660, 150] },
];
const PLANS = HALLS.map(({ id }, i) => ({ id, spot: [i * 512 + 4, 472, 504, 284] as Spot }));
const MAP: Spot = [1540, 472, 504, 284];
const STENCILS = [
  { text: "TARGETS", spot: [600, 770, 380, 90] as Spot },
  { text: "PARTS", spot: [1010, 770, 280, 90] as Spot },
] as const;
export type Stencil = (typeof STENCILS)[number]["text"];
const LOCKERS: Spot = [8, 880, 1540, 70];

const rectOf = ([x, y, w, h]: Spot): WritingRect => [x / WIDTH, 1 - (y + h) / HEIGHT, (x + w) / WIDTH, 1 - y / HEIGHT];

export const writing = {
  /** 1.297 times as wide as high. */
  number: (metres: number) => rectOf((NUMBERS.find((it) => it.metres === metres) ?? NUMBERS[0]).spot),
  /** 4.4 times as wide as high. */
  name: (id: HallId) => rectOf((NAMES.find((it) => it.id === id) ?? NAMES[0]).spot),
  /** 16:9. */
  plan: (id: HallId) => rectOf((PLANS.find((it) => it.id === id) ?? PLANS[0]).spot),
  map: rectOf(MAP),
  /** The number of one locker, 1 to 20. */
  locker: (index: number) => rectOf([LOCKERS[0] + ((index - 1) % 20) * 77, LOCKERS[1], 70, LOCKERS[3]]),
};

/** What can stand on any face as if sprayed through a stencil, the numbers 01 to 20 last (hall-shader.ts). */
export const STENCIL_RECTS: readonly WritingRect[] = [...STENCILS.map(({ spot }) => rectOf(spot)), writing.locker(1)];
/** From one number to the next, as a share of the picture. */
export const NUMBER_STEP = 77 / WIDTH;
export const stencilOf = (text: Stencil) => STENCILS.findIndex((it) => it.text === text);
export const stencilNumber = (value: number) => STENCILS.length + ((value - 1) % 20);

const grey = (value: number) => `rgb(${Math.round(value * 255)},0,0)`;

function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, size: number, weight: number, face: string) {
  ctx.font = `${weight} ${size}px ${face}`;
  ctx.fillText(text, x, y, w);
}

/** A hall from above, the shooter at the bottom, with its real targets and cover. */
function drawPlan(ctx: CanvasRenderingContext2D, id: HallId, [x, y, w, h]: Spot) {
  const hall = getHall(id);
  const room = 216;
  const scale = Math.min((h - 24) / (hall.maxZ - hall.minZ), room / (hall.maxX - hall.minX));
  const wide = (hall.maxX - hall.minX) * scale;
  const [left, top] = [x + 14 + (room - wide) / 2, y + (h - (hall.maxZ - hall.minZ) * scale) / 2];
  const at = (px: number, pz: number) => [left + (px - hall.minX) * scale, top + (pz - hall.minZ) * scale] as const;
  ctx.strokeStyle = grey(0.55);
  ctx.lineWidth = 2;
  ctx.strokeRect(left, top, wide, (hall.maxZ - hall.minZ) * scale);
  const line = (z: number, value: number, width: number) => {
    ctx.fillStyle = grey(value);
    ctx.fillRect(left, at(0, z)[1] - width / 2, wide, width);
  };
  line(0, 0.6, 3);
  const dot = (px: number, pz: number, radius: number) => {
    const [cx, cy] = at(px, pz);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  };
  if (id === "range") {
    for (const { metres } of RANGE_DISTANCE_LINES) line(-metres, 0.28, 1.5);
    ctx.fillStyle = grey(0.95);
    for (const { position } of RANGE_DUMMIES) dot(position[0], position[2], 3.4);
  } else if (id === "bots") {
    ctx.fillStyle = grey(0.42);
    for (const { center, size } of BOT_ARENA_COVER.flatMap(({ volumes }) => volumes)) {
      const [cx, cy] = at(center[0] - size[0] / 2, center[2] - size[2] / 2);
      ctx.fillRect(cx, cy, Math.max(3, size[0] * scale), Math.max(3, size[2] * scale));
    }
    ctx.fillStyle = grey(0.95);
    // Bots walk about: one beside every other cover.
    BOT_ARENA_COVER.forEach(({ volumes: [{ center, size }] }, i) => dot(center[0] + (i % 2 ? 1 : -1) * (size[0] / 2 + 1), center[2] - 1.6, 3.4));
  } else {
    ctx.strokeStyle = grey(0.36);
    for (const radius of [40, 80, 120, 160]) {
      ctx.beginPath();
      ctx.arc(...at(middleOf(hall), 0), radius, Math.PI * 1.22, Math.PI * 1.78);
      ctx.stroke();
    }
    ctx.fillStyle = grey(0.95);
    for (const [px, pz] of [[-12, -14], [-6, -24], [3, -17], [9, -29], [14, -12], [-15, -32], [0, -33], [6, -9]]) dot(middleOf(hall) + px, pz, 3.4);
  }
  // Where he starts.
  const [mx, my] = at(middleOf(hall), 1.6);
  ctx.fillStyle = grey(0.95);
  ctx.beginPath();
  ctx.moveTo(mx, my - 9);
  ctx.lineTo(mx + 7, my + 6);
  ctx.lineTo(mx - 7, my + 6);
  ctx.fill();

  const textX = x + 252;
  const lines: Record<HallId, readonly string[]> = {
    range: ["Standing targets", "10 to 70 m"],
    bots: ["Moving bots", "14 to 29 m"],
    drones: ["Flying drones", "8 to 36 m"],
  };
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = grey(0.98);
  fitText(ctx, NAMES.find((it) => it.id === id)?.text ?? "", textX, y + 74, w - 268, 52, 800, DISPLAY);
  ctx.fillStyle = grey(0.55);
  ctx.fillRect(textX, y + 92, w - 270, 3);
  ctx.fillStyle = grey(0.86);
  lines[id].forEach((text, i) => fitText(ctx, text, textX, y + 134 + i * 36, w - 268, 25, 600, TEXT));
}

/** All three halls with the ways between them, as he faces it: the shooting goes down, behind him. */
function drawMap(ctx: CanvasRenderingContext2D, [x, y, w]: Spot) {
  const scale = (w - 60) / 157;
  const deep = scale * 0.86;
  const [middle, top] = [x + w / 2, y + 26];
  ctx.lineWidth = 2.5;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const hall of HALLS) {
    const { id, minX, maxX, minZ, maxZ } = hall;
    ctx.strokeStyle = grey(0.55);
    ctx.strokeRect(middle - maxX * scale, top + (9 - maxZ) * deep, (maxX - minX) * scale, (maxZ - minZ) * deep);
    ctx.fillStyle = grey(0.95);
    const name = id === "range" ? "TARGETS" : id === "bots" ? "BOTS" : "DRONES";
    fitText(ctx, name, middle - middleOf(hall) * scale, top + (id === "range" ? 128 : 94), 116, 34, 800, DISPLAY);
  }
  for (const wall of [-33.75, 33.75]) {
    ctx.fillStyle = "#000";
    ctx.fillRect(middle + wall * scale - 4, top + 2 * deep, 8, 5 * deep);
    ctx.fillStyle = grey(0.95);
    ctx.fillRect(middle + wall * scale - 9, top + 4.2 * deep, 18, 3);
  }
}

function paint(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = grey(1);
  for (const { metres, spot: [x, y, w, h] } of NUMBERS) fitText(ctx, String(metres), x + w / 2, y + h - 14, w - 16, 366, 800, DISPLAY);
  for (const { text, spot: [x, y, w, h] } of NAMES) fitText(ctx, text, x + w / 2, y + h - 30, w - 30, 128, 800, DISPLAY);
  for (const { text, spot: [x, y, w, h] } of STENCILS) fitText(ctx, text, x + w / 2, y + h - 15, w - 20, 84, 800, DISPLAY);
  for (let i = 0; i < 20; i += 1) fitText(ctx, String(i + 1).padStart(2, "0"), LOCKERS[0] + i * 77 + 35, LOCKERS[1] + 58, 66, 62, 700, DISPLAY);
  for (const { id, spot } of PLANS) drawPlan(ctx, id, spot);
  drawMap(ctx, MAP);
}

/** The picture; `small` is half as wide and high, for a phone. `redraw` again once the font has come. */
export function createHallWriting(small: boolean): { texture: THREE.DataTexture; redraw: () => void } {
  const scale = small ? 0.5 : 1;
  const [width, height] = [WIDTH * scale, HEIGHT * scale];
  const data = new Uint8Array(width * height);
  const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  const redraw = () => {
    if (typeof document === "undefined") return;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.scale(scale, scale);
    paint(ctx);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    // A row of the picture from its top is one of the texture from its bottom.
    for (let row = 0; row < height; row += 1) {
      const from = (height - 1 - row) * width;
      for (let column = 0; column < width; column += 1) data[row * width + column] = pixels[(from + column) * 4];
    }
    texture.needsUpdate = true;
  };
  redraw();
  return { texture, redraw };
}
