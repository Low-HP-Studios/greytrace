import * as THREE from "three";
import { FALL_PUSH } from "../../../sim/ragdoll/ragdoll-data";
import type { AudioManager } from "../../Audio";
import type { SkinHitSoundId } from "../../audio/hit-sounds";
import { shotLedger } from "../../career/shot-ledger";
import { feel } from "../../feel/feel";
import { showHit } from "../../hud/hit-events";
import type { TargetRaycastHit, TargetVisualHandle } from "../../target-logic";
import type { TargetStore } from "../../targets/target-store";
import { getBulletSpeed, WEAPON_CATALOG } from "../../weapons/catalog";
import { type Blow, createRestPlace, getWounds } from "../robot-wounds";
import { HITBOX_DEBUG_ENABLED, hitboxDebugApi, logHitboxDebugShot } from "../hitbox-debug";
import { TRACER_CAMERA_START_OFFSET } from "../scene-constants";
import { notifyBulletHit, raycastBulletWorld, resolveShotDamage } from "./ballistics";
import { recordHit, recordLanding, recordShot } from "./behaviour-probe";
import { type Bullet, type BulletHost, BulletPool, type BulletShot } from "./bullets";
import { mirrorPoint } from "./gun-side";
import { shotVisuals } from "./shot-visuals";
import { strikeTarget } from "./target-fall";
import { bulletSurfaceOf } from "./shot-fx/bullet-surface";
import { toViewModelPoint } from "./view-model";

/**
 * Joins the bullets (bullets.ts) to the game: which map meshes and targets they
 * meet, their trails, and what happens when one lands, in that very frame:
 * damage, hit marker, sound, effect, mark, plates. The gun's own sound, flash
 * and kick belong to the shot and stay with the gameplay loop.
 */

export type GunfireGame = {
  getMeshes: () => THREE.Object3D[];
  getStore: () => TargetStore;
  getHandles: () => Map<string, TargetVisualHandle>;
  getAudio: () => AudioManager;
  /** What hits of this gun sound like with the look it wears, or null. */
  getSkinHit: (id: Bullet["weaponId"]) => SkinHitSoundId | null;
};

const _rest = createRestPlace();
const _struck = new THREE.Vector3();
const _drawnMuzzle = new THREE.Vector3();
const _path = new THREE.Vector3();
const _way = new THREE.Vector3();
const _lead = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _trail = {
  id: "arc" as Bullet["weaponId"], from: _drawnMuzzle, lead: null as THREE.Vector3 | null, path: _path, way: _way,
  end: 0, clear: 0, speed: 0, firedAtMs: 0,
};

export class Gunfire implements BulletHost {
  readonly bullets = new BulletPool(this);
  private readonly raycaster = new THREE.Raycaster();
  private readonly normal = new THREE.Vector3();
  private readonly normalMatrix = new THREE.Matrix3();

  /** Whoever has the range now: a rebuilt canvas puts its own here. */
  game!: GunfireGame;

  /**
   * One bullet or pellet leaves the gun. `muzzle` is null for a body without a
   * drawn gun and for dev test shots: those start at the eye.
   */
  fire(shot: BulletShot, eye: THREE.Vector3, muzzle: THREE.Vector3 | null, camera: THREE.Camera): void {
    if (HITBOX_DEBUG_ENABLED) this.bullets.instant = hitboxDebugApi().instant === true;
    const bullet = this.bullets.launch(shot, getBulletSpeed(shot.weaponId), eye, muzzle);
    recordShot(shot, bullet);
    shotLedger.fired(bullet);

    _drawnMuzzle.copy(bullet.muzzle);
    if (bullet.blocked) {
      _path.copy(bullet.muzzle);
      _trail.end = _way.subVectors(bullet.world.point, bullet.muzzle).length();
      _way.multiplyScalar(1 / Math.max(_trail.end, 1e-6));
      _trail.clear = _trail.end;
    } else {
      _path.copy(bullet.from).addScaledVector(bullet.way, bullet.atMuzzle);
      _way.copy(bullet.way);
      _trail.end = bullet.stop - bullet.atMuzzle;
      _trail.clear = bullet.clear;
    }
    // The trail leaves the muzzle where the zoomed view draws it.
    if (muzzle) toViewModelPoint(_drawnMuzzle, camera);
    else _drawnMuzzle.addScaledVector(bullet.way, TRACER_CAMERA_START_OFFSET);
    _trail.lead = muzzle && _lead.subVectors(bullet.muzzle, muzzle);
    _trail.id = shot.weaponId;
    _trail.speed = bullet.speed;
    _trail.firedAtMs = shot.firedAtMs;
    bullet.trail = shotVisuals.trail(_trail);
  }

  /** Once per frame, after this frame's shots: the trails that still hang on `muzzle` go with it. Null: no gun is drawn. */
  holdTrails(muzzle: THREE.Object3D | null, camera: THREE.Camera, nowMs: number): void {
    if (muzzle && shotVisuals.holdsMuzzle(nowMs)) shotVisuals.followMuzzle(mirrorPoint(muzzle.getWorldPosition(_muzzle)), camera, nowMs);
  }

  /** Once per frame, after this frame's shots and after the targets have moved. */
  step(nowMs: number): void {
    this.bullets.step(nowMs);
  }

  clear(): void {
    this.bullets.clear();
    shotLedger.clear();
  }

  readonly castWorld = (origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number) =>
    raycastBulletWorld(this.game.getMeshes(), origin, direction, this.raycaster, this.normal, this.normalMatrix, maxDistance);

  readonly getTargets = () => this.game.getStore().getShootable();

  readonly getHandle = (id: string) => this.game.getHandles().get(id);

  private getTarget(id: string) {
    const targets = this.getTargets();
    for (let i = 0; i < targets.length; i += 1) if (targets[i].id === id) return targets[i];
    return null;
  }

  /** What a kill shows on top of the hit; `weaponId` and `way` null: by hand. A drone breaks apart by itself. */
  bringDown(hit: TargetRaycastHit, weaponId: Bullet["weaponId"] | null, nowMs: number, way: THREE.Vector3 | null = null): void {
    const target = this.getTarget(hit.id);
    if (!target || target.kind === "drone") return;
    shotVisuals.bringDown(weaponId, this.getHandle(hit.id), hit, way, this.game.getStore().returnsAfter(target), nowMs);
  }

  /** The mark a hit leaves on a robot; `way` is where it came along. Call it once the store knows of the hit. */
  wound({ id, point, zone }: Pick<TargetRaycastHit, "id" | "point" | "zone">, way: THREE.Vector3, blow: Blow, damage: number, nowMs: number): void {
    const handle = this.getHandle(id);
    const target = this.getTarget(id);
    if (!handle?.drawn || !target) return;
    // The place is the one of this frame, the body is still as it was last drawn.
    _struck.copy(point);
    if (handle.moved) _struck.sub(handle.moved);
    if (!handle.drawn.locate(_struck, way, _rest)) return;
    getWounds(id).add(_rest, blow, damage, 1 - target.hp / target.maxHp, zone === "head", nowMs);
  }

  onTarget(bullet: Bullet, hit: TargetRaycastHit, metres: number, nowMs: number): void {
    const { weaponId } = bullet;
    const audio = this.game.getAudio();
    const damage = resolveShotDamage(weaponId, hit);
    shotVisuals.endTrail(bullet.trail, bullet.firedAtMs, metres);
    recordHit(bullet, hit, this.getTargets());
    const target = this.getTarget(hit.id);
    strikeTarget(this.getHandle(hit.id), hit.zone, hit.point, bullet.way, FALL_PUSH[weaponId === "breach" ? "breach" : WEAPON_CATALOG[weaponId].family]);
    const result = this.game.getStore().hit(hit.id, damage, nowMs);
    const killed = result?.killed ?? false;
    if (result) this.wound(hit, bullet.way, "bullet", damage, nowMs);
    if (target && result) shotLedger.hit(bullet, target, hit.zone === "head", hit.distance, result);
    else shotLedger.stop(bullet, null);
    if (HITBOX_DEBUG_ENABLED) {
      logHitboxDebugShot({
        weaponId,
        target: hit.id,
        zone: hit.zone,
        part: hit.part,
        distance: hit.distance,
        damage,
        hpBefore: result?.hpBefore ?? null,
        hpAfter: result?.hpAfter ?? null,
        killed,
        blockedByWorld: false,
      });
    }
    shotVisuals.hitTarget(weaponId, this.getHandle(hit.id), hit, bullet.way, result?.kind === "drone", nowMs);
    if (killed) this.bringDown(hit, weaponId, nowMs, bullet.way);
    const head = hit.zone === "head";
    // The gun that fired it decides, also when another one is in the hands by now.
    audio.playHit(head ? "head" : "body", this.game.getSkinHit(weaponId));
    showHit(killed ? "kill" : head ? "head" : "body", damage, hit.id);
    if (killed) feel.kill(head);
    else feel.hit(head);
  }

  onStop(bullet: Bullet, nowMs: number): void {
    if (HITBOX_DEBUG_ENABLED) {
      logHitboxDebugShot({
        weaponId: bullet.weaponId,
        target: null,
        zone: null,
        part: null,
        distance: null,
        damage: 0,
        hpBefore: null,
        hpAfter: null,
        killed: false,
        blockedByWorld: bullet.blocked || bullet.covered,
      });
    }
    recordLanding(bullet);
    shotLedger.stop(bullet, bullet.passId === "" ? null : this.getTarget(bullet.passId));
    if (!bullet.hasWorld) return;
    shotVisuals.hitWorld(bullet.weaponId, bullet.world, bullet.way, nowMs);
    const surface = bulletSurfaceOf(bullet.world);
    // From the eye: a wall between it and the muzzle has the distance from the muzzle, which is near too.
    if (surface === "concrete" || surface === "metal") {
      this.game.getAudio().playWall(surface, bullet.world.distance);
    }
    notifyBulletHit(bullet.world);
  }

  onMiss(point: THREE.Vector3, restart: boolean, nowMs: number): void {
    shotVisuals.missRing(point, restart, nowMs);
  }

  onMissTakenBack(): void {
    shotVisuals.hideMissRing();
  }
}
