import { groundAt, type MoveBox, type MoveWorld } from "../../../../sim/movement/world";
import { WATER_LEVEL } from "../../beach/beach-layout";

/**
 * The way of an empty case from the gun to where it comes to lie, worked out once when it is
 * thrown: up to three pieces of free flight, each ending where it touches a wall or the ground.
 * It knows the same boxes, ramps and floors as the player's body. Runs without the game.
 */

export type CaseSurface = "hard" | "sand" | "water";

const GRAVITY = 9.81;
const LEGS = 3;
/** On sand and boards of the land nothing stands higher than this (as for footsteps). */
const SAND_BELOW = 0.02;
/** A case that goes into the water is gone. */
const UNDER_WATER = 0.03;

/** What a touch leaves of the speed: [upwards, along the ground]. */
const BOUNCE: Record<CaseSurface, readonly [number, number]> = { hard: [0.4, 0.62], sand: [0.16, 0.3], water: [0, 0] };
/** Off a wall: [back from it, along it]. */
const OFF_WALL: readonly [number, number] = [0.35, 0.7];
/** Less than this upwards and it stays down. */
const LEAST_HOP = 0.12;

export type CaseFlight = {
  /** Where it starts. */
  x: number;
  y: number;
  z: number;
  /** Three pieces of vx, vy, vz and seconds. */
  readonly legs: Float32Array;
  /** Seconds to its first touch, what that was, and where. */
  touchS: number;
  surface: CaseSurface;
  touchX: number;
  touchY: number;
  touchZ: number;
  /** Seconds until it lies. */
  restS: number;
  /** It went into the water: nothing of it lies there. */
  sinks: boolean;
};

export const createCaseFlight = (): CaseFlight => ({
  x: 0, y: 0, z: 0, legs: new Float32Array(LEGS * 4), touchS: 0, surface: "hard", touchX: 0, touchY: 0, touchZ: 0, restS: 0, sinks: false,
});

/** The wall met last by `meetWall`: which way it faces. */
let faceX = 0;
let faceZ = 0;

/** Share of the way (dx, dz) at which it enters the side of a box, or 1. `fall`: its height at a share. */
function meetWall(boxes: readonly MoveBox[], x: number, z: number, dx: number, dz: number, fall: (share: number) => number): number {
  let first = 1;
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    // Most boxes are nowhere near.
    if (box.minX > Math.max(x, x + dx) || box.maxX < Math.min(x, x + dx) || box.minZ > Math.max(z, z + dz) || box.maxZ < Math.min(z, z + dz)) continue;
    const inX = dx === 0 ? (x > box.minX && x < box.maxX ? -Infinity : Infinity) : ((dx > 0 ? box.minX : box.maxX) - x) / dx;
    const inZ = dz === 0 ? (z > box.minZ && z < box.maxZ ? -Infinity : Infinity) : ((dz > 0 ? box.minZ : box.maxZ) - z) / dz;
    const outX = dx === 0 ? Infinity : ((dx > 0 ? box.maxX : box.minX) - x) / dx;
    const outZ = dz === 0 ? Infinity : ((dz > 0 ? box.maxZ : box.minZ) - z) / dz;
    const enters = Math.max(inX, inZ);
    // Behind it, or it starts inside: that box is none.
    if (enters < 0 || enters >= first || enters > Math.min(outX, outZ)) continue;
    const height = fall(enters);
    if (height >= box.maxY || height <= box.minY) continue;
    first = enters;
    faceX = inX > inZ ? -Math.sign(dx) : 0;
    faceZ = inX > inZ ? 0 : -Math.sign(dz);
  }
  return first;
}

let legY = 0;
let legUp = 0;
let legS = 0;
const fallOnLeg = (share: number) => {
  const t = share * legS;
  return legY + legUp * t - (GRAVITY / 2) * t * t;
};
const levelHeight = () => legY;

/** Seconds until something at `y` with the speed `up` is at `floor`. */
function fallTime(y: number, up: number, floor: number): number {
  const root = up * up + 2 * GRAVITY * (y - floor);
  return root <= 0 ? 0 : (up + Math.sqrt(root)) / GRAVITY;
}

/**
 * From (x, y, z) with the speed (vx, vy, vz). `fromX`, `fromZ`: the middle of who holds the gun,
 * because a gun beside a wall can have its port inside it. `thick`: how high its middle lies.
 */
export function planCaseFlight(
  world: MoveWorld, out: CaseFlight, fromX: number, fromZ: number,
  x: number, y: number, z: number, vx: number, vy: number, vz: number, thick: number,
): void {
  legY = y;
  const reach = meetWall(world.boxes, fromX, fromZ, x - fromX, z - fromZ, levelHeight);
  if (reach < 1) {
    x = fromX + (x - fromX) * reach + faceX * 0.03;
    z = fromZ + (z - fromZ) * reach + faceZ * 0.03;
    if (faceX !== 0) vx = Math.abs(vx) * faceX * OFF_WALL[0];
    else vz = Math.abs(vz) * faceZ * OFF_WALL[0];
  }
  out.x = x;
  out.y = y;
  out.z = z;
  out.sinks = false;
  out.restS = 0;
  const { legs } = out;
  legs.fill(0);
  for (let leg = 0; leg < LEGS; leg += 1) {
    // The ground is asked for under where it comes down, which hangs on how high that is.
    let ground = groundAt(world, x, z, y, 0);
    let wet = false;
    let seconds = 0;
    for (let tries = 0; tries < 3; tries += 1) {
      if (ground === -Infinity) ground = world.lowest;
      wet = ground < WATER_LEVEL - UNDER_WATER;
      seconds = fallTime(y, vy, (wet ? WATER_LEVEL : ground) + thick);
      const there = groundAt(world, x + vx * seconds, z + vz * seconds, y, 0);
      if (there === ground) break;
      ground = there;
    }
    if (ground === -Infinity) ground = world.lowest;
    legY = y;
    legUp = vy;
    legS = seconds;
    // The last piece ends on the ground: a hop that small meets no wall worth the name.
    const share = leg < LEGS - 1 && seconds > 0 ? meetWall(world.boxes, x, z, vx * seconds, vz * seconds, fallOnLeg) : 1;
    const atWall = share < 1;
    if (atWall) seconds *= share;
    legs[leg * 4] = vx;
    legs[leg * 4 + 1] = vy;
    legs[leg * 4 + 2] = vz;
    legs[leg * 4 + 3] = seconds;
    x += vx * seconds;
    z += vz * seconds;
    y = atWall ? fallOnLeg(share) : (wet ? WATER_LEVEL : ground) + thick;
    out.restS += seconds;
    const surface: CaseSurface = atWall ? "hard" : wet ? "water" : ground < SAND_BELOW ? "sand" : "hard";
    if (leg === 0) {
      out.touchS = seconds;
      out.surface = surface;
      out.touchX = x;
      out.touchY = y;
      out.touchZ = z;
    }
    if (atWall) {
      vy -= GRAVITY * seconds;
      const [back, along] = OFF_WALL;
      if (faceX !== 0) {
        vx *= -back;
        vz *= along;
        x += faceX * 0.01;
      } else {
        vz *= -back;
        vx *= along;
        z += faceZ * 0.01;
      }
      continue;
    }
    if (surface === "water") {
      out.sinks = true;
      return;
    }
    const [up, along] = BOUNCE[surface];
    vy = (GRAVITY * seconds - vy) * up;
    vx *= along;
    vz *= along;
    if (vy < LEAST_HOP) return;
  }
}
