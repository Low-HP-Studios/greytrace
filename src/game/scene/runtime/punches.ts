import * as THREE from "three";
import { FALL_PUSH } from "../../../sim/ragdoll/ragdoll-data";
import { shotLedger } from "../../career/shot-ledger";
import { isRunOn, isTriggerClosed } from "../../challenges/run-store";
import { SWING_LANDS_MS } from "../../audio/melee-sounds";
import { feel } from "../../feel/feel";
import { showHit } from "../../hud/hit-events";
import { endFlinches } from "../../melee/flinch";
import { FLINCH } from "../../melee/flinch-data";
import { Melee, type MeleeSituation, type MeleeView } from "../../melee/melee";
import { KnifeCount } from "../../melee/knife-state";
import { MELEE } from "../../melee/melee-data";
import type { TargetHitZone } from "../../target-logic";
import { getMeleeLook } from "../../weapons/melee-looks";
import { notifyBulletHit } from "./ballistics";
import { recordEvent } from "./behaviour-probe";
import { FistAhead } from "./fist-ahead";
import type { Gunfire } from "./gunfire";
import { MeleeHit } from "./melee-hit";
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
 * `view` is for whoever draws the hand. Read it, never write it.
 */

/** Where the player looks from in this frame. */
export type PunchLook = {
  /** His own eye. */
  eye: THREE.Vector3;
  /** The camera, which seen from outside stands beside him, and where it looks (length 1). */
  from: THREE.Vector3;
  way: THREE.Vector3;
  firstPerson: boolean;
};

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
  private readonly ahead = new FistAhead();
  private readonly now: PunchLook = { eye: new THREE.Vector3(), from: new THREE.Vector3(), way: new THREE.Vector3(), firstPerson: true };
  private readonly last: PunchLook = { eye: new THREE.Vector3(), from: new THREE.Vector3(), way: new THREE.Vector3(), firstPerson: true };
  private nowMs = 0;
  private lastMs = Number.NEGATIVE_INFINITY;
  private swings = false;

  constructor(private readonly gunfire: Gunfire) {
    const { bullets } = gunfire;
    this.hit = new MeleeHit({
      castWorld: gunfire.castWorld,
      getTargets: gunfire.getTargets,
      getStanding: (target) => bullets.handleOf(target),
    });
  }

  /** The key. */
  press(nowMs: number): void {
    if (!isTriggerClosed(nowMs)) this.melee.press(nowMs);
  }

  /** The fire button with empty hands went down or up. */
  fire(down: boolean, nowMs: number): void {
    if (down) this.press(nowMs);
    this.melee.hold(down && !isTriggerClosed(nowMs));
  }

  /** The left hand is off the gun: no sight and no look at the gun. */
  holdsGun(nowMs: number): boolean {
    return this.melee.holdsGunFire(nowMs);
  }

  /** The player lost the controls: nothing lands any more and nothing waits. */
  drop(nowMs: number): void {
    this.melee.drop(nowMs);
    this.stopSwing();
  }

  /** Back to the menu. */
  reset(): void {
    this.melee.reset();
    this.count.reset();
    endFlinches();
    this.stopSwing();
    this.lastMs = Number.NEGATIVE_INFINITY;
  }

  /** Once per live frame, after the player and the targets have stepped. True if a punch has begun. */
  step(situation: Readonly<MeleeSituation>, look: Readonly<PunchLook>, nowMs: number): boolean {
    const { melee, now, last } = this;
    if (isTriggerClosed(nowMs)) this.drop(nowMs);
    copyLook(look, now);
    // The first frame, another view or another place: no way led here.
    if (this.lastMs === Number.NEGATIVE_INFINITY || last.firstPerson !== now.firstPerson || last.eye.distanceTo(now.eye) > PUT_ELSEWHERE) {
      copyLook(now, last);
    }
    this.nowMs = nowMs;
    melee.step(situation, nowMs, this.lookAt);
    if (melee.started) {
      this.swings = true;
      const { item, blow } = melee.view;
      const intoS = (nowMs - melee.startedAt - (melee.row.landMs - SWING_LANDS_MS)) / 1000;
      if (item === "fists") this.audio.playSwing(intoS);
      else this.audio.playKnifeSwing(blow === "slash" || blow === "back" ? "slash" : "stab", intoS);
    }
    if (this.swings && !melee.punching) this.stopSwing();
    if (melee.landed) this.land();
    if (melee.view.active) this.showWay();
    copyLook(now, last);
    this.lastMs = nowMs;
    return melee.started;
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
    return hit.find(_eye, _way, melee.view.hand === "left" ? -1 : 1, reach, share, !isRunOn());
  }

  private readonly lookAt = (atMs: number, last: boolean): boolean => {
    const { strike } = this.melee;
    const span = this.nowMs - this.lastMs;
    const met = this.find(span > 0 ? THREE.MathUtils.clamp((atMs - this.lastMs) / span, 0, 1) : 1);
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
      recordEvent("punch", { kind: view.kind, on: "wall", point: strike.point.toArray() });
      if (knife) {
        this.audio.playKnife("wall");
        shotVisuals.knifeWorld(hit.wall, _way, nowMs);
      } else {
        this.audio.playPunch("wall");
        shotVisuals.punchWorld(hit.wall, _way, nowMs);
      }
      feel.punch();
      notifyBulletHit(hit.wall);
    } else if (strike.kind === "target") {
      this.swings = false;
      const damage = damageOf(view.kind, strike.zone);
      const handle = this.gunfire.getHandle(strike.targetId);
      strikeTarget(handle, strike.zone, strike.point, _way, FALL_PUSH[view.kind === "flying" ? "flying" : knife ? "knife" : "punch"]);
      const result = this.gunfire.game.getStore().hit(strike.targetId, damage, nowMs);
      if (result) this.gunfire.wound(hit.target, _way, knife ? view.blow === "slash" || view.blow === "back" ? view.blow : "stab" : "fist", damage, nowMs);
      // The slash back comes from the other side, as a left fist does.
      const from = knife && view.blow === "back" ? "left" : view.hand;
      if (!result?.killed) flinchTarget(handle, strike, _way, from, view.kind === "flying" ? FLINCH.flying : 1, nowMs);
      const head = strike.zone === "head";
      strike.drone = result?.kind === "drone";
      recordEvent("punch", {
        kind: view.kind, on: strike.targetId, zone: strike.zone, damage, point: strike.point.toArray(),
        distance: strike.distance, hpAfter: result?.hpAfter ?? null,
      });
      shotLedger.hurtByHand(strike.targetId);
      shotVisuals.punchTarget(hit.target, strike.drone, nowMs);
      if (result?.killed) this.gunfire.bringDown(hit.target, null, nowMs);
      // A drone is hard.
      if (knife) {
        this.audio.playKnife(strike.drone ? "wall" : view.blow === "slash" || view.blow === "back" ? "cut" : "pierce");
        if (result) this.count.struck(result.killed, nowMs);
      } else this.audio.playPunch(strike.drone ? "wall" : head ? "head" : "body");
      showHit(result?.killed ? "kill" : head ? "head" : "body", damage, strike.targetId);
      feel.punch();
      if (result?.killed) {
        // The kill sound of a gun's skin belongs to that gun, and a knife has its own.
        const skin = getMeleeLook(knife)?.killSound;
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

function damageOf(kind: MeleeView["kind"], zone: TargetHitZone): number {
  const { head, body, leg } = MELEE[kind];
  return zone === "head" ? head : zone === "leg" ? leg : body;
}

function copyLook(from: Readonly<PunchLook>, to: PunchLook): void {
  to.eye.copy(from.eye);
  to.from.copy(from.from);
  to.way.copy(from.way);
  to.firstPerson = from.firstPerson;
}
