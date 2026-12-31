import * as THREE from "three";
import { Melee, type MeleeView } from "../../melee/melee";
import { MELEE } from "../../melee/melee-data";
import { KnifeTrail } from "./knife-trail";
import type { MeleeModel } from "./melee-model";

/** Seen from this speed round the finger on (radians a second). */
const FAST = 15;
/** Thinner and shorter than the streak of a strike: so much of its width, and gone so many times sooner. */
const THIN = 0.5;
const SHORT = 2.4;

const NOTHING: MeleeView = new Melee().view;

const _heel = new THREE.Vector3();
const _end = new THREE.Vector3();

/** The trail of the edge, and a second one, thin and short, for a knife that turns fast round the finger. */
export class SpinTrail extends KnifeTrail {
  /** Round the finger, in this frame (radians a second). `KnifeHand` writes it. */
  spins = 0;
  private readonly spin = new KnifeTrail(THIN);
  /** What the second one is told: a blow that is just landing, and an edge of which only the end is left. */
  private readonly told: MeleeView = { ...NOTHING, item: "fantail", active: true, share: 1, phase: MELEE.punch.landMs / MELEE.punch.wholeMs };
  private readonly edge = { root: new THREE.Object3D(), sockets: { edgeHeel: new THREE.Object3D(), edgeEnd: new THREE.Object3D() } };

  constructor() {
    super();
    this.root.add(this.spin.root);
  }

  override step(view: MeleeView, model: MeleeModel, shown: boolean, nowMs: number): void {
    super.step(view, model, shown, nowMs);
    const { edge, spins, told } = this;
    edge.root.matrixWorld.copy(model.root.matrixWorld);
    _end.setFromMatrixPosition(model.sockets.edgeEnd.matrixWorld);
    _heel.setFromMatrixPosition(model.sockets.edgeHeel.matrixWorld);
    edge.sockets.edgeEnd.matrixWorld.setPosition(_end);
    edge.sockets.edgeHeel.matrixWorld.setPosition(_end.lerp(_heel, THIN));
    this.spin.step(!view.active && Math.abs(spins) > FAST ? told : NOTHING, edge as unknown as MeleeModel, shown, nowMs * SHORT);
  }

  override clear(): void {
    super.clear();
    this.spin?.clear();
  }

  override dispose(): void {
    super.dispose();
    this.spin.dispose();
  }
}
