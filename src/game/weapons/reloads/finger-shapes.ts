/**
 * What the fingers do away from the hold, for either hand. Degrees from the
 * straight hand, as scripts/blender/grips/hand.py has them:
 * the thumb is across the palm, towards the fingers, twisted, bent at the
 * knuckle, bent at the tip; a finger is spread, then bent at its three joints.
 */
export type FingerBends = {
  Thumb: readonly [number, number, number, number, number];
  Index: readonly [number, number, number, number];
  Middle: readonly [number, number, number, number];
  Ring: readonly [number, number, number, number];
  Pinky: readonly [number, number, number, number];
};

export const FINGER_SHAPES = {
  /** On its way: loose. The same as in scripts/blender/grips/specs.py. */
  open: {
    Thumb: [30, 6, 0, 8, 10], Index: [4, 22, 24, 12], Middle: [0, 26, 28, 14], Ring: [-2, 30, 32, 16], Pinky: [-6, 34, 34, 16],
  },
  /** Round a magazine. The same as in specs.py. */
  carry: {
    Thumb: [52, 18, 10, 14, 18], Index: [2, 46, 46, 22], Middle: [0, 50, 50, 24], Ring: [0, 54, 54, 26], Pinky: [-2, 58, 54, 26],
  },
  /** A knob between the thumb and the side of the bent index finger, the others curled away. */
  knob: {
    Thumb: [44, 22, 4, 18, 20], Index: [2, 52, 74, 34], Middle: [0, 58, 78, 36], Ring: [0, 64, 80, 38], Pinky: [-2, 68, 80, 38],
  },
  /** Two or three fingers hooked behind a handle, the thumb out of the way. */
  hook: {
    Thumb: [16, 2, 0, 6, 8], Index: [2, 24, 82, 40], Middle: [0, 26, 84, 40], Ring: [-2, 40, 80, 38], Pinky: [-6, 52, 74, 34],
  },
  /** A flat palm: pushing a magazine home, striking a cover shut. */
  flat: {
    Thumb: [8, -6, 0, 2, 4], Index: [5, 6, 8, 4], Middle: [0, 6, 8, 4], Ring: [-4, 8, 10, 5], Pinky: [-9, 10, 12, 6],
  },
  /** Something small and round between the thumb and the first two fingers: a shell, a loader. */
  pinch: {
    Thumb: [50, 14, 6, 10, 16], Index: [3, 46, 36, 14], Middle: [0, 50, 38, 16], Ring: [-2, 60, 56, 28], Pinky: [-6, 64, 58, 30],
  },
  fist: {
    Thumb: [22, 13, 0, 31, 48], Index: [0, 84, 120, 84], Middle: [0, 86, 110, 70], Ring: [0, 88, 110, 70], Pinky: [0, 90, 108, 68],
  },
} satisfies Record<string, FingerBends>;

/** One of the shapes above, or a gun's own. */
export type FingerShape = keyof typeof FINGER_SHAPES | FingerBends;

export const fingerBends = (shape: FingerShape): FingerBends =>
  typeof shape === "string" ? FINGER_SHAPES[shape] : shape;
