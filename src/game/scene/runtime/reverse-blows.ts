import type { MeleeBlow } from "../../melee/melee-data";
import type { Blow } from "./knife-strikes";

/**
 * The strikes of a karambit in the reverse hold (`BLOWS` in knife-strikes.ts tells what the numbers are): raked across like a
 * hook, back with the tip first, ripped up from below, and from over the head down in the air. The edge looks where the
 * fingers point, so a strike goes that way. `blade` and `spine` are the knife's own ways here, and nothing turns over in the hand.
 */
export const REVERSE_BLOWS: Record<MeleeBlow, Blow> = {
  // From beside his ear across to the lower left, like a hook.
  slash: {
    own: {
      wind: { at: [0.27, 0, -0.3], blade: [0.57, -0.72, -0.4], spine: [0.26, -0.3, 0.92], elbow: [0.85, -0.5, 0.1] },
      land: { blade: [0.45, -0.68, -0.58], spine: [0.86, 0.15, 0.49], elbow: [0.8, -0.5, 0.1] },
      past: { at: [-0.3, -0.16, 0.12], blade: [0.25, -0.74, -0.63], spine: [0.95, 0.32, 0], elbow: [0.6, -0.75, 0] },
      draws: [0.03, 0, 0], round: [0.08, 0.05, 0], home: [0, -0.05, 0.04],
    },
    seen: {
      wind: { at: [0.17, 0.08, -0.2], blade: [0.57, -0.72, -0.4], spine: [0.16, -0.37, 0.91], elbow: [0.95, -0.2, 0.2] },
      land: { blade: [0.52, -0.63, -0.58], spine: [0.82, 0.17, 0.55], elbow: [0.9, -0.4, 0.1] },
      past: { at: [-0.32, -0.22, 0.2], blade: [0.25, -0.74, -0.62], spine: [0.93, 0.36, -0.05], elbow: [0.7, -0.7, 0] },
      draws: [0, 0, -0.08], round: [0.1, 0.06, 0], home: [0, -0.04, -0.06],
    },
    meets: 0.12, sinks: 0, pastMs: 38, struckPast: 0.85, homeFrom: 130, homeTo: 385, homeShare: 0.6, over: false,
  },
  // Back out from the left, the tip first.
  back: {
    own: {
      wind: { at: [-0.12, -0.08, -0.34], blade: [0.05, -0.8, -0.6], spine: [1, 0.03, 0.05], elbow: [0.6, -0.75, 0.1] },
      land: { blade: [0.5, -0.76, -0.42], spine: [0.66, 0.02, 0.75], elbow: [0.8, -0.55, 0.1] },
      past: { at: [0.33, -0.03, 0.13], blade: [0.58, -0.8, 0.15], spine: [-0.05, 0.15, 0.99], elbow: [0.9, -0.4, 0.1] },
      draws: [0, -0.03, 0], round: [-0.06, 0.02, -0.02], home: [0.03, -0.03, 0],
    },
    seen: {
      wind: { at: [-0.3, -0.08, -0.22], blade: [0.05, -0.8, -0.6], spine: [1, 0.03, 0.05], elbow: [0.7, -0.6, -0.2] },
      land: { blade: [0.5, -0.76, -0.42], spine: [0.66, 0.02, 0.75], elbow: [0.9, -0.4, 0] },
      past: { at: [0.4, -0.06, 0.18], blade: [0.58, -0.8, 0.18], spine: [-0.16, 0.1, 0.98], elbow: [0.9, -0.4, 0.2] },
      draws: [0, 0, -0.05], round: [-0.06, 0.03, -0.03], home: [0.05, -0.05, 0],
    },
    meets: 0.125, sinks: 0, pastMs: 42, struckPast: 0.85, homeFrom: 110, homeTo: 370, homeShare: 1, over: false,
  },
  // Ripped up from below, the back of the hand ahead.
  stab: {
    own: {
      wind: { at: [0.17, -0.24, -0.27], blade: [-0.76, -0.62, -0.19], spine: [0.22, -0.52, 0.83], elbow: [0.7, -0.7, 0.3] },
      land: { blade: [-0.88, -0.35, -0.31], spine: [0.21, -0.89, 0.4], elbow: [0.55, -0.8, 0.1] },
      past: { at: [0, 0.12, 0.05], blade: [-0.86, -0.22, -0.46], spine: [0.26, -0.97, -0.02], elbow: [0.6, -0.8, 0] },
      draws: [0.03, -0.03, 0], round: [0, -0.05, -0.03], home: [0.05, 0.02, 0.02],
    },
    seen: {
      wind: { at: [0.06, -0.36, -0.04], blade: [-0.76, -0.64, -0.09], spine: [0.22, -0.39, 0.9], elbow: [0.5, -0.5, 0.75] },
      land: { blade: [-0.88, -0.37, -0.29], spine: [0.22, -0.87, 0.45], elbow: [0.7, -0.7, 0.1] },
      past: { at: [0, 0.14, 0.06], blade: [-0.86, -0.22, -0.46], spine: [0.26, -0.97, -0.02], elbow: [0.7, -0.7, 0] },
      draws: [0.03, 0, 0], round: [0, -0.06, -0.03], home: [0.05, 0, 0.02],
    },
    meets: 0.13, sinks: 0.02, pastMs: 34, struckPast: 1, homeFrom: 80, homeTo: 340, homeShare: 1, over: false,
  },
  // From behind the shoulder over the top and down.
  flying: {
    own: {
      wind: { at: [0.19, 0.08, -0.34], blade: [0.76, -0.25, -0.59], spine: [0.31, -0.67, 0.68], elbow: [0.6, -0.75, 0.2] },
      land: { blade: [0.05, -0.86, -0.51], spine: [0.43, -0.44, 0.79], elbow: [0.5, -0.85, 0.1] },
      past: { at: [-0.09, -0.26, 0.16], blade: [0.49, -0.87, -0.1], spine: [0.54, 0.21, 0.81], elbow: [0.5, -0.85, 0.1] },
      draws: [0.02, 0, 0], round: [0.02, 0.1, 0], home: [0.03, -0.06, 0.03],
    },
    seen: {
      wind: { at: [0.2, 0.24, -0.12], blade: [0.78, -0.06, -0.62], spine: [0.25, -0.87, 0.41], elbow: [1, -0.15, -0.2] },
      land: { blade: [0.05, -0.86, -0.51], spine: [0.43, -0.44, 0.79], elbow: [0.9, -0.3, 0] },
      past: { at: [-0.14, -0.4, 0.2], blade: [0.56, -0.82, 0.09], spine: [0.53, 0.44, 0.72], elbow: [0.9, -0.3, 0.1] },
      draws: [0.1, 0, -0.1], round: [0.05, 0.2, 0], home: [0.04, -0.06, -0.04],
    },
    meets: 0.13, sinks: 0.05, pastMs: 80, struckPast: 0.55, homeFrom: 130, homeTo: 470, homeShare: 1, over: false,
  },
};
