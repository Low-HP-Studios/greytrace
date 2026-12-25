import * as THREE from "three";
import { LAB_BLOCKS, LAB_RAMPS } from "../../../sim/movement/lab-blocks";
import { formatKeyCode } from "../../settings-labels";
import type { ControlBindings } from "../../types";
import { MAP_COLORS } from "../map-palette";
import { SIGN_DEPTH } from "../playground/layout";
import { SIGN_FACE_RAISE, signBottom } from "../playground/sign-frames";
import {
  FLOOR_STRETCH, LAB_LABELS, LAB_MAP_BOARD, LAB_SIGN_SHAPE, LAB_SPAWN, LAB_STOP_BOARDS, LAB_STOPS, LAB_WAY_BOARD, type LabLabel, type LabStop,
  type SignKey,
} from "./lab-layout";

/**
 * Everything written in the movement lab: the stations' signs, the plan at the
 * start, and the words and metres on floors and blocks. One canvas and one
 * mesh. The signs name the player's own keys, so the canvas is painted again
 * when those change.
 */

const FONT = "'Archivo Variable', 'Segoe UI', Arial, sans-serif";
const WIDTH = 2048;
const SIGN_W = 504;
/** Between two pictures, or a far sign shows the edge of its neighbour. */
const GAP = 8;
const SIGN_H = Math.round(SIGN_W * LAB_SIGN_SHAPE);
const SIGN_COLUMNS = 4;
const LABEL_H = 80;
const LABEL_FONT = `800 58px ${FONT}`;
const LABEL_PAD = 22;
const { signFace, signText, signStrip, floorPaint, frame } = MAP_COLORS;

type Cell = { x: number; y: number; w: number; h: number };
type Ctx = CanvasRenderingContext2D;

/** Labels that look the same share a cell. */
const cellKey = ({ text, flat, bare }: LabLabel) => `${bare ? "bare" : flat ? "floor" : "face"} ${text}`;

function layOut(ctx: Ctx) {
  const signs = LAB_STOPS.map((_, i): Cell => ({
    x: (i % SIGN_COLUMNS) * (SIGN_W + GAP), y: Math.floor(i / SIGN_COLUMNS) * (SIGN_H + GAP), w: SIGN_W, h: SIGN_H,
  }));
  let y = Math.ceil(LAB_STOPS.length / SIGN_COLUMNS) * (SIGN_H + GAP);
  const map: Cell = { x: 0, y, w: 1280, h: Math.round((1280 * LAB_MAP_BOARD.height) / LAB_MAP_BOARD.width) };
  const way: Cell = { x: map.w + GAP, y, w: 640, h: Math.round((640 * LAB_WAY_BOARD.height) / LAB_WAY_BOARD.width) };
  y += map.h + GAP;
  const labels = new Map<string, Cell>();
  let x = 0;
  ctx.font = LABEL_FONT;
  for (const label of LAB_LABELS) {
    if (labels.has(cellKey(label))) continue;
    const w = Math.ceil(ctx.measureText(label.text).width * 1.06) + LABEL_PAD * 2;
    if (x + w > WIDTH) {
      x = 0;
      y += LABEL_H + GAP;
    }
    labels.set(cellKey(label), { x, y, w, h: LABEL_H });
    x += w + GAP;
  }
  return { signs, map, way, labels, height: y + LABEL_H };
}

/** Words and key caps of a line, largest size up to `size` that fits. */
function drawLine(ctx: Ctx, line: string, size: number, x: number, y: number, maxWidth: number, keys: ControlBindings) {
  const parts = line.split(/(\[\w+\])/).filter(Boolean).map((part) =>
    part.startsWith("[")
      ? { key: true, text: formatKeyCode(keys[part.slice(1, -1) as SignKey]) }
      : { key: false, text: part }
  );
  const pad = size * 0.28;
  const widthAt = (px: number) => {
    let width = 0;
    for (const { key, text } of parts) {
      ctx.font = `${key ? 800 : 600} ${px}px ${FONT}`;
      width += ctx.measureText(text).width + (key ? (pad * 2 * px) / size : 0);
    }
    return width;
  };
  const fitted = Math.min(size, Math.floor((size * maxWidth) / widthAt(size)));
  const capPad = (pad * fitted) / size;
  for (const { key, text } of parts) {
    ctx.font = `${key ? 800 : 600} ${fitted}px ${FONT}`;
    const width = ctx.measureText(text).width;
    if (key) {
      ctx.fillStyle = signStrip;
      ctx.fillRect(x, y - fitted * 0.86, width + capPad * 2, fitted * 1.14);
      ctx.fillStyle = signFace;
      ctx.fillText(text, x + capPad, y);
      x += width + capPad * 2;
    } else {
      ctx.fillStyle = signText;
      ctx.fillText(text, x, y);
      x += width;
    }
  }
}

function drawStop(ctx: Ctx, stop: LabStop, { x, y, w, h }: Cell, keys: ControlBindings) {
  ctx.fillStyle = signFace;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = signStrip;
  ctx.fillRect(x, y, 92, 80);
  ctx.textAlign = "center";
  ctx.fillStyle = signFace;
  ctx.font = `800 64px ${FONT}`;
  ctx.fillText(String(stop.number), x + 46, y + 63);
  ctx.textAlign = "left";
  ctx.fillStyle = signText;
  const size = Math.min(58, (() => {
    ctx.font = `800 58px ${FONT}`;
    return Math.floor((58 * (w - 132)) / ctx.measureText(stop.name).width);
  })());
  ctx.font = `800 ${size}px ${FONT}`;
  ctx.fillText(stop.name, x + 112, y + 61);
  stop.lines.forEach((line, i) => drawLine(ctx, line, 36, x + 22, y + 132 + i * 56, w - 44, keys));
  // The last line: what a good result is.
  ctx.fillStyle = frame;
  ctx.fillRect(x, y + h - 66, w, 66);
  drawLine(ctx, `Good: ${stop.good}`, 36, x + 22, y + h - 22, w - 44, keys);
}

/** The lab from above, drawn from its own blocks: down on the plan is the start. */
function drawPlan(ctx: Ctx, { x, y, w, h }: Cell) {
  ctx.fillStyle = signFace;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = signText;
  ctx.font = `800 56px ${FONT}`;
  ctx.fillText("MOVEMENT LAB", x + 24, y + 58);
  ctx.font = `600 36px ${FONT}`;
  ctx.fillText("Follow the numbers. 16 is a run on time, 17 and 18 are new.", x + 540, y + 56, w - 564);
  const scale = Math.min((w - 40) / 160, (h - 88) / 70);
  const px = (worldX: number) => x + w / 2 + worldX * scale;
  const pz = (worldZ: number) => y + 80 + (worldZ - 11) * scale;
  const fill = ({ minX, maxX, minZ, maxZ }: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
    ctx.fillRect(px(minX), pz(minZ), Math.max(2, (maxX - minX) * scale), Math.max(2, (maxZ - minZ) * scale));
  ctx.fillStyle = floorPaint;
  ctx.fillRect(px(-80), pz(12), 160 * scale, 68 * scale);
  ctx.fillStyle = MAP_COLORS.frame;
  for (const ramp of LAB_RAMPS) fill(ramp);
  ctx.fillStyle = MAP_COLORS.cover;
  for (const block of LAB_BLOCKS) fill(block);
  ctx.textAlign = "center";
  for (const { number, sign: [signX, signZ] } of LAB_STOPS) {
    ctx.fillStyle = signStrip;
    ctx.fillRect(px(signX) - 23, pz(signZ) - 20, 46, 40);
    ctx.fillStyle = signFace;
    ctx.font = `800 36px ${FONT}`;
    ctx.fillText(String(number), px(signX), pz(signZ) + 13);
  }
  ctx.fillStyle = MAP_COLORS.marker;
  ctx.beginPath();
  ctx.arc(px(LAB_SPAWN[0]), pz(LAB_SPAWN[2]) - 4, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = "left";
  ctx.font = `700 32px ${FONT}`;
  ctx.fillText("You are here", px(LAB_SPAWN[0]) + 20, pz(LAB_SPAWN[2]) + 6);
}

function drawWay(ctx: Ctx, { x, y, w, h }: Cell, keys: ControlBindings) {
  ctx.fillStyle = signFace;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = signStrip;
  ctx.fillRect(x, y, w, 12);
  ctx.fillStyle = signText;
  ctx.font = `800 74px ${FONT}`;
  ctx.fillText("MOVEMENT LAB", x + 24, y + 96, w - 48);
  drawLine(ctx, "Over the wall, then follow the line", 44, x + 24, y + 166, w - 48, keys);
  drawLine(ctx, "to number 1.", 44, x + 24, y + 222, w - 48, keys);
}

export function createLabSigns() {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const cells = layOut(ctx);
  canvas.height = cells.height;

  const paint = (keys: ControlBindings) => {
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    LAB_STOPS.forEach((stop, i) => drawStop(ctx, stop, cells.signs[i], keys));
    drawPlan(ctx, cells.map);
    drawWay(ctx, cells.way, keys);
    ctx.textAlign = "center";
    for (const label of LAB_LABELS) {
      const { x, y, w, h } = cells.labels.get(cellKey(label))!;
      ctx.clearRect(x, y, w, h);
      if (!label.bare) {
        ctx.fillStyle = label.flat ? floorPaint : signFace;
        ctx.fillRect(x, y, w, h);
      }
      ctx.fillStyle = signText;
      ctx.font = LABEL_FONT;
      ctx.fillText(label.text, x + w / 2, y + 60, w - LABEL_PAD);
    }
    ctx.textAlign = "left";
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  /** A quad about `middle`: `right` and `up` as its reader sees them. */
  const addQuad = (
    middle: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, w: number, h: number, cell: Cell,
  ) => {
    for (const [side, rise] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      positions.push(
        middle.x + (right.x * side * w + up.x * rise * h) / 2,
        middle.y + (right.y * side * w + up.y * rise * h) / 2,
        middle.z + (right.z * side * w + up.z * rise * h) / 2,
      );
      uvs.push((cell.x + (side > 0 ? cell.w : 0)) / WIDTH, 1 - (cell.y + (rise > 0 ? 0 : cell.h)) / cells.height);
    }
  };
  const right = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const middle = new THREE.Vector3();
  [...LAB_STOP_BOARDS.map((sign, i) => [sign, cells.signs[i]] as const), [LAB_MAP_BOARD, cells.map] as const,
    [LAB_WAY_BOARD, cells.way] as const].forEach(([sign, cell]) => {
    const [x, , z] = sign.position;
    const off = SIGN_DEPTH / 2 + SIGN_FACE_RAISE;
    middle.set(x - Math.sin(sign.yaw) * off, signBottom(sign) + sign.height / 2, z - Math.cos(sign.yaw) * off);
    addQuad(middle, right.set(-Math.cos(sign.yaw), 0, Math.sin(sign.yaw)), up, sign.width, sign.height, cell);
  });
  const ahead = new THREE.Vector3();
  for (const label of LAB_LABELS) {
    const cell = cells.labels.get(cellKey(label))!;
    ahead.set(-Math.sin(label.look), 0, -Math.cos(label.look));
    right.set(Math.cos(label.look), 0, -Math.sin(label.look));
    middle.set(...label.position);
    if (label.flat) middle.y += FLOOR_LABEL_RAISE;
    else middle.addScaledVector(ahead, -SIGN_FACE_RAISE);
    const length = label.height * (label.flat ? FLOOR_STRETCH : 1);
    addQuad(middle, right, label.flat ? ahead : up, (label.height * cell.w) / cell.h, length, cell);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { geometry, texture, paint };
}

/** Over the floor paint, which lies up to 2 cm high. */
const FLOOR_LABEL_RAISE = 0.022;
export const LAB_SIGN_FONT = `800 64px ${FONT}`;
