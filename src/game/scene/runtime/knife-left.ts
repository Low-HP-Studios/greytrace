import * as THREE from "three";
import type { KnifeView } from "../../melee/knife-state";
import { FIST_GUARD } from "./guard-hands";
import { type Flowing, KnifeFlow } from "./knife-flow";
import { createOpenHand, type OpenHand } from "./knife-pose";

/** The left hand where nobody says anything of it: the guard of the fists has it (`weight` 0). */
export function restLeft(out: OpenHand): void {
  out.at.fromArray(FIST_GUARD.own[0]);
  out.knuckles.fromArray(FIST_GUARD.knuckles);
  out.palm.fromArray(FIST_GUARD.palm);
  out.elbow.fromArray(FIST_GUARD.elbow);
  out.weight = out.lead = out.spread = out.grips = out.cups = 0;
  out.shut = 1;
}

/** How fast another motion takes the hand over (a second; done after about 5 / pace seconds). */
const PACE: Record<KnifeView["doing"], number> = { striking: 55, coming: 30, looking: 30, held: 24, going: 24, away: 24 };
/** Another place all at once within one motion. */
const JUMP_PACE = 26;
/**
 * It is one when the hand is further from where its pace would have it than this, and than so much for the frame's time squared
 * (metres and radians): a sweep that sets off as fast as an arm can is none, at any frame rate.
 */
const JUMPS = { at: 0.03, atPull: 300, atMost: 0.16, turn: 0.35, turnPull: 1500, turnMost: 0.9 };
/** Not drawn for so long: nothing goes on from there. */
const GONE_MS = 100;
const NUMBERS = ["weight", "shut", "lead", "spread", "grips", "cups"] as const;

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _next = new THREE.Vector3();

/**
 * The left hand beside a knife, from what the motions want (`KnifePose.left`) to what `GuardHands` shows. Whatever takes over
 * from whatever, and wherever a motion puts the hand all at once, it goes on from its place and at its pace. Otherwise it is
 * exactly where it is wanted, without any delay.
 */
export class KnifeLeft {
  /** For `GuardHands.show`: with the weight 1 a hand is exactly there, and nothing of the guard is added. The right one is not asked for. */
  readonly exact = true;
  readonly hands: readonly [OpenHand, OpenHand] = [createOpenHand(), createOpenHand()];
  private readonly flow = new KnifeFlow();
  private readonly now: Flowing = { wrist: new THREE.Vector3(), quat: new THREE.Quaternion(), inHand: new THREE.Vector3(), inHandTurn: new THREE.Quaternion() };
  /** What was wanted in the last frame, and how fast that went. */
  private readonly goal = { at: new THREE.Vector3(), quat: new THREE.Quaternion(), speed: new THREE.Vector3(), turns: 0, weight: 0, lead: 0 };
  private readonly wanted = new THREE.Quaternion();
  private readonly off = { weight: 0, shut: 0, lead: 0, spread: 0, grips: 0, cups: 0 };
  private pace = JUMP_PACE;
  private seconds = 0;
  private lastMs = Number.NEGATIVE_INFINITY;

  constructor() {
    this.hands.forEach(restLeft);
  }

  reset(): void {
    this.flow.stop();
    this.lastMs = Number.NEGATIVE_INFINITY;
    this.hands.forEach(restLeft);
    for (const key of NUMBERS) this.off[key] = 0;
  }

  /** Once per frame. `begins`: another motion of the knife began in it. */
  step(wants: Readonly<OpenHand>, doing: KnifeView["doing"], begins: boolean, nowMs: number, dt: number): void {
    const { now, goal, wanted, off } = this;
    const [shown] = this.hands;
    // Knuckles and palm are one turn.
    _x.copy(wants.knuckles).normalize();
    _z.crossVectors(_x, wants.palm).normalize();
    _y.crossVectors(_z, _x);
    now.wrist.copy(wants.at);
    wanted.setFromRotationMatrix(_basis.makeBasis(_x, _y, _z));
    now.quat.copy(wanted);
    now.inHand.copy(wants.elbow).normalize();
    now.inHandTurn.identity();
    const fresh = nowMs - this.lastMs > GONE_MS;
    if (fresh) {
      // It comes out of the guard.
      this.flow.stop();
      restLeft(shown);
    }
    // (A strike sets off from the carried hand by itself, faster than a jump.)
    const jumps = !fresh && dt > 0 && doing !== "striking" && this.jumps(wants, dt);
    // With the knife in its fist it goes where that goes, without any delay.
    const grips = !fresh && wants.grips > 0.99 && shown.grips > 0.99;
    const starts = fresh || ((begins || jumps) && !grips);
    if (starts) {
      this.pace = begins || fresh ? PACE[doing] : JUMP_PACE;
      this.seconds = 0;
      for (const key of NUMBERS) off[key] = shown[key] - wants[key];
    } else this.seconds += dt;
    this.flow.step(now, starts && !fresh ? this.pace : 0, dt);
    const gone = this.pace * this.seconds;
    const left = gone > 12 ? 0 : (1 + gone) * Math.exp(-gone);
    for (const key of NUMBERS) shown[key] = THREE.MathUtils.clamp(wants[key] + off[key] * left, 0, 1);
    shown.at.copy(now.wrist);
    shown.knuckles.set(1, 0, 0).applyQuaternion(now.quat);
    shown.palm.set(0, 1, 0).applyQuaternion(now.quat);
    shown.elbow.copy(now.inHand);
    if (dt > 0) {
      if (fresh || jumps) {
        goal.speed.set(0, 0, 0);
        goal.turns = 0;
      } else {
        goal.speed.subVectors(wants.at, goal.at).divideScalar(dt);
        goal.turns = goal.quat.angleTo(wanted) / dt;
      }
      goal.at.copy(wants.at);
      goal.quat.copy(wanted);
      goal.weight = wants.weight;
      goal.lead = wants.lead;
    }
    this.lastMs = nowMs;
  }

  private jumps(wants: Readonly<OpenHand>, dt: number): boolean {
    const { goal, wanted } = this;
    const away = _next.copy(goal.at).addScaledVector(goal.speed, dt).distanceTo(wants.at);
    const turned = goal.quat.angleTo(wanted) - goal.turns * dt;
    const shares = Math.max(Math.abs(wants.weight - goal.weight), Math.abs(wants.lead - goal.lead));
    return away > Math.min(JUMPS.atMost, JUMPS.at + JUMPS.atPull * dt * dt) ||
      Math.max(turned, shares) > Math.min(JUMPS.turnMost, JUMPS.turn + JUMPS.turnPull * dt * dt);
  }
}
