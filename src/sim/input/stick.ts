/** From where a stick stands to what it asks for. Pure sums: no time, no page. Up is positive y here. */

export type LookNumbers = Readonly<{
  /** The dead zone, and how much of the rim already counts as full: shares of the whole way. */
  inner: number;
  outer: number;
  /** Power of the way: 2 is slow in the middle and quick at the rim. */
  power: number;
  /** Radians a second at the rim, from the hip. */
  turn: number;
  /** Up and down as a share of `turn`, negative when it is inverted. */
  upDown: number;
}>;
export type LookOut = { yaw: number; pitch: number };

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

/** How far outside the dead zone, 0 to 1: it begins at 0, so nothing jumps at the edge. */
function pastDeadZone(length: number, inner: number, full: number) {
  return length <= inner || full <= inner ? 0 : clamp01((length - inner) / (full - inner));
}

/** The view's turning speed, radians a second: yaw to the left, pitch up, like the camera's. */
export function shapeLook(x: number, y: number, numbers: LookNumbers, out: LookOut): LookOut {
  const length = Math.hypot(x, y);
  const way = pastDeadZone(Math.min(1, length), numbers.inner, 1 - numbers.outer);
  if (way === 0) {
    out.yaw = out.pitch = 0;
    return out;
  }
  const speed = numbers.turn * way ** numbers.power;
  out.yaw = (-x / length) * speed;
  out.pitch = (y / length) * speed * numbers.upDown;
  return out;
}

export type MoveNumbers = Readonly<{
  inner: number;
  /** From here on it is the full jog. */
  full: number;
  /** The push just outside the dead zone. */
  from: number;
}>;
/** Right and forward with length 1, or 0 0 at rest; `push` 0 to 1 is how much of the jog. */
export type MoveOut = { x: number; y: number; push: number };

export function shapeMove(x: number, y: number, numbers: MoveNumbers, out: MoveOut): MoveOut {
  const length = Math.hypot(x, y);
  const way = pastDeadZone(Math.min(1, length), numbers.inner, numbers.full);
  if (way === 0) {
    out.x = out.y = out.push = 0;
    return out;
  }
  out.x = x / length;
  out.y = y / length;
  out.push = numbers.from + (1 - numbers.from) * way;
  return out;
}
