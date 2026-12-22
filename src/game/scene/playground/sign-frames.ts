import type { GreyboxPropBox } from "../greybox-geometry";
import { MAP_COLORS } from "../map-palette";
import { type DistanceBoard, PLAYGROUND_SIGNS, RANGE_DISTANCE_BOARDS, SIGN_DEPTH, type SignBoard } from "./layout";

/** Height of the posts under the large signs. */
export const SIGN_POST_HEIGHT = 1.1;
/** A number board stands this far above the sand. */
export const NUMBER_BOARD_BASE = 0.12;
const POST_WIDTH = 0.1;
/** Where the posts stand, as a share of half the board's width. */
const POST_SPREAD = 0.7;

function backPlate(board: SignBoard | DistanceBoard, bottom: number): GreyboxPropBox {
  const [x, , z] = board.position;
  return {
    center: [x, bottom + board.height / 2, z],
    size: [board.width + 0.08, board.height + 0.08, SIGN_DEPTH],
    color: MAP_COLORS.frame,
    yaw: board.yaw,
  };
}

function posts(sign: SignBoard): GreyboxPropBox[] {
  const [x, , z] = sign.position;
  return [-1, 1].map((side): GreyboxPropBox => {
    const offset = (side * POST_SPREAD * sign.width) / 2;
    return {
      center: [x - Math.cos(sign.yaw) * offset, SIGN_POST_HEIGHT / 2, z + Math.sin(sign.yaw) * offset],
      size: [POST_WIDTH, SIGN_POST_HEIGHT, POST_WIDTH],
      color: MAP_COLORS.frame,
    };
  });
}

/** Drawn-only frames of the signs (solid ones are map blocks) and the distance boards. */
export const SIGN_FRAMES: readonly GreyboxPropBox[] = [
  ...PLAYGROUND_SIGNS.filter((sign) => !sign.solid).flatMap((sign) => [backPlate(sign, SIGN_POST_HEIGHT), ...posts(sign)]),
  ...RANGE_DISTANCE_BOARDS.map((board) => backPlate(board, NUMBER_BOARD_BASE)),
];
