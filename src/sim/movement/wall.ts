import { clearToggle, leaveGround, type Intent } from "./slide";
import { NEVER, SAME, say, since, within, type MoveInput, type MoveState } from "./state";
import { MOVE } from "./tuning";
import { clamp, length, lerp, wallBeside, type MoveWorld } from "./world";

/** The jump speed that lifts the feet this high: `gUp` on the way up, `gPeak` near the top. */
export function speedToRise(height: number): number {
  if (height <= 0) return 0;
  const peak = MOVE.peakV * MOVE.peakV;
  const peakHeight = peak / (2 * -MOVE.gPeak);
  return height <= peakHeight
    ? Math.sqrt(2 * -MOVE.gPeak * height)
    : Math.sqrt((height - peakHeight) * 2 * -MOVE.gUp + peak);
}

/** How high a jump of `jumpV` lifts the feet. */
export function heightOfJump(): number {
  const slow = Math.min(MOVE.jumpV, MOVE.peakV);
  return (MOVE.jumpV ** 2 - slow ** 2) / (2 * -MOVE.gUp) + slow ** 2 / (2 * -MOVE.gPeak);
}

const findUsed = (state: MoveState, box: number, nx: number, nz: number): number => {
  for (let i = 0; i < state.usedCount; i += 1) {
    const face = state.used[i];
    if (face.box === box && face.nx * nx + face.nz * nz > 0.9) return i;
  }
  return -1;
};

/** This face again only `sameWallLower` under here, until the next ground. */
function markUsed(state: MoveState) {
  const { wall, used } = state;
  let at = findUsed(state, wall.box, wall.nx, wall.nz);
  if (at < 0) {
    at = Math.min(state.usedCount, used.length - 1);
    state.usedCount = at + 1;
  }
  used[at].box = wall.box;
  used[at].nx = wall.nx;
  used[at].nz = wall.nz;
  used[at].y = state.y;
}

/** W toward the wall the player is on. */
const pushesAt = (intent: Intent, nx: number, nz: number) =>
  intent.my > 0.3 && -(intent.wx * nx + intent.wz * nz) > 0.5;

function tryTouch(world: MoveWorld, state: MoveState, intent: Intent) {
  if (since(state, state.airSince) < MOVE.wallMinAirS) return;
  const hit = wallBeside(world, state.x, state.y, state.z);
  if (hit.box < 0) return;
  // The speed kept from the first touch counts: a jump close to the wall is stopped before the beat.
  let vx = state.freeVx;
  let vz = state.freeVz;
  if (within(state, state.faceAt, MOVE.faceS) && state.faceAt >= state.airSince - SAME && state.faceV > length(vx, vz)) {
    vx = state.faceX * state.faceV;
    vz = state.faceZ * state.faceV;
  }
  const into = -(vx * hit.nx + vz * hit.nz);
  if (into < MOVE.wallInto && !(pushesAt(intent, hit.nx, hit.nz) && state.vy > -4)) return;
  const used = findUsed(state, hit.box, hit.nx, hit.nz);
  if (used >= 0 && state.y > state.used[used].y - MOVE.sameWallLower) return;
  const { wall } = state;
  wall.box = hit.box;
  wall.at = state.t;
  wall.nx = hit.nx;
  wall.nz = hit.nz;
  wall.x = hit.x;
  wall.z = hit.z;
  wall.y0 = state.y;
  wall.v = length(vx, vz);
  wall.into = into;
  wall.alongX = vx + into * hit.nx;
  wall.alongZ = vz + into * hit.nz;
  wall.climbing = wall.done = false;
  wall.reachAt = NEVER;
  state.mode = "wall";
  state.vy = Math.min(state.vy, Math.max(MOVE.beatRise, state.vy * 0.75));
  const event = say(state, "wallTouched");
  event.index = hit.box;
  event.nx = hit.nx;
  event.nz = hit.nz;
  event.impact = into;
}

function kick(world: MoveWorld, state: MoveState, input: MoveInput, intent: Intent) {
  const { wall } = state;
  const { nx, nz } = wall;
  const late = Math.max(0, state.jumpAt - wall.at);
  const low = intent.crouchKey ||
    (state.crouchAt >= state.airSince - SAME && within(state, state.crouchAt, MOVE.crouchMemoryS));
  const quality = late <= MOVE.kickFullS + SAME
    ? 1
    : lerp(1, MOVE.kickLeastQ, clamp((late - MOVE.kickFullS) / (MOVE.kickEndS - MOVE.kickFullS), 0, 1));
  const speed = clamp(wall.v, state.jogV, state.sprintV * MOVE.kickMaxShare) *
    (0.5 + 0.5 * quality) * (low ? MOVE.kickCrouchAway : 1);
  const alongV = length(wall.alongX, wall.alongZ);
  const along = Math.min(alongV, speed * 0.95);
  const away = Math.max(MOVE.kickAwayMin, Math.sqrt(speed * speed - along * along));
  const share = alongV > 0 ? along / alongV : 0;
  let vx = nx * away + wall.alongX * share;
  let vz = nz * away + wall.alongZ * share;
  // A or D turns the way out. (-nz, nx) points along the face.
  const side = intent.mx * (Math.cos(input.yaw) * -nz - Math.sin(input.yaw) * nx);
  if (Math.abs(side) > 0.3) {
    const now = Math.atan2(vx * -nz + vz * nx, vx * nx + vz * nz);
    const turned = clamp(now + (Math.sign(side) * MOVE.kickSteer * Math.PI) / 180, -1.2, 1.2);
    const out = length(vx, vz);
    vx = out * (Math.cos(turned) * nx - Math.sin(turned) * nz);
    vz = out * (Math.cos(turned) * nz + Math.sin(turned) * nx);
  }
  state.vx = vx;
  state.vz = vz;
  // The touch fixes the top: rising or climbing first gains nothing.
  const lift = low ? lerp(MOVE.liftPlain, MOVE.liftCrouch, 2 * quality - 1) : MOVE.liftPlain;
  state.vy = Math.min(speedToRise(lift), speedToRise(wall.y0 + lift - state.y));
  // Off closed walls no row of kicks gets anybody over the walls between the ranges.
  if (world.boxes[wall.box].noClimb) {
    state.vy = Math.min(state.vy, speedToRise(state.lastGroundY + MOVE.closedFeet - state.y));
  }
  markUsed(state);
  state.jumpAt = state.faceAt = NEVER;
  state.tired = false;
  state.jumped = state.climbs = true;
  if (quality === 1) state.readyAt = state.waitFrom = NEVER;
  state.ignoreNx = nx;
  state.ignoreNz = nz;
  state.ignoreUntil = state.t + MOVE.wIgnoreS;
  leaveGround(state);
  clearToggle(state, input);
  const event = say(state, "kicked");
  event.index = wall.box;
  event.nx = nx;
  event.nz = nz;
  event.quality = quality;
  event.late = late;
  event.crouched = low;
  event.pushed = quality === 1;
  wall.box = -1;
  wall.climbing = false;
}

/** Touch, kick and climb. */
export function stepWall(world: MoveWorld, state: MoveState, input: MoveInput, intent: Intent, buffered: boolean) {
  if (state.mode === "air") tryTouch(world, state, intent);
  if (state.mode !== "wall") return;
  const { wall } = state;
  if (buffered) {
    kick(world, state, input, intent);
    return;
  }
  const box = world.boxes[wall.box];
  const toward = pushesAt(intent, wall.nx, wall.nz);
  const highest = state.lastGroundY + MOVE.climbFeet;
  if (toward && state.climbs && !intent.crouchKey && since(state, wall.at) >= MOVE.climbAfterS && !box.noClimb && !wall.done &&
    box.maxY - state.y > MOVE.overMax && state.y < highest) {
    if (!wall.climbing) {
      wall.climbing = true;
      wall.climbFrom = state.y;
      const event = say(state, "climbStarted");
      event.index = wall.box;
      event.nx = wall.nx;
      event.nz = wall.nz;
    }
    const share = clamp((state.y - wall.climbFrom) / Math.max(0.3, highest - wall.climbFrom), 0, 1);
    state.vy = lerp(MOVE.climbFrom, MOVE.climbTo, share);
    state.vx = state.vz = 0;
    return;
  }
  if (!wall.climbing && state.t - wall.at <= MOVE.beatS + SAME) return;
  // The top is in reach and W still says up: over.ts takes it from here, if there is room up there.
  const reach = intent.crouchKey ? MOVE.overCrouch : MOVE.overMax;
  if (toward && state.climbs && !box.noClimb && !wall.done && box.maxY - state.y <= reach) {
    if (wall.reachAt === NEVER) wall.reachAt = state.t;
    if (within(state, wall.reachAt, MOVE.reachWaitS)) return;
  }
  markUsed(state);
  if (wall.climbing) state.vy = Math.min(state.vy, 0.5);
  state.mode = "air";
  say(state, "wallLeft").index = wall.box;
  wall.box = -1;
  wall.climbing = false;
}
