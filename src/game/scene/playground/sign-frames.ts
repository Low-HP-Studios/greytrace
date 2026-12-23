import { INTERNAL_CONTENT } from "../../internal";
import type { GreyboxPropBox } from "../greybox-geometry";
import { LAB_BOARDS } from "../lab/lab-layout";
import { MAP_COLORS } from "../map-palette";
import { type DistanceBoard, PLAYGROUND_SIGNS, RANGE_DISTANCE_BOARDS, SIGN_DEPTH, type SignBoard } from "./layout";

/** Height of the bottom edge of a sign above the sand. */
const SIGN_BOTTOM: Record<SignBoard["mount"], number> = { ground: 0, wall: 0.3, posts: 1.1 };
/** A number board stands this far above the sand. */
export const NUMBER_BOARD_BASE = 0.12;
const POST_WIDTH = 0.1;
/** The printed face lies this far off its board; bullet marks on a board are drawn over it. */
export const SIGN_FACE_RAISE = 0.006;

export function signBottom(sign: SignBoard) {
  return SIGN_BOTTOM[sign.mount];
}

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
      center: [x - Math.cos(sign.yaw) * offset, signBottom(sign) / 2, z + Math.sin(sign.yaw) * offset],
      size: [POST_WIDTH, signBottom(sign), POST_WIDTH],
      color: MAP_COLORS.frame,
    };
  });
}

const SIGNS: readonly SignBoard[] = INTERNAL_CONTENT ? [...PLAYGROUND_SIGNS, ...LAB_BOARDS] : PLAYGROUND_SIGNS;

/** Frames of the signs (boards on the ground are map blocks) and the distance boards: they stop bullets, not the player. */
export const SIGN_FRAMES: readonly GreyboxPropBox[] = [
  ...SIGNS.filter((sign) => sign.mount !== "ground").map((sign) => backPlate(sign, signBottom(sign))),
  ...SIGNS.filter((sign) => sign.mount === "posts").flatMap(posts),
  ...RANGE_DISTANCE_BOARDS.map((board) => backPlate(board, NUMBER_BOARD_BASE)),
];
