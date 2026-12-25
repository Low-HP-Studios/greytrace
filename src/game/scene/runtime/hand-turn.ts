import * as THREE from "three";

/**
 * A hand turning over on its way between two holds that both move. From the gun to a hand
 * flat on a block it is about half a turn, so which way round is shorter may change in the
 * middle of the way, and a plain `slerp` then takes the hand to the other side in one frame.
 * This one keeps to the way round it set off on, also when that has become the longer one.
 */
export class HandTurn {
  private readonly from = new THREE.Quaternion();
  private readonly to = new THREE.Quaternion();
  private on = false;

  /** A new way: the shorter one at its start. */
  begin(): void {
    this.on = false;
  }

  /** Turns `from` by `share` (0-1) of the way to `to`. In every frame of the way, also with share 0 or 1. */
  turn(from: THREE.Quaternion, to: THREE.Quaternion, share: number): void {
    // Each of the two turns stands for two quaternions; the one next to the last frame's is the same way round.
    const flipsFrom = this.on && from.dot(this.from) < 0;
    const flipsTo = this.on ? to.dot(this.to) < 0 : from.dot(to) < 0;
    this.on = true;
    flip(this.from.copy(from), flipsFrom);
    flip(this.to.copy(to), flipsTo);
    const cos = this.from.dot(this.to);
    if (cos >= 0) {
      from.slerp(to, share);
      return;
    }
    const angle = Math.acos(Math.max(-1, cos));
    const sin = Math.sin(angle);
    if (sin < 1e-3) return;
    const a = Math.sin((1 - share) * angle) / sin;
    const b = Math.sin(share * angle) / sin;
    const { from: p, to: q } = this;
    from.set(p.x * a + q.x * b, p.y * a + q.y * b, p.z * a + q.z * b, p.w * a + q.w * b).normalize();
  }
}

function flip(q: THREE.Quaternion, yes: boolean): void {
  if (yes) q.set(-q.x, -q.y, -q.z, -q.w);
}
