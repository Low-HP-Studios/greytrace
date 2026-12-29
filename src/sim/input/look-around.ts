/**
 * Looking round while the aim stays where it is: how far the view is turned
 * away from it, whoever asks. While it is held the view turns freely; let go,
 * it comes back softly and ends exactly on the aim, without going past it.
 * Nothing here can change the aim. Radians: yaw to the left, pitch up.
 */

export const LOOK_AROUND = {
  /** Back on the aim after so long, and when the sight comes up or the camera changes (seconds). */
  backS: 0.2,
  quickBackS: 0.12,
  /** Before his own eyes a neck turns no further than this to each side (degrees). */
  ownSide: 100,
  /** ... and looks no further down than this straight ahead, and with the head turned all the way (degrees under the horizon). */
  ownDown: 75,
  ownDownAside: 50,
  /** With the aim over the horizon his arms are up before the eye: for each degree of it he looks so many less down. */
  ownUpLess: 2,
  /** With the head turned at least this far the second one holds (degrees). */
  ownAsideAt: 60,
};

export type LookAroundInput = {
  /** Seconds since the last step. */
  dt: number;
  /** The key, button or finger is down. */
  held: boolean;
  /** Nothing speaks against it now: no sight, and the camera is not on its way. */
  free: boolean;
  /** The turn asked for in this step. */
  turnYaw: number;
  turnPitch: number;
  /** Where the aim is, up and down, and how far any view may go. */
  aimPitch: number;
  minPitch: number;
  maxPitch: number;
  /** 0 from outside, 1 before his own eyes. */
  own: number;
};

const DEG = Math.PI / 180;
const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));
const soft = (share: number) => share * share * (3 - 2 * share);
/** The same way round, within half a turn. */
const shortest = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

export class LookAround {
  /** How far the view is away from the aim. */
  yaw = 0;
  pitch = 0;
  private phase: "none" | "held" | "back" = "none";
  /** How much of the way back is left (1 to 0), and from where it began. */
  private left = 0;
  private backS = LOOK_AROUND.backS;
  private fromYaw = 0;
  private fromPitch = 0;
  /** It was taken from him; it counts again once he has let go. */
  private spent = false;

  /** The view is his to turn. */
  get held(): boolean {
    return this.phase === "held";
  }

  /** Held, or on the way back. False: the view is on the aim. */
  get active(): boolean {
    return this.phase !== "none";
  }

  /** 1 while it is held, then down to 0 on the way back. */
  get share(): number {
    return this.phase === "none" ? 0 : this.phase === "held" ? 1 : soft(this.left);
  }

  /** The angle between the view and the aim. */
  get away(): number {
    return this.phase === "none" ? 0 : Math.hypot(this.yaw, this.pitch);
  }

  /** Something has to be done: call `step`. Without a hand on it and with the view on the aim nothing has. */
  needs(held: boolean): boolean {
    return held || this.spent || this.phase !== "none";
  }

  step(input: Readonly<LookAroundInput>) {
    if (!input.held) this.spent = false;
    if (this.phase === "held" && (!input.held || !input.free)) {
      this.spent = input.held;
      this.phase = "back";
      this.left = 1;
      this.backS = input.free ? LOOK_AROUND.backS : LOOK_AROUND.quickBackS;
      this.fromYaw = this.yaw = shortest(this.yaw);
      this.fromPitch = this.pitch;
    } else if (this.phase !== "held" && input.held && input.free && !this.spent) {
      this.phase = "held";
    }
    if (this.phase === "held") {
      this.yaw += input.turnYaw;
      this.pitch += input.turnPitch;
      this.keepWithin(input);
    } else if (this.phase === "back") {
      if (!input.free) this.backS = Math.min(this.backS, LOOK_AROUND.quickBackS);
      this.left -= input.dt / this.backS;
      if (this.left <= 1e-6) {
        this.reset();
        return;
      }
      const share = soft(this.left);
      this.yaw = this.fromYaw * share;
      this.pitch = this.fromPitch * share;
    }
  }

  /** At once back on the aim: another place, the menu. */
  reset() {
    this.phase = "none";
    this.yaw = this.pitch = this.left = 0;
  }

  private keepWithin({ aimPitch, minPitch, maxPitch, own }: Readonly<LookAroundInput>) {
    let lowest = minPitch;
    if (own > 0) {
      const { ownSide, ownDown, ownDownAside, ownUpLess, ownAsideAt } = LOOK_AROUND;
      this.yaw = clamp(this.yaw, -ownSide * DEG, ownSide * DEG);
      const aside = soft(clamp(Math.abs(this.yaw) / (ownAsideAt * DEG), 0, 1));
      // Straight ahead he may see what he aims at; from there on the head comes up as it turns.
      const ahead = Math.min(-ownDown * DEG, aimPitch);
      lowest = Math.max(minPitch, ahead + (-ownDownAside * DEG - ahead) * aside, -ownDown * DEG + aimPitch * ownUpLess);
    }
    this.pitch = clamp(aimPitch + this.pitch, lowest, maxPitch) - aimPitch;
  }
}
