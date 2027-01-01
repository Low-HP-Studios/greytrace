import { canGoOnSliding, clearToggle, goOnSliding, leaveGround, startSlide } from "./slide";
import { gravityAt, landHigh } from "./over";
import {
  hasHeadroom, heightOf, NEVER, SAME, say, since, speedOf, within, type MoveInput, type MoveState,
} from "./state";
import { MOVE } from "./tuning";
import {
  ceilingAt, clamp, gapTo, groundAt, inside, length, padAt, rampHeight, standable, type MoveWorld, type Rect,
} from "./world";

/** Moving the body through the map: blocks, edges, steps, ceilings, landings. */

/** In the air a ramp's surface may be this far over the feet before the body stands beside it, not on it. */
const RAMP_LIP = 0.3;

/** A top this little over the falling feet still carries them: off the corner of a stair he comes onto the deck beside it, not into its side. */
const TOP_LIP = 0.05;

/**
 * Moves the body out of a rectangle it may overlap. A body that did not touch
 * it a tick ago is stopped at its side. One that already did (it just left the
 * top, or a dummy came back where it stands) is let out bit by bit, and never
 * gets deeper. Says whether it moved.
 */
function pushOut(state: MoveState, rect: Rect, oldX: number, oldZ: number, dt: number): boolean {
  const gap = gapTo(rect, state.x, state.z);
  if (gap >= MOVE.radius) return false;
  const out = MOVE.edgePush * dt;
  const oldGap = gapTo(rect, oldX, oldZ);
  if (gap > 1e-6) {
    let way = Math.min(MOVE.radius, oldGap + out) - gap;
    if (way <= 0) return false;
    const nx = (state.x - clamp(state.x, rect.minX, rect.maxX)) / gap;
    const nz = (state.z - clamp(state.z, rect.minZ, rect.maxZ)) / gap;
    // Round a corner, how far out it was at the last side does not count at the next one: this
    // never takes it further than its own move and the bit it is let out by.
    const movedX = state.x - oldX;
    const movedZ = state.z - oldZ;
    const along = movedX * nx + movedZ * nz;
    way = Math.min(way, Math.sqrt(along * along + out * (2 * length(movedX, movedZ) + out)) - along);
    state.x += nx * way;
    state.z += nz * way;
    return true;
  }
  // Its middle was beside it: it goes back out over a side it came in by. At a corner another one may
  // be nearer by now, and the body would be thrown round the corner.
  const beside = oldGap >= 0;
  const left = beside && oldX > rect.minX ? Infinity : state.x - rect.minX;
  const right = beside && oldX < rect.maxX ? Infinity : rect.maxX - state.x;
  const near = beside && oldZ > rect.minZ ? Infinity : state.z - rect.minZ;
  const back = beside && oldZ < rect.maxZ ? Infinity : rect.maxZ - state.z;
  const least = Math.min(left, right, near, back);
  // Its middle was over it before: how deep that was counts from the side it leaves by now. The
  // nearest one may have been the side behind it, and the body would be thrown on over the top.
  let had = oldGap;
  if (oldGap < 0) {
    if (least === left) had = rect.minX - oldX;
    else if (least === right) had = oldX - rect.maxX;
    else if (least === near) had = rect.minZ - oldZ;
    else had = oldZ - rect.maxZ;
  }
  const way = Math.min(MOVE.radius, had + out) + least;
  if (way <= 0) return false;
  if (least === left) state.x -= way;
  else if (least === right) state.x += way;
  else if (least === near) state.z -= way;
  else state.z += way;
  return true;
}

/** One pass over everything solid; how many of them moved the body. */
function pushAll(world: MoveWorld, state: MoveState, height: number, oldX: number, oldZ: number, dt: number): number {
  const { boxes, ramps, circles } = world;
  const { x, y, z, mode, perch } = state;
  const onFoot = mode === "ground" || mode === "slide";
  // Tops up to here are walked onto. On foot that is measured from the ground under the new place, or
  // stairs would stop the body; a jump right at a low step has its feet over it in a moment.
  let step = -Infinity;
  if (onFoot) step = Math.max(y, groundAt(world, x, z, y, MOVE.stepUp)) + MOVE.stepUp;
  else if (mode === "over") step = state.over.top + MOVE.stepUp;
  else if (within(state, state.airSince, MOVE.wallMinAirS)) step = state.lastGroundY + MOVE.stepUp;
  // Going over a top, only what is higher than that top is in the way.
  const least = mode === "over" ? state.over.top + 0.02 : y + 1e-4;
  let pushes = 0;
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    if (i !== perch && (y + height <= box.minY + 1e-4 || box.maxY <= least)) continue;
    if (step >= box.maxY && standable(box)) continue;
    if (pushOut(state, box, oldX, oldZ, dt)) pushes += 1;
  }
  if (mode !== "over") {
    for (let i = 0; i < ramps.length; i += 1) {
      const ramp = ramps[i];
      const over = rampHeight(ramp, state.x, state.z) - y;
      if (over <= 0.02 || y + height <= Math.min(ramp.startY, ramp.endY)) continue;
      // Over its surface the landing takes care of the feet.
      if (over <= RAMP_LIP && (onFoot || inside(ramp, state.x, state.z))) continue;
      if (pushOut(state, ramp, oldX, oldZ, dt)) pushes += 1;
    }
    for (let i = 0; i < circles.length; i += 1) {
      const circle = circles[i];
      const dx = state.x - circle.x;
      const dz = state.z - circle.z;
      const gap = length(dx, dz);
      const whole = MOVE.radius + circle.radius;
      if (gap >= whole) continue;
      const need = Math.min(whole, length(oldX - circle.x, oldZ - circle.z) + MOVE.edgePush * dt);
      if (need <= gap) continue;
      const share = gap > 1e-6 ? (need - gap) / gap : 0;
      state.x += share > 0 ? dx * share : need;
      state.z += dz * share;
      pushes += 1;
    }
  }
  return pushes;
}

/** Keeps the body out of everything solid and on the map. */
export function keepOut(world: MoveWorld, state: MoveState, oldX: number, oldZ: number, dt: number) {
  const height = heightOf(state);
  // Pushed by two things at once, it may stand in the first again.
  if (pushAll(world, state, height, oldX, oldZ, dt) > 1) pushAll(world, state, height, oldX, oldZ, dt);
  const { bounds } = world;
  if (!bounds) return;
  state.x = clamp(state.x, bounds.minX + MOVE.radius, bounds.maxX - MOVE.radius);
  state.z = clamp(state.z, bounds.minZ + MOVE.radius, bounds.maxZ - MOVE.radius);
}

/** What was in the way takes its part of the speed; in the air it is kept in mind for a moment. */
export function loseBlockedSpeed(state: MoveState, oldX: number, oldZ: number, dt: number) {
  const vx = (state.x - oldX) / dt;
  const vz = (state.z - oldZ) / dt;
  const had = speedOf(state);
  const has = length(vx, vz);
  if (has >= had * 0.997 - 1e-3) return;
  if (had > 2 && has < had * 0.9 && (state.t - state.faceAt > MOVE.faceS + SAME || had > state.faceV)) {
    state.faceAt = state.t;
    state.faceV = had;
    state.faceX = state.vx / had;
    state.faceZ = state.vz / had;
    state.turnUntil = NEVER;
    state.turnCost = 0;
  }
  state.vx = vx;
  state.vz = vz;
  if (state.mode === "slide") state.slide.v = Math.min(state.slide.v, has);
}

/** A pad under the feet throws the player up, the way he looks. */
function tryPad(world: MoveWorld, state: MoveState, input: MoveInput): boolean {
  if (world.pads.length === 0 || since(state, state.padAt) < MOVE.padWaitS) return false;
  const index = padAt(world, state.x, state.z, state.y);
  if (index < 0) return false;
  const pad = world.pads[index];
  const speed = pad.launchPlanarSpeed ?? MOVE.padSpeed;
  state.vx = -Math.sin(input.yaw) * speed;
  state.vz = -Math.cos(input.yaw) * speed;
  state.vy = pad.boostVelocity;
  state.padAt = state.t;
  state.jumpAt = NEVER;
  state.slide.leftAt = NEVER;
  state.wall.box = -1;
  state.usedCount = 0;
  state.jumped = state.climbs = true;
  state.tired = false;
  leaveGround(state);
  say(state, "padLaunched").index = index;
  return true;
}

function land(world: MoveWorld, state: MoveState, input: MoveInput, impact: number) {
  const up = state.climbs ? state.y - state.lastGroundY : 0;
  state.vy = 0;
  state.mode = "ground";
  state.landedAt = state.groundedAt = state.t;
  state.jumped = false;
  state.usedCount = 0;
  state.wall.box = -1;
  state.wall.climbing = false;
  state.perch = -1;
  state.tired = true;
  state.lastGroundY = state.y;
  say(state, "landed").impact = impact;
  if (landHigh(world, state, up)) {
    clearToggle(state, input);
    return;
  }
  if (state.wantCrouch && impact >= MOVE.slideLandImpact && speedOf(state) >= MOVE.slideLandShare * state.jogV) {
    if (canGoOnSliding(state)) goOnSliding(state);
    else startSlide(state, true);
  }
}

/** On foot: follow the ground up and down small steps, or walk off the edge. */
export function followGround(
  world: MoveWorld, state: MoveState, input: MoveInput, oldX: number, oldZ: number, dt: number,
) {
  const ground = groundAt(world, state.x, state.z, state.y, MOVE.stepUp);
  if (ground < state.y - MOVE.dropDown) {
    if (state.mode === "slide") state.slide.leftAt = state.t;
    state.vy = 0;
    state.lastGroundY = state.y;
    leaveGround(state);
    state.jumped = state.climbs = false;
    say(state, "leftGround");
    return;
  }
  if (ground > state.y + 1e-4 && !hasHeadroom(world, state, ground, heightOf(state))) {
    // The way up leads under something too low.
    state.x = oldX;
    state.z = oldZ;
    state.vx = state.vz = state.slide.v = 0;
    return;
  }
  const change = ground - state.y;
  // Steeper than any ramp: a step.
  if (Math.abs(change) > 0.03 + length(state.x - oldX, state.z - oldZ) * 0.6) {
    state.y = ground;
    say(state, "stepped").height = change;
  }
  state.y = ground;
  state.groundedAt = state.t;
  state.lastGroundY = ground;
  if (tryPad(world, state, input)) state.y += state.vy * dt;
}

/** In the air: gravity, ceilings, and what the feet come down on. */
export function flyOn(
  world: MoveWorld, state: MoveState, input: MoveInput, oldX: number, oldZ: number, dt: number,
) {
  const { wall } = state;
  const oldY = state.y;
  const gravity = state.mode === "wall" ? (wall.climbing ? 0 : MOVE.beatG) : gravityAt(state.vy);
  let y = oldY + state.vy * dt + 0.5 * gravity * dt * dt;
  state.vy = Math.max(-MOVE.maxFall, state.vy + gravity * dt);

  if (y > oldY) {
    const height = heightOf(state);
    const ceiling = ceilingAt(world, state.x, state.z, oldY + height - 0.02);
    if (y + height > ceiling) {
      const impact = state.vy;
      y = Math.max(oldY, ceiling - height);
      state.vy = Math.min(0, state.vy);
      wall.done = true;
      state.y = y;
      if (impact > 0.5) say(state, "headHit").impact = impact;
    }
  }
  state.y = y;

  // Ramps: the surface may come up to the feet while they still rise.
  let landing = -Infinity;
  let approach = 0;
  const { ramps, boxes } = world;
  for (let i = 0; i < ramps.length; i += 1) {
    const ramp = ramps[i];
    if (!inside(ramp, state.x, state.z)) continue;
    const surface = rampHeight(ramp, state.x, state.z);
    const before = rampHeight(ramp, oldX, oldZ);
    const speed = (surface - before) / dt - state.vy;
    if (y > surface || oldY < before - RAMP_LIP || speed < 0 || surface <= landing) continue;
    landing = surface;
    approach = speed;
  }
  if (state.vy <= 0) {
    const flat = groundAt(world, state.x, state.z, Math.max(oldY, y), 0.001);
    if (y <= flat && oldY >= flat - 1e-3 && flat > landing) {
      landing = flat;
      approach = -state.vy;
    }
    // Floors side by side may go up in small steps (the shore's shelf at its corners): flown
    // against such an edge, he comes down on it, not through it.
    for (let i = 0; i < world.floors.length; i += 1) {
      const floor = world.floors[i];
      if (floor.y <= landing || y > floor.y || oldY < floor.y - RAMP_LIP || !inside(floor, state.x, state.z)) continue;
      landing = floor.y;
      approach = -state.vy;
    }
  }
  if (state.vy <= 0 && landing === -Infinity) {
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (box.noClimb || y > box.maxY || oldY < box.maxY - TOP_LIP || !standable(box) || !inside(box, state.x, state.z)) continue;
      if (!hasHeadroom(world, state, box.maxY, heightOf(state))) continue;
      landing = box.maxY;
      approach = -state.vy;
    }
  }
  if (landing > -Infinity) {
    state.y = landing;
    state.freeVx = state.vx;
    state.freeVz = state.vz;
    if (!tryPad(world, state, input)) land(world, state, input, approach);
    return;
  }

  // A top too narrow to stand on: the feet stay on it while the body slides off.
  state.perch = -1;
  if (state.vy <= 0) {
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (y > box.maxY || oldY < box.maxY - 1e-3 || standable(box) || !inside(box, state.x, state.z)) continue;
      state.perch = i;
      state.y = box.maxY;
      state.vy = 0;
      break;
    }
  }
  if (!state.fellOut && state.y < world.lowest - MOVE.fellOut) {
    state.fellOut = true;
    say(state, "fellOut");
  }
}
