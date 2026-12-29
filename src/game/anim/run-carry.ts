import { createEased, easeTowards, setEased } from "./ease";
import { createSway, settle, setSway } from "./sway";

/**
 * How a gun is carried in a run: both hands on it, across the body, off the aim and alive with
 * the steps. All of it is a function of the steps' phase and of springs that are worked out
 * exactly, so it looks the same at any frame rate. Its places and strengths are the owner's.
 *
 * This holds the rules only: `PlayerMotion` steps it and gives the trunk its share,
 * `runtime/run-gun.ts` puts the result on the gun, and the arms are solved onto that.
 *
 * A shot never waits for it. The bullet goes where the crosshair is; in the frame of the shot
 * the barrel is back within `SHOT_ANGLE` of it (`shoot`), and the rest follows in about 0.07 s.
 */

/** A place of the gun from where it is held on the aim: metres, and degrees about its grip. */
export type GunPlace = {
  right: number;
  up: number;
  ahead: number;
  /** Muzzle to the left, muzzle up, top of the gun to the left. */
  yaw: number;
  pitch: number;
  roll: number;
};

/** What one kind of gun does in one view: its place in a run, and how far the steps take it from there to each side. */
export type RunHold = { place: GunPlace; swing: GunPlace };

/** What a gun is carried like: the heavy one is held at the hip and gets out of its way when he looks down. */
export type RunKind = "long" | "heavy" | "pistol";

const place = (right: number, up: number, ahead: number, yaw: number, pitch: number, roll: number): GunPlace =>
  ({ right, up, ahead, yaw, pitch, roll });

export const RUN = {
  /** Of everything below: 1 as it is meant. At 0 there is none of it and the gun is held still on the aim. */
  amount: 1,
  /** A jog has this much of the swing. The barrel stays on the aim. */
  jog: 0.35,
  /** The gun comes after the shoulders, and its barrel after the gun (shares of the cycle). */
  lag: 0.05,
  barrelLag: 0.07,
  /** 0 a soft swing; more: it drops at each foot and comes up slowly. */
  push: 0.24,
  /** Into the run and out of it: how fast (swings a second), and how much it swings past (0-1, less is more). */
  pace: 2.3,
  settles: 0.62,
  /** It lags behind a jump and a landing (metres for each m/s), and a turn of the view (degrees for each radian a second). */
  heave: 0.006,
  drag: 0.8,
  /** Seen from outside, a look up or down moves the gun by this much less: he carries it before his chest. */
  level: 0.6,
  /** Before his own eyes a gun is held lower by this share of what its sight is higher than these (metres over the grip). */
  sightDrop: 0.8,
  lowSight: 0.125,
  lowSightPistol: 0.1,
  /** Before his own eyes, and seen from outside. The gun lies across the body, muzzle to the left and a little up. */
  long: {
    own: { place: place(-0.023, -0.028, -0.045, 28, 7, 14), swing: place(0.025, 0.017, 0.01, 3.2, 2.4, 5) },
    seen: { place: place(-0.03, -0.12, 0.03, 46, 16, 14), swing: place(0.045, 0.024, 0.02, 8, 5, 8) },
  },
  pistol: {
    own: { place: place(-0.012, -0.014, 0, 24, 4, 10), swing: place(0.022, 0.017, 0.01, 3.5, 3, 6) },
    seen: { place: place(0.01, 0.045, -0.01, 30, 24, 8), swing: place(0.05, 0.025, 0.02, 8, 5, 8) },
  },
  /** The chest turns against the hips, and tips over the foot that stands (degrees to each side). */
  chest: 20,
  sway: 4,
  /** ... about this way of its own (+ left): the gun is no longer behind a shoulder that is held back. */
  faces: -6,
  /** Each shoulder goes forward and back, and the elbows out and in (degrees to each side). */
  shoulders: 9,
  elbows: 14,
};

/** Half the time back onto the aim when he fires, when he only aims, and when the hands have other work (seconds). */
const FIRE_SECONDS = 0.025;
const AIM_SECONDS = 0.045;
const HANDS_OFF_SECONDS = 0.06;
/** In the frame of a shot the barrel is no further off the aim than this (degrees). */
export const SHOT_ANGLE = 4;
/** The swing comes and goes with the steps (half the time, seconds). */
const LIFE_SECONDS = 0.09;
/** At this speed it is all there (m/s). */
const FULL_SPEED = 5;
/** Steps that begin anew somewhere else are followed over this time (seconds). */
const PHASE_SECONDS = 0.09;
/** The most a jump, a landing and a turn of the view do (metres, degrees), and how fast that settles (swings a second, 0-1). */
const MOST_HEAVE = 0.035;
const MOST_DRAG = 5;
const MOST_SIGHT_DROP = 0.035;
const HEAVE_PACE = 3;
const HEAVE_SETTLES = 0.45;
/** The parts of the gun's way set off one after the other: it is canted first, and the barrel comes last. */
const ROLL_SOONER = 1.25;
const TURN_LATER = 0.88;
/** The way down at a foot is lowest this much after it has landed (share of the cycle), as the hips are. */
const LOWEST_AT = 0.09;

/**
 * From outside, looking down: the heavy one comes up from the hip, or its stock goes into it and over the pistol
 * at the thigh. For each degree under this one, softly from there on (metres, degrees).
 */
const HEAVY_FROM = 4;
const HEAVY_SOFT = 6;
const HEAVY_UP = 0.004;
const HEAVY_BACK = 0.002;
const HEAVY_DIPS = 0.3;

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const clamp = (value: number, most: number) => Math.max(-most, Math.min(most, value));
const wrap = (turns: number) => turns - Math.round(turns);

/** -1 to 1: 1 with the gun at its lowest. It drops faster at a foot than it comes up again. */
export function dropOf(phase: number): number {
  const at = 2 * TAU * phase;
  return Math.cos(at) - RUN.push * Math.sin(2 * at);
}

/** One frame of the player, as the carry needs it. */
export type RunFrame = {
  /** He sprints with a gun that has nothing else to do; `hands`: it has (a reload, a switch, an edge). */
  sprinting: boolean;
  hands: boolean;
  /** He aims; and how far the gun is up for it already, or 1 while he fires. */
  aiming: boolean;
  busy: number;
  /** On his feet and not down in a crouch or a slide. */
  running: boolean;
  /** Over the ground, and up (m/s). */
  speed: number;
  verticalSpeed: number;
  /** Of the view (radians a second, + left), and where it looks (radians, + up). */
  turnRate: number;
  aimPitch: number;
};

export class RunCarry {
  /** 0-1, over 1 as it swings past: how far the gun is in its place for a run, and turned into it. */
  private readonly moved = createSway();
  private readonly turned = createSway();
  private readonly canted = createSway();
  /** 0-1: how much the steps swing it. */
  private readonly life = createEased();
  private readonly heave = createSway();
  private readonly drag = createSway();
  /** The steps' phase as the gun follows it, against theirs. */
  private phase = 0;
  private stepsAt = 0;
  private late = 0;
  private walks = false;
  private aimPitch = 0;

  /** 0-1: how much of the run the trunk takes on. */
  get share(): number {
    return Math.min(1, Math.max(0, this.moved.value * RUN.amount));
  }

  /** There is none of it: the gun is exactly where the aim has it. */
  get off(): boolean {
    return RUN.amount === 0;
  }

  reset(): void {
    for (const one of [this.moved, this.turned, this.canted, this.heave, this.drag]) setSway(one, 0);
    setEased(this.life, 0);
    this.late = 0;
    this.walks = false;
  }

  /** Before the body's pose. */
  step(frame: RunFrame, dt: number): void {
    const { moved, turned, canted, life } = this;
    const free = !frame.hands && !frame.aiming && frame.busy === 0;
    const carries = free && frame.sprinting;
    const back = frame.hands && frame.busy < 1 ? HANDS_OFF_SECONDS : AIM_SECONDS + (FIRE_SECONDS - AIM_SECONDS) * frame.busy;
    const to = carries ? 1 : 0;
    this.aimPitch = frame.aimPitch / DEG;
    if (free) {
      settle(moved, to, RUN.pace, RUN.settles, dt);
      settle(turned, to, RUN.pace * TURN_LATER, RUN.settles, dt);
      settle(canted, to, RUN.pace * ROLL_SOONER, RUN.settles, dt);
    } else {
      easeTowards(moved, 0, back, dt);
      easeTowards(turned, 0, back, dt);
      easeTowards(canted, 0, back, dt);
    }
    const lives = free && frame.running;
    const pace = Math.min(1, frame.speed / FULL_SPEED);
    easeTowards(life, lives ? (carries ? 1 : RUN.jog) * pace : 0, free ? LIFE_SECONDS : back, dt);
    settle(this.heave, clamp(-frame.verticalSpeed * RUN.heave, MOST_HEAVE), HEAVE_PACE, HEAVE_SETTLES, dt);
    settle(this.drag, clamp(-frame.turnRate * RUN.drag, MOST_DRAG), HEAVE_PACE, HEAVE_SETTLES, dt);
  }

  /** After it. `phase`: of the steps, 0 the left foot landing, or null without steps; `cycle`: how long one takes (seconds). */
  follow(phase: number | null, cycle: number, dt: number): void {
    if (phase === null) {
      this.walks = false;
      return;
    }
    if (this.walks) this.late = wrap(this.late - wrap(phase - this.stepsAt - dt / cycle));
    // Out of the air or from a stand the steps begin where they like, and the gun hardly swings.
    else if (this.life.value > 0.05) this.late = wrap(this.phase - phase);
    else this.late = 0;
    this.walks = true;
    this.stepsAt = phase;
    this.late *= Math.exp(-dt / PHASE_SECONDS);
    this.phase = phase + this.late;
  }

  /** A shot leaves in this frame: the barrel is on the aim, whatever it did. */
  shoot(kind: RunKind, firstPerson: boolean): void {
    this.placeOf(kind, firstPerson, _now);
    const angle = Math.hypot(_now.yaw, _now.pitch);
    if (angle <= SHOT_ANGLE) return;
    this.turned.value *= SHOT_ANGLE / angle;
    this.turned.speed = 0;
  }

  /**
   * Where the gun is from its place on the aim. `sight`: how high its sight stands over its grip (metres);
   * before his own eyes a gun with a high one is held lower, or it covers the middle.
   */
  placeOf(kind: RunKind, firstPerson: boolean, out: GunPlace, sight = 0): GunPlace {
    const { phase } = this;
    const holds = kind === "pistol" ? RUN.pistol : RUN.long;
    const { place: to, swing } = firstPerson ? holds.own : holds.seen;
    // The one slider for all of it counts here, so it shows at once also while the range stands.
    const life = this.life.value * RUN.amount;
    const moved = this.moved.value * RUN.amount;
    const turned = this.turned.value * RUN.amount;
    // The shoulders go to the left as the left foot lands. The gun swings after them, the barrel after the gun.
    const at = phase - RUN.lag;
    const side = -Math.cos(TAU * at);
    const drop = dropOf(at - LOWEST_AT);
    const lateSide = -Math.cos(TAU * (at - RUN.barrelLag));
    const lateDrop = dropOf(at - LOWEST_AT - RUN.barrelLag / 2);
    out.right = to.right * moved + swing.right * side * life;
    out.up = to.up * moved - swing.up * drop * life + this.heave.value * Math.min(1, moved);
    if (firstPerson) {
      const high = Math.max(0, sight - (kind === "pistol" ? RUN.lowSightPistol : RUN.lowSight));
      out.up -= Math.min(MOST_SIGHT_DROP, high * RUN.sightDrop) * moved;
    }
    out.ahead = to.ahead * moved - swing.ahead * drop * life;
    // Only a gun that is off the aim already turns with the steps.
    out.yaw = to.yaw * turned - (swing.yaw * lateSide * life + this.drag.value) * turned;
    out.pitch = to.pitch * turned - swing.pitch * lateDrop * life * turned;
    if (!firstPerson) out.pitch -= this.aimPitch * RUN.level * Math.min(1, turned);
    out.roll = to.roll * this.canted.value * RUN.amount - swing.roll * lateSide * life;
    if (kind === "heavy" && !firstPerson) {
      const under = Math.max(0, -this.aimPitch - HEAVY_FROM);
      const down = (under * under) / (under + HEAVY_SOFT);
      out.up += HEAVY_UP * down * Math.min(1, moved);
      out.ahead -= HEAVY_BACK * down * Math.min(1, moved);
      out.pitch -= HEAVY_DIPS * down * Math.min(1, turned);
    }
    return out;
  }

  /** How far each elbow is turned out (radians), left and right. */
  elbowOut(side: "left" | "right"): number {
    const beat = Math.cos(TAU * (this.phase - RUN.lag - RUN.barrelLag));
    return (side === "left" ? -1 : 1) * beat * RUN.elbows * DEG * this.life.value * RUN.amount;
  }
}

const _now = place(0, 0, 0, 0, 0, 0);
