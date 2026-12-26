/**
 * Aim assist for the controller's stick and the thumb on the glass. The game's side
 * is `input/aim-assist.ts`; the player it was tried with, and what came of it, is in
 * the rebuild plan (`design/aim-assist.md`).
 *
 * It knows where the view points, how far the hand turned it in this frame, and who
 * can be seen. It answers with a change of that turn and nothing else: no bullet, no
 * hitbox and no damage hears of it. Two things happen near a target:
 *
 * - slow: the hand's turn gets smaller,
 * - follow: a share of the target's way over the screen is added,
 *
 * and one while the sight comes up: a hand that is already on its way to a target is
 * led onto it (`bend`).
 *
 * What always holds, whatever the numbers (tests/aim-help.test.mjs plays random input against it):
 * 1. The hand did not turn in this frame: the view is not turned either.
 * 2. What is added is never more than what the hand did itself, and never against it.
 * 3. The turn of the gyroscope is not touched, and while it does most of the turning
 *    the thumb gets no help.
 *
 * Plain numbers, no three, no objects per frame. Angles in radians, yaw to the left,
 * pitch up, as in PlayerController.
 */

/** Somebody the help may know about: alive, switched on and in sight. Who is not, is not in the list. */
export type HelpTarget = {
  id: string;
  /** Middle of the chest box (or of a drone), and half its width and height. */
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  halfHeight: number;
  /** Middle and radius of the head; radius 0: it has none (drones). */
  headX: number;
  headY: number;
  headZ: number;
  headRadius: number;
  /** Metres a second. */
  vx: number;
  vy: number;
  vz: number;
};

export type HelpInput = {
  /** Seconds of this frame. */
  dt: number;
  /** Where the crosshair's line starts: the eye, from outside the camera. */
  x: number;
  y: number;
  z: number;
  /** How that place moves: the player's own way. */
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  /** What stick or thumb turned in this frame, with speed settings and zoom already in it. */
  handYaw: number;
  handPitch: number;
  /** What the gyroscope turned in this frame. 0 on a controller. */
  gyroYaw: number;
  gyroPitch: number;
  /** Zoom on screen now, 1 from the hip. */
  zoom: number;
  /** The sight is on its way up. */
  raising: boolean;
  /** A shot has just left (`AIM_HELP.kickS`): the pull down against the kick is his own work and is not slowed. */
  kicking: boolean;
  /** A scope that magnifies three times and more is before the eye. */
  scoped: boolean;
  /** Up to here the gun is at its best (`bestRange[1]`), metres. */
  reach: number;
  /** The player's setting, 0 to 1. */
  strength: number;
  targets: readonly HelpTarget[];
  count: number;
};

/** What to add to the hand's turn. `own` is the part that is taken off the hand, the recoil has to hear of it. */
export type HelpTurn = { yaw: number; pitch: number; ownYaw: number; ownPitch: number; target: string };

const DEG = Math.PI / 180;

/** Every number, read at each use, so the tuning menu can change them. */
export const AIM_HELP = {
  /** What the words of the setting stand for. */
  light: 0.35,
  standard: 0.65,
  strong: 1,
  /** At strength 1, right on the target. */
  slow: 0.7,
  follow: 0.7,
  bend: 0.5,
  /** The help begins this far outside the body (degrees on screen, so divided by the zoom). */
  edge: 0.9,
  /** `bend` looks this far, also on screen. */
  bendEdge: 6,
  /** Nearer than `nearTo` it gets less, down to `nearLeast` at the muzzle. Close targets are large already. */
  nearTo: 10,
  nearLeast: 0.5,
  /** Past the gun's best range it fades, and is gone at this many times of it. */
  goneAt: 1.6,
  /** In a scope of 3x and more: these shares of `slow` and `follow`; `bend` never. The model found nothing to gain there. */
  scoped: 0,
  scopedFollow: 0,
  /** The scope counts from here on of its way up. */
  scopeUp: 0.35,
  /** A target without a head (drones) is small and quick: slowing the hand there makes it lose him, so only `follow` helps. */
  droneSlow: 0,
  /** Follows the target's way as it was about this long ago (s): a person needs time to see a turn. */
  lateS: 0.12,
  /** So long after a shot the pull down against the kick is not slowed (s). */
  kickS: 0.2,
  /** Comes on over this time when somebody steps into sight; goes at once. */
  comeS: 0.1,
  /** A hand that sweeps faster than this passes by (degrees a second on screen): no slowing from the second on. */
  passFrom: 120,
  passTo: 240,
  /** A frame without news from the finger is made up for in the next one that has some, up to this (s). */
  gapS: 0.05,
};

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
const smooth = (value: number) => value * value * (3 - 2 * value);
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Written by `look`: from the crosshair to a point, in radians on screen (right-angled to the view). */
const at = { x: 0, y: 0, metres: 0 };
function look(input: HelpInput, x: number, y: number, z: number) {
  const dx = x - input.x;
  const dy = y - input.y;
  const dz = z - input.z;
  const flat = Math.hypot(dx, dz);
  at.metres = Math.hypot(flat, dy);
  at.x = wrap(Math.atan2(-dx, -dz) - input.yaw) * Math.cos(input.pitch);
  at.y = Math.atan2(dy, flat) - input.pitch;
}

/** Written by `aside`: how far the crosshair is beside the outline, and the way to its nearest place. */
const beside = { away: 0, x: 0, y: 0, metres: 0 };
function aside(input: HelpInput, target: HelpTarget) {
  look(input, target.x, target.y, target.z);
  const { metres } = at;
  const wide = target.halfWidth / metres;
  const high = target.halfHeight / metres;
  beside.x = Math.abs(at.x) > wide ? at.x - Math.sign(at.x) * wide : 0;
  beside.y = Math.abs(at.y) > high ? at.y - Math.sign(at.y) * high : 0;
  beside.away = Math.hypot(beside.x, beside.y);
  beside.metres = metres;
  if (target.headRadius <= 0) return;
  look(input, target.headX, target.headY, target.headZ);
  const middle = Math.hypot(at.x, at.y);
  const round = target.headRadius / at.metres;
  const away = Math.max(0, middle - round);
  if (away >= beside.away) return;
  beside.away = away;
  beside.x = middle > 0 ? (at.x / middle) * away : 0;
  beside.y = middle > 0 ? (at.y / middle) * away : 0;
}

export class AimHelp {
  readonly turn: HelpTurn = { yaw: 0, pitch: 0, ownYaw: 0, ownPitch: 0, target: "" };
  /** Who it is about; it stays with him while he is about as near as another. */
  private current = "";
  /** 0 to 1, comes on softly. */
  private on = 0;
  /** The target's way over the screen, late (radians a second). */
  private wayX = 0;
  private wayY = 0;
  private quietS = 0;
  private handRate = 0;
  private gyroRate = 0;

  /** Another place, a new life, a pause: nothing is kept. */
  reset() {
    this.current = "";
    this.on = 0;
    this.wayX = this.wayY = 0;
    this.quietS = 0;
    this.handRate = this.gyroRate = 0;
    this.write(0, 0, 0, 0, "");
  }

  private write(yaw: number, pitch: number, ownYaw: number, ownPitch: number, target: string): HelpTurn {
    const { turn } = this;
    turn.yaw = yaw;
    turn.pitch = pitch;
    turn.ownYaw = ownYaw;
    turn.ownPitch = ownPitch;
    turn.target = target;
    return turn;
  }

  /** Once in every live frame, before the hand's turn is added to the view. The answer is one kept object. */
  step(input: HelpInput): HelpTurn {
    const { dt, zoom, strength, targets, count } = input;
    if (dt <= 0) return this.write(0, 0, 0, 0, "");
    const flat = Math.cos(input.pitch);
    const handX = input.handYaw * flat;
    const handY = input.handPitch;
    const hand = Math.hypot(handX, handY);
    this.quietS += dt;
    const ease = 1 - Math.exp(-dt / 0.1);
    this.handRate += (hand / dt - this.handRate) * ease;
    this.gyroRate += (Math.hypot(input.gyroYaw * flat, input.gyroPitch) / dt - this.gyroRate) * ease;

    // Who: the one nearest to the crosshair.
    let who = -1;
    let nearest = Infinity;
    let away = 0;
    let toX = 0;
    let toY = 0;
    let metres = 0;
    const reachOfHelp = (Math.max(AIM_HELP.edge, input.raising && !input.scoped ? AIM_HELP.bendEdge : 0) * DEG) / zoom;
    if (strength > 0) {
      for (let i = 0; i < count; i += 1) {
        aside(input, targets[i]);
        const kept = targets[i].id === this.current ? (0.4 * DEG) / zoom : 0;
        if (beside.away > reachOfHelp || beside.away - kept >= nearest) continue;
        nearest = beside.away - kept;
        who = i;
        away = beside.away;
        toX = beside.x;
        toY = beside.y;
        metres = beside.metres;
      }
    }
    if (who < 0) {
      this.current = "";
      this.on = 0;
      this.wayX = this.wayY = 0;
      if (hand > 0) this.quietS = 0;
      return this.write(0, 0, 0, 0, "");
    }
    const target = targets[who];
    const isNew = target.id !== this.current;
    this.current = target.id;
    this.on = isNew ? 0 : Math.min(1, this.on + dt / AIM_HELP.comeS);

    // His way over the screen as the player sees it, with the player's own way in it; a little late.
    look(input, target.x, target.y, target.z);
    const wasX = at.x;
    const wasY = at.y;
    const tiny = 0.01;
    look(
      input,
      target.x + (target.vx - input.vx) * tiny,
      target.y + (target.vy - input.vy) * tiny,
      target.z + (target.vz - input.vz) * tiny,
    );
    const late = isNew ? 1 : 1 - Math.exp(-dt / AIM_HELP.lateS);
    this.wayX += ((at.x - wasX) / tiny - this.wayX) * late;
    this.wayY += ((at.y - wasY) / tiny - this.wayY) * late;

    // Rule 1.
    if (hand === 0) return this.write(0, 0, 0, 0, target.id);
    const sinceS = Math.min(AIM_HELP.gapS, this.quietS);
    this.quietS = 0;
    // Rule 3: all of it with a still gyroscope, nothing once it turns as much as the thumb.
    const thumbs = this.handRate + this.gyroRate > 0
      ? clamp01((2 * this.handRate) / (this.handRate + this.gyroRate) - 1)
      : 1;

    const near = AIM_HELP.nearLeast + (1 - AIM_HELP.nearLeast) * clamp01(metres / AIM_HELP.nearTo);
    const far = clamp01((AIM_HELP.goneAt * input.reach - metres) / ((AIM_HELP.goneAt - 1) * input.reach));
    const all = clamp01(strength) * this.on * thumbs * near * far;
    const close = smooth(clamp01(1 - (away * zoom) / (AIM_HELP.edge * DEG)));

    // Slow: not for a hand that leaves him, nor for one that sweeps by.
    const leaves = away > 0 && toX * handX + toY * handY < 0;
    const rate = (this.handRate * zoom) / DEG;
    const passes = clamp01((rate - AIM_HELP.passFrom) / (AIM_HELP.passTo - AIM_HELP.passFrom));
    const way = Math.hypot(this.wayX, this.wayY);
    const slow = leaves ? 0 : AIM_HELP.slow * all * close * (1 - passes) * (target.headRadius > 0 ? 1 : AIM_HELP.droneSlow) * (input.scoped ? AIM_HELP.scoped : 1);
    let ownX = -handX * slow;
    let ownY = input.kicking && handY < 0 ? 0 : -handY * slow;

    // Bend: the same turn, led towards him, while the sight comes up.
    if (input.raising && !input.scoped && away > 0) {
      const straight = (handX * toX + handY * toY) / (hand * away);
      const inCone = 1 - clamp01((away * zoom) / (AIM_HELP.bendEdge * DEG));
      if (straight > 0) {
        const bend = AIM_HELP.bend * all * Math.sqrt(inCone);
        const left = hand * (1 - slow);
        let x = (handX / hand) * (1 - bend) + (toX / away) * bend;
        let y = (handY / hand) * (1 - bend) + (toY / away) * bend;
        const length = Math.hypot(x, y);
        x = (x / length) * left;
        y = (y / length) * left;
        ownX = x - handX;
        ownY = y - handY;
      }
    }

    // Follow. Rule 2: never more than the hand did, less the more it points elsewhere, nothing against it.
    let addX = 0;
    let addY = 0;
    if (way > 1e-6) {
      const alike = (handX * this.wayX + handY * this.wayY) / (hand * way);
      const wanted = AIM_HELP.follow * all * close * way * sinceS * (input.scoped ? AIM_HELP.scopedFollow : 1);
      const most = hand * clamp01((1 + alike) / 2);
      const add = Math.min(wanted, most) / way;
      addX = this.wayX * add;
      addY = this.wayY * add;
    }
    return this.write((ownX + addX) / flat, ownY + addY, ownX / flat, ownY, target.id);
  }
}
