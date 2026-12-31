import type { RandomSource } from "../../../sim/contracts";
import { gameRandom } from "../../game-random";
import type { DroneSpec } from "./layout";

/**
 * The calm flight of one drone: it hangs in its place, or glides to and fro
 * across the view at a steady speed and turns round softly. A gun is pulled from
 * one to the next here, so nothing dashes. Everything is worked out from the time
 * since the life began, never from the last frame, so it is the same at any frame
 * rate. No objects per step.
 */

/** Metres a second across, all the way but for the turns. */
export const GLIDE_SPEED = 1.6;
/** A glide goes this far to each side of its middle. */
export const GLIDE_HALF = 1.1;
/** From full speed one way to full speed the other way. */
const TURN_S = 0.7;
/** A new life starts at most this far from its place: to the sides, up and down, ahead. */
export const DRONE_SHIFT = { across: 0.25, up: 0.1, ahead: 0.4 } as const;
/** In the air it is never quite still. */
const BOB = { height: 0.022, perS: 1.9, sway: 0.03 } as const;
/** How far it leans into the glide. */
const LEAN = 0.13;

/** The turn is a parabola: so far it goes past the end of the straight part. */
const TURN_REACH = (GLIDE_SPEED * TURN_S) / 4;
const STRAIGHT_S = (2 * (GLIDE_HALF - TURN_REACH)) / GLIDE_SPEED;
/** One way and its turn. */
const LEG_S = STRAIGHT_S + TURN_S;

export type DroneSim = {
  glides: boolean;
  /** Its place, and the way across the view from the pad. */
  readonly home: readonly [number, number, number];
  readonly acrossX: number;
  readonly acrossZ: number;
  /** The yaw that looks at the pad. */
  readonly faces: number;
  /** Seconds of this life, and where in its swings it began. */
  t: number;
  legs: number;
  bob: number;
  shiftX: number;
  shiftY: number;
  shiftZ: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  bank: number;
  pitch: number;
};

/** `pad`: where the shooter stands. */
export function createDroneSim(spec: DroneSpec, pad: readonly [number, number], random: RandomSource = gameRandom): DroneSim {
  const [x, y, z] = spec.place;
  const away = Math.hypot(x - pad[0], z - pad[1]) || 1;
  const sim: DroneSim = {
    glides: spec.way === "glide",
    home: [x, y, z],
    acrossX: -(z - pad[1]) / away,
    acrossZ: (x - pad[0]) / away,
    // The model looks down -Z.
    faces: Math.atan2(x - pad[0], z - pad[1]),
    t: 0, legs: 0, bob: 0, shiftX: 0, shiftY: 0, shiftZ: 0,
    x, y, z, vx: 0, vy: 0, vz: 0, yaw: 0, bank: 0, pitch: 0,
  };
  respawnDroneSim(sim, random);
  return sim;
}

const spread = (random: RandomSource, most: number) => (random() * 2 - 1) * most;

/** Back near its place, somewhere on its way. */
export function respawnDroneSim(sim: DroneSim, random: RandomSource = gameRandom) {
  const across = spread(random, DRONE_SHIFT.across);
  const ahead = spread(random, DRONE_SHIFT.ahead);
  sim.shiftX = sim.acrossX * across - sim.acrossZ * ahead;
  sim.shiftZ = sim.acrossZ * across + sim.acrossX * ahead;
  sim.shiftY = spread(random, DRONE_SHIFT.up);
  sim.legs = random() * 2;
  sim.bob = random() * Math.PI * 2;
  sim.t = 0;
  place(sim);
}

export function stepDroneSim(sim: DroneSim, dt: number) {
  sim.t += dt;
  place(sim);
}

function place(sim: DroneSim) {
  let off = 0;
  let share = 0;
  if (sim.glides) {
    // The leg under way and the time in it: first the straight part, then the turn.
    const at = sim.t / LEG_S + sim.legs;
    const leg = Math.floor(at);
    const inLeg = (at - leg) * LEG_S;
    const way = leg % 2 === 0 ? 1 : -1;
    const straight = Math.min(inLeg, STRAIGHT_S);
    const turn = inLeg - straight;
    share = way * (1 - (2 * turn) / TURN_S);
    off = way * (-GLIDE_HALF + TURN_REACH + GLIDE_SPEED * (straight + turn - (turn * turn) / TURN_S));
  }
  const swing = sim.bob + sim.t * BOB.perS;
  sim.x = sim.home[0] + sim.shiftX + sim.acrossX * off;
  sim.y = sim.home[1] + sim.shiftY + BOB.height * Math.sin(swing);
  sim.z = sim.home[2] + sim.shiftZ + sim.acrossZ * off;
  sim.vx = sim.acrossX * share * GLIDE_SPEED;
  sim.vy = BOB.height * BOB.perS * Math.cos(swing);
  sim.vz = sim.acrossZ * share * GLIDE_SPEED;
  sim.yaw = sim.faces + BOB.sway * Math.sin(swing * 0.63);
  sim.bank = -LEAN * share * (1.5 - 0.5 * share * share) + BOB.sway * 0.5 * Math.sin(swing * 0.81 + 1);
  sim.pitch = BOB.sway * 0.5 * Math.sin(swing * 0.47 + 2);
}
