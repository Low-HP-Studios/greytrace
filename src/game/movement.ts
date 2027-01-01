import * as THREE from "three";
import { MOVE } from "../sim/movement/tuning";

/**
 * Small helpers for the game's side of the movement. How the player moves is
 * in src/sim/movement, with its numbers in tuning.ts there; movement-driver.ts
 * joins the two.
 */

/** How the view answers to a crouch, a landing, a kick off a wall and a slide. */
export const VIEW_TUNING = {
  /** Crouching with the motion New: time to about halfway (seconds). */
  crouchDownS: 0.1,
  crouchUpS: 0.12,
  /** Landing dip: metres per m/s of impact speed, capped. Dips and recovers in ~0.2 s. */
  landDipPerMps: 0.0066,
  landDipMax: 0.051,
  landDipPeakS: 0.045,
  /** Impacts slower than this give no dip (small steps). */
  landDipMinImpact: 2.5,
  /** The same for a kick off a wall, a perfect one (metres). */
  kickDip: 0.022,
  /**
   * Slide: extra camera drop (on top of the crouch height) and a small roll.
   * The drop puts the eye where the rifleSlide clip's head is (about 0.8 m),
   * so the first-person body is not lifted off the ground to meet the camera.
   */
  slideCameraDrop: 0.27,
  slideCameraRollDeg: 1.8,
  /** Slide FOV bump (degrees), off while aiming. */
  slideFovBump: 2,
  /** The same for the boost off a ledge, good and perfect; gone after `boostFovS`. */
  boostFovBump: 3,
  perfectFovBump: 6,
  boostFovS: 0.75,
} as const;

/** How much wider the picture is so long after a boost (degrees). */
export function boostFov(thrownS: number, perfect: boolean): number {
  const left = Math.max(0, 1 - thrownS / VIEW_TUNING.boostFovS);
  return (perfect ? VIEW_TUNING.perfectFovBump : VIEW_TUNING.boostFovBump) * left * (2 - left) * left;
}

const SPRINT_FORWARD_THRESHOLD = 0.25;
const SPRINT_LATERAL_RATIO = 0.8;

type PlanarMovementIntent = {
  moveX: number;
  moveY: number;
  aimYaw: number;
  desiredSpeed: number;
};

const PLANAR_EPSILON = 1e-4;

export function isSprintInputEligible(moveX: number, moveY: number): boolean {
  return moveY > SPRINT_FORWARD_THRESHOLD &&
    moveY >= Math.abs(moveX) * SPRINT_LATERAL_RATIO;
}

export function resolveDesiredPlanarVelocity(
  out: THREE.Vector2,
  intent: PlanarMovementIntent,
): THREE.Vector2 {
  const { moveX, moveY, aimYaw, desiredSpeed } = intent;
  if (
    desiredSpeed <= PLANAR_EPSILON ||
    (Math.abs(moveX) <= PLANAR_EPSILON && Math.abs(moveY) <= PLANAR_EPSILON)
  ) {
    out.set(0, 0);
    return out;
  }

  const sinYaw = Math.sin(aimYaw);
  const cosYaw = Math.cos(aimYaw);
  out.set(
    (moveX * cosYaw - moveY * sinYaw) * desiredSpeed,
    (-moveX * sinYaw - moveY * cosYaw) * desiredSpeed,
  );
  return out;
}

export function resolveLocalPlanarVector(
  out: THREE.Vector2,
  worldX: number,
  worldZ: number,
  aimYaw: number,
): THREE.Vector2 {
  const sinYaw = Math.sin(aimYaw);
  const cosYaw = Math.cos(aimYaw);
  out.set(
    worldX * cosYaw - worldZ * sinYaw,
    -(worldX * sinYaw + worldZ * cosYaw),
  );
  return out;
}

/**
 * The player's speed on foot some moments on, as src/sim/movement steps it:
 * it moves toward the wanted one at a constant rate. For whatever looks ahead.
 */
export function stepGroundPlanarVelocity(velocity: THREE.Vector2, desired: THREE.Vector2, delta: number): void {
  const dx = desired.x - velocity.x;
  const dy = desired.y - velocity.y;
  const gap = Math.sqrt(dx * dx + dy * dy);
  if (gap <= PLANAR_EPSILON) {
    velocity.copy(desired);
    return;
  }
  const desiredSq = desired.lengthSq();
  const rate = desiredSq <= PLANAR_EPSILON
    ? MOVE.decel
    : velocity.dot(desired) < 0
      ? MOVE.reverse
      : desiredSq < velocity.lengthSq() ? MOVE.slow : MOVE.accel;
  const step = Math.min(gap, rate * delta);
  velocity.x += (dx / gap) * step;
  velocity.y += (dy / gap) * step;
}

/** How deep the view dips after a landing this hard (metres); 0 for soft ones. */
export function resolveLandingDip(impactSpeed: number): number {
  if (impactSpeed < VIEW_TUNING.landDipMinImpact) return 0;
  return Math.min(VIEW_TUNING.landDipMax, impactSpeed * VIEW_TUNING.landDipPerMps);
}

/**
 * Camera dip offset `t` seconds after landing: a smooth dip (x·e^(1-x)) that
 * peaks at `landDipPeakS` and settles back by ~6x that. No snapping.
 */
export function sampleLandingDip(depth: number, t: number): number {
  if (depth <= 0 || t < 0) return 0;
  const x = t / VIEW_TUNING.landDipPeakS;
  if (x > 7) return 0;
  return depth * x * Math.exp(1 - x);
}
