import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import type { KnifeCue } from "../../audio/knife-sounds";
import type { KnifeTimes, KnifeView } from "../../melee/knife-state";
import { type KnifeFrame, type KnifePose, turnTo } from "./knife-pose";

/**
 * What he does with the knife for himself: it spins out as it is drawn, goes away on the side when a gun comes, is looked
 * at on the inspect key, seldom in another way, and lives a little while it is only held.
 *
 * Stand-ins: they last as long as the sounds need and show that every part of the pose arrives.
 */

/** Read by the state machine (melee/knife-state.ts). */
export const KNIFE_TIMES: KnifeTimes = { comingMs: 385, goingMs: 170, lookMs: 2200, rareLookMs: 2800 };

const DRAW: KnifeCue = { sound: "draw" };
const AWAY: KnifeCue = { sound: "away" };
const _axle = new THREE.Quaternion();
const _fist = new THREE.Quaternion();
const _turned = new THREE.Quaternion();
const _axis = new THREE.Vector3();

export class KnifeShow {
  private serial = -1;

  /** Another run. */
  reset(): void {
    this.serial = -1;
  }

  /**
   * Once per frame while the knife is coming, held, looked at or going (never in a strike, never "away"). `out` comes as the
   * knife is carried in this very frame. What is cut short goes on from where it was: `KnifeHand` softens that.
   */
  pose(view: KnifeView, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    // Once for each time, in its first frame.
    const begins = view.serial !== this.serial;
    this.serial = view.serial;
    if (view.doing === "coming") {
      if (begins) out.sounds.push(DRAW);
      this.draw(view.ms / view.wholeMs, frame, out);
    } else if (view.doing === "looking") this.look(view.ms / view.wholeMs, view.rare, out);
    else if (view.doing === "going") {
      if (begins) out.sounds.push(AWAY);
      const t = smoothstep(view.ms / view.wholeMs);
      out.hand = 0;
      out.at.x += 0.14 * t;
      out.at.y -= 0.42 * t;
      out.at.z += 0.12 * t;
    }
  }

  private draw(t: number, { rest }: Readonly<KnifeFrame>, out: KnifePose): void {
    const shuts = smoothstep((t - 0.68) / 0.32);
    turnTo(rest.axle.blade, rest.axle.spine, _axle);
    turnTo(rest.fist.blade, rest.fist.spine, _fist);
    // From the place the fist has now to the one the finger alone would have beside it.
    _turned.copy(_axle).multiply(_fist.invert()).multiply(out.turn);
    out.turn.slerp(_turned, 1 - shuts);
    const up = smoothstep(t / 0.6);
    out.at.y += (rest.axle.at[1] - rest.fist.at[1]) * (1 - shuts) - 0.2 * (1 - up);
    out.at.z += (rest.axle.at[2] - rest.fist.at[2]) * (1 - shuts);
    out.hold = "axle";
    out.toHold = "fist";
    out.toShare = shuts;
    out.spin = -Math.PI * 2 * 2 * (1 - smoothstep(t / 0.75));
    out.hand = smoothstep(t / 0.3);
  }

  private look(t: number, rare: boolean, out: KnifePose): void {
    const there = smoothstep(t / 0.2) * (1 - smoothstep((t - 0.8) / 0.2));
    out.at.x -= 0.06 * there;
    out.at.y += 0.05 * there;
    _axis.set(0, 0, 1);
    out.turn.multiply(_turned.setFromAxisAngle(_axis, (rare ? -0.5 : 0.7) * Math.sin(t * Math.PI * 4) * there));
    out.ring = 0.8 * Math.sin(t * Math.PI * 6) * there;
  }
}
