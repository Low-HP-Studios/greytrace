/** What a controller shows at one moment, in our own names. Written in place, nothing is made per reading. */

/** By their place, not by what is printed on them; the numbers of the browser's standard mapping. 16 and 17 are never read. */
export const PAD_BUTTONS = [
  "south", "east", "west", "north", "l1", "r1", "l2", "r2", "view", "menu", "l3", "r3", "up", "down", "left", "right",
] as const;
export type PadButton = (typeof PAD_BUTTONS)[number];

export const PAD_BUTTON_INDEX = Object.fromEntries(PAD_BUTTONS.map((name, index) => [name, index])) as
  Record<PadButton, number>;

export type PadState = {
  /** 0 to 1 each, in the order of `PAD_BUTTONS`. */
  readonly values: number[];
  /** -1 to 1. Up is positive: the browser has it the other way round, and only `readPad` knows that. */
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
};

export const createPadState = (): PadState => ({
  values: PAD_BUTTONS.map(() => 0), leftX: 0, leftY: 0, rightX: 0, rightY: 0,
});

const axis = (value: number | undefined) =>
  value === undefined || !Number.isFinite(value) ? 0 : Math.max(-1, Math.min(1, value));

export function readPad(gamepad: Gamepad, out: PadState): PadState {
  const { buttons, axes } = gamepad;
  for (let i = 0; i < out.values.length; i += 1) out.values[i] = buttons[i]?.value ?? 0;
  out.leftX = axis(axes[0]);
  out.leftY = -axis(axes[1]);
  out.rightX = axis(axes[2]);
  out.rightY = -axis(axes[3]);
  return out;
}

export function clearPadState(out: PadState) {
  out.values.fill(0);
  restSticks(out);
}

export function restSticks(out: PadState) {
  out.leftX = out.leftY = out.rightX = out.rightY = 0;
}
