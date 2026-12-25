import { useEffect, useMemo } from "react";
import * as THREE from "three";
import {
  type DistanceBoard,
  PLAYGROUND_FLOOR_MARKINGS,
  PLAYGROUND_SIGNS,
  RANGE_DISTANCE_BOARDS,
  SIGN_DEPTH,
  type SignBoard,
} from "./layout";
import { MAP_COLORS } from "../map-palette";
import { FloorMarkings, SignFrames } from "./MapDressing";
import { NUMBER_BOARD_BASE, SIGN_FACE_RAISE, signBottom, SIGN_FRAMES } from "./sign-frames";
import { WallNote } from "./WallNote";

/**
 * Playground dressing the player walks through: the floor markings (walkway,
 * distance lines) in one mesh, the sign posts and the boards of signs and
 * distance numbers in one mesh, and all their faces (one canvas atlas) in one
 * mesh. Bullets stop on the boards and posts.
 */

const SIGN_CELL_W = 512;
const SIGN_CELL_H = 256;
const SIGN_COLUMNS = 2;
const SIGN_FONT = "'Archivo Variable', 'Segoe UI', Arial, sans-serif";
/** Distance numbers share one atlas row under the signs. */
const NUMBER_CELL_H = 152;

/** Text at the largest size up to `size` that fits `maxWidth`. */
function drawFitted(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  x: number,
  y: number,
  maxWidth: number,
) {
  ctx.font = `${weight} ${size}px ${SIGN_FONT}`;
  const fitted = Math.min(size, Math.floor((size * maxWidth) / ctx.measureText(text).width));
  ctx.font = `${weight} ${fitted}px ${SIGN_FONT}`;
  ctx.fillText(text, x, y);
}

/** One, two or three lines under the title: text height, first baseline and the way to the next. */
const SIGN_LINES = [
  { size: 84, first: 206, step: 0 },
  { size: 42, first: 166, step: 56 },
  { size: 38, first: 154, step: 43 },
];

function drawSign(ctx: CanvasRenderingContext2D, sign: SignBoard, x: number, y: number) {
  ctx.fillStyle = MAP_COLORS.signFace;
  ctx.fillRect(x, y, SIGN_CELL_W, SIGN_CELL_H);
  ctx.fillStyle = MAP_COLORS.signStrip;
  ctx.fillRect(x, y, SIGN_CELL_W, 14);
  ctx.fillStyle = MAP_COLORS.signText;
  ctx.textBaseline = "alphabetic";
  const maxWidth = SIGN_CELL_W - 48;
  drawFitted(ctx, sign.title, 800, 84, x + 24, y + 102, maxWidth);
  const { size, first, step } = SIGN_LINES[sign.lines.length - 1];
  sign.lines.forEach((line, index) => {
    drawFitted(ctx, line, 700, size, x + 24, y + first + index * step, maxWidth);
  });
}

function drawNumber(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, width: number) {
  ctx.fillStyle = MAP_COLORS.signFace;
  ctx.fillRect(x, y, width, NUMBER_CELL_H);
  ctx.fillStyle = MAP_COLORS.signText;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `800 140px ${SIGN_FONT}`;
  ctx.fillText(label, x + width / 2, y + NUMBER_CELL_H / 2 + 49, width - 20);
  ctx.textAlign = "left";
}

function buildSigns(signs: readonly SignBoard[], numbers: readonly DistanceBoard[]) {
  const signsH = Math.ceil(signs.length / SIGN_COLUMNS) * SIGN_CELL_H;
  const atlasW = SIGN_CELL_W * SIGN_COLUMNS;
  const atlasH = signsH + NUMBER_CELL_H;
  const numberCellW = atlasW / numbers.length;
  const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
  let texture: THREE.Texture | null = null;
  let drawFaces: (() => void) | null = null;
  if (canvas) {
    canvas.width = atlasW;
    canvas.height = atlasH;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      drawFaces = () => {
        signs.forEach((sign, index) => {
          drawSign(ctx, sign, (index % SIGN_COLUMNS) * SIGN_CELL_W, Math.floor(index / SIGN_COLUMNS) * SIGN_CELL_H);
        });
        numbers.forEach((board, index) => drawNumber(ctx, board.label, index * numberCellW, signsH, numberCellW));
      };
      drawFaces();
      texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
    }
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const point = new THREE.Vector3();
  /** The face of a board, showing the atlas rectangle x, y, w, h. */
  const addBoard = (
    sign: Pick<SignBoard, "position" | "yaw" | "width" | "height">,
    bottom: number,
    [x, y, w, h]: [number, number, number, number],
  ) => {
    const u0 = x / atlasW;
    const u1 = (x + w) / atlasW;
    const v1 = 1 - y / atlasH;
    const v0 = 1 - (y + h) / atlasH;
    // The board faces (fx, fz) = (-sin yaw, -cos yaw); (rx, rz) is the right
    // of a reader standing in front of it.
    const fx = -Math.sin(sign.yaw);
    const fz = -Math.cos(sign.yaw);
    const rx = -Math.cos(sign.yaw);
    const rz = Math.sin(sign.yaw);
    const [cx, , cz] = sign.position;
    const top = bottom + sign.height;
    const half = sign.width / 2;
    const face = SIGN_DEPTH / 2 + SIGN_FACE_RAISE;
    const corner = (side: number, y: number, u: number, v: number) => {
      point.set(cx + rx * side * half + fx * face, y, cz + rz * side * half + fz * face);
      positions.push(point.x, point.y, point.z);
      uvs.push(u, v);
    };
    corner(-1, bottom, u0, v0);
    corner(1, bottom, u1, v0);
    corner(1, top, u1, v1);
    corner(-1, bottom, u0, v0);
    corner(1, top, u1, v1);
    corner(-1, top, u0, v1);
  };
  signs.forEach((sign, index) => {
    addBoard(sign, signBottom(sign), [
      (index % SIGN_COLUMNS) * SIGN_CELL_W,
      Math.floor(index / SIGN_COLUMNS) * SIGN_CELL_H,
      SIGN_CELL_W,
      SIGN_CELL_H,
    ]);
  });
  numbers.forEach((board, index) => {
    addBoard(board, NUMBER_BOARD_BASE, [index * numberCellW, signsH, numberCellW, NUMBER_CELL_H]);
  });
  const faceGeometry = new THREE.BufferGeometry();
  faceGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  faceGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  faceGeometry.computeBoundingSphere();
  return { faceGeometry, texture, drawFaces };
}

export function PlaygroundStatic({ shadows }: { shadows: boolean }) {
  const signs = useMemo(() => buildSigns(PLAYGROUND_SIGNS, RANGE_DISTANCE_BOARDS), []);
  // The first drawing uses a fallback font if the game's own has not loaded yet.
  useEffect(() => {
    const { drawFaces, texture } = signs;
    if (!drawFaces || !texture) return;
    let cancelled = false;
    void document.fonts.load(`800 84px ${SIGN_FONT}`).then(() => {
      if (cancelled) return;
      drawFaces();
      texture.needsUpdate = true;
    }, () => undefined);
    return () => {
      cancelled = true;
    };
  }, [signs]);
  useEffect(() => () => {
    signs.faceGeometry.dispose();
    signs.texture?.dispose();
  }, [signs]);

  return (
    <group name="playground-static">
      <FloorMarkings markings={PLAYGROUND_FLOOR_MARKINGS} shadows={shadows} />
      <SignFrames frames={SIGN_FRAMES} shadows={shadows} />
      <mesh geometry={signs.faceGeometry}>
        {/* The 70 m board is further off than the depth buffer can tell its face from its back. */}
        <meshBasicMaterial
          map={signs.texture ?? undefined}
          toneMapped={false}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-4}
        />
      </mesh>
      <WallNote />
    </group>
  );
}
