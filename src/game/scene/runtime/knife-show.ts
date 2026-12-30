import * as THREE from "three";
import { createEased, easeTowards, setEased } from "../../anim/ease";
import type { KnifeCue } from "../../audio/knife-sounds";
import { type KnifeTimes, type KnifeView, nextLook } from "../../melee/knife-state";
import { type Place, readLights } from "../../weapons/melee-looks";
import { between, createSpot, FLAT, fly, type HandKey, HandWay, heldBy, knifeInHand, type Spot, SPINE, turnAbout } from "./knife-moves";
import type { KnifeFrame, KnifePose } from "./knife-pose";
import { handOnKnife } from "./melee-model";

/**
 * What he does with the knife for himself: it spins out as it is drawn, goes away on the side when a gun comes, is looked
 * at on the inspect key, seldom in another way, and lives a little while it is only held.
 *
 * The hand goes its way (`HandWay`), and the knife is where that hand has it: in the fist, on the finger, on the pin of
 * its shackle, or for a moment in the air. Times are ms from the start of each. The places are for his own eyes; from
 * outside all of it is lower, before his chest.
 */

/** Read by the state machine (melee/knife-state.ts). */
export const KNIFE_TIMES: KnifeTimes = { comingMs: 520, goingMs: 170, lookMs: 2600, rareLookMs: 3600 };

const DEG = Math.PI / 180;
const { lerp } = THREE.MathUtils;
const RING: Place = [0, -0.012, -0.058];
const GRIP: Place = [0, 0, 0];
/** The slot in the blade, and where along the knife the shackle's pin is (metres). */
const SLOT: Place = [0, -0.003, 0.113];
const PIN = -0.041;
/** From outside: so much lower and nearer to him (metres), and of a look up or down only so much, or it is in his belly. */
const SEEN = { down: 0.17, back: 0.02, tilts: 0.35 };

/** The sound (scripts/audio/make_rigger_sounds.py): the ring ticks at 120 and 262 ms, the grip is in the glove at 385. */
const DRAW = { open: 280, lands: 385, from: -75 * DEG, armMs: 90 };
const DRAW_WAY: readonly HandKey[] = [
  { ms: 0, hold: "axle", on: RING, at: [0.3, -0.42, -0.26], along: [-0.1, -0.45, -0.88], palm: [-0.95, 0.1, 0.1] },
  { ms: 150, hold: "axle", on: RING, at: [0.16, -0.05, -0.4], along: [-0.38, 0.5, -0.76], palm: [-0.55, 0.5, 0.67] },
  { ms: 290, hold: "axle", on: RING, at: [0.125, -0.03, -0.41], along: [-0.4, 0.55, -0.72], palm: [-0.6, 0.45, 0.66] },
  { ms: 400, hold: "fist", on: GRIP, at: [0.115, -0.1, -0.345], along: [-0.42, 0.2, -0.88], palm: [-0.85, -0.25, 0.4] },
  { ms: 520, hold: "fist", on: GRIP, at: [0.125, -0.13, -0.33], along: [-0.42, 0.13, -0.9], palm: [-0.88, -0.27, 0.37] },
];
/** The light runs up once, from bar to bar (ms). */
const RUN = { from: 385, apart: 38, rises: 25, falls: 110 };

const LOOK = {
  /** On the way there and back to where he carries it. */
  comes: 340, goes: 300,
  opens: 1610, open: 1770, spinTo: 2110, shut: 2230,
};
const FLAT_TO_EYE = { along: [-0.5, 0.25, -0.83], palm: [-0.66, 0.4, 0.62] } as const;
const LOOK_WAY: readonly HandKey[] = [
  { ms: 0, hold: "fist", on: GRIP, at: [0.08, -0.08, -0.33], ...FLAT_TO_EYE },
  { ms: 380, hold: "fist", on: GRIP, at: [0.055, -0.055, -0.3], ...FLAT_TO_EYE },
  { ms: 700, hold: "fist", on: GRIP, at: [0.05, -0.05, -0.29], along: [-0.52, 0.27, -0.81], palm: [-0.62, 0.45, 0.63] },
  // A quarter turn: the steps and the spine.
  { ms: 1060, hold: "fist", on: GRIP, at: [0.08, -0.07, -0.29], along: [-0.35, 0.22, -0.91], palm: [-0.88, -0.4, 0.25] },
  { ms: 1330, hold: "fist", on: SLOT, at: [0.004, 0, -0.215], along: [-0.6, 0.3, -0.74], palm: [-0.62, 0.35, 0.7] },
  { ms: 1500, hold: "fist", on: SLOT, at: [0, 0, -0.21], along: [-0.6, 0.3, -0.74], palm: [-0.62, 0.35, 0.7] },
  { ms: 1770, hold: "axle", on: RING, at: [0.12, -0.02, -0.41], along: [-0.4, 0.55, -0.72], palm: [-0.55, 0.48, 0.68] },
  { ms: 2110, hold: "axle", on: RING, at: [0.12, -0.035, -0.41], along: [-0.4, 0.55, -0.72], palm: [-0.6, 0.45, 0.66] },
  { ms: 2240, hold: "fist", on: GRIP, at: [0.115, -0.1, -0.345], along: [-0.42, 0.2, -0.88], palm: [-0.85, -0.25, 0.4] },
  { ms: 2600, hold: "fist", on: GRIP, at: [0.125, -0.13, -0.33], along: [-0.42, 0.13, -0.9], palm: [-0.88, -0.27, 0.37] },
];

const RARE = {
  comes: 300, goes: 450,
  /** The fist opens and throws it up; it turns its spine to him and comes down on the finger. */
  opens: 60, thrown: 190, ringed: 440, onFinger: 510, beyond: 0.04,
  /** Then it drops round the finger until it hangs, and is tapped. */
  tap: 1080, beat: 640, swings: 96 * DEG, calms: 1.25,
  /** Thrown off the finger, on the backs of the fingers, off them, and caught. */
  slips: 2070, up: 2140, lands: 2440, off: 2680, caught: 2960, shut: 3060,
  /** ... past the finger tips: to the left and to him (metres). */
  aside: [0.09, 0.05],
};
/** The finger comes a little toward him, so he sees the flat and its bars, and the knife swings past him. */
const HANGS = { along: [-0.55, 0.45, -0.62], palm: [-0.72, -0.24, 0.62] } as const;
const BACK_UP = { along: [-0.62, 0.12, -0.77], palm: [-0.1, -0.99, -0.07] } as const;
const RARE_WAY: readonly HandKey[] = [
  { ms: 0, hold: "fist", on: GRIP, at: [0.125, -0.1, -0.35], along: [-0.42, 0.13, -0.9], palm: [-0.88, -0.27, 0.37] },
  { ms: 430, hold: "axle", on: RING, at: [0.075, -0.025, -0.43], ...HANGS },
  { ms: 640, hold: "axle", on: RING, at: [0.06, 0.035, -0.42], ...HANGS },
  { ms: 1040, hold: "axle", on: RING, at: [0.055, 0.035, -0.42], ...HANGS },
  { ms: 1090, hold: "axle", on: RING, at: [0.053, 0.029, -0.42], along: HANGS.along, palm: [-0.76, -0.1, 0.62] },
  { ms: 1200, hold: "axle", on: RING, at: [0.055, 0.036, -0.42], ...HANGS },
  { ms: 2045, hold: "axle", on: RING, at: [0.06, 0.025, -0.41], ...HANGS },
  { ms: 2150, hold: "axle", on: RING, at: [0.065, 0.05, -0.4], along: [-0.5, 0.5, -0.7], palm: [-0.75, -0.4, 0.52] },
  { ms: 2420, hold: "roll", on: GRIP, at: [0.06, -0.05, -0.38], ...BACK_UP },
  { ms: 2520, hold: "roll", on: GRIP, at: [0.06, -0.075, -0.38], ...BACK_UP },
  { ms: 2690, hold: "roll", on: GRIP, at: [0.07, -0.05, -0.37], along: [-0.55, 0.3, -0.78], palm: [-0.4, -0.9, 0.05] },
  { ms: 2960, hold: "fist", on: GRIP, at: [0.09, -0.08, -0.36], along: [-0.45, 0.2, -0.87], palm: [-0.8, -0.1, 0.58] },
  { ms: 3150, hold: "fist", on: GRIP, at: [0.09, -0.085, -0.36], along: [-0.47, 0.22, -0.86], palm: [-0.74, 0.2, 0.64] },
  { ms: 3600, hold: "fist", on: GRIP, at: [0.125, -0.13, -0.33], along: [-0.42, 0.13, -0.9], palm: [-0.88, -0.27, 0.37] },
];

/** Now and then while he stands: the first time after so long, how far apart, and how long it takes (ms). */
const IDLE = { first: 4200, apart: 8000, takes: 1500, roll: 0.42, tip: 0.13, ring: 0.5, stands: 0.3 };

const CUES = {
  draw: { sound: "draw" }, away: { sound: "away" }, spin: { sound: "spin" }, catch: { sound: "catch" }, tap: { sound: "catch", level: 0.45 },
  bars: [0, 1, 2].map((take) => ({ sound: "bar", take })), flash: { sound: "flash" },
} as const satisfies Record<string, KnifeCue | readonly KnifeCue[]>;

const _carried = createSpot();
const _hand = createSpot();
const _then = createSpot();
const _knife = createSpot();
const _from = createSpot();
const _to = createSpot();
const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _lights: number[] = [];

export class KnifeShow {
  private serial = -1;
  /** How far into this motion the last frame was: what lies between has just happened. */
  private lastMs = -1;
  private readonly ways = { draw: new HandWay(DRAW_WAY), look: new HandWay(LOOK_WAY), rare: new HandWay(RARE_WAY) };
  private readonly calm = createEased();
  private stoodMs = 0;

  /** Another run. */
  reset(): void {
    this.serial = this.lastMs = -1;
    this.stoodMs = 0;
    setEased(this.calm, 0);
  }

  /**
   * Once per frame while the knife is coming, held, looked at or going (never in a strike, never "away"). `out` comes as the
   * knife is carried in this very frame. What is cut short goes on from where it was: `KnifeHand` softens that.
   */
  pose(view: KnifeView, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    if (view.serial !== this.serial) {
      this.serial = view.serial;
      this.lastMs = -1;
      this.stoodMs = 0;
      setEased(this.calm, 0);
    }
    if (view.doing === "coming") this.draw(view.ms, view.cut, frame, out);
    else if (view.doing === "looking") (view.rare ? this.rare : this.look).call(this, view.ms, frame, out);
    else if (view.doing === "going") this.leave(view.ms / view.wholeMs, frame.own, out);
    else if (view.doing === "held") this.rest(view.chance, frame, out);
    this.lastMs = view.ms;
  }

  /** It is `ms` in this frame, or just was. */
  private at(now: number, ms: number): boolean {
    return this.lastMs < ms && now >= ms;
  }

  /** `again`: it was not gone yet. */
  private draw(t: number, again: boolean, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    if (this.at(t, 0)) out.sounds.push(CUES.draw);
    const spun = Math.min(1, t / DRAW.open);
    // Even for most of it, and it neither starts nor stops in one frame.
    const spin = lerp(DRAW.from, Math.PI * 2, lerp(spun, between(spun, 0, 1), 0.35));
    const shut = Math.min(1, Math.max(0, (t - DRAW.open) / (DRAW.lands - DRAW.open)));
    this.carried(frame, out);
    this.reach(this.ways.draw, t, 1 - between(t, 400, KNIFE_TIMES.comingMs), frame, _hand);
    knifeInHand(_hand, frame.holds, RING, PIN, shut, spin >= Math.PI * 2 ? 0 : spin, 0, _knife);
    this.show(shut, out);
    out.hand = between(t, 0, DRAW.armMs);
    // It comes out of the hand behind his hip, and does not wait for it in the air.
    out.shown = again || out.hand > 0.8;
    for (let i = 0; i < 3; i += 1) {
      const since = t - RUN.from - i * RUN.apart;
      const level = since < 0 ? 0 : since < RUN.rises ? since / RUN.rises : Math.max(0, 1 - (since - RUN.rises) / RUN.falls) ** 2;
      out.lights[i] = lerp(out.lights[i], Math.max(out.lights[i], frame.look.light.lit), level);
    }
  }

  private look(t: number, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    if (this.at(t, LOOK.open - 20)) out.sounds.push(CUES.spin);
    if (this.at(t, LOOK.open + 170)) out.sounds.push(CUES.spin);
    if (this.at(t, LOOK.shut - 10)) out.sounds.push(CUES.catch);
    const shut = t < LOOK.spinTo ? 1 - THREE.MathUtils.clamp((t - LOOK.opens) / (LOOK.open - LOOK.opens), 0, 1) : THREE.MathUtils.clamp((t - LOOK.spinTo) / (LOOK.shut - LOOK.spinTo), 0, 1);
    const spun = THREE.MathUtils.clamp((t - LOOK.open + 20) / (LOOK.spinTo - LOOK.open + 20), 0, 1);
    this.carried(frame, out);
    this.reach(this.ways.look, t, between(t, 0, LOOK.comes) * (1 - between(t, KNIFE_TIMES.lookMs - LOOK.goes, KNIFE_TIMES.lookMs)), frame, _hand);
    knifeInHand(_hand, frame.holds, RING, PIN, shut, spun < 1 ? Math.PI * 2 * lerp(spun, between(spun, 0, 1), 0.5) : 0, 0, _knife);
    this.show(shut, out);
    out.ring = 0.25 * Math.sin((t - 300) / 90) * Math.exp(-Math.max(0, t - 300) / 350) * between(t, 200, 400);
  }

  private rare(t: number, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    const { holds } = frame;
    const way = this.ways.rare;
    const share = between(t, 0, RARE.comes) * (1 - between(t, KNIFE_TIMES.rareLookMs - RARE.goes, KNIFE_TIMES.rareLookMs));
    this.carried(frame, out);
    this.reach(way, t, share, frame, _hand);
    let shut = 1 - THREE.MathUtils.clamp((t - RARE.opens) / (RARE.thrown - RARE.opens), 0, 1) * 0.6;
    let swing = 0;
    if (t < RARE.thrown) {
      knifeInHand(_hand, holds, RING, PIN, shut, 0, 0, _knife);
      this.show(shut, out);
    } else if (t < RARE.ringed) {
      const before = between(RARE.thrown, 0, RARE.comes);
      knifeInHand(this.reach(way, RARE.thrown, before, frame, _then), holds, RING, PIN, 0.4, 0, 0, _from);
      this.hang(this.reach(way, RARE.ringed, 1, frame, _then), RARE.ringed, frame, _to);
      fly(_from, _to, (t - RARE.thrown) / (RARE.ringed - RARE.thrown), (RARE.ringed - RARE.thrown) / 1000, 0, _knife);
      this.show(0, out);
    } else if (t < RARE.up) {
      swing = this.hang(_hand, t, frame, _knife);
      this.show(0, out);
      // The thumb comes to it.
      out.toShare += 0.16 * between(t, RARE.tap - 90, RARE.tap) * (1 - between(t, RARE.tap, RARE.tap + 130));
    } else if (t < RARE.lands) {
      // Off the finger and over the hand, which turns its back up under it.
      this.reach(way, RARE.up, 1, frame, _then);
      this.hang(_then, RARE.up, frame, _from);
      heldBy(this.reach(way, RARE.lands, 1, frame, _then), holds.roll, _to);
      fly(_from, _to, (t - RARE.up) / (RARE.lands - RARE.up), (RARE.lands - RARE.up) / 1000, 0, _knife);
      // Round the finger tips.
      const aside = Math.sin(((t - RARE.up) / (RARE.lands - RARE.up)) * Math.PI);
      _knife.at.x -= RARE.aside[0] * aside;
      _knife.at.z += RARE.aside[1] * aside;
      this.show(0, out);
      out.toHold = "roll";
      out.toShare = between(t, RARE.up, RARE.up + 130);
    } else if (t < RARE.off) {
      heldBy(_hand, holds.roll, _knife);
      this.show(0, out);
      out.hold = "roll";
    } else {
      shut = THREE.MathUtils.clamp((t - RARE.caught) / (RARE.shut - RARE.caught), 0, 1) * 0.5 + 0.5;
      if (t < RARE.caught) {
        heldBy(this.reach(way, RARE.off, 1, frame, _then), holds.roll, _from);
        knifeInHand(this.reach(way, RARE.caught, 1, frame, _then), holds, RING, PIN, 0.5, 0, 0, _to);
        fly(_from, _to, (t - RARE.off) / (RARE.caught - RARE.off), (RARE.caught - RARE.off) / 1000, 1, _knife);
      } else knifeInHand(_hand, holds, RING, PIN, shut, 0, 0, _knife);
      this.show(shut, out);
      if (t < RARE.caught) {
        out.hold = "roll";
        out.toHold = "axle";
        out.toShare = between(t, RARE.off + 40, RARE.caught - 40);
      }
    }
    out.ring = -swing;
    // Each time it goes by under the finger another bar is lit, and all of it once it is caught.
    if (this.at(t, RARE.thrown)) out.sounds.push(CUES.spin);
    if (this.at(t, RARE.ringed) || this.at(t, RARE.tap)) out.sounds.push(CUES.tap);
    let lit = 0;
    for (let i = 0; i < 3; i += 1) {
      const passes = RARE.tap + (RARE.beat / 2) * (i + 1);
      if (t >= passes) lit += 1;
      if (this.at(t, passes)) out.sounds.push(CUES.bars[i]);
    }
    if (this.at(t, RARE.up)) out.sounds.push(CUES.spin);
    if (this.at(t, RARE.lands)) out.sounds.push(CUES.tap);
    if (this.at(t, RARE.off)) out.sounds.push(CUES.spin);
    if (this.at(t, RARE.caught)) out.sounds.push(CUES.catch, CUES.flash);
    readLights(frame.look.light, lit, t < RARE.caught ? null : t - RARE.caught, _lights);
    for (let i = 0; i < out.lights.length; i += 1) out.lights[i] = Math.max(out.lights[i], _lights[i]);
  }

  /** The knife on the finger, its spine to him, as it drops, hangs and swings. Returns how far it is round the shackle's pin. */
  private hang(hand: Spot, t: number, { holds: { axleReverse }, down }: Readonly<KnifeFrame>, out: Spot): number {
    // Down, in the frame of a knife that points to the thumb.
    heldBy(hand, axleReverse, out);
    _axis.copy(down).applyQuaternion(_q.copy(out.turn).invert());
    const s = Math.max(0, t - RARE.ringed) / 1000;
    let spin = Math.atan2(-_axis.y, _axis.z);
    if (spin > 0) spin -= Math.PI * 2;
    // It falls over the fingers and swings until it hangs.
    spin -= spin * Math.exp(-4.5 * s) * Math.cos(s * 8.2);
    let swing = Math.asin(THREE.MathUtils.clamp(_axis.x, -0.6, 0.6)) * between(s, 0, 0.3);
    const tapped = (t - RARE.tap) / 1000;
    if (tapped > 0) {
      const sway = Math.sin((tapped * 2000 * Math.PI) / RARE.beat) * Math.exp(-RARE.calms * tapped);
      swing -= RARE.swings * sway * (sway < 0 ? 0.7 : 1);
    }
    // Further to the one side the grip is on his finger tip, further to the other in his palm.
    swing = THREE.MathUtils.clamp(swing, -1.68, 0.55);
    // The ring comes on from beyond the finger tip, and leaves over it.
    out.at.addScaledVector(_axis.set(-1, 0, 0).applyQuaternion(out.turn), RARE.beyond * (1 - between(t, RARE.ringed, RARE.onFinger) + between(t, RARE.slips, RARE.up)));
    turnAbout(out, _axis.fromArray(RING), FLAT, spin);
    turnAbout(out, _axis.set(RING[0], RING[1], PIN), SPINE, swing);
    return swing;
  }

  /** Down and out of the picture, and as others see it behind his hip. The hand is the gun's already. */
  private leave(t: number, own: number, out: KnifePose): void {
    if (this.at(t, 0)) out.sounds.push(CUES.away);
    const gone = t * (0.6 + 0.4 * t);
    out.hand = 0;
    // Past his thigh first, and then back.
    out.at.x += lerp(0.2 * (1 - (1 - t) ** 2), 0.13 * gone, own);
    out.at.y -= lerp(0.08, 0.42, own) * gone;
    out.at.z += lerp(0.42 * t * t, 0.14 * gone, own);
    out.turn.multiply(_q.setFromAxisAngle(_axis.set(1, 0, 0), 1.1 * gone));
  }

  /** A little turn of the hand now and then, while he stands and does nothing. */
  private rest(chance: number, { dt, speed, look }: Readonly<KnifeFrame>, out: KnifePose): void {
    const stands = speed < IDLE.stands;
    easeTowards(this.calm, stands ? 1 : 0, 0.12, dt);
    this.stoodMs = stands ? this.stoodMs + dt * 1000 : 0;
    const since = this.stoodMs - IDLE.first;
    if (since < 0) return;
    const turn = Math.floor(since / IDLE.apart);
    const t = (since - turn * IDLE.apart) / IDLE.takes;
    if (t >= 1 || turn < 0) return;
    // Another one each time, and none of them by the clock.
    const pick = (chance * 7.31 + turn * 0.618) % 1;
    const there = between(t, 0, 0.3) * (1 - between(t, 0.55, 1)) * this.calm.value;
    out.turn.multiply(_q.setFromAxisAngle(_axis.set(-0.4, -0.88, 0.27).normalize(), IDLE.roll * (pick < 0.5 ? 1 : -0.4) * there));
    out.turn.multiply(_q.setFromAxisAngle(_axis.set(1, 0, 0), IDLE.tip * there));
    out.ring = Math.min(IDLE.ring, look.ring.turns * DEG) * Math.sin(t * Math.PI * 4) * Math.exp(-2 * t) * between(t, 0, 0.15) * (1 - between(t, 0.8, 1)) * this.calm.value;
  }

  /** The hand as it carries the knife in this frame. */
  private carried({ holds }: Readonly<KnifeFrame>, out: KnifePose): void {
    handOnKnife(holds.fist, out.at, out.turn, _carried.at, _carried.turn);
  }

  /** The hand on its way, `share` of it, and else where it carries the knife. */
  private reach(way: HandWay, ms: number, share: number, { holds, own, down }: Readonly<KnifeFrame>, out: Spot): Spot {
    way.fit(holds);
    way.at(ms, out);
    if (own < 1) {
      out.at.y -= SEEN.down * (1 - own);
      out.at.z += SEEN.back * (1 - own);
      _q.setFromAxisAngle(FLAT, Math.atan2(-down.z, -down.y) * (1 - SEEN.tilts) * (1 - own));
      out.at.applyQuaternion(_q);
      out.turn.premultiply(_q);
    }
    out.at.lerpVectors(_carried.at, out.at, share);
    out.turn.slerpQuaternions(_carried.turn, _q.copy(out.turn), share);
    return out;
  }

  /** `_hand` and `_knife` as they are now, and the fingers that shut on it. */
  private show(shut: number, out: KnifePose): void {
    out.free = true;
    out.wrist.copy(_hand.at);
    out.palm.copy(_hand.turn);
    out.at.copy(_knife.at);
    out.turn.copy(_knife.turn);
    out.hold = "axle";
    out.toHold = "fist";
    out.toShare = between(shut, 0.55, 1);
  }
}

// `__knifeLook(true)`: the next look at it is the one he sees seldom.
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __knifeLook: (rare?: boolean) => void }).__knifeLook = (rare = true) => { nextLook.rare = rare; };
}
