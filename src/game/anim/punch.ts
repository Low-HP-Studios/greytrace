import * as THREE from "three";
import type { MeleeView } from "../melee/melee";
import { type MeleeRow, type MeleeRowId, WAITS_AT } from "../melee/melee-data";
import { createEased, easeTowards, setEased, smoothstep } from "./ease";
import type { HumanBody } from "./human-body";
import { KNIFE_LOOK, writeKnife } from "./knife";
import type { ArmPose, FootPose, HumanPose } from "./human-pose";
import type { ShownTrunk } from "../scene/runtime/fist-ways";

/**
 * What the body does in a punch: the trunk turns into it, the shoulder goes with the fist, and in the air the whole body unwinds over the top of it while
 * the legs change over. It is laid over the finished pose by eased shares, like a parkour move, so
 * the legs go on with what they do. Between two punches empty hands are fists all the same: he stands to them,
 * the left shoulder ahead and the chin down (`guard`), and `scene/runtime/guard-hands.ts` holds them up. The fist itself is `scene/runtime/punch-hand.ts`, which goes by
 * the same beats, so both are there at the same moment.
 *
 * Everything follows from the time since the press. No frame counts, and nothing new per frame. It is drawn back at
 * `WAITS_AT` of its way to the landing, where the rules may let it wait: then the phase stands, and all of this with it.
 */
const DEG = Math.PI / 180;
const { clamp, lerp } = THREE.MathUtils;

export type PunchLook = {
  /** How much of the turn it is drawn back by. */
  wind: number;
  /** Of the way from there: the trunk is ahead of the fist. */
  bodyLeads: number;
  /** Struck somebody the fist stands there this long before it goes home; at the air it goes on (ms). */
  stopMs: number;
  /** Home again at this share of the way back. */
  home: number;
  /** Radians at the landing: the hips, the chest, both ahead, and the shoulders. */
  hips: number;
  chest: number;
  front: number;
  arch: number;
  shoulder: number;
};

/** What each one is like: a quick straight one, a hook out of the hips that he winds up for and that stands for a moment, and the two out of the air. */
export const PUNCH_LOOK: Record<MeleeRowId, PunchLook> = {
  punch: {
    wind: 0.34, bodyLeads: 0.85, stopMs: 45, home: 0.86,
    hips: 13 * DEG, chest: 32 * DEG, front: 6 * DEG, arch: 2 * DEG, shoulder: 16 * DEG,
  },
  heavy: {
    wind: 0.78, bodyLeads: 0.82, stopMs: 105, home: 0.88,
    hips: 27 * DEG, chest: 47 * DEG, front: 10 * DEG, arch: 4 * DEG, shoulder: 20 * DEG,
  },
  flying: {
    wind: 0.95, bodyLeads: 0.9, stopMs: 70, home: 0.9,
    hips: 20 * DEG, chest: 42 * DEG, front: 25 * DEG, arch: 9 * DEG, shoulder: 18 * DEG,
  },
  flyingHeavy: {
    wind: 1, bodyLeads: 0.86, stopMs: 120, home: 0.88,
    hips: 26 * DEG, chest: 48 * DEG, front: 34 * DEG, arch: 15 * DEG, shoulder: 22 * DEG,
  },
};
const lookOf = (view: MeleeView): PunchLook => (view.item === "fists" ? PUNCH_LOOK[view.row] : KNIFE_LOOK[view.blow]);
/** The left fist beside a gun does a smaller one. */
const ARMED_FLYING = 0.72;
/** No two are quite the same: the turn, the turn of the fist and the way home. */
const VARIES = { turn: 0.1, roll: 12 * DEG, way: 0.35 };

/** A number from -1 to 1 for this punch, always the same one. `n`: which of its numbers. */
export function variation(serial: number, n: number): number {
  const x = Math.sin(serial * 12.9898 + n * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}
export const rollOf = (serial: number): number => variation(serial, 1) * VARIES.roll;
export const wayOf = (serial: number): number => 1 + variation(serial, 2) * VARIES.way;

/** Where a punch is. Read again in every frame; it keeps only when the fist landed. */
export class PunchBeat {
  /** 0-1: drawn back; then 0 to 1 on the way out. */
  drawn = 0;
  out = 0;
  /** Since the landing (ms); less than 0 before it. */
  since = -1;
  /** 0-1: of the way home. */
  home = 0;
  /** -1 (wound up) to 1 (turned into it), and back to 0. */
  turn = 0;
  /** 0-1 and back to 0: the gun is out of the way. It is on the aim again when it can fire. */
  aside = 0;
  private serial = -1;
  private landedMs = -1;

  /** `ahead`: for something drawn this much later (ms). */
  read(view: MeleeView, row: Readonly<MeleeRow>, ahead = 0): void {
    if (!view.active) {
      this.drawn = this.out = this.home = this.turn = this.aside = 0;
      this.since = -1;
      this.serial = -1;
      return;
    }
    const look = lookOf(view);
    const whole = Math.max(row.wholeMs, row.landMs);
    const now = view.phase * whole + (view.waits ? 0 : ahead);
    if (view.serial !== this.serial) {
      this.serial = view.serial;
      this.landedMs = -1;
    }
    if (view.landed && this.landedMs < 0) this.landedMs = Math.max(row.landMs, view.phase * whole);
    const a = clamp(now / row.landMs, 0, 1);
    const drawnBy = WAITS_AT[view.row];
    this.drawn = smoothstep(a / drawnBy);
    const way = clamp((a - drawnBy) / (1 - drawnBy), 0, 1);
    // Fastest as it arrives.
    this.out = way * (0.35 + way * (1 - 0.35 * way));
    const landed = this.landedMs < 0 ? Number.POSITIVE_INFINITY : this.landedMs;
    this.since = now >= landed ? now - landed : -1;
    const stop = view.strike.kind === "none" ? 0 : look.stopMs;
    const rest = Math.max(1, (whole - landed) * look.home);
    this.home = this.since < 0 ? 0 : smoothstep((this.since - stop) / Math.max(1, rest - stop));
    const gunHome = view.armed ? smoothstep((now - landed - stop) / Math.max(1, row.fireMs - landed - stop - FIRE_MARGIN_MS)) : this.home;
    const back = this.since < 0 ? 0 : gunHome;
    this.turn = (lerp(-look.wind * this.drawn, 1, smoothstep(way / look.bodyLeads))) * (1 - back);
    this.aside = view.armed ? smoothstep(a / ASIDE_BY) * (1 - back) : 0;
  }
}
/** The gun is back this long before it can fire (ms), and aside at this share of the way to the landing. */
const FIRE_MARGIN_MS = 20;
const ASIDE_BY = 0.7;

/** The rest of a punch that was cut or overtaken fades (half the time, seconds). */
const KEPT_SECONDS = 0.045;
/** He goes into his stance, and out of it for a gun (half the time, seconds); on Classic a gun gets the hands as fast. */
const GUARD_UP_SECONDS = 0.09;
const GUARD_DOWN_SECONDS = 0.1;
const FISTS_DOWN_SECONDS = 0.04;
/** The legs of the flying one: in, and out of it once he has landed, or in the air when it is over. */
const LEGS_IN_SECONDS = 0.035;
const LEGS_DOWN_SECONDS = 0.05;
const LEGS_OUT_SECONDS = 0.11;

/** As others see it he leans in to what is further away than his arm is long, and down to what is low (metres). */
const ARM_FAR = 0.52;
const MOST_AHEAD = { punch: 0.38, flying: 0.56 };
const LOW_FROM = 0.42;
const MOST_DOWN = 0.24;

/** So much of the stance is left out in a run flat out and in a slide, and half the time to that (seconds). */
const DASH_GIVES = 0.8;
const SLIDE_GIVES = 0.9;
const GIVES_SECONDS = 0.07;
/**
 * The stance of the fists: the left shoulder ahead, a little bent over, the shoulders up beside the chin, which goes down.
 * The feet are those of somebody with a gun, one ahead and one behind (`HumanMotion`).
 */
const FIGHTS = { yaw: -9 * DEG, front: 5 * DEG, chin: 5 * DEG, up: 9 * DEG, forward: 13 * DEG };
/** Flat out the shut fists come higher, as others see it. */
const DASH_FISTS = { swing: 9 * DEG, bend: 12 * DEG };

/** The right leg in a kick: the ankle from the middle of the hips (metres on the 1.80 m body), and how the foot is turned (radians). */
export type KickFoot = {
  right: number;
  up: number;
  ahead: number;
  /** The heel up is more than 0; the sole straight ahead is -90 degrees. The toes the same, against the ground. */
  pitch: number;
  toes: number;
  /** Foot and knee turned out to his right. */
  out: number;
  knee: number;
  /** By `sole` 0-1 the sole is this far ahead of his eye instead, as far as the leg goes (metres). */
  far: number;
  sole: number;
};

/** What is laid over the pose. */
export type PunchCue = {
  /** Added to hips and chest (radians); and the head goes this far ahead and down (metres). */
  hipYaw: number;
  chestYaw: number;
  front: number;
  ahead: number;
  down: number;
  /** Left and right shoulder, forward and up (radians). */
  forward: [number, number];
  up: [number, number];
  /** 0-1: he stands to his fists. */
  guard: number;
  /** 0-1: empty hands are fists and held up, whatever he does: for whoever places them. `dash`: how far he runs flat out. */
  fists: number;
  dash: number;
  /** 0-1: the arm that does not strike (`other`, 0 left) reaches out ahead, and is drawn back to the hip. */
  other: 0 | 1;
  reach: number;
  pulled: number;
  /**
   * 0-1: the legs of the flying one; 0 the knee is up, 1 they have changed over. `knee`: the leg on the side of the fist.
   * `both`: both knees come up, and stay there until he is through.
   */
  legs: number;
  over: number;
  knee: 0 | 1;
  both: boolean;
  /**
   * What only a strike with the knife writes (`writeKnife`), 0 is without it. `view`: his own picture tips round the aim by
   * this much (radians, + to his left). `kick` 0-1: the right leg is where `foot` says, whatever it does otherwise. Both fade
   * by themselves when another strike or none takes over; within a strike they have to be soft, and `foot` stays as it was last.
   */
  view: number;
  kick: number;
  readonly foot: KickFoot;
  /** What he does with his fists for himself: it has eased itself. Whoever has it puts it here. */
  show: Readonly<ShownTrunk> | null;
};

const createCue = (): PunchCue => ({
  hipYaw: 0, chestYaw: 0, front: 0, ahead: 0, down: 0, forward: [0, 0], up: [0, 0], guard: 0, fists: 0, dash: 0, other: 1, reach: 0, pulled: 0, legs: 0, over: 0, knee: 0, both: false,
  view: 0, kick: 0, foot: { right: 0.06, up: -0.2, ahead: 0.55, pitch: -70 * DEG, toes: -80 * DEG, out: 0, knee: 0, far: 0, sole: 0 }, show: null,
});

/** The numbers of a cue that may not jump when one punch overtakes another. */
const EVEN = ["hipYaw", "chestYaw", "front", "ahead", "down", "reach", "pulled", "over", "view", "kick"] as const;

/** What the body needs to know besides the punch. */
export type PunchFrame = {
  /** Where the fist goes, from his eye: level, and how far under it (metres). */
  far: number;
  low: number;
  inAir: boolean;
  empty: boolean;
  /** Whoever takes the arms over from a gun and back does it softly: the fists are up at once. */
  carried: boolean;
  /** The right one has a knife: that is up before his chin like a fist, and he stands to it. */
  knife: boolean;
  /** In a run flat out (0-1) and in a slide the arms have work of their own: the guard gives way. */
  dash: number;
  sliding: boolean;
};

/** Through the air the leg stays bent by this much (metres): before his own eyes the knee is in the picture then. */
const KICK_BENT = 0.19;

export class PunchMotion {
  readonly cue = createCue();
  readonly beat = new PunchBeat();
  private readonly guard = createEased();
  private readonly fists = createEased();
  private readonly legs = createEased();
  private readonly lean = createEased();
  private readonly dip = createEased();
  /** 0-1: nobody is there to kick. */
  private readonly nobody = createEased();
  private readonly gives = createEased();
  private readonly kept = new Float32Array(EVEN.length);
  private readonly keptShoulders = new Float32Array(4);
  private serial = 0;
  private active = false;

  reset(): void {
    for (const one of [this.guard, this.fists, this.legs, this.lean, this.dip, this.gives]) setEased(one, 0);
    this.kept.fill(0);
    this.keptShoulders.fill(0);
    this.active = false;
    this.cue.guard = this.cue.fists = this.cue.dash = this.cue.legs = 0;
    for (const key of EVEN) this.cue[key] = 0;
    this.cue.forward.fill(0);
    this.cue.up.fill(0);
  }

  /** Nothing of a punch is left in the body. */
  get idle(): boolean {
    const { cue } = this;
    return !this.active && cue.guard < 1e-3 && cue.legs < 1e-3 && cue.kick < 1e-3 && Math.abs(cue.view) < 1e-4 && Math.abs(cue.chestYaw) + cue.reach + cue.pulled + cue.ahead + cue.down < 1e-4;
  }

  /** Before the body's pose. `view` is that of the frame before: it is read `dt` further on. */
  step(view: MeleeView, row: Readonly<MeleeRow>, frame: Readonly<PunchFrame>, dt: number): void {
    const { cue, beat, kept, keptShoulders } = this;
    if (dt <= 0) return;
    beat.read(view, row, view.active ? dt * 1000 : 0);
    const changed = view.active !== this.active || (view.active && view.serial !== this.serial);
    const flies = view.active && view.kind === "flying";
    const guards = frame.empty && !frame.knife;
    easeTowards(this.guard, frame.empty ? 1 : 0, frame.empty ? GUARD_UP_SECONDS : GUARD_DOWN_SECONDS, dt);
    if (guards || frame.carried) setEased(this.fists, guards ? 1 : 0);
    else easeTowards(this.fists, 0, FISTS_DOWN_SECONDS, dt);
    cue.fists = this.fists.value < 1e-3 ? 0 : this.fists.value;
    cue.dash = frame.dash;
    if (changed) {
      for (let i = 0; i < EVEN.length; i += 1) kept[i] = cue[EVEN[i]];
      for (let i = 0; i < 2; i += 1) {
        keptShoulders[i] = cue.forward[i];
        keptShoulders[2 + i] = cue.up[i];
      }
    }
    this.write(view, frame, flies, dt);
    if (changed) {
      for (let i = 0; i < EVEN.length; i += 1) kept[i] -= cue[EVEN[i]];
      for (let i = 0; i < 2; i += 1) {
        keptShoulders[i] -= cue.forward[i];
        keptShoulders[2 + i] -= cue.up[i];
      }
    }
    const fades = Math.exp((-dt * Math.LN2) / KEPT_SECONDS);
    for (let i = 0; i < EVEN.length; i += 1) cue[EVEN[i]] += kept[i] *= fades;
    for (let i = 0; i < 2; i += 1) {
      cue.forward[i] += keptShoulders[i] *= fades;
      cue.up[i] += keptShoulders[2 + i] *= fades;
    }
    this.serial = view.serial;
    this.active = view.active;
  }

  private write(view: MeleeView, frame: Readonly<PunchFrame>, flies: boolean, dt: number): void {
    const { cue, beat } = this;
    const look = lookOf(view);
    const left = view.hand === "left";
    const size = view.share * (flies && view.armed ? ARMED_FLYING : 1) * (1 + VARIES.turn * variation(view.serial, 0));
    const turn = beat.turn * size;
    const into = Math.max(0, turn);
    // The left fist brings the left shoulder ahead: he turns to the right.
    const side = left ? -1 : 1;
    cue.hipYaw = side * look.hips * turn;
    cue.chestYaw = side * look.chest * turn;
    cue.front = look.front * into + look.arch * Math.min(0, turn);
    const fist = left ? 0 : 1;
    cue.forward[fist] = look.shoulder * turn;
    cue.up[fist] = (flies ? 9 : 4) * DEG * Math.abs(turn);
    cue.forward[1 - fist] = -0.5 * look.shoulder * turn;
    cue.up[1 - fist] = 0;
    // Only on the way out does he lean in to something; he straightens up with the fist's way home.
    const leans = view.active && beat.since < 0 ? smoothstep(beat.out * 1.4) : view.active ? 1 - beat.home : 0;
    const way = view.share * leans;
    easeTowards(this.lean, clamp(frame.far - ARM_FAR, 0, MOST_AHEAD[view.kind]), 0.03, dt);
    easeTowards(this.dip, clamp((frame.low - LOW_FROM) * 0.6, 0, MOST_DOWN), 0.03, dt);
    cue.ahead = this.lean.value * way;
    cue.down = frame.inAir ? 0 : this.dip.value * way;
    easeTowards(this.gives, frame.sliding ? SLIDE_GIVES : DASH_GIVES * frame.dash, GIVES_SECONDS, dt);
    cue.guard = this.guard.value * (1 - this.gives.value);
    cue.other = left ? 1 : 0;
    cue.reach = flies ? Math.max(0, -beat.turn / look.wind) * view.share : 0;
    cue.pulled = view.active && !view.armed ? Math.min(1, into) : 0;
    cue.knee = view.active ? fist : cue.knee;
    if (view.active) cue.both = view.item !== "fists" && view.blow === "talon";
    if (flies) cue.over = smoothstep(beat.out * 1.15);
    else if (this.legs.value < 0.01) cue.over = 0;
    const up = flies && view.share === 1 && frame.inAir && beat.home < 0.2;
    easeTowards(this.legs, up ? 1 : 0, up ? LEGS_IN_SECONDS : frame.inAir ? LEGS_OUT_SECONDS : LEGS_DOWN_SECONDS, dt);
    cue.legs = clamp(this.legs.value, 0, 1);
    cue.view = cue.kick = 0;
    if (view.item !== "fists" && view.active) {
      easeTowards(this.nobody, view.meets === "none" ? 1 : 0, 0.04, dt);
      writeKnife(cue, view, beat, frame.far - KICK_BENT * this.nobody.value);
    }
  }
}

// ── Laid over the pose ──

const angles = (swing: number, out: number, turn: number, bend: number, palm: number): ArmPose =>
  ({ swing: swing * DEG, out: out * DEG, turn: turn * DEG, bend: bend * DEG, palm: palm * DEG });

/** The left arm beside a knife (a fist has its own place): of the flying one out ahead as a sight, then back to the hip. */
const REACHES = angles(84, 8, 14, 26, 30);
const PULLED = angles(-6, 20, 22, 112, 0);
/** How far the arm that does not strike is drawn back in one on the ground. */
const PULLED_GROUND = angles(24, 16, 26, 128, 0);

function put(arm: ArmPose, from: ArmPose, share: number): void {
  arm.swing = lerp(arm.swing, from.swing, share);
  arm.out = lerp(arm.out, from.out, share);
  arm.turn = lerp(arm.turn, from.turn, share);
  arm.bend = lerp(arm.bend, from.bend, share);
  arm.palm = lerp(arm.palm, from.palm, share);
}

/** Ankles from the hips, ahead and up over the feet; and the pitch of the foot. */
type LegPlace = { along: number; up: number; pitch: number };
/** The leg on the side of the fist: its knee up, then kicked out behind. The other one: trailing, then drawn up. */
const STRIKING: readonly [LegPlace, LegPlace] = [{ along: 0.2, up: 0.5, pitch: 24 * DEG }, { along: -0.6, up: 0.3, pitch: 78 * DEG }];
const TRAILING: readonly [LegPlace, LegPlace] = [{ along: -0.44, up: 0.2, pitch: 64 * DEG }, { along: 0.12, up: 0.4, pitch: 26 * DEG }];

/** Both drawn up under him, the one on the side of the claw a little higher, and thrust down and ahead as it lands. */
const KNEES_UP: readonly [readonly [LegPlace, LegPlace], readonly [LegPlace, LegPlace]] = [
  [{ along: 0.12, up: 0.56, pitch: 34 * DEG }, { along: 0.2, up: 0.44, pitch: 10 * DEG }],
  [{ along: 0.02, up: 0.5, pitch: 44 * DEG }, { along: 0.06, up: 0.4, pitch: 26 * DEG }],
];
const KNEES_DROP = 0.9;

const LEAST_UNDER_HIPS = 0.34;

function placeLeg(body: HumanBody, i: number, cue: PunchCue, foot: FootPose): void {
  const [from, to] = cue.both ? KNEES_UP[i === cue.knee ? 0 : 1] : i === cue.knee ? STRIKING : TRAILING;
  const { legs: share } = cue;
  const over = cue.both ? cue.over * KNEES_DROP : cue.over;
  const leg = body.legs[i];
  const pitch = lerp(from.pitch, to.pitch, over);
  // The foot swings through under the hips, not in a straight line.
  const swing = Math.sin(Math.PI * over);
  const x = body.hips.x + leg.side * 0.075;
  // After a high drop the hips sink to the height of the feet: a foot beside them would turn the knee over.
  const y = Math.min(lerp(from.up, to.up, over) - 0.1 * swing + leg.ankleHeight, body.hips.y - LEAST_UNDER_HIPS);
  const z = body.hips.z + lerp(from.along, to.along, over);
  foot.x = lerp(foot.x, x, share);
  foot.y = lerp(foot.y, y, share);
  foot.z = lerp(foot.z, z, share);
  foot.yaw = lerp(foot.yaw, leg.side * 5 * DEG, share);
  foot.kneeYaw = lerp(foot.kneeYaw, leg.side * 9 * DEG, share);
  foot.pitch = lerp(foot.pitch, pitch, share);
  foot.toePitch = lerp(foot.toePitch, pitch * 0.75, share);
}

function placeKick(body: HumanBody, cue: PunchCue, foot: FootPose, own: number): void {
  const { foot: to } = cue;
  const share = clamp(cue.kick, 0, 1);
  const { side } = body.legs[1];
  foot.x = lerp(foot.x, body.hips.x + side * to.right, share);
  foot.y = lerp(foot.y, body.hips.y + to.up, share);
  // (His eye is over his head's place before his own eyes, and over his feet from outside.)
  const onHim = clamp(body.head.z * own + to.far - SOLE, body.hips.z + KICK_LEAST, body.hips.z + KICK_MOST);
  foot.z = lerp(foot.z, lerp(body.hips.z + to.ahead, onHim, to.sole), share);
  foot.yaw = lerp(foot.yaw, side * to.out, share);
  foot.kneeYaw = lerp(foot.kneeYaw, side * to.knee * lerp(KNEE_NEAR, 1, farShare(to)), share);
  foot.pitch = lerp(foot.pitch, to.pitch, share);
  foot.toePitch = lerp(foot.toePitch, to.toes, share);
}

const _guard = angles(0, 0, 0, 0, 0);

/** Of the way he leans back in a kick before his own eyes: his head stays, so his hips and the leg come ahead into the picture. */
const OWN_KICK_LEANS = 0.8;
/** To somebody near they stay behind, or the bent knee fills the picture; and there the knee turns in less. */
const OWN_KICK_LEANS_NEAR = 0.25;
const KNEE_NEAR = 0.1;
/** 0-1: from near to far away (metres from his eye). */
const farShare = ({ far }: KickFoot): number => clamp((far - 0.55) / 0.42, 0, 1);
/** The sole is this far under and before the ankle (metres), and so far ahead of the hips the ankle may be. */
const SOLE = 0.085;
const KICK_LEAST = 0.34;
const KICK_MOST = 0.71;

/**
 * Lays the punch over `pose`. `firstPerson`: his eyes stay where they are, or the picture would rock.
 * Returns how much lower the head is for it, for whoever places his eye (metres).
 */
export function applyPunch(body: HumanBody, pose: HumanPose, cue: PunchCue, firstPerson: number): number {
  const { hips, chest, gun, arms } = pose;
  const own = firstPerson;
  body.placeTrunk(pose);
  const stood = body.head.y;
  hips.yaw += cue.hipYaw;
  chest.yaw += cue.chestYaw;
  // Bent on to what he strikes, which his own eyes do not go along with.
  const lean = Math.min(1, cue.ahead / MOST_AHEAD.punch);
  const bend = cue.down / MOST_DOWN;
  const front = (cue.front + (8 * lean + 18 * bend) * DEG) * lerp(1, lerp(0.25, lerp(OWN_KICK_LEANS_NEAR, OWN_KICK_LEANS, farShare(cue.foot)), cue.kick), own);
  hips.front += front * 0.5;
  chest.front += front;
  pose.head.z += cue.ahead * (1 - own);
  pose.hipHeight -= cue.down * 0.6 * (1 - own);
  for (let i = 0; i < 2; i += 1) {
    gun.shoulderForward[i] += cue.forward[i];
    gun.shoulderUp[i] += cue.up[i];
  }
  const { guard } = cue;
  if (guard > 0) {
    chest.yaw += FIGHTS.yaw * guard;
    chest.front += FIGHTS.front * guard * lerp(1, 0.4, own);
    pose.headTurn.front += FIGHTS.chin * guard;
    pose.headTurn.yaw -= FIGHTS.yaw * 0.3 * guard;
    for (let i = 0; i < 2; i += 1) {
      gun.shoulderForward[i] += FIGHTS.forward * guard;
      gun.shoulderUp[i] += FIGHTS.up * guard;
    }
  }
  if (cue.show) {
    const { show } = cue;
    // His eyes stay where they are: of what takes the head along he sees a share.
    const seen = lerp(1, 0.3, own);
    hips.yaw += show.hipYaw;
    chest.yaw += show.chestYaw;
    hips.front += show.front * 0.4 * seen;
    chest.front += show.front * seen;
    hips.side += show.side * 0.4 * seen;
    chest.side += show.side * seen;
    pose.head.x += show.aside * (1 - own);
    pose.hipHeight -= show.down * (1 - own);
    pose.headTurn.yaw += show.headYaw;
    pose.headTurn.side += show.headSide;
    pose.headTurn.front += show.headFront;
    gun.shoulderForward[0] += show.leftAhead;
    gun.shoulderForward[1] += show.rightAhead;
    for (let i = 0; i < 2; i += 1) gun.shoulderUp[i] += show.shrug;
  }
  const pumps = cue.fists * cue.dash;
  if (pumps > 0) {
    for (const arm of arms) {
      arm.swing += DASH_FISTS.swing * pumps;
      arm.bend += DASH_FISTS.bend * pumps;
    }
  }
  const other = arms[cue.other];
  if (cue.reach > 0) put(other, REACHES, cue.reach);
  if (cue.pulled > 0) {
    put(_guard, PULLED_GROUND, 1);
    put(_guard, PULLED, cue.over);
    put(other, _guard, cue.pulled * 0.9);
  }
  body.placeTrunk(pose);
  const lower = stood - body.head.y;
  pose.hipHeight += lower * own;
  if (cue.legs > 1e-3) {
    body.placeTrunk(pose);
    for (let i = 0; i < 2; i += 1) placeLeg(body, i, cue, pose.feet[i]);
  }
  body.rightKneeUp = cue.kick > 1e-3 ? Math.min(1, cue.kick) : 0;
  if (cue.kick > 1e-3) {
    body.placeTrunk(pose);
    placeKick(body, cue, pose.feet[1], own);
  }
  return lower * (1 - own);
}
