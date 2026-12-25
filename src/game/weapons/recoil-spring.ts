/**
 * Smooth recoil for the player camera, frame-rate independent.
 *
 * Every shot's kick (from the gun's spray pattern) moves the aim, but not in
 * one frame: it goes into a pending amount that a critically damped spring
 * feeds into the aim over the next few frames (most of it within ~60 ms, no
 * overshoot), so the camera never jumps. A small visual punch on top of the
 * aim (the view kicks a little further and settles) is a critically damped
 * impulse. After the trigger is released (the gun's return delay), the aim
 * returns to where the player was aiming with another critically damped
 * spring, about 95% of the way within the gun's return time: it eases in
 * and out instead of starting and stopping at a constant rate. Pulling the
 * mouse against the kick pays the recoil off, so the return never overshoots.
 *
 * Two things the mouse cannot pay off. A `hop` is a jump of the view on the
 * same spring as the punch: it goes and comes back by itself, about half of it
 * is left after 100 ms and an eighth after 195 ms. And a gun with `ownReturn` comes back
 * all the way whatever the mouse does, so it asks for no pull at all.
 *
 * All steps use the spring's closed-form solution, so the path is the same at
 * 30, 60 or 144 fps. No allocation.
 */

/** Aim kick spring rate (1/s) unless the kick names its own: 1/omega is the time of the fastest aim motion. */
export const RECOIL_KICK_OMEGA = 38;
/** Visual punch spring rate (1/s): the punch peaks 1/omega after the shot. */
export const RECOIL_PUNCH_OMEGA = 24;
/** Visual punch peak as a share of the shot's kick (pitch, yaw). */
const PUNCH_SHARE_PITCH = 0.12;
const PUNCH_SHARE_YAW = 0.1;
/** omega * return time for a critically damped return to settle to 5%. */
const RECOVERY_SETTLE = 4.74;

/** What one shot does to the aim, in radians (yaw counts to the left). */
export type RecoilKick = {
  pitch: number;
  yaw: number;
  hop: number;
  /** The aim moves fastest this long after the shot; 1 / `RECOIL_KICK_OMEGA` unless given. */
  easeMs?: number;
  ownReturn: boolean;
  returnMs: number;
  /** From the shot until the aim starts to come back. */
  returnDelayMs: number;
};

type Axis = { x: number; v: number };

function axis(): Axis {
  return { x: 0, v: 0 };
}

/** Critically damped spring toward 0, exact for any dt. Returns the change in x. */
function stepCritical(state: Axis, omega: number, dt: number): number {
  const before = state.x;
  const decay = Math.exp(-omega * dt);
  const k = (state.v + omega * state.x) * dt;
  state.x = (state.x + k) * decay;
  state.v = (state.v - omega * k) * decay;
  return state.x - before;
}

function payDown(debt: Axis, mouseDelta: number) {
  if (debt.x === 0 || mouseDelta === 0 || Math.sign(debt.x) === Math.sign(mouseDelta)) return;
  const paid = Math.min(Math.abs(debt.x), Math.abs(mouseDelta));
  debt.x -= Math.sign(debt.x) * paid;
  if (debt.x === 0) debt.v = 0;
}

export class RecoilSpring {
  /** Kick still to be fed into the aim. */
  private readonly kickPitch = axis();
  private readonly kickYaw = axis();
  /** Aim still to be returned after the spray (full kicks, minus what the mouse paid off). */
  private readonly debtPitch = axis();
  private readonly debtYaw = axis();
  /** Visual punch on top of the aim (radians). */
  private readonly punchPitchState = axis();
  private readonly punchYawState = axis();
  private kickOmega = RECOIL_KICK_OMEGA;
  private recoverAfterMs = 0;
  private returnMs = 400;
  private ownReturn = false;
  /** Aim change from the last step() (radians), to add to the aim. */
  aimPitch = 0;
  aimYaw = 0;

  get punchPitch() {
    return this.punchPitchState.x;
  }

  get punchYaw() {
    return this.punchYawState.x;
  }

  /** `scale`: what is left of the kick (moving-recoil.ts). */
  addKick(kick: RecoilKick, nowMs: number, scale = 1) {
    const { easeMs, ownReturn, returnMs, returnDelayMs } = kick;
    const pitch = kick.pitch * scale;
    const yaw = kick.yaw * scale;
    const hop = kick.hop * scale;
    this.kickOmega = easeMs ? 1000 / easeMs : RECOIL_KICK_OMEGA;
    this.kickPitch.x += pitch;
    this.kickYaw.x += yaw;
    this.debtPitch.x += pitch;
    this.debtYaw.x += yaw;
    // A new shot holds the return; it restarts from rest after the next pause.
    this.debtPitch.v = 0;
    this.debtYaw.v = 0;
    this.returnMs = returnMs;
    this.ownReturn = ownReturn;
    this.recoverAfterMs = nowMs + returnDelayMs;
    this.punchPitchState.v += (pitch * PUNCH_SHARE_PITCH + hop) * RECOIL_PUNCH_OMEGA * Math.E;
    this.punchYawState.v += yaw * PUNCH_SHARE_YAW * RECOIL_PUNCH_OMEGA * Math.E;
  }

  /** The player's own look movement (radians); against the kick it pays the recoil off. */
  look(pitchDelta: number, yawDelta: number) {
    if (this.ownReturn) return;
    payDown(this.debtPitch, pitchDelta);
    payDown(this.debtYaw, yawDelta);
  }

  /** Advances by dt seconds; read aimPitch/aimYaw (to add) and punchPitch/punchYaw after. */
  step(dt: number, nowMs: number) {
    if (dt <= 0) {
      this.aimPitch = 0;
      this.aimYaw = 0;
      return;
    }
    // stepCritical returns the change of the pending kick (negative): the aim gains it.
    let pitch = -stepCritical(this.kickPitch, this.kickOmega, dt);
    let yaw = -stepCritical(this.kickYaw, this.kickOmega, dt);
    if (nowMs >= this.recoverAfterMs && (this.debtPitch.x !== 0 || this.debtYaw.x !== 0)) {
      const omega = RECOVERY_SETTLE / Math.max(0.05, this.returnMs / 1000);
      pitch += this.returnStep(this.debtPitch, omega, dt);
      yaw += this.returnStep(this.debtYaw, omega, dt);
    }
    this.aimPitch = pitch;
    this.aimYaw = yaw;
    stepCritical(this.punchPitchState, RECOIL_PUNCH_OMEGA, dt);
    stepCritical(this.punchYawState, RECOIL_PUNCH_OMEGA, dt);
  }

  private returnStep(debt: Axis, omega: number, dt: number) {
    if (debt.x === 0) return 0;
    const before = debt.x;
    stepCritical(debt, omega, dt);
    // Settled, or pushed past zero by the mouse: done.
    if (Math.abs(debt.x) < 1e-5 || Math.sign(debt.x) !== Math.sign(before)) {
      debt.x = 0;
      debt.v = 0;
    }
    return debt.x - before;
  }

  reset() {
    for (const state of [this.kickPitch, this.kickYaw, this.debtPitch, this.debtYaw, this.punchPitchState, this.punchYawState]) {
      state.x = 0;
      state.v = 0;
    }
    this.aimPitch = 0;
    this.aimYaw = 0;
  }
}
