/**
 * Less recoil for a player on the move. The guns' own numbers (gun-rules.ts)
 * are those of a player who stands: every kick, up, aside and the jump of the
 * view alike, is made smaller by one share, so the spray keeps its shape and
 * stays the same each time. What counts is the way he really makes over the
 * ground: not a key held against a wall, and nothing in the air.
 */
export const MOVING_RECOIL = {
  /** This much of a kick is gone at full speed. */
  less: 0.3,
  /** The share follows the speed with this time constant (seconds), so a change of side keeps most of it. */
  easeS: 0.1,
};

/** Under this it is a stand, to the last digit. */
const STANDS = 1e-3;

export class MovingRecoil {
  /** 0 standing, 1 at the full speed he can have on foot now. */
  share = 0;

  /**
   * Once per frame. `speed`: over the ground; `full`: what he could make of it
   * to the side at this moment, with the gun as far up as it is.
   */
  step(speed: number, full: number, onGround: boolean, dt: number) {
    const wanted = onGround && full > 0 ? Math.min(1, speed / full) : 0;
    this.share = wanted + (this.share - wanted) * Math.exp(-dt / MOVING_RECOIL.easeS);
    if (wanted < STANDS && this.share < STANDS) this.share = 0;
  }

  /** What is left of a kick. */
  get scale(): number {
    return 1 - MOVING_RECOIL.less * this.share;
  }

  reset() {
    this.share = 0;
  }
}
