import type { RandomSource } from "../../../sim/contracts";
import { gameRandom } from "../../game-random";
import type { DronePathKind, DroneSize } from "./layout";

/**
 * Flight of one playground drone, stepped each frame without allocation.
 *
 * - figure8: a lazy figure-eight (6-9 m wide) with a gentle height swing.
 * - wander: steers to random points in the field, new one every 1.5-3 s.
 * - dive: circles under the roof, every 3-5 s dives to head height and climbs back.
 * - dart: holds still 0.3-0.9 s, then dashes 6-14 m at up to 14 m/s (flicks).
 */

export type FlightBox = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
};

export type DroneSim = {
  path: DronePathKind;
  size: DroneSize;
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Look yaw (toward the velocity), bank and pitch for the body tilt. */
  yaw: number;
  bank: number;
  pitch: number;
  // Path parameters.
  cx: number;
  cy: number;
  cz: number;
  a: number;
  b: number;
  h: number;
  omega: number;
  heading: number;
  // Target-following paths (wander, dart).
  tx: number;
  ty: number;
  tz: number;
  timer: number;
  moving: boolean;
  // Dive.
  diveTimer: number;
  diveT: number;
  diveLow: number;
};

function rand(random: RandomSource, min: number, max: number) {
  return min + random() * (max - min);
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

const DIVE_DURATION_S = 1.8;

export function createDroneSim(
  path: DronePathKind,
  size: DroneSize,
  box: FlightBox,
  random: RandomSource = gameRandom,
): DroneSim {
  const sim: DroneSim = {
    path,
    size,
    t: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    bank: 0,
    pitch: 0,
    cx: 0,
    cy: 0,
    cz: 0,
    a: 0,
    b: 0,
    h: 0,
    omega: 0,
    heading: 0,
    tx: 0,
    ty: 0,
    tz: 0,
    timer: 0,
    moving: false,
    diveTimer: 0,
    diveT: -1,
    diveLow: 4,
  };
  respawnDroneSim(sim, box, random);
  return sim;
}

function pickPoint(
  sim: DroneSim,
  box: FlightBox,
  minDistance: number,
  maxDistance: number,
  random: RandomSource,
) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const yaw = rand(random, 0, Math.PI * 2);
    const distance = rand(random, minDistance, maxDistance);
    sim.tx = sim.x + Math.cos(yaw) * distance;
    sim.tz = sim.z + Math.sin(yaw) * distance;
    sim.ty = rand(random, box.minY + 0.2, box.maxY - 0.2);
    if (sim.tx > box.minX + 2 && sim.tx < box.maxX - 2 && sim.tz > box.minZ + 2 && sim.tz < box.maxZ - 2) return;
  }
  sim.tx = clamp(sim.tx, box.minX + 2, box.maxX - 2);
  sim.tz = clamp(sim.tz, box.minZ + 2, box.maxZ - 2);
}

/** New path parameters and a new spot (spawn and every respawn). */
export function respawnDroneSim(sim: DroneSim, box: FlightBox, random: RandomSource = gameRandom) {
  sim.t = rand(random, 0, 10);
  sim.heading = rand(random, 0, Math.PI * 2);
  sim.vx = 0;
  sim.vy = 0;
  sim.vz = 0;
  sim.diveT = -1;
  switch (sim.path) {
    case "figure8": {
      sim.a = rand(random, 6, 9);
      sim.b = rand(random, 5, 8);
      sim.h = rand(random, 0.3, 0.8);
      sim.omega = rand(random, 4.5, 6.5) / sim.a;
      sim.cx = rand(random, box.minX + sim.a + 1, box.maxX - sim.a - 1);
      sim.cz = rand(random, box.minZ + sim.a + 1, box.maxZ - sim.a - 1);
      sim.cy = rand(random, box.minY + 0.9, box.maxY - 0.9);
      break;
    }
    case "dive": {
      sim.a = rand(random, 6, 10);
      sim.omega = rand(random, 6, 8) / sim.a;
      sim.cx = rand(random, box.minX + sim.a + 1, box.maxX - sim.a - 1);
      sim.cz = rand(random, box.minZ + sim.a + 1, box.maxZ - sim.a - 1);
      sim.cy = rand(random, box.maxY - 0.8, box.maxY - 0.1);
      sim.diveTimer = rand(random, 1.5, 4);
      break;
    }
    case "wander":
    case "dart": {
      sim.x = rand(random, box.minX + 2, box.maxX - 2);
      sim.z = rand(random, box.minZ + 2, box.maxZ - 2);
      sim.y = rand(random, box.minY + 0.2, box.maxY - 0.2);
      sim.timer = rand(random, 0.3, 0.8);
      sim.moving = false;
      pickPoint(sim, box, 6, 14, random);
      break;
    }
  }
  if (sim.path === "figure8" || sim.path === "dive") {
    sampleOrbit(sim, sim.t);
  }
}

function sampleOrbit(sim: DroneSim, t: number) {
  const phase = sim.omega * t;
  const ch = Math.cos(sim.heading);
  const sh = Math.sin(sim.heading);
  let lx: number;
  let lz: number;
  if (sim.path === "figure8") {
    lx = sim.a * Math.sin(phase);
    lz = (sim.b * Math.sin(2 * phase)) / 2;
    sim.y = sim.cy + sim.h * Math.sin(phase * 1.5);
  } else {
    lx = sim.a * Math.cos(phase);
    lz = sim.a * Math.sin(phase);
    let y = sim.cy;
    if (sim.diveT >= 0) {
      const k = Math.sin((Math.PI * sim.diveT) / DIVE_DURATION_S);
      y = sim.cy - (sim.cy - sim.diveLow) * k;
    }
    sim.y = y;
  }
  sim.x = sim.cx + lx * ch - lz * sh;
  sim.z = sim.cz + lx * sh + lz * ch;
}

export function stepDroneSim(sim: DroneSim, dt: number, box: FlightBox, random: RandomSource = gameRandom) {
  const step = Math.min(dt, 0.1);
  const px = sim.x;
  const py = sim.y;
  const pz = sim.z;
  sim.t += step;

  switch (sim.path) {
    case "figure8":
      sampleOrbit(sim, sim.t);
      break;
    case "dive": {
      if (sim.diveT >= 0) {
        sim.diveT += step;
        if (sim.diveT >= DIVE_DURATION_S) {
          sim.diveT = -1;
          sim.diveTimer = rand(random, 3, 5);
        }
      } else {
        sim.diveTimer -= step;
        if (sim.diveTimer <= 0) {
          sim.diveT = 0;
          sim.diveLow = rand(random, box.minY, box.minY + 0.8);
        }
      }
      // Faster along the circle while diving.
      sim.t += sim.diveT >= 0 ? step * 0.6 : 0;
      sampleOrbit(sim, sim.t);
      break;
    }
    case "wander": {
      sim.timer -= step;
      const dx = sim.tx - sim.x;
      const dy = sim.ty - sim.y;
      const dz = sim.tz - sim.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance < 1.5 || sim.timer <= 0) {
        pickPoint(sim, box, 5, 12, random);
        sim.timer = rand(random, 1.5, 3);
      }
      const maxSpeed = 6.5;
      const accel = 7;
      const inv = distance > 1e-4 ? 1 / distance : 0;
      sim.vx += (dx * inv * maxSpeed - sim.vx) * Math.min(1, accel * step / maxSpeed * 2);
      sim.vy += (dy * inv * maxSpeed * 0.5 - sim.vy) * Math.min(1, accel * step / maxSpeed * 2);
      sim.vz += (dz * inv * maxSpeed - sim.vz) * Math.min(1, accel * step / maxSpeed * 2);
      sim.x += sim.vx * step;
      sim.y += sim.vy * step;
      sim.z += sim.vz * step;
      break;
    }
    case "dart": {
      if (!sim.moving) {
        sim.timer -= step;
        if (sim.timer <= 0) {
          pickPoint(sim, box, 6, 14, random);
          sim.moving = true;
        }
      } else {
        const dx = sim.tx - sim.x;
        const dy = sim.ty - sim.y;
        const dz = sim.tz - sim.z;
        const distance = Math.hypot(dx, dy, dz);
        // Ease out into the stop: speed falls off over the last 2.5 m.
        const speed = Math.min(14, 2 + distance * 4.5);
        const move = Math.min(distance, speed * step);
        if (distance < 0.05) {
          sim.moving = false;
          sim.timer = rand(random, 0.3, 0.9);
        } else {
          sim.x += (dx / distance) * move;
          sim.y += (dy / distance) * move;
          sim.z += (dz / distance) * move;
        }
      }
      break;
    }
  }

  sim.x = clamp(sim.x, box.minX, box.maxX);
  sim.y = clamp(sim.y, box.minY, box.maxY);
  sim.z = clamp(sim.z, box.minZ, box.maxZ);
  if (step > 0) {
    const vx = (sim.x - px) / step;
    const vz = (sim.z - pz) / step;
    const ax = (vx - sim.vx) / step;
    const az = (vz - sim.vz) / step;
    sim.vx = vx;
    sim.vy = (sim.y - py) / step;
    sim.vz = vz;
    const speed = Math.hypot(vx, vz);
    if (speed > 0.4) {
      const targetYaw = Math.atan2(-vx, -vz);
      const diff = Math.atan2(Math.sin(targetYaw - sim.yaw), Math.cos(targetYaw - sim.yaw));
      sim.yaw += diff * Math.min(1, step * 6);
    }
    // Tilt into the motion (pitch forward with speed, bank with sideways accel).
    const rightAccel = ax * Math.cos(sim.yaw) - az * Math.sin(sim.yaw);
    sim.pitch += (clamp(-speed * 0.035, -0.45, 0) - sim.pitch) * Math.min(1, step * 6);
    sim.bank += (clamp(-rightAccel * 0.02, -0.5, 0.5) - sim.bank) * Math.min(1, step * 5);
  }
}
