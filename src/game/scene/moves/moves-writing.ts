import * as THREE from "three";
import { isPhone } from "../../phone/phone-profile";
import type { WritingRect } from "../hall/hall-writing";
import { signShare } from "./moves-shape";

/** All writing on the walls of a movement map in one picture of a single channel: its name, the numbers of the legs, the word at the end and an arrow. */

const DISPLAY = "'Big Shoulders Display', 'Archivo Variable', 'Arial Narrow', sans-serif";
/** Pixels a letter is high in the picture. */
const HIGH = isPhone ? 128 : 256;
const PAD = 8;

type Cell = { text: string; x: number; y: number; w: number; h: number };

/** `texts`: what is written anywhere, each once. */
export function createMovesWriting(texts: readonly string[]) {
  const width = HIGH * 8;
  const cells: Cell[] = [];
  let [x, y] = [PAD, PAD];
  for (const text of texts) {
    const w = Math.min(width - PAD * 2, Math.round(HIGH * (text === ">" || text === "<" ? 4 / 3 : signShare(text))));
    if (x + w + PAD > width) {
      x = PAD;
      y += HIGH + PAD * 2;
    }
    cells.push({ text, x, y, w, h: HIGH });
    x += w + PAD * 2;
  }
  const height = Math.ceil((y + HIGH + PAD) / 4) * 4;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.format = THREE.RedFormat;
  texture.anisotropy = 8;
  const redraw = () => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#fff";
    for (const cell of cells) {
      if (cell.text === ">" || cell.text === "<") drawArrow(ctx, cell);
      else drawWord(ctx, cell);
    }
    texture.needsUpdate = true;
  };
  redraw();
  return {
    texture,
    redraw,
    rectOf: (text: string): WritingRect => {
      const cell = cells.find((it) => it.text === text) ?? cells[0];
      return [cell.x / width, 1 - (cell.y + cell.h) / height, (cell.x + cell.w) / width, 1 - cell.y / height];
    },
  };
}

/** Fills its place, whatever the letters measure. */
function drawWord(ctx: CanvasRenderingContext2D, { text, x, y, w, h }: Cell) {
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `800 ${h}px ${DISPLAY}`;
  const size = ctx.measureText(text);
  const [left, right, up, down] = [size.actualBoundingBoxLeft, size.actualBoundingBoxRight, size.actualBoundingBoxAscent, size.actualBoundingBoxDescent];
  const scaleY = h / Math.max(1, up + down);
  const scaleX = Math.min(scaleY * 1.15, w / Math.max(1, left + right));
  ctx.save();
  ctx.translate(x + (w - (left + right) * scaleX) / 2 + left * scaleX, y + up * scaleY);
  ctx.scale(scaleX, scaleY);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** Two open corners, one after the other. */
function drawArrow(ctx: CanvasRenderingContext2D, { text, x, y, w, h }: Cell) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  if (text === "<") ctx.scale(-1, 1);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = h * 0.19;
  ctx.lineJoin = "miter";
  for (const at of [-0.32, 0.18]) {
    ctx.beginPath();
    ctx.moveTo(at * h - h * 0.12, -h * 0.4);
    ctx.lineTo(at * h + h * 0.24, 0);
    ctx.lineTo(at * h - h * 0.12, h * 0.4);
    ctx.stroke();
  }
  ctx.restore();
}
