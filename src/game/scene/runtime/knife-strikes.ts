/* eslint-disable @typescript-eslint/no-unused-vars -- stand-ins do not use all they are given: goes with them */
import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import { PunchBeat } from "../../anim/punch";
import type { MeleeView } from "../../melee/melee";
import type { MeleeRow } from "../../melee/melee-data";
import type { MeleeModel } from "./melee-model";
import { bringTo, type KnifeFrame, type KnifePose, turnTo } from "./knife-pose";

/**
 * The strikes of the knife: slash, slash back, stab, and the one in the air, and the trail of its edge. The trunk's
 * share is `anim/knife.ts`; both go by the same `PunchBeat`, whose numbers are there too.
 *
 * Stand-ins: they go to the right place at the right time and no more.
 */

/** At the air he sees his arm go out as far as it is long, not to the end of the reach (metres from the eye). */
const OWN_AIR = 0.86;

const _target = new THREE.Vector3();
const _hit = new THREE.Vector3();
const _homeTurn = new THREE.Quaternion();
const _home = new THREE.Vector3();
const _turn = new THREE.Quaternion();
/** How the blade and its spine look as it lands. */
const LANDS = {
  slash: { blade: [-0.62, 0.42, -0.66], spine: [0.62, 0.72, 0], through: -0.3 },
  back: { blade: [-0.2, 0.3, -0.93], spine: [-0.85, 0.45, 0.1], through: 0.3 },
  stab: { blade: [-0.12, 0.12, -0.98], spine: [0.3, 0.95, 0], through: 0 },
  flying: { blade: [-0.12, -0.5, -0.86], spine: [0.1, 0.86, -0.5], through: 0 },
} as const;

export class KnifeStrikes {
  private readonly beat = new PunchBeat();

  /** Another run. */
  reset(): void {}

  /**
   * Once per frame while a strike is on. `out` comes as the knife is carried in this very frame and leaves as the strike has
   * it, so what it writes at the start and the end has to be that. `KnifeHand` softens whatever is cut short.
   */
  pose(view: MeleeView, row: Readonly<MeleeRow>, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    const { beat } = this;
    beat.read(view, row);
    const { out: goes, home, since, drawn } = beat;
    const { blade, spine, through } = LANDS[view.blow];
    _home.copy(out.at);
    _homeTurn.copy(out.turn);
    _target.copy(frame.aim);
    if (frame.meets === "none") _target.multiplyScalar(1 - frame.own * (1 - Math.min(1, OWN_AIR / Math.max(0.1, _target.length()))));
    out.turn.copy(turnTo(blade, spine, _turn));
    bringTo(out, frame.look.sockets.tip.at, _target);
    _hit.copy(out.at);
    const share = since < 0 ? goes : 1 - home;
    out.at.lerpVectors(_home, _hit, share);
    out.at.z += 0.06 * drawn * (1 - goes) * (since < 0 ? 1 : 0);
    if (since < 0) out.at.x -= through * 0.8 * 4 * goes * (1 - goes);
    else if (view.strike.kind === "none") out.at.x += through * (1 - Math.exp(-since / 60)) * (1 - home);
    out.turn.slerpQuaternions(_homeTurn, _turn, smoothstep(share * 1.3));
    out.shoulder = (view.kind === "flying" ? 1.3 : 1) * Math.min(1, share * 1.5);
    out.real = smoothstep(share * 1.3);
    // Under the hand, or he would look at his sleeve.
    out.elbow.set(0.5, -0.85, 0.1);
    out.elbowShare = smoothstep(share * 1.3);
  }
}

/**
 * The trail of the edge. Made with the model and built, drawn once unseen and thrown away with it, so nothing of it may
 * be made later: `root` has to have all its meshes from the start. It lies in the world, not on the knife.
 *
 * Stand-in: nothing in it.
 */
export class KnifeTrail {
  readonly root = new THREE.Group();

  constructor(_model: MeleeModel) {}

  /**
   * Once per frame, last of all: the knife is where it is drawn in this frame and its matrices are up to date
   * (`sockets.edgeHeel`, `edgeEnd` and `tip` of the model). `shown` false: it is not drawn. `nowMs` stands in a pause.
   */
  step(_view: MeleeView, _model: MeleeModel, _shown: boolean, _nowMs: number): void {}

  /** Another place or another run: nothing may be left of it. */
  clear(): void {}

  /** Geometry and materials that are its own. */
  dispose(): void {}
}
