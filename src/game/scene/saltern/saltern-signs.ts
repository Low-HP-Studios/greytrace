import * as THREE from "three";
import { SALTERN_BLOCKS, SALTERN_BOUNDS, SALTERN_PANS } from "../../../sim/maps/saltern";
import { seededRandom } from "../beach/beach-props-layout";
import { MAP_COLORS } from "../map-palette";

/**
 * The names of the places, painted on walls and boards, and a plan of the map
 * where each team starts. One canvas and one mesh, as on the movement map.
 */

const FONT = "'Archivo Variable', 'Segoe UI', Arial, sans-serif";
export const SALTERN_SIGN_FONT = `800 64px ${FONT}`;
const { floorPaint, frame, cover, marker, signFace, signStrip, signText, salt } = MAP_COLORS;
const WIDTH = 2048;
const HEIGHT = 1536;
const WORD_H = 200;
const WORD_FONT = `800 190px ${FONT}`;
const GAP = 10;
/** How far the paint lies over the wall. */
const RAISE = 0.006;

/** The way a wall looks: the writing on it is read from there. */
type Looks = "north" | "south" | "west" | "east";
const NORMAL: Record<Looks, readonly [x: number, z: number]> = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] };

/** `height` is that of the capitals, in metres. */
type Word = { text: string; at: readonly [x: number, y: number, z: number]; looks: Looks; height: number };

const both = (make: (side: -1 | 1, name: string) => Word[]) => [...make(-1, "WEST"), ...make(1, "EAST")];
export const SALTERN_WORDS: readonly Word[] = [
  ...both((side, name) => {
    /** The way to the middle of the map, and away from it. */
    const inward: Looks = side < 0 ? "east" : "west";
    const outward: Looks = side < 0 ? "west" : "east";
    return [
      { text: name, at: [side * 32.5, 3.42, -19], looks: inward, height: 0.55 },
      { text: name, at: [side * 32.5, 3.42, 19], looks: inward, height: 0.55 },
      { text: name, at: [side * 40, 2.1, 0], looks: inward, height: 0.9 },
      { text: `${name} SHED`, at: [side * 24.3, 2.2, 11], looks: "north", height: 0.5 },
      { text: `${name} SHED`, at: [side * 28, 2.2, 13], looks: outward, height: 0.36 },
      { text: `${name} SHED`, at: [side * 11, 2.2, 15.2], looks: inward, height: 0.5 },
      { text: "PANS", at: [side * 23.2, 1.35, -9.5], looks: "south", height: 0.6 },
      { text: "PANS", at: [side * 9.2, 1.35, -9.5], looks: "south", height: 0.6 },
      { text: String(side < 0 ? 1 : 4), at: [side * 25.4, 1.2, -10], looks: "north", height: 0.8 },
      { text: String(side < 0 ? 2 : 3), at: [side * 11.8, 1.2, -10], looks: "north", height: 0.8 },
      { text: "PUMPS", at: [side * 1.2, 4.2, 0.55], looks: side < 0 ? "west" : "east", height: 0.34 },
      // Not on the side of the tunnel: the cover before it would cut the word in two.
      { text: "BRINE", at: [side * 1.2, 1.62, -19], looks: side < 0 ? "west" : "east", height: 0.5 },
      { text: "TUNNEL", at: [0, 2.225, side * 5], looks: side < 0 ? "north" : "south", height: 0.2 },
    ];
  }),
  { text: "COURT", at: [0, 2.1, 25], looks: "north", height: 0.8 },
];

/** On the stores, beside where the teams start. */
const PLAN = { width: 3.6, height: 2.45, y: 1.75 };
const PLAN_BOARDS = [{ x: -35.4, team: 0 }, { x: 35.4, team: 1 }] as const;

type Cell = { x: number; y: number; w: number; h: number };
type Ctx = CanvasRenderingContext2D;

function layOut(ctx: Ctx) {
  const words = new Map<string, Cell>();
  let x = 0;
  let y = 0;
  ctx.font = WORD_FONT;
  for (const { text } of SALTERN_WORDS) {
    if (words.has(text)) continue;
    const w = Math.ceil(ctx.measureText(text).width * 1.04) + 40;
    if (x + w > WIDTH) {
      x = 0;
      y += WORD_H + GAP;
    }
    words.set(text, { x, y, w, h: WORD_H });
    x += w + GAP;
  }
  y += WORD_H + GAP;
  const h = Math.min(HEIGHT - y, 690);
  const w = Math.round((h * PLAN.width) / PLAN.height);
  return { words, plans: [0, 1].map((i): Cell => ({ x: i * (w + GAP), y, w, h })) };
}

/** The map from above with its names; the pans, so the north, are at the top. */
function drawPlan(ctx: Ctx, { x, y, w, h }: Cell, team: number) {
  ctx.fillStyle = signFace;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = signText;
  ctx.textAlign = "left";
  ctx.font = `800 62px ${FONT}`;
  ctx.fillText("SALTERN", x + 28, y + 66);
  const scale = (w - 56) / 81;
  const px = (worldX: number) => x + w / 2 + worldX * scale;
  const pz = (worldZ: number) => y + 88 + (worldZ - SALTERN_BOUNDS.minZ) * scale;
  const fill = ({ minX, maxX, minZ, maxZ }: { minX: number; maxX: number; minZ: number; maxZ: number }, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(px(minX), pz(minZ), Math.max(3, (maxX - minX) * scale), Math.max(3, (maxZ - minZ) * scale));
  };
  fill(SALTERN_BOUNDS, floorPaint);
  for (const pan of SALTERN_PANS) fill(pan, "#3f8f94");
  for (const block of SALTERN_BLOCKS) {
    if (block.kind === "step") continue;
    fill(block, block.kind === "salt" || block.kind === "table" ? salt : block.maxY > 2.2 ? cover : frame);
  }
  ctx.textAlign = "center";
  const name = (text: string, worldX: number, worldZ: number, size = 30) => {
    ctx.font = `800 ${size}px ${FONT}`;
    const width = ctx.measureText(text).width + 14;
    ctx.fillStyle = signFace;
    ctx.fillRect(px(worldX) - width / 2, pz(worldZ) - size * 0.62, width, size * 1.16);
    ctx.fillStyle = signText;
    ctx.fillText(text, px(worldX), pz(worldZ) + size * 0.3);
  };
  name("PANS", -23.5, -16.5);
  name("PANS", 23.5, -16.5);
  name("PUMPS", 0, 0);
  name("COURT", 0, 11.8);
  name("WEST SHED", -19.5, 18);
  name("EAST SHED", 19.5, 18);
  name("WEST", -36.2, 8.5);
  name("EAST", 36.2, 8.5);
  const here = team === 0 ? -37 : 37;
  ctx.fillStyle = marker;
  ctx.beginPath();
  ctx.arc(px(here), pz(0), 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = signText;
  ctx.font = `700 28px ${FONT}`;
  ctx.textAlign = team === 0 ? "left" : "right";
  ctx.fillText("You are here", px(here) + (team === 0 ? 20 : -20), pz(0) + 10);
  ctx.fillStyle = signStrip;
  ctx.fillRect(x, y, w, 8);
}

export function createSalternSigns() {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const cells = layOut(ctx);

  const paint = () => {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "center";
    ctx.font = WORD_FONT;
    // Of the paint's own colour where nothing is written, or the letters get a dark rim from afar.
    ctx.fillStyle = floorPaint;
    for (const [text, { x, y, w, h }] of cells.words) ctx.fillText(text, x + w / 2, y + h / 2 + 68, w - 20);
    // Sun and salt have taken a little of it off.
    const random = seededRandom(406);
    ctx.globalCompositeOperation = "destination-out";
    for (const { x, y, w, h } of cells.words.values()) {
      for (let i = 0; i < (w * h) / 420; i += 1) {
        ctx.globalAlpha = 0.12 + random() * 0.4;
        ctx.fillRect(x + random() * w, y + random() * h, 2 + random() * 5, 2 + random() * 14);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    PLAN_BOARDS.forEach(({ team }, i) => drawPlan(ctx, cells.plans[i], team));
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const addQuad = ([x, y, z]: readonly [number, number, number], looks: Looks, w: number, h: number, cell: Cell) => {
    const [nx, nz] = NORMAL[looks];
    // To the right of someone who reads it.
    const [rx, rz] = [nz, -nx];
    for (const [side, rise] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      positions.push(x + nx * RAISE + (rx * side * w) / 2, y + (rise * h) / 2, z + nz * RAISE + (rz * side * w) / 2);
      uvs.push((cell.x + (side > 0 ? cell.w : 0)) / WIDTH, 1 - (cell.y + (rise > 0 ? 0 : cell.h)) / HEIGHT);
    }
  };
  for (const { text, at, looks, height } of SALTERN_WORDS) {
    const cell = cells.words.get(text)!;
    // Capitals are 137 of the 200 pixels high.
    const h = (height * WORD_H) / 137;
    addQuad(at, looks, (h * cell.w) / cell.h, h, cell);
  }
  PLAN_BOARDS.forEach(({ x }, i) => {
    addQuad([x, PLAN.y, -13], "south", PLAN.width, PLAN.height, cells.plans[i]);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeBoundingSphere();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { geometry, texture, paint };
}
