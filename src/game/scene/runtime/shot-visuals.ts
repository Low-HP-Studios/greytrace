import * as THREE from "three";
import type { TargetRaycastHit, TargetVisualHandle } from "../../target-logic";
import { getWeapon, type WeaponId } from "../../weapons/catalog";
import type { WorldRaycastHit } from "../scene-constants";
import { probeDigest, registerProbeSource } from "./behaviour-probe";
import { Bleeder } from "./shot-fx/blood";
import { bulletMarks, spawnBulletMark } from "./shot-fx/bullet-marks";
import { bulletSurfaceOf, waterEntry } from "./shot-fx/bullet-surface";
import { impactParticles, impactSpots, sprayFromBody, sprayFromDrone, sprayFromShoe, sprayFromSplash, sprayFromSurface } from "./shot-fx/impact-particles";
import { fxAim, fxTime, restartFxClock, setFxTime } from "./shot-fx/instance-ring";
import { casings } from "./shot-fx/casings";
import { gunSmoke } from "./shot-fx/gun-smoke";
import { clearLeaks, startLeak, stepLeaks } from "./shot-fx/leaks";
import { clearMuzzleFlash, fireMuzzleFlash, muzzleFlashMaterial } from "./shot-fx/muzzle-flash";
import {
  endTracer,
  followMuzzle,
  hideMissRing,
  holdsMuzzle,
  showMissRing,
  spawnTracer,
  stepTracers,
  type Trail,
  tracers,
} from "./shot-fx/tracers";

/**
 * Everything a shot shows: muzzle flash, the bullet's trail, impact, bullet mark
 * and miss ring. (Cases and smoke are let go by gun-leavings.ts.) The gameplay loop calls these as shots are fired and as bullets
 * land (bullets.ts), and `update` once per frame after them, so an effect is on
 * screen in the frame of what caused it. All of it lives in fixed pools
 * (shot-fx/), drawn by ShotEffects.tsx; a shot creates no objects, no React
 * state and no shaders.
 */

const pools = [tracers.ring, impactParticles.ring, impactSpots.ring, bulletMarks.ring, casings.ring, gunSmoke.ring];

const UP = new THREE.Vector3(0, 1, 0);
/** The foot that kicks a wall is this far over his feet (metres). */
const KICK_HEIGHT = 0.3;
const _kicked = new THREE.Vector3();
const _off = new THREE.Vector3();
const _entry = new THREE.Vector3();

/** Pellets land together: each one throws up less. */
const PELLET_SHARE = 0.45;

/** A fist throws up less than a bullet. */
const PUNCH_DUST = 0.35;
const PUNCH_DRONE = 0.35;
/** ... and a blade a little less than that, but it strikes sparks. */
const KNIFE_DUST = 0.2;
const KNIFE_SPARKS = 0.3;

/** What a target stands on. */
const floorUnder = (handle: TargetVisualHandle) => handle.root.matrixWorld.elements[13];

function share(id: WeaponId): number {
  return getWeapon(id).pellets ? PELLET_SHARE : 1;
}

/** What each body lost last. */
const bleeders = new WeakMap<TargetVisualHandle, Bleeder>();

function bleederOf(handle: TargetVisualHandle): Bleeder {
  let bleeder = bleeders.get(handle);
  if (!bleeder) bleeders.set(handle, bleeder = new Bleeder());
  return bleeder;
}

/** `way` null: by hand. `shotMs`: when it was fired, the same for all pellets of a shot. */
function bleed(handle: TargetVisualHandle | undefined, hit: TargetRaycastHit, way: THREE.Vector3 | null, damage: number, killed: boolean, shotMs: number, nowMs: number): void {
  if (!handle) return;
  const bleeder = bleederOf(handle);
  bleeder.hit(damage, hit.zone, killed, way === null, shotMs, nowMs);
  sprayFromBody(hit.zone, hit.point, hit.normal, way, floorUnder(handle), bleeder, nowMs);
}

export const shotVisuals = {
  /** One flash per trigger pull, not per pellet. */
  fire(id: WeaponId, nowMs: number): void {
    fireMuzzleFlash(id, nowMs);
  },
  /** The trail of a bullet: returns its place for `endTrail`. */
  trail(trail: Trail): number {
    return spawnTracer(trail);
  },
  /** Whether a trail still hangs on the muzzle, and where that is by now. */
  holdsMuzzle,
  followMuzzle,
  /** The bullet hit somebody `metres` from the muzzle. */
  endTrail(place: number, firedAtMs: number, metres: number): void {
    endTracer(place, firedAtMs, metres);
  },
  /** Where a bullet went past somebody. */
  missRing(at: THREE.Vector3, restart: boolean, nowMs: number): void {
    showMissRing(at, restart, nowMs);
  },
  hideMissRing,
  /** `way`: how the bullet flew. */
  hitWorld(id: WeaponId, hit: WorldRaycastHit, way: THREE.Vector3, nowMs: number): void {
    const surface = bulletSurfaceOf(hit);
    if (surface === "water") {
      sprayFromSurface(surface, waterEntry(hit.point, way, _entry), UP, share(id), nowMs);
      return;
    }
    spawnBulletMark(surface, hit.point, hit.normal, hit.face, hit.object, nowMs);
    sprayFromSurface(surface, hit.point, hit.normal, share(id), nowMs);
  },
  /** `way`: how the bullet flew. How much a body loses goes by the `damage`. */
  hitTarget(id: WeaponId, handle: TargetVisualHandle | undefined, hit: TargetRaycastHit, way: THREE.Vector3, drone: boolean, damage: number, killed: boolean, firedAtMs: number, nowMs: number): void {
    if (drone) sprayFromSurface("metal", hit.point, hit.normal, share(id), nowMs);
    else bleed(handle, hit, way, damage, killed, firedAtMs, nowMs);
  },
  /** Somebody was brought down and leaks: after the `hitTarget` or `punchTarget` that did it. `backMs`: how long until it stands again, null: never. */
  bringDown(handle: TargetVisualHandle | undefined, hit: TargetRaycastHit, backMs: number | null, nowMs: number): void {
    if (handle) startLeak(handle, hit.part, hit.point, hit.normal, bleederOf(handle).shot, backMs, nowMs);
  },
  /** He kicked himself off a wall: a little dust where the foot was. `feetY`: how high he was. */
  kickWall({ x, z, nx, nz }: { x: number; z: number; nx: number; nz: number }, feetY: number, nowMs: number): void {
    sprayFromShoe(_kicked.set(x + nx * 0.03, feetY + KICK_HEIGHT, z + nz * 0.03), _off.set(nx, 0, nz), nowMs);
  },
  /** Somebody falls into the water at `at`. */
  fallIn(at: THREE.Vector3, nowMs: number): void {
    sprayFromSplash(at, UP, nowMs);
  },
  /** A fist on something hard: what flies off and no mark. */
  punchWorld(hit: WorldRaycastHit, way: THREE.Vector3, nowMs: number): void {
    const surface = bulletSurfaceOf(hit);
    const water = surface === "water";
    // Sparks are for bullets.
    sprayFromSurface(surface === "metal" ? "concrete" : surface, water ? waterEntry(hit.point, way, _entry) : hit.point, water ? UP : hit.normal, PUNCH_DUST, nowMs);
  },
  punchTarget(handle: TargetVisualHandle | undefined, hit: TargetRaycastHit, drone: boolean, damage: number, killed: boolean, nowMs: number): void {
    if (drone) sprayFromSurface("metal", hit.point, hit.normal, PUNCH_DRONE, nowMs);
    else bleed(handle, hit, null, damage, killed, nowMs, nowMs);
  },
  /** A blade on something hard: a few sparks, a little dust and no mark. On sand and water it is a fist. */
  knifeWorld(hit: WorldRaycastHit, way: THREE.Vector3, nowMs: number): void {
    const surface = bulletSurfaceOf(hit);
    if (surface !== "metal" && surface !== "concrete") {
      this.punchWorld(hit, way, nowMs);
      return;
    }
    sprayFromSurface("concrete", hit.point, hit.normal, KNIFE_DUST, nowMs);
    sprayFromSurface("metal", hit.point, hit.normal, KNIFE_SPARKS, nowMs);
  },
  /** A drone broke apart; `size` is its scale. */
  breakDrone(center: THREE.Vector3, size: number, nowMs: number): void {
    sprayFromDrone(center, size, nowMs);
  },
  /** `aimT`: how far the gun is raised to the eye, 0 to 1. */
  update(nowMs: number, aimT: number): void {
    setFxTime(nowMs);
    stepTracers(nowMs);
    stepLeaks(nowMs);
    fxAim.value = aimT;
    for (const pool of pools) pool.rest(nowMs);
  },
  clear(nowMs: number): void {
    for (const pool of pools) pool.clear();
    hideMissRing();
    clearLeaks();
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
  dropCore: impactParticles.material.uniforms.uDropCore.value,
  ...Object.fromEntries(
    Object.entries({ tracers, impacts: impactParticles, spots: impactSpots, marks: bulletMarks, casings, smoke: gunSmoke }).map(([name, { ring }]) => [
      name,
      { drawn: ring.geometry.instanceCount, newest: [...ring.newest()], all: probeDigest(ring.array) },
    ]),
  ),
}));
