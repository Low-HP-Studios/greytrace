import type { Stance } from "./stance";

/** Strokes on a field of 56 x 56: the head's place, the trunk, legs and arms. */
export type Figure = Readonly<{ head: readonly [x: number, y: number]; trunk: string; legs: string; arms: string }>;

/** Our own figures, heading right: legs and arms as strokes, the trunk as a thick one. */
export const FIGURES: Record<Stance, Figure> = {
  // From the front, at rest: the only one that is the same on both sides.
  stand: {
    head: [28, 8],
    trunk: "M28 20.5V31",
    legs: "M25.2 33 23.6 52.5M30.8 33 32.4 52.5",
    arms: "M21.6 19.5 18.6 26 18 33M34.4 19.5 37.4 26 38 33",
  },
  // Upright, a short step, arms hanging.
  walk: {
    head: [28.5, 8],
    trunk: "M28 20.5 27.5 30",
    legs: "M28.5 33 32 42.5 36.5 52.5M26.5 33 25 43 18.5 51.5",
    arms: "M31 19.5 34.5 26.5 38.5 31.5M25 19.5 21.5 26.5 20 33",
  },
  // Leaning in, a knee high, a foot thrown back, elbows bent.
  run: {
    head: [37, 8.5],
    trunk: "M32 20 26.5 30",
    legs: "M28 32.5 39.5 36 38 47.5M25 33 20.5 43.5 7.5 45",
    arms: "M34.5 19.5 40 28 48.5 23.5M28.5 18 17.5 19.5 14 28.5",
  },
  crouch: {
    head: [31.5, 20],
    trunk: "M28.5 31.5 23 40",
    legs: "M23.5 42 36.5 39.5 37.5 52.5M22 42.5 24.5 52.5 12 52.5",
    arms: "M32.5 31 38 34.5 43.5 31.5",
  },
  slide: {
    head: [13, 28.5],
    trunk: "M16.5 40 23.5 46.5",
    legs: "M26 48.5 38 49.5 52 52.5M26 47.5 35 38 41.5 45.5",
    arms: "M19 37 27.5 34.5M12 41.5 5 52",
  },
};
