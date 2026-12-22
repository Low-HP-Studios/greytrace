import type * as THREE from "three";
import type { TargetRaycastHit } from "../../target-logic";
import { getWeapon, type WeaponId } from "../../weapons/catalog";
import type { WorldRaycastHit } from "../scene-constants";
import { probeDigest, registerProbeSource } from "./behaviour-probe";
import { bulletMarks, spawnBulletMark } from "./shot-fx/bullet-marks";
import { bulletSurfaceOf } from "./shot-fx/bullet-surface";
import { impactParticles, sprayFromBody, sprayFromDrone, sprayFromSurface } from "./shot-fx/impact-particles";
import { fxAim, fxTime, restartFxClock, setFxTime } from "./shot-fx/instance-ring";
import { clearMuzzleFlash, fireMuzzleFlash, muzzleFlashMaterial } from "./shot-fx/muzzle-flash";
import { spawnTracer, tracers } from "./shot-fx/tracers";

/**
 * Everything a shot shows: muzzle flash, tracer, impact and bullet mark. The
 * gameplay loop calls these as shots are resolved and `update` once per frame
 * after them, so an effect is on screen in the frame of its shot. All of it
 * lives in fixed pools (shot-fx/), drawn by ShotEffects.tsx; a shot creates no
 * objects, no React state and no shaders.
 */

const pools = [tracers.ring, impactParticles.ring, bulletMarks.ring];

/** Pellets land together: each one throws up less. */
const PELLET_SHARE = 0.45;

function share(id: WeaponId): number {
  return getWeapon(id).pellets ? PELLET_SHARE : 1;
}

export const shotVisuals = {
  /** One flash per trigger pull, not per pellet. */
  fire(id: WeaponId, nowMs: number): void {
    fireMuzzleFlash(id, nowMs);
  },
  tracer(id: WeaponId, from: THREE.Vector3, to: THREE.Vector3, nowMs: number): void {
    spawnTracer(id, from, to, nowMs);
  },
  hitWorld(id: WeaponId, hit: WorldRaycastHit, nowMs: number): void {
    const surface = bulletSurfaceOf(hit);
    spawnBulletMark(surface, hit.point, hit.normal, hit.face, hit.object, nowMs);
    sprayFromSurface(surface, hit.point, hit.normal, share(id), nowMs);
  },
  hitTarget(id: WeaponId, hit: TargetRaycastHit, drone: boolean, nowMs: number): void {
    if (drone) sprayFromSurface("metal", hit.point, hit.normal, share(id), nowMs);
    else sprayFromBody(hit.zone, hit.point, hit.normal, share(id), nowMs);
  },
  /** A drone broke apart; `size` is its scale. */
  breakDrone(center: THREE.Vector3, size: number, nowMs: number): void {
    sprayFromDrone(center, size, nowMs);
  },
  /** `aimT`: how far the gun is raised to the eye, 0 to 1. */
  update(nowMs: number, aimT: number): void {
    setFxTime(nowMs);
    fxAim.value = aimT;
    for (const pool of pools) pool.rest(nowMs);
  },
  clear(nowMs: number): void {
    for (const pool of pools) pool.clear();
    clearMuzzleFlash();
    restartFxClock(nowMs);
  },
};

// Dev (?behaviour): what the effect shaders get. The flights are worked out on
// the GPU from these numbers and the time, so equal numbers draw the same.
registerProbeSource("effects", "shots", () => ({
  time: fxTime.value,
  aim: fxAim.value,
  flash: Object.fromEntries(["uShot", "uShape", "uFill", "uAimed", "uLens"].map((name) => {
    const { value } = muzzleFlashMaterial.uniforms[name];
    return [name, typeof value === "number" ? value : value.toArray()];
  })),
  bodyColor: impactParticles.material.uniforms.uDropEdge.value.toArray(),
  ...Object.fromEntries(
    Object.entries({ tracers, impacts: impactParticles, marks: bulletMarks }).map(([name, { ring }]) => [
      name,
      { drawn: ring.geometry.instanceCount, newest: [...ring.newest()], all: probeDigest(ring.array) },
    ]),
  ),
}));
