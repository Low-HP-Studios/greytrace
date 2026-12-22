import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { buildGreyboxGeometry, type GreyboxPropBox } from "../greybox-geometry";
import {
  type DistanceBoard,
  type FloorMarking,
  PLAYGROUND_FLOOR_MARKINGS,
  PLAYGROUND_SIGNS,
  RANGE_DISTANCE_BOARDS,
  SIGN_DEPTH,
  type SignBoard,
} from "./layout";
import { createBlockMaterial, createBlockShadowMaterial } from "../block-material";
import { MAP_COLORS } from "../map-palette";
import { LINE_SEGMENT_M, patchLinePaint } from "./line-paint";

/**
 * Drawn-only playground dressing (no collision): the floor markings (zone
 * floors, pads, distance lines, pits, start and finish) in one mesh, the sign
 * posts and the boards of signs and distance numbers in one mesh, and all
 * their faces (one canvas atlas) in one mesh.
 */

const SIGN_CELL_W = 512;
const SIGN_CELL_H = 256;
const SIGN_COLUMNS = 2;
const POST_HEIGHT = 1.1;
const SIGN_FONT = "'Archivo Variable', 'Segoe UI', Arial, sans-serif";
/** Distance numbers share one atlas row under the signs. */
const NUMBER_CELL_H = 152;
/** A number board stands this far above the sand. */
const NUMBER_BOARD_BASE = 0.12;
const linePaintCacheKey = () => "playground-line-paint";

function buildMarkingGeometry(markings: readonly FloorMarking[]) {
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const linePaint: number[] = [];
  const color = new THREE.Color();
  markings.forEach((marking, index) => {
    // Later markings sit a hair higher so overlaps never z-fight.
    const y = (marking.y ?? 0) + 0.012 + index * 0.0015;
    color.set(marking.color);
    const a = marking.opacity ?? 0.5;
    const pieces = marking.line ? Math.ceil((marking.maxX - marking.minX) / LINE_SEGMENT_M) : 1;
    const pieceW = (marking.maxX - marking.minX) / pieces;
    for (let piece = 0; piece < pieces; piece += 1) {
      const x0 = marking.minX + piece * pieceW;
      const x1 = x0 + pieceW;
      const quad = [
        [x0, marking.minZ],
        [x0, marking.maxZ],
        [x1, marking.maxZ],
        [x0, marking.minZ],
        [x1, marking.maxZ],
        [x1, marking.minZ],
      ];
      for (const [x, z] of quad) {
        positions.push(x, y, z);
        colors.push(color.r, color.g, color.b, a);
        normals.push(0, 1, 0);
        const edge = z === marking.minZ ? -1 : 1;
        linePaint.push(marking.minZ, marking.maxZ, marking.line ? edge : 0);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  geometry.setAttribute("linePaint", new THREE.Float32BufferAttribute(linePaint, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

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

/** One or two lines under the title; a single line is set as large as it. */
function drawSign(ctx: CanvasRenderingContext2D, sign: SignBoard, x: number, y: number) {
  ctx.fillStyle = MAP_COLORS.signFace;
  ctx.fillRect(x, y, SIGN_CELL_W, SIGN_CELL_H);
  ctx.fillStyle = MAP_COLORS.signStrip;
  ctx.fillRect(x, y, SIGN_CELL_W, 14);
  ctx.fillStyle = MAP_COLORS.signText;
  ctx.textBaseline = "alphabetic";
  const maxWidth = SIGN_CELL_W - 48;
  drawFitted(ctx, sign.title, 800, 84, x + 24, y + 102, maxWidth);
  const single = sign.lines.length === 1;
  sign.lines.forEach((line, index) => {
    drawFitted(ctx, line, 700, single ? 84 : 42, x + 24, y + (single ? 206 : 166 + index * 56), maxWidth);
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
  const props: GreyboxPropBox[] = [];
  const point = new THREE.Vector3();
  /** A face, and its back plate unless the map draws it, showing the atlas rectangle x, y, w, h. */
  const addBoard = (
    sign: Pick<SignBoard, "position" | "yaw" | "width" | "height">,
    bottom: number,
    [x, y, w, h]: [number, number, number, number],
    faceOnly = false,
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
    const face = SIGN_DEPTH / 2 + 0.006;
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

    if (faceOnly) return;
    props.push({
      center: [cx, (bottom + top) / 2, cz],
      size: [sign.width + 0.08, sign.height + 0.08, SIGN_DEPTH],
      color: MAP_COLORS.frame,
      yaw: sign.yaw,
    });
  };
  signs.forEach((sign, index) => {
    addBoard(sign, sign.solid ? 0 : POST_HEIGHT, [
      (index % SIGN_COLUMNS) * SIGN_CELL_W,
      Math.floor(index / SIGN_COLUMNS) * SIGN_CELL_H,
      SIGN_CELL_W,
      SIGN_CELL_H,
    ], sign.solid);
    if (sign.solid) return;
    const [cx, , cz] = sign.position;
    const rx = -Math.cos(sign.yaw);
    const rz = Math.sin(sign.yaw);
    for (const side of [-0.7, 0.7]) {
      const half = sign.width / 2;
      props.push({
        center: [cx + rx * side * half, POST_HEIGHT / 2, cz + rz * side * half],
        size: [0.1, POST_HEIGHT, 0.1],
        color: MAP_COLORS.frame,
      });
    }
  });
  numbers.forEach((board, index) => {
    addBoard(board, NUMBER_BOARD_BASE, [index * numberCellW, signsH, numberCellW, NUMBER_CELL_H]);
  });
  const faceGeometry = new THREE.BufferGeometry();
  faceGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  faceGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  faceGeometry.computeBoundingSphere();
  return { faceGeometry, texture, drawFaces, propGeometry: buildGreyboxGeometry([], [], props) };
}

export function PlaygroundStatic({ shadows }: { shadows: boolean }) {
  const markingGeometry = useMemo(() => buildMarkingGeometry(PLAYGROUND_FLOOR_MARKINGS), []);
  const signs = useMemo(() => buildSigns(PLAYGROUND_SIGNS, RANGE_DISTANCE_BOARDS), []);
  const propMaterial = useMemo(() => createBlockMaterial(), []);
  const propShadowMaterial = useMemo(() => createBlockShadowMaterial(), []);
  useEffect(() => () => markingGeometry.dispose(), [markingGeometry]);
  useEffect(() => () => {
    propMaterial.dispose();
    propShadowMaterial.dispose();
  }, [propMaterial, propShadowMaterial]);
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
    signs.propGeometry?.dispose();
    signs.texture?.dispose();
  }, [signs]);

  return (
    <group name="playground-static">
      <mesh geometry={markingGeometry} receiveShadow={shadows} renderOrder={1}>
        <meshStandardMaterial
          onBeforeCompile={patchLinePaint}
          customProgramCacheKey={linePaintCacheKey}
          vertexColors
          transparent
          depthWrite={false}
          roughness={0.9}
          metalness={0}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>
      {signs.propGeometry
        ? (
          <mesh
            geometry={signs.propGeometry}
            material={propMaterial}
            customDepthMaterial={propShadowMaterial}
            castShadow={shadows}
            receiveShadow={shadows}
          />
        )
        : null}
      <mesh geometry={signs.faceGeometry}>
        <meshBasicMaterial map={signs.texture ?? undefined} toneMapped={false} />
      </mesh>
    </group>
  );
}
