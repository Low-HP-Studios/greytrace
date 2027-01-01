import * as THREE from "three";
import { FALL_PUSH } from "../../../sim/ragdoll/ragdoll-data";
import { shotLedger } from "../../career/shot-ledger";
import { isRunOn, isTriggerClosed } from "../../challenges/run-store";
import type { KnifeHit, KnifeSwing } from "../../audio/knife-sounds";
import { SWING_LANDS_MS } from "../../audio/melee-sounds";
import { feel } from "../../feel/feel";
import { showHit } from "../../hud/hit-events";
import { endFlinches } from "../../melee/flinch";
import { FLINCH } from "../../melee/flinch-data";
import { Melee, type MeleeSituation, type MeleeView } from "../../melee/melee";
import { KnifeCount } from "../../melee/knife-state";
import { getMeleeRow, MELEE, type MeleeBlow, type MeleeRowId, type MeleeWeight, STEP_AIM_DEG, STEP_ENDS_AT, WAITS_AT } from "../../melee/melee-data";
import type { TargetHitZone } from "../../target-logic";
import { getMeleeLook } from "../../weapons/melee-looks";
import { notifyBulletHit } from "./ballistics";
import { recordEvent } from "./behaviour-probe";
import { FistAhead } from "./fist-ahead";
import type { Gunfire } from "./gunfire";
import { belowOf, CLOSES_IN_FROM, MeleeApproach, WAIT_SPREAD } from "./melee-approach";
import { MeleeHit, type MeleeHitHost } from "./melee-hit";
import { bulletSurfaceOf } from "./shot-fx/bullet-surface";
import { shotVisuals } from "./shot-visuals";
import { strikeTarget } from "./target-fall";
import { flinchTarget } from "./target-flinch";

/**
 * Joins the punches (melee/melee.ts) to the game: whom and what the fist meets there
 * (melee-hit.ts), and what comes of it in that very frame: damage, hit marker, sounds,
 * dust, plates. A punch is no shot: neither the shot ledger nor the career nor a
 * challenge hears of it, and while a challenge runs a fist meets nobody.
 *
 * A knife in the empty hand hits by the same rules. Only what is heard and seen of it is its own, and `count` has what
 * its bars show.
 *
 * On his feet he goes a step toward somebody who is just too far away: which way and how far is decided here, how he
 * moves in `sim/movement/step-in.ts`. The view never turns for it.
 *
 * `view` is for whoever draws the hand. Read it, never write it.
 */

/** What is heard of a knife in the air, and of the blade in somebody. */
const KNIFE_SOUNDS: Record<MeleeBlow, { swing: KnifeSwing; hit: Extract<KnifeHit, "cut" | "rip" | "pierce"> }> = {
  slash: { swing: "slash", hit: "cut" }, back: { swing: "slash", hit: "cut" }, stab: { swing: "stab", hit: "rip" },
  hook: { swing: "heavy", hit: "pierce" }, flying: { swing: "stab", hit: "pierce" }, talon: { swing: "heavy", hit: "pierce" },
};

/** Whose feet the step is for: `MovementSim`. */
export type PunchBody = {
  readonly view: { readonly vx: number; readonly vy: number; readonly vz: number };
  readonly stepLeft: number;
  openStep: (metres: number) => void;
  stepToward: (dx: number, dz: number, metres: number, withinMs: number) => void;
  endStep: () => void;
};
/** Without a body nobody is waited for and no step is taken. */
export type PunchSituation = MeleeSituation & { body?: PunchBody | null };

/** Where the player looks from in this frame. */
export type PunchLook = {
  /** His own eye. */
  eye: THREE.Vector3;
  /** The camera, which seen from outside stands beside him, and where it looks (length 1). */
  from: THREE.Vector3;
  way: THREE.Vector3;
  firstPerson: boolean;
};

/** The fist counts on so much less than its whole reach when it waits or steps (metres). */
const SPARE_REACH = 0.05;
const STEP_SPREAD = Math.tan((STEP_AIM_DEG * Math.PI) / 180);
/** His own keys take him away from somebody faster than this: no step against them (m/s). */
const WALKS_AWAY = 0.5;

/** Further than this in one frame he was put somewhere else (metres). */
const PUT_ELSEWHERE = 3;

/** Off the ground and faster up than this it was a jump, not a step of a stair (m/s). */
const RISES_BY_A_JUMP = 1.5;

/** By a jump, a drop or a throw, not for the moment between two steps of a stair. `away`: of `Footing`. */
export function isReallyInAir({ grounded, vy }: { grounded: boolean; vy: number }, away: boolean): boolean {
  return !grounded && (away || vy > RISES_BY_A_JUMP);
}

const _eye = new THREE.Vector3();
const _from = new THREE.Vector3();
const _way = new THREE.Vector3();

export class Punches {
  readonly melee = new Melee();
  readonly view: MeleeView = this.melee.view;
  readonly count = new KnifeCount();
  private readonly hit: MeleeHit;
  private readonly approach: MeleeApproach;
  /** Whose feet are on the way in a step. */
  private body: PunchBody | null = null;
  private steps = false;
  private readonly ahead = new FistAhead();
  private readonly now: PunchLook = { eye: new THREE.Vector3(), from: new THREE.Vector3(), way: new THREE.Vector3(), firstPerson: true };
  private readonly last: PunchLook = { eye: new THREE.Vector3(), from: new THREE.Vector3(), way: new THREE.Vector3(), firstPerson: true };
  private nowMs = 0;
  private lastMs = Number.NEGATIVE_INFINITY;
  private swings = false;
  /** In the last frame the fist waited. */
  private waited = false;

  constructor(private readonly gunfire: Gunfire) {
    const { bullets } = gunfire;
    const host: MeleeHitHost = {
      castWorld: gunfire.castWorld,
      getTargets: gunfire.getTargets,
      getStanding: (target) => bullets.handleOf(target),
    };
    this.hit = new MeleeHit(host);
    this.approach = new MeleeApproach(host);
  }

  /** The key. */
  press(nowMs: number, weight: MeleeWeight = "light"): void {
    if (!isTriggerClosed(nowMs)) this.melee.press(nowMs, weight);
  }

  /** With empty hands: the fire button went down or up, or for a heavy one the aim button. */
  fire(down: boolean, nowMs: number, weight: MeleeWeight = "light"): void {
    if (down) this.press(nowMs, weight);
    this.melee.hold(down && !isTriggerClosed(nowMs), weight);
  }

  /** The left hand is off the gun: no sight and no look at the gun. */
  holdsGun(nowMs: number): boolean {
    return this.melee.holdsGunFire(nowMs);
  }

  /** The player lost the controls: nothing lands any more and nothing waits. */
  drop(nowMs: number): void {
    this.melee.drop(nowMs);
    this.stopSwing();
    this.endStep();
  }

  /** Back to the menu. */
  reset(): void {
    this.melee.reset();
    this.count.reset();
    endFlinches();
    this.stopSwing();
    this.endStep();
    this.body = null;
    this.lastMs = Number.NEGATIVE_INFINITY;
  }

  /**
   * Once per live frame, after the player and the targets have stepped. True if a punch has begun, or if its times have
   * moved because it waits: `melee.startedAt` is new then.
   */
  step(situation: Readonly<PunchSituation>, look: Readonly<PunchLook>, nowMs: number): boolean {
    const { melee, now, last } = this;
    if (isTriggerClosed(nowMs)) this.drop(nowMs);
    this.body = situation.body ?? null;
    copyLook(look, now);
    // The first frame, another view or another place: no way led here.
    if (this.lastMs === Number.NEGATIVE_INFINITY || last.firstPerson !== now.firstPerson || last.eye.distanceTo(now.eye) > PUT_ELSEWHERE) {
      copyLook(now, last);
    }
    this.nowMs = nowMs;
    melee.step(situation, nowMs, this.lookAt, this.body ? this.waitsFor : undefined);
    this.swing();
    this.stepIn(situation.inAir);
    if (melee.landed) this.land();
    if (melee.view.active) this.showWay();
    copyLook(now, last);
    this.lastMs = nowMs;
    return melee.started || melee.shifted;
  }

  /** The air a fist goes through, so that it ends with the landing: a fist that waits is not heard. */
  private swing(): void {
    const { melee, nowMs } = this;
    const { view } = melee;
    if (melee.started || melee.shifted) this.stopSwing();
    if (melee.punching && !view.landed && !view.waits && !this.swings && (melee.started || this.waited)) {
      this.swings = true;
      const intoS = (nowMs - melee.startedAt - (melee.row.landMs - SWING_LANDS_MS)) / 1000;
      if (view.item === "fists") {
        this.audio.playSwing(intoS, view.weight);
        this.audio.playEffort(view.weight, view.serial, SWING_LANDS_MS / 1000 - intoS);
      } else this.audio.playKnifeSwing(KNIFE_SOUNDS[view.blow].swing, intoS);
    }
    this.waited = view.waits;
    if (this.swings && !melee.punching) this.stopSwing();
  }

  /** Asks for the way to somebody who is still out of reach when the fist lands. */
  private stepIn(inAir: boolean): void {
    const { melee, body, nowMs } = this;
    if (!body) return;
    const { view, row } = melee;
    if (melee.started && view.kind === "punch") {
      this.steps = true;
      body.openStep(isRunOn() ? 0 : view.weight === "heavy" ? MELEE.heavyStepIn : MELEE.stepIn);
    }
    if (!this.steps) return;
    if (inAir || !melee.punching || view.landed) {
      this.endStep();
      return;
    }
    // The heavy one draws back first and then goes.
    if (view.weight === "heavy" && nowMs < melee.startedAt + row.landMs * WAITS_AT[view.row]) return;
    const withinMs = Math.max(0, melee.startedAt + row.landMs - nowMs);
    const { approach } = this;
    const left = body.stepLeft;
    if (left <= 0) return;
    let need = 0;
    if (this.sees(1) && !approach.drone && approach.off <= STEP_SPREAD && approach.own > -WALKS_AWAY) {
      const then = approach.gap - (approach.closing * withinMs) / 1000;
      const waitS = (withinMs + MELEE.waitMs - melee.waited) / 1000;
      // Also with it he would not get there: he stands where he stood.
      const least = approach.gap - Math.max(0, approach.closing) * waitS - left;
      if (then > STEP_ENDS_AT && least <= row.reach - SPARE_REACH) need = then - STEP_ENDS_AT;
    }
    body.stepToward(approach.dx, approach.dz, need, withinMs + row.openMs);
  }

  private endStep(): void {
    if (this.steps) this.body?.endStep();
    this.steps = false;
  }

  private get audio() {
    return this.gunfire.game.getAudio();
  }

  private stopSwing(): void {
    if (this.swings) this.audio.stopSwing();
    this.swings = false;
  }

  /** Into `_eye` and `_way`: his own eye and the line of the punch at this moment. */
  private aim(share: number): void {
    const { melee, now, last, hit } = this;
    _eye.lerpVectors(last.eye, now.eye, share);
    _way.lerpVectors(last.way, now.way, share).normalize();
    if (!now.firstPerson) {
      _from.lerpVectors(last.from, now.from, share);
      hit.aimFromEye(_from, _way, _eye, melee.row.reach, share);
    }
  }

  private find(share: number) {
    const { melee, hit } = this;
    const { reach } = melee.row;
    this.aim(share);
    // In a challenge every point is a shot's.
    return hit.find(_eye, _way, melee.view.hand === "left" ? -1 : 1, reach, share, !isRunOn(), belowOf(melee.view.kind === "flying"), sweepOf(melee.view));
  }

  /** Whom he strikes at, at this share of the frame: into `approach`. */
  private sees(share: number): boolean {
    const { body, melee, approach } = this;
    if (!body || isRunOn()) return false;
    this.aim(share);
    const frameS = Math.max(0, this.nowMs - this.lastMs) / 1000;
    const { vx, vy, vz } = body.view;
    return approach.find(_eye, _way, vx, vy, vz, share, Number.isFinite(frameS) ? frameS : 0, belowOf(melee.view.kind === "flying"));
  }

  private shareAt(atMs: number): number {
    const span = this.nowMs - this.lastMs;
    return span > 0 ? THREE.MathUtils.clamp((atMs - this.lastMs) / span, 0, 1) : 1;
  }

  private readonly waitsFor = (atMs: number, landsInMs: number, leftMs: number): boolean => {
    if (!this.sees(this.shareAt(atMs))) return false;
    const { gap, closing, off, passing } = this.approach;
    const { row } = this.melee;
    const reach = row.reach - SPARE_REACH;
    // All the way out it stays for somebody who is just beside it, if anything moves.
    if (landsInMs === 0 && gap <= reach) return passing >= CLOSES_IN_FROM;
    if (closing < CLOSES_IN_FROM || off > WAIT_SPREAD) return false;
    const step = this.steps && this.body && off <= STEP_SPREAD ? this.body.stepLeft : 0;
    const then = gap - step - (closing * landsInMs) / 1000;
    // Drawn back it sets off so that it lands as he gets into reach.
    return then > reach && then - (closing * (leftMs + row.openMs)) / 1000 <= reach;
  };

  private readonly lookAt = (atMs: number, last: boolean): boolean => {
    const { strike } = this.melee;
    const met = this.find(this.shareAt(atMs));
    if (!met) {
      if (last) strike.point.copy(_eye).addScaledVector(_way, this.melee.row.reach);
      return false;
    }
    const { point, normal, distance } = met === "target" ? this.hit.target : this.hit.wall;
    strike.kind = met;
    strike.point.copy(point);
    strike.normal.copy(normal);
    strike.distance = distance;
    if (met === "target") {
      strike.targetId = this.hit.target.id;
      strike.zone = this.hit.target.zone;
    }
    return true;
  };

  /** What the fist met in this frame hears of it. */
  private land(): void {
    const { melee, hit, nowMs } = this;
    const { strike, view } = melee;
    const knife = view.item === "fists" ? null : view.item;
    if (strike.kind === "wall") {
      this.swings = false;
      recordEvent("punch", { kind: view.kind, weight: view.weight, on: "wall", point: strike.point.toArray() });
      if (knife) {
        this.audio.playKnife(bulletSurfaceOf(hit.wall) === "metal" ? "wallMetal" : "wall");
        shotVisuals.knifeWorld(hit.wall, _way, nowMs);
      } else {
        this.audio.playPunch("wall", view.weight);
        shotVisuals.punchWorld(hit.wall, _way, nowMs);
      }
      feel.punch(view.weight);
      notifyBulletHit(hit.wall);
    } else if (strike.kind === "target") {
      this.swings = false;
      const damage = damageOf(view.row, strike.zone);
      const handle = this.gunfire.getHandle(strike.targetId);
      strikeTarget(handle, strike.zone, strike.point, _way, FALL_PUSH[view.kind === "flying" ? "flying" : knife ? "knife" : view.weight === "heavy" ? "heavy" : "punch"]);
      const result = this.gunfire.game.getStore().hit(strike.targetId, damage, nowMs);
      if (result) this.gunfire.wound(hit.target, _way, knife ? view.blow === "slash" || view.blow === "back" ? view.blow : "stab" : "fist", damage, nowMs);
      // The slash back comes from the other side, as a left fist does.
      const from = knife && view.blow === "back" ? "left" : view.hand;
      if (!result?.killed) flinchTarget(handle, strike, _way, from, flinchOf(view), nowMs);
      const head = strike.zone === "head";
      strike.drone = result?.kind === "drone";
      recordEvent("punch", {
        kind: view.kind, weight: view.weight, on: strike.targetId, zone: strike.zone, damage, point: strike.point.toArray(),
        distance: strike.distance, hpAfter: result?.hpAfter ?? null,
      });
      shotLedger.hurtByHand(strike.targetId);
      shotVisuals.punchTarget(hit.target, strike.drone, nowMs);
      if (result?.killed) this.gunfire.bringDown(hit.target, null, nowMs);
      // A drone is hard.
      if (knife && result) this.count.struck(result.killed, nowMs);
      if (knife) this.audio.playKnife(strike.drone ? "wallMetal" : KNIFE_SOUNDS[view.blow].hit);
      else this.audio.playPunch(strike.drone ? "wall" : head ? "head" : "body", view.weight);
      showHit(result?.killed ? "kill" : head ? "head" : "body", damage, strike.targetId);
      feel.punch(view.weight);
      if (result?.killed) {
        // The kill sound of a gun's skin belongs to that gun, and a knife has its own.
        const skin = knife && getMeleeLook(knife)?.killSound;
        if (skin) this.audio.playKill(head, skin);
        else this.audio.playKill(head);
        feel.kill(head);
      }
    }
  }

  /** Where the hand is to go, for the picture. */
  private showWay(): void {
    const { melee } = this;
    const { shown, strike, row } = melee;
    if (melee.view.landed && strike.kind !== "none") {
      shown.meets = strike.kind;
      if (melee.landed) this.ahead.strike(strike.point, this.now.eye, this.now.way);
      this.ahead.place(this.now.eye, this.now.way, shown.aim);
      return;
    }
    // Nothing more to meet once it is on its way back; from outside its way is still not the camera's.
    const goesOut = melee.punching && !melee.view.landed;
    if (!goesOut) this.aim(1);
    const met = goesOut ? this.find(1) : null;
    shown.meets = met ?? "none";
    if (met) shown.aim.copy(met === "target" ? this.hit.target.point : this.hit.wall.point);
    else shown.aim.copy(this.now.eye).addScaledVector(_way, row.reach);
  }
}

/** A blade goes across the picture and takes whoever stands a little beside his aim, a fist does not (radians to either side). */
const sweepOf = ({ kind, item }: MeleeView) => (kind === "punch" && item !== "fists" ? THREE.MathUtils.degToRad(MELEE.sweep) : 0);

/** How much more than from a light fist a target gives way. */
const flinchOf = ({ kind, weight }: MeleeView) =>
  (kind === "flying" ? FLINCH.flying : 1) * (weight === "heavy" ? FLINCH.heavy : 1);

function damageOf(row: MeleeRowId, zone: TargetHitZone): number {
  const { head, body, leg } = getMeleeRow(row);
  return zone === "head" ? head : zone === "leg" ? leg : body;
}

function copyLook(from: Readonly<PunchLook>, to: PunchLook): void {
  to.eye.copy(from.eye);
  to.from.copy(from.from);
  to.way.copy(from.way);
  to.firstPerson = from.firstPerson;
}
