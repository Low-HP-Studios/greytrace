import * as THREE from "three";

/**
 * Where the picture keeps the fist once it has struck something: on that place, for as long as the
 * player neither runs on through it nor turns away. Whoever was struck may fall, or the player slides
 * past him; then the fist would stay behind and go through his own eyes. So it gives way before him,
 * softly: it is always some way ahead of his eye and never further to the side than an arm goes.
 */

/** Nearer than this ahead of his eye it begins to give way (metres; a closer blow does so at once) ... */
const GIVES_FROM = 0.6;
/** ... and this share of that is as near as it ever comes. */
const NEVER_NEARER = 0.75;
/** The same to the side: from here on, and never further than this (metres). */
const SIDE_FROM = 0.35;
const MOST_SIDE = 0.55;

const _from = new THREE.Vector3();
const _right = new THREE.Vector3();

export class FistAhead {
  private readonly point = new THREE.Vector3();
  private givesFrom = GIVES_FROM;
  /** How far ahead of his eye and to the right it was last. */
  private ahead = 0;
  private side = 0;

  /** It has struck `point`. His eye and the way he looks (length 1) at the end of that frame. */
  strike(point: THREE.Vector3, eye: THREE.Vector3, way: THREE.Vector3): void {
    this.point.copy(point);
    _from.subVectors(point, eye);
    this.ahead = _from.dot(way);
    this.side = _from.dot(rightOf(way));
    this.givesFrom = THREE.MathUtils.clamp(this.ahead, 0.2, GIVES_FROM);
  }

  /** Once per frame: writes where it is now into `out`. */
  place(eye: THREE.Vector3, way: THREE.Vector3, out: THREE.Vector3): void {
    const { point, givesFrom } = this;
    _from.subVectors(point, eye);
    const ahead = _from.dot(way);
    const right = rightOf(way);
    const side = _from.dot(right);
    this.ahead = -follow(-this.ahead, -ahead, -givesFrom, -givesFrom * NEVER_NEARER);
    const to = Math.sign(side);
    this.side = to * follow(to * this.side, to * side, SIDE_FROM, MOST_SIDE);
    point.addScaledVector(way, this.ahead - ahead).addScaledVector(right, this.side - side);
    out.copy(point);
  }
}

/**
 * From `last` on to `now`, but the further beyond `from` the less of the way, and never as far as
 * `most`. Solved exactly, so one long frame does what many short ones do.
 */
function follow(last: number, now: number, from: number, most: number): number {
  const start = THREE.MathUtils.clamp(last, from, most);
  return now <= start ? now : most - (most - start) * Math.exp((start - now) / (most - from));
}

/** Level, to the right of `way`. */
function rightOf(way: THREE.Vector3): THREE.Vector3 {
  return _right.set(-way.z, 0, way.x).normalize();
}
