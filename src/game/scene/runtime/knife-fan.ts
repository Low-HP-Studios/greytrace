import * as THREE from "three";
import { createEased, easeTowards, setEased, smoothstep } from "../../anim/ease";
import { clapFan, FAN_CLAP_MS, FAN_OPEN } from "../../weapons/melee-looks";

const { clamp, lerp } = THREE.MathUtils;
/** Turning in the hand this fast (radians a second) the boards are wide open. */
const WIDE_AT = 26;
/** They follow over about this time (seconds). */
const FOLLOWS = 0.035;
/** A long row keeps them open this much further, also where the knife rests. */
const GROWN = 0.45;

/** How far the boards of a fan are open: with the speed of the knife in the hand and in a strike, and shut for a moment at a catch and on the way home. */
export class KnifeFan {
  opening: number = FAN_OPEN.rest;
  private readonly follows = createEased(FAN_OPEN.rest);
  private readonly last = new THREE.Quaternion();
  private clappedMs = Number.NEGATIVE_INFINITY;
  private from: number = FAN_OPEN.rest;

  reset(): void {
    setEased(this.follows, FAN_OPEN.rest);
    this.opening = FAN_OPEN.rest;
    this.clappedMs = Number.NEGATIVE_INFINITY;
  }

  /** `turn`: the knife in the hand. `opens` 0-1: a strike spreads them so far. */
  step(turn: THREE.Quaternion, grown: number, claps: boolean, opens: number, nowMs: number, dt: number): number {
    if (dt > 0) {
      const speed = this.last.angleTo(turn) / dt;
      easeTowards(this.follows, lerp(FAN_OPEN.rest + GROWN * grown, FAN_OPEN.wide, Math.max(opens, smoothstep(clamp(speed / WIDE_AT, 0, 1)))), FOLLOWS, dt);
    }
    this.last.copy(turn);
    if (claps) {
      this.from = this.opening;
      this.clappedMs = nowMs;
    }
    const since = nowMs - this.clappedMs;
    // As it springs open it goes over to what the turning asks for.
    this.opening = since >= 0 && since < FAN_CLAP_MS
      ? clapFan(since, this.from) + (this.follows.value - FAN_OPEN.rest) * smoothstep(since / FAN_CLAP_MS)
      : this.follows.value;
    return this.opening;
  }
}
