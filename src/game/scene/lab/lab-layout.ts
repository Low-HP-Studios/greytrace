import type { BlockingVolume, WalkableRamp } from "../../map-layout";
import { AIR_TURN, JUMP_STRIP, LAB_BLOCKS, LAB_RAMPS, LEDGE, type LabBlock } from "../../../sim/movement/lab-blocks";
import { LAB_COURSE } from "../../../sim/movement/lab-course";
import type { MoveRamp, Rect } from "../../../sim/movement/world";
import type { ControlBindings } from "../../types";
import type { GreyboxPropBox } from "../greybox-geometry";
import { MAP_COLORS } from "../map-palette";
import type { FloorMarking, SignBoard } from "../playground/layout";
import { framesOf } from "../playground/sign-frames";

/**
 * The movement map: what the game adds to the blocks of
 * src/sim/movement/lab-blocks.ts, on MOVEMENT_LAND. Eighteen numbered
 * stations, each with a sign, bands on the floor that say where to press, and
 * the size of every block on its face. Everything but the course is run toward
 * -Z, with the sun behind the player.
 */

// ---- blocks and ramps: the very ones of the Node lab ----

const volumeOf = ({ minX, maxX, minY, maxY, minZ, maxZ }: Omit<LabBlock, "look">): Pick<BlockingVolume, "center" | "size"> => ({
  center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
  size: [maxX - minX, maxY - minY, maxZ - minZ],
});

/**
 * Stairs are blocks inside each other that share their sides: two such faces
 * drawn in one place flicker. Each step shows only the part the next leaves free.
 */
function shownPart(block: LabBlock): BlockingVolume["shown"] {
  let from = block.minZ;
  for (const other of LAB_BLOCKS) {
    if (
      other.minX === block.minX && other.maxX === block.maxX && other.minZ === block.minZ &&
      other.maxZ < block.maxZ && other.maxY > block.maxY
    ) from = Math.max(from, other.maxZ);
  }
  return from > block.minZ ? volumeOf({ ...block, minZ: from }) : undefined;
}

export const LAB_VOLUMES: readonly BlockingVolume[] = LAB_BLOCKS.map((block) => ({
  ...volumeOf(block),
  material: block.look,
  noClimb: block.noClimb,
  shown: shownPart(block),
}));

/** Drawn as the blocks they lead up to: block and ramp are one thing. */
export const LAB_SURFACES: readonly WalkableRamp[] = LAB_RAMPS.map((ramp: MoveRamp) => ({
  kind: "ramp", ...ramp, look: "cover",
}));

// ---- the stations ----

/** The player starts here: stations 1 and 2 ahead, the map board on the right, the course on the left. */
export const LAB_SPAWN: [number, number, number] = [-45.5, 0, 76];
/** The painted street in front of all starts; on it the player is at no station. */
const STREET_Z = 74;

export type LabStop = {
  number: number;
  name: string;
  /** What to do. A name in square brackets is the player's own key for that action. */
  lines: readonly string[];
  /** The same for a controller, where other words are needed. */
  padLines?: readonly string[];
  /** The same for fingers, who have no keys. */
  touchLines?: readonly string[];
  good: string;
  /** Middle of the sign. */
  sign: readonly [x: number, z: number];
  signWidth?: number;
  /** Standing in here the readout says its name. */
  zone: Rect;
};

/** `[action]` in the text of a sign: only these. */
export type SignKey = keyof Pick<ControlBindings,
  "moveForward" | "moveLeft" | "moveRight" | "sprint" | "crouch" | "jump" | "peekLeft" | "peekRight">;

/** On the glass they are pictures, here they have names. Only these stand on a sign for fingers. */
export const LAB_TOUCH_WORDS: Partial<Record<SignKey, string>> = { jump: "Jump", crouch: "Crouch" };

const zone = (minX: number, maxX: number, minZ = 12, maxZ = STREET_Z): Rect => ({ minX, maxX, minZ, maxZ });

const courseGoals = () => {
  const [good, better, top] = LAB_COURSE.goalsS;
  return `${good} s.  Better: ${better} s.  Top: ${top} s`;
};

export const LAB_STOPS: readonly LabStop[] = [
  {
    number: 1, name: "JUMP", sign: [-51, 57], zone: zone(-52.3, -45.7, 42.5),
    lines: ["Hold [sprint] and [moveForward].", "[jump] at the line.", "Then: [crouch], and at once [jump]."],
    // The stick that walks also sprints: it is pushed and pressed.
    padLines: ["Push [moveForward], then press it.", "[jump] at the line.", "Then: [crouch], and at once [jump]."],
    touchLines: ["Push the stick far up: you sprint.", "[jump] at the line.", "Then: [crouch], and at once [jump]."],
    good: "5.5 m, and 7.5 m from a slide",
  },
  {
    number: 2, name: "SLIDE", sign: [-39.4, 57], zone: zone(-45.7, -38.5),
    lines: ["Sprint, then hold [crouch]", "at the line.", "Again too soon: no push."],
    touchLines: ["Sprint, then tap [crouch]", "at the line.", "Again too soon: no push."],
    good: "a slide of 15 m",
  },
  {
    number: 3, name: "HILLS", sign: [-31, 62.4], signWidth: 1.9, zone: zone(-38.5, -23.9),
    lines: ["Sprint up. Hold [crouch] at the top", "and slide down the other side."],
    touchLines: ["Sprint up. Tap [crouch] at the top", "and slide down the other side."],
    good: "faster at the foot than at the top",
  },
  {
    number: 4, name: "LOW WALLS", sign: [-22.8, 57], zone: zone(-23.9, -2.5, 43),
    lines: ["Sprint, [jump] on the band.", "Without a jump you stop:", "nothing goes by itself."],
    good: "you hardly slow down",
  },
  {
    number: 5, name: "HIGHER WALLS", sign: [-2.5, 57], signWidth: 1.9, zone: zone(-2.5, 12.5, 43),
    lines: ["Sprint, [jump] on the band,", "and keep [moveForward] held."],
    touchLines: ["Sprint, [jump] on the band,", "and keep pushing the stick."],
    good: "over it in one go",
  },
  {
    number: 6, name: "SLIDE UNDER", sign: [18.4, 57], zone: zone(12.5, 21.5, 43),
    lines: ["Sprint, hold [crouch] on the band", "until you are out again."],
    good: "through without stopping",
  },
  {
    number: 7, name: "STAIRS", sign: [18.4, 32], zone: zone(12.5, 21.5, 12, 43),
    lines: ["Straight on from number 6.", "Sprint up. No other key."],
    touchLines: ["Straight on from number 6.", "Sprint up. No button."],
    good: "full speed to the top",
  },
  {
    number: 8, name: "CLIMB", sign: [-22.8, 32], zone: zone(-23.9, 12.5, 12, 43),
    lines: ["Run, [jump] on the band,", "and keep [moveForward] held.", "4 m is too high."],
    touchLines: ["Run, [jump] on the band,", "and keep pushing the stick.", "4 m is too high."],
    good: "you stand on 3.5 m",
  },
  {
    number: 9, name: "WALL BOUNCE", sign: [23, 52], zone: zone(21.5, 46, 43.5),
    lines: ["[jump] at the wall, and [jump]", "again as you touch it.", "Hold [crouch]: you go higher."],
    touchLines: ["[jump] at the wall, and [jump]", "again as you touch it. Tap", "[crouch] before: you go higher."],
    good: "the readout says perfect",
  },
  {
    number: 10, name: "TWO WALLS", sign: [22.4, 33], zone: zone(21.5, 30.6, 12, 43.5),
    lines: ["Sprint, turn a little left, [jump]", "on the band, hold [crouch]. [jump] off", "the wall, turn, [jump] off the other."],
    touchLines: ["Sprint, turn a little left, [jump]", "on the band, tap [crouch]. [jump] off", "the wall, turn, [jump] off the other."],
    good: "two bounces before you land",
  },
  {
    number: 11, name: "HIGH LEDGE", sign: [30.6, 33], zone: zone(30.6, 46, 12, 43.5),
    lines: ["No sprint. Turn a little left, [jump]", "on the band, hold [crouch], [jump] off", "the wall and turn right."],
    touchLines: ["No sprint. Turn a little left, [jump]", "on the band, tap [crouch], [jump] off", "the wall and turn right."],
    good: "you stand on 3.85 m (hard)",
  },
  {
    number: 12, name: "CORNERS", sign: [46.4, 27], zone: zone(46, 62.5, 12, 30),
    lines: ["On a mark, press [peekLeft] or [peekRight]:", "read the letter. Or step out", "with [moveLeft] or [moveRight], and back."],
    touchLines: ["On a mark, hold a peek button:", "read the letter. Or step out", "with the stick, and back."],
    good: "you saw it and are hidden again",
  },
  {
    number: 13, name: "GAPS", sign: [46.4, 67], zone: zone(46, 62.5, 30, 80),
    lines: ["4.4 m: sprint, [jump] at the edge.", "6 and 8.2 m: [crouch] on the band,", "then [jump] at the edge."],
    good: "you reach the other side",
  },
  {
    number: 14, name: "BIG STEPS", sign: [71.2, 57], zone: zone(71, 80, 37),
    lines: ["Too high to walk up.", "Sprint, and [jump] on the bands:", "one jump takes two steps."],
    good: "you never stop",
  },
  {
    number: 15, name: "FLOW LINE", sign: [62.9, 57], zone: zone(62.5, 71),
    lines: ["Sprint: [jump] over, slide under,", "[jump] up, and [jump] over.", "[crouch] for the low roof."],
    good: "one run without a stop",
  },
  {
    number: 16, name: "THE COURSE", sign: [-60.4, 69], zone: zone(-80, -52.3, 12, 80),
    lines: ["Every move in one run,", "there and back. The clock", "starts at the line."],
    good: courseGoals(),
  },
  {
    number: 17, name: "TURN IN THE AIR", sign: [78.4, 33], zone: zone(71, 80, 12, 37),
    lines: ["After 14: sprint, [jump] on the band,", "let go of [moveForward], press [moveRight] at once.", "Scroll forward and look back: right round."],
    padLines: ["After 14: sprint, [jump] on the band,", "then at once a new push: [moveRight].", "Look back and push twice: right round."],
    touchLines: ["After 14: sprint, [jump] on the band,", "at once push the stick to the right.", "Look back and push twice: right round."],
    good: "round the corner, then right back",
  },
  {
    number: 18, name: "BOOST", sign: [-51.1, 36], zone: zone(-52.3, -45.7, 12, 42.5),
    lines: ["After 1: [jump] on the band, hold [moveForward].", "[jump] again just as you come onto the top.", "The nearer the moment, the faster."],
    touchLines: ["After 1: [jump] on the band, keep pushing.", "[jump] again just as you come onto the top.", "The nearer the moment, the faster."],
    good: "Perfect, and you reach the far block",
  },
];

export const stopAt = (x: number, z: number): LabStop | null =>
  LAB_STOPS.find(({ zone: area }) => x >= area.minX && x < area.maxX && z >= area.minZ && z < area.maxZ) ?? null;

// ---- signs ----

/** Boards that look toward +Z, at the player who comes from the start. */
const TOWARD_START = Math.PI;
const SIGN_WIDTH = 2.4;
/** Height by width of a station's sign. */
export const LAB_SIGN_SHAPE = 0.66;

const board = (
  [x, z]: readonly [number, number], width: number, height: number, yaw: number,
): SignBoard => ({ position: [x, 0, z], yaw, width, height, mount: "posts", title: "", lines: [] });

export const LAB_STOP_BOARDS: readonly SignBoard[] = LAB_STOPS.map(({ sign, signWidth = SIGN_WIDTH }) =>
  board(sign, signWidth, signWidth * LAB_SIGN_SHAPE, TOWARD_START));

const MAP_PLACE = [-39.3, 65.5] as const;
/** The plan of the lab, turned to the spawn. */
export const LAB_MAP_BOARD: SignBoard = board(
  MAP_PLACE, 4.6, 2.1, Math.atan2(MAP_PLACE[0] - LAB_SPAWN[0], MAP_PLACE[1] - LAB_SPAWN[2]),
);

export const LAB_BOARDS: readonly SignBoard[] = [...LAB_STOP_BOARDS, LAB_MAP_BOARD];
export const LAB_FRAMES: readonly GreyboxPropBox[] = framesOf(LAB_BOARDS);

// ---- floor paint: where to press, and lines to measure by ----

const FLOOR_PAINT = MAP_COLORS.floorPaint;
/** Under other paint, or on top of it. Marks of one layer never overlap. */
const paint = (rect: Rect, opacity: number, y = 0, layer = 1): FloorMarking =>
  ({ ...rect, color: FLOOR_PAINT, opacity, y, layer });
/** Across a lane 3 m wide, `z` its near edge. */
const across = (x: number, z: number, depth: number, opacity: number, y = 0, width = 3) =>
  paint({ minX: x - width / 2, maxX: x + width / 2, minZ: z - depth, maxZ: z }, opacity, y);

const LINE = 0.95;
const ROW_1 = 48;
const ROW_2 = 24;
const SLIDE_LANE = { x: -43, line: 52.5 };
const GAP_X = [49.5, 54.5, 59.5] as const;
const GAP_TOP = 2.4;
/** Between the two walls of station 17. */
const TURN_END: Rect = { minX: 75.4, maxX: 79, minZ: 20.9, maxZ: 24 };
const CORNER_MARKS = [51.9, 57.1] as const;
const CORNER_MARK_Z = 23;
const { start, finish, gap, turn, out, back, ramp, wallX } = LAB_COURSE;

type Band = { word: string; rect: Rect; y?: number; look?: number };
/** Across a lane that runs toward -Z, `z` its near edge. */
const band = (word: string, x: number, z: number, depth: number, y = 0, width = 3): Band =>
  ({ word, rect: { minX: x - width / 2, maxX: x + width / 2, minZ: z - depth, maxZ: z }, y });
/** A jump at a face works best 1.7 to 3 m before it. */
const jumpBand = (x: number, face: number) => band("JUMP", x, face + 3, 1.3);

/** The bands on the floor that say where to press, each with its word in it. */
export const LAB_BANDS: readonly Band[] = [
  band("SLIDE", -34.5, 45, 1, 3, 5), band("SLIDE", -27.5, 43, 1, 2, 5),
  ...[-15, -10, -5, 0, 5, 10].map((x) => jumpBand(x, ROW_1)),
  band("SLIDE", 15, 51.5, 2),
  ...[-20, -15, -10, -5, 0, 5].map((x) => jumpBand(x, ROW_2)),
  band("JUMP", 27.5, 47, 1.3, 0, 11), band("JUMP", 38.5, 47, 1.3, 0, 11),
  // Between the walls of the pair, and of the high ledge.
  band("JUMP", 26.1, 29.6, 1.3, 0, 3.3),
  band("JUMP", 35, 29.6, 1.3, 0, 3.1),
  ...GAP_X.slice(1).map((x) => band("SLIDE", x, 51.4, 1.2, GAP_TOP)),
  band("SLIDE", 67, 49.5, 2, 0, 4),
  ...[54, 34, ROW_2].map((face) => band("JUMP", 67, face + 2.6, 1.3, 0, 4)),
  // On the first of the big steps, and on the third.
  band("JUMP", 75, 48.2, 1.3, 0.3, 4), band("JUMP", 75, 43.1, 1.3, 1.3, 4),
  band("JUMP", AIR_TURN.x, AIR_TURN.line + 1.1, 1.3),
  jumpBand(LEDGE.x, LEDGE.face),
  // The course, out and back.
  { word: "JUMP", rect: { ...out, minZ: 65.3, maxZ: 66.6 } },
  { word: "SLIDE", rect: { ...out, minZ: 58, maxZ: 60 } },
  { word: "SLIDE", rect: { ...out, minZ: gap.fromZ + 1.8, maxZ: gap.fromZ + 3 }, y: 2 },
  { word: "SLIDE", rect: { minX: ramp.maxX + 0.05, maxX: ramp.maxX + 1.2, minZ: turn.minZ, maxZ: turn.maxZ }, y: 2, look: Math.PI / 2 },
  { word: "JUMP", rect: { minX: wallX + 1.7, maxX: wallX + 3, minZ: 30, maxZ: 42 }, look: Math.PI / 2 },
  { word: "JUMP", rect: { ...back, minZ: 56, maxZ: 57.3 }, look: Math.PI },
  { word: "JUMP", rect: { ...back, minZ: 66.4, maxZ: 67.7 }, look: Math.PI },
];

/** Starts of the lanes that have one. */
const STARTS: readonly (readonly [x: number, z: number, stop: number])[] = [
  [JUMP_STRIP.x, 62, 1], [SLIDE_LANE.x, 62, 2],
  ...[-20, -15, -10, -5].map((x) => [x, 62, 4] as const), ...[0, 5, 10].map((x) => [x, 62, 5] as const), [15, 62, 6],
  [15, 38, 7], ...[-20, -15, -10, -5, 0, 5, 10].map((x) => [x, 38, 8] as const),
  [33, 58, 9], [26.1, 38, 10], [35, 38, 11], [75, 62, 14], [67, 62, 15],
  [AIR_TURN.x, 34, 17], [LEDGE.x, 40, 18],
];

export const LAB_MARKINGS: readonly FloorMarking[] = [
  // The street along the starts.
  paint({ minX: LAB_SPAWN[0], maxX: 75, minZ: STREET_Z, maxZ: STREET_Z + 0.3 }, 0.3, 0, 0),
  ...LAB_BANDS.map(({ rect, y }) => paint(rect, LINE, y)),
  ...STARTS.map(([x, z]) => across(x, z + 0.06, 0.12, 0.6)),
  // 1 and 2: the line, then metres.
  across(JUMP_STRIP.x, JUMP_STRIP.line + 0.15, 0.15, LINE),
  ...[4, 5, 6, 7, 8].map((metres) => across(JUMP_STRIP.x, JUMP_STRIP.line - metres + 0.04, 0.08, 0.7)),
  across(SLIDE_LANE.x, SLIDE_LANE.line + 0.15, 0.15, LINE),
  ...[5, 10, 15].map((metres) => across(SLIDE_LANE.x, SLIDE_LANE.line - metres + 0.04, 0.08, 0.7)),
  // 17: where the turn ends.
  paint(TURN_END, 0.4),
  // 12: where to stand.
  ...CORNER_MARKS.map((x) => across(x, CORNER_MARK_Z + 0.35, 0.7, LINE, 0, 0.7)),
  // 13: the edge.
  ...GAP_X.map((x) => across(x, 48.2, 0.2, LINE, GAP_TOP)),
  // 16: the way and the pads.
  paint({ ...out, minZ: 45, maxZ: start.minZ }, 0.14, 0, 0),
  paint({ minX: wallX, maxX: ramp.minX, minZ: turn.minZ, maxZ: 46 }, 0.14, 0, 0),
  paint({ minX: -76.5, maxX: -67.5, minZ: 46, maxZ: finish.minZ }, 0.14, 0, 0),
  paint(start, 0.4), paint(finish, 0.4),
  paint({ ...out, minZ: start.minZ, maxZ: start.minZ + 0.25 }, LINE, 0, 2),
  paint({ ...back, minZ: finish.minZ, maxZ: finish.minZ + 0.25 }, LINE, 0, 2),
  paint({ ...out, minZ: gap.fromZ, maxZ: gap.fromZ + 0.2 }, LINE, 2),
];

// ---- the arches of the course ----

/** One per gate, in their order: the player runs through it along z. Drawn only, nothing stops at it. */
export type LabArch = { x: number; z: number; y: number; width: number; height: number };
const middleOf = ({ minX, maxX }: { minX: number; maxX: number }) => (minX + maxX) / 2;
export const LAB_ARCHES: readonly LabArch[] = [
  // Before the low roof, wider than its sides; over the landing after the gap, where he comes down from high.
  { x: middleOf(out), z: 57.4, y: 0, width: 6.2, height: 3 },
  { x: middleOf(out), z: turn.maxZ - 0.4, y: 2, width: 4.8, height: 3.6 },
  // After the bounce, between the first corner and the second, and over the last climb.
  { x: -72, z: 42.5, y: 0, width: 11.6, height: 3.6 },
  { x: -74.35, z: 52.25, y: 0, width: 3.1, height: 3 },
  { x: middleOf(back), z: 60.5, y: 2.5, width: 5.8, height: 3 },
];
const ARCH_BAR = 0.1;
/** Boxes of one arch, in a row: `LabArches.tsx` counts on it. */
const archBoxes = ({ x, z, y, width, height }: LabArch): GreyboxPropBox[] => [
  ...[-1, 1].map((side): GreyboxPropBox => (
    { center: [x + (side * width) / 2, y + height / 2, z], size: [ARCH_BAR, height, ARCH_BAR], color: MAP_COLORS.marker }
  )),
  { center: [x, y + height - ARCH_BAR / 2, z], size: [width - ARCH_BAR, ARCH_BAR, ARCH_BAR], color: MAP_COLORS.marker },
];
export const LAB_ARCH_BOXES: readonly GreyboxPropBox[] = LAB_ARCHES.flatMap(archBoxes);

// ---- words and numbers on the floor and on faces ----

export type LabLabel = {
  text: string;
  /** Its middle. */
  position: readonly [x: number, y: number, z: number];
  height: number;
  /**
   * On the floor: where the reader looks (radians, 0 is -Z). On a face: the
   * same for a reader in front of it.
   */
  look: number;
  flat: boolean;
  /** Letters only, on the paint of a band. */
  bare?: boolean;
};

const BACK = Math.PI;
/** Letters on the floor are drawn this much longer, as on roads: they are read at a low angle. */
export const FLOOR_STRETCH = 2;
const flat = (text: string, x: number, z: number, y = 0, look = 0, height = 0.45): LabLabel =>
  ({ text, position: [x, y, z], height, look, flat: true });
const onFace = (text: string, x: number, y: number, z: number, look = 0, height = 0.4): LabLabel =>
  ({ text, position: [x, y, z], height, look, flat: false });
/** The height of a block on the side the player runs at: in the middle of a low one, before the eyes on a high one. */
const heightOnFace = (x: number, face: number, metres: number, text = `${metres} m`) => {
  const height = Math.min(0.4, metres * 0.6);
  return onFace(text, x, Math.max(metres / 2, Math.min(1.5, metres - 0.4)), face, 0, height);
};

export const LAB_LABELS: readonly LabLabel[] = [
  ...LAB_BANDS.map(({ word, rect, y, look }) =>
    ({ ...flat(word, (rect.minX + rect.maxX) / 2, (rect.minZ + rect.maxZ) / 2, y, look), bare: true })),
  ...STARTS.map(([x, z, stop]) => flat(String(stop), x, z + 0.65)),
  flat("JUMP", JUMP_STRIP.x, JUMP_STRIP.line + 0.7),
  ...[4, 5, 6, 7, 8].map((metres) => flat(`${metres} m`, JUMP_STRIP.x - 1, JUMP_STRIP.line - metres + 0.45, 0, 0, 0.35)),
  flat("SLIDE", SLIDE_LANE.x, SLIDE_LANE.line + 0.7),
  ...[5, 10, 15].map((metres) => flat(`${metres} m`, SLIDE_LANE.x - 1, SLIDE_LANE.line - metres + 0.6)),
  flat("3", -34.5, 62.8), flat("3", -27.5, 62.8),
  ...([[-20, 0.3], [-15, 0.5], [-10, 0.8], [-5, 1.1], [0, 1.3], [5, 1], [10, 1.6]] as const)
    .map(([x, metres]) => heightOnFace(x, ROW_1, metres)),
  onFace("1.3 m", 15, 1.45, ROW_1, 0, 0.24),
  ...([[-20, 1.8], [-15, 2.2], [-10, 2], [-5, 2.5], [0, 3], [5, 3.5]] as const)
    .map(([x, metres]) => heightOnFace(x, ROW_2, metres)),
  heightOnFace(10, ROW_2, 4, "4 m: too high"),
  onFace("JUMP AGAIN", 27.5, 1.9, 44), onFace("JUMP AGAIN", 38.5, 1.9, 44),
  onFace("3.85 m", 38.6, 1.5, 30), heightOnFace(44.5, ROW_2, 2.3, "2.3 m: closed"),
  onFace("2.2 m", -10, 2.35, 69, 0, 0.24),
  // What only a peek shows from the other mark.
  onFace("A", 53.6, 1.6, 14.5, 0, 0.8), onFace("B", 55.4, 1.6, 14.5, 0, 0.8),
  ...([[49.5, "4.4 m"], [54.5, "6 m"], [59.5, "8.2 m"]] as const).map(([x, text]) => flat(text, x, 72.6)),
  ...GAP_X.map((x) => flat("JUMP", x, 48.8, GAP_TOP)),
  ...[0.3, 0.8, 1.3, 1.8].map((metres, i) => onFace(`${metres} m`, 75, metres - 0.15 - (i > 0 ? 0.1 : 0), 48.5 - i * 2.5, 0, 0.22)),
  heightOnFace(67, 54, 0.8), onFace("1.3 m", 67, 1.45, 46, 0, 0.24),
  heightOnFace(67, 34, 1), heightOnFace(67, 24, 1.1),
  flat("LAND HERE", 77.2, 22.45),
  onFace("TURN RIGHT", AIR_TURN.x, 1.6, 20.5, 0, 0.5),
  onFace("2 m, THEN JUMP AGAIN", LEDGE.x, 1.4, LEDGE.face, 0, 0.3),
  onFace("LAND HERE", LEDGE.x, 1.4, LEDGE.face - LEDGE.depth - LEDGE.gap),
  // 16
  flat("START", -56, 75.3, 0, 0, 0.8), flat("FINISH", -72, 74.6, 0, BACK, 0.8),
  heightOnFace(-56, 64, 0.8), onFace("1.3 m", -56, 1.45, 57, 0, 0.24),
  flat("JUMP", -56, gap.fromZ + 0.8, 2),
  onFace("LEFT", -73.6, 1.5, 47, BACK, 0.6), onFace("RIGHT", -70.4, 1.5, 52, BACK, 0.6),
  onFace("BOUNCE", wallX, 1.9, 36, Math.PI / 2, 0.6),
  onFace("2.5 m", -72, 1.5, 59, BACK), onFace("1.1 m", -72, 0.55, 69, BACK),
];
