import * as THREE from "three";
import { raycastTarget, type TargetRaycastHit, type TargetVisualHandle } from "../../target-logic";
import type { TargetState } from "../../types";
import type { WeaponId } from "../../weapons/catalog";
import {
  BULLET_HIT_EPSILON,
  BULLET_INSTANT_METRES,
  TRACER_DISTANCE,
  TRACER_MUZZLE_FORWARD_OFFSET,
  type WorldRaycastHit,
} from "../scene-constants";

/**
 * Bullets that take time to arrive. A shot becomes a `Bullet` in a fixed pool
 * and flies a straight line from the eye, where the crosshair is, at the speed
 * of its gun's family (`GUN_FAMILIES.bulletSpeed`); nothing falls. A place on
 * that line is one number, the metres from the camera (`P(s) = from + way * s`).
 *
 * What stands still is decided at the click: the map and the range dummies are
 * looked at once, from the crosshair and from the muzzle, and the bullet only
 * carries the answer to the time it lands. Bots and drones are tested in every
 * frame, against the piece of the way flown in it.
 *
 * That test has one catch. When the bullets move, the bodies are still as they
 * were last drawn: bones are only posed for drawing. So each piece is moved by
 * what its target went since then (`TargetVisualHandle.moved`), and the shares
 * of the piece, not metres, say which target was first. Without this one shot
 * in eight on a strafing bot gets the wrong answer at 60 fps.
 *
 * Time is only what the caller hands in (`gameNow`). When it stands still,
 * nothing here moves. No objects are made per shot or frame, apart from what
 * three's raycaster makes for the map. Runs without a browser: tests/bullets.test.mjs.
 */

const CAPACITY = 64;
/** A bullet into the sky is given up this far from the muzzle. */
const LONGEST_FLIGHT = 170;
/**
 * A target comes back within a frame, and React shows it only after that one is
 * drawn. Its bones lie there dead until the next is drawn too, so the second
 * step after it came back is the first that can hit it.
 */
const STEPS_TO_STAND_UP = 2;
/** A map surface closer than this to the aim point does not stand in the muzzle's way. */
const MUZZLE_BLOCK_MARGIN = 0.05;

/** A bullet that passes a target nearer than this and hits nobody shows where it went. */
const MISS_SIDE = 1;
/** Metres behind the sand or cover it hit in which a bullet's line is still followed. */
const PASS_BEYOND = 80;
/** The ring stands this far before the target, towards the player. */
const RING_BEFORE = 0.6;
/** A spray moves the ring at most this often, or it flickers. */
const RING_WAIT_MS = 150;
/** Of a standing body, the heights between which the side distance is measured: hips to face, roughly. */
const BODY_LOW = 0.35;
const BODY_HIGH = 1.45;
/** Head and chest, also of one who crouches. */
const SEEN_AT = [1.55, 1];

type FlightPath = {
  /** Start of the line and its direction (length 1). */
  readonly from: THREE.Vector3;
  readonly way: THREE.Vector3;
};

export type Bullet = FlightPath & {
  weaponId: WeaponId;
  /** Number of the trigger shot (or burst round): the pellets of one shot share it. */
  shot: number;
  pellet: number;
  firedAtMs: number;
  /** Metres per second, as the gun had it when it fired. */
  speed: number;
  /** The metres that take no time (dev: a whole flight without time). */
  instant: number;
  /** Where the bullet leaves the gun; the range for the damage counts from here. */
  readonly muzzle: THREE.Vector3;
  /** The same place on the line. */
  atMuzzle: number;
  /** How far on the line it has been looked at. */
  flown: number;
  /** Where the flight ends if no target comes first. */
  stop: number;
  /** What it lands on there; false: nothing, a shot into the sky. */
  hasWorld: boolean;
  readonly world: WorldRaycastHit;
  /** Something stands between the muzzle and the point under the crosshair. */
  blocked: boolean;
  /** At the click a wall covered the target under the crosshair. */
  covered: boolean;
  /** The first standing target on the line, as the crosshair saw it. */
  hasStanding: boolean;
  standingAt: number;
  readonly standing: TargetRaycastHit;
  /** First thing on the line at the click, metres from the muzzle: the trail joins the line before it. */
  clear: number;
  /** Its trail, for whoever draws it. */
  trail: number;
  trailStart: number;
  /** Where on the line it went past a target and how far beside it; negative: nothing new to show. */
  missAt: number;
  missSide: number;
  /**
   * Of the living target its first pellet went past nearest, within a metre, also
   * behind what stopped it (career/shot-ledger.ts): who, how far beside it, and of
   * that how far ahead along the target's way and above its body. "": nobody.
   */
  passId: string;
  passSide: number;
  passAhead: number;
  passUp: number;
};

export type BulletShot = {
  weaponId: WeaponId;
  pelletIndex: number;
  firedAtMs: number;
  origin: THREE.Vector3;
  direction: THREE.Vector3;
};

/** What the bullets need from the game. */
export type BulletHost = {
  /** First map surface along a ray. The answer is copied at once. */
  castWorld: (origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number) => WorldRaycastHit | null;
  /** All targets; dead ones and those of a section that is off are `disabled`. Asked again for every bullet. */
  getTargets: () => readonly TargetState[];
  getHandle: (id: string) => TargetVisualHandle | undefined;
  /**
   * `hit.point` and `hit.normal` are on the body as it is drawn in this frame,
   * `hit.distance` is the range for the damage; `metres` is the length of the
   * flight from the muzzle.
   */
  onTarget: (bullet: Bullet, hit: TargetRaycastHit, metres: number, nowMs: number) => void;
  /** The flight ended with no target hit: on `bullet.world`, or nowhere without `hasWorld`. */
  onStop: (bullet: Bullet, nowMs: number) => void;
  /** Show the miss ring here; `restart` false: it only moves. */
  onMiss: (point: THREE.Vector3, restart: boolean, nowMs: number) => void;
  /** The shot of the ring hit somebody after all. */
  onMissTakenBack: () => void;
};

function createHit(): TargetRaycastHit {
  return { id: "", zone: "body", part: null, point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), distance: 0 };
}

function copyHit(from: TargetRaycastHit, to: TargetRaycastHit) {
  to.id = from.id;
  to.zone = from.zone;
  to.part = from.part;
  to.distance = from.distance;
  to.point.copy(from.point);
  to.normal.copy(from.normal);
}

function createBullet(): Bullet {
  return {
    weaponId: "arc",
    shot: 0,
    pellet: 0,
    firedAtMs: 0,
    speed: 1,
    instant: BULLET_INSTANT_METRES,
    from: new THREE.Vector3(),
    way: new THREE.Vector3(0, 0, -1),
    muzzle: new THREE.Vector3(),
    atMuzzle: 0,
    flown: 0,
    stop: 0,
    hasWorld: false,
    world: { point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), distance: 0, object: undefined, face: null },
    blocked: false,
    covered: false,
    hasStanding: false,
    standingAt: 0,
    standing: createHit(),
    clear: 0,
    trail: -1,
    trailStart: 0,
    missAt: -1,
    missSide: 0,
    passId: "",
    passSide: MISS_SIDE,
    passAhead: 0,
    passUp: 0,
  };
}

const _start = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _line = new THREE.Vector3();
const _place = new THREE.Vector3();
const _to = new THREE.Vector3();
const _ray = new THREE.Ray();
const _seen = createHit();
const _tested = createHit();
const _hit = createHit();

export class BulletPool {
  /** The bullets in the air, oldest first, then the free ones. */
  private readonly bullets = Array.from({ length: CAPACITY }, createBullet);
  private inAir = 0;
  private shot = 0;
  private stepNo = 1;
  private lastMs = 0;
  /** The setting "Miss ring". */
  missRing = true;
  /**
   * A shot into a wall is at nobody who stands hidden behind it (`passBeyond`). For a map
   * whose walls hide bots the player knows nothing of. On the ranges they hide behind cover
   * right before him, and a shot into it is one at them.
   */
  onlyInSight = false;
  /** Dev (`window.__hitboxDebug.instant`): shots land in their own frame, as before bullets flew. */
  instant = false;

  /** The bullet of this step that went past somebody and will hit nobody else. */
  private passer: Bullet | null = null;
  private ringShot = -1;
  private ringPellet = -1;
  private ringSide = 0;
  private ringAtMs = Number.NEGATIVE_INFINITY;
  /** Shots that hit somebody, by number: their other pellets make no ring. */
  private readonly struck = new Int32Array(CAPACITY).fill(-1);

  constructor(private readonly host: BulletHost) {}

  get flying(): number {
    return this.inAir;
  }

  /** Dev and tests: a bullet in the air, 0 is the oldest. */
  at(index: number): Readonly<Bullet> | null {
    return index < this.inAir ? this.bullets[index] : null;
  }

  /**
   * A shot leaves the gun. `eye` is the player's own eye (in first person the
   * shot's origin): nothing behind it is hit. `muzzle` is the gun's, or null
   * for a shot that starts at the eye. Call `step` afterwards, in the same frame.
   */
  launch(shot: BulletShot, speed: number, eye: THREE.Vector3, muzzle: THREE.Vector3 | null): Bullet {
    const bullet = this.take();
    if (shot.pelletIndex === 0) this.shot += 1;
    bullet.weaponId = shot.weaponId;
    bullet.shot = this.shot;
    bullet.pellet = shot.pelletIndex;
    bullet.firedAtMs = shot.firedAtMs;
    bullet.speed = speed;
    bullet.instant = this.instant ? Number.MAX_VALUE : BULLET_INSTANT_METRES;
    bullet.from.copy(shot.origin);
    bullet.way.copy(shot.direction);
    bullet.trail = -1;
    bullet.missAt = -1;
    bullet.missSide = MISS_SIDE;
    bullet.passId = "";
    bullet.passSide = MISS_SIDE;
    bullet.hasStanding = false;

    const { from, way } = bullet;
    const start = Math.max(0, _line.subVectors(eye, from).dot(way));
    _start.copy(from).addScaledVector(way, start);
    bullet.flown = start;

    // What the crosshair is on: the nearest target or map surface.
    let seen = Number.POSITIVE_INFINITY;
    let standing = Number.POSITIVE_INFINITY;
    _ray.origin.copy(_start);
    _ray.direction.copy(way);
    const targets = this.host.getTargets();
    for (let i = 0; i < targets.length; i += 1) {
      const handle = this.handleOf(targets[i]);
      if (!handle) continue;
      const nearest = handle.moved ? seen : standing;
      if (!raycastTarget(handle, _ray, nearest, _tested)) continue;
      if (!handle.moved) {
        standing = _tested.distance;
        copyHit(_tested, bullet.standing);
      }
      if (_tested.distance < seen) {
        seen = _tested.distance;
        _seen.point.copy(_tested.point);
      }
    }
    const wall = this.host.castWorld(_start, way, Number.POSITIVE_INFINITY);
    if (wall) this.keepWorld(bullet, wall);
    else bullet.hasWorld = false;
    const wallAt = wall ? wall.distance : Number.POSITIVE_INFINITY;
    const seesTarget = seen <= wallAt + BULLET_HIT_EPSILON;
    bullet.covered = seen < Number.POSITIVE_INFINITY && !seesTarget;
    if (seen < Number.POSITIVE_INFINITY && seesTarget) _aim.copy(_seen.point);
    else if (wall) _aim.copy(bullet.world.point);
    else _aim.copy(from).addScaledVector(way, TRACER_DISTANCE);

    // The muzzle is beside the eye: what stands between it and that point stops
    // the bullet, short of the surface the crosshair is on.
    bullet.blocked = false;
    if (muzzle) {
      this.aimFrom(muzzle, way);
      bullet.muzzle.copy(muzzle).addScaledVector(_line, TRACER_MUZZLE_FORWARD_OFFSET);
      const length = this.aimFrom(bullet.muzzle, way);
      const inTheWay = this.host.castWorld(bullet.muzzle, _line, Math.max(0, length - MUZZLE_BLOCK_MARGIN));
      if (inTheWay) {
        bullet.blocked = true;
        this.keepWorld(bullet, inTheWay);
      }
    } else {
      bullet.muzzle.copy(_start);
    }
    bullet.atMuzzle = Math.max(start, _line.subVectors(bullet.muzzle, from).dot(way));
    if (bullet.blocked) {
      bullet.stop = Math.max(start, _line.subVectors(bullet.world.point, from).dot(way));
    } else {
      bullet.stop = wall ? start + wallAt : bullet.atMuzzle + LONGEST_FLIGHT;
      if (standing < Number.POSITIVE_INFINITY) this.keepStanding(bullet, start + standing);
    }
    bullet.clear = Math.min(bullet.stop, start + seen) - bullet.atMuzzle;
    return bullet;
  }

  /** Direction from `point` to `_aim`, into `_line`; returns the distance. */
  private aimFrom(point: THREE.Vector3, otherwise: THREE.Vector3): number {
    const length = _line.subVectors(_aim, point).length();
    if (length > BULLET_HIT_EPSILON) {
      _line.multiplyScalar(1 / length);
      return length;
    }
    _line.copy(otherwise);
    return TRACER_DISTANCE;
  }

  /** Flies every bullet on to `nowMs`, once per frame, after the targets have moved. */
  step(nowMs: number): void {
    this.passer = null;
    let kept = 0;
    const { inAir } = this;
    for (let i = 0; i < inAir; i += 1) {
      const bullet = this.bullets[i];
      if (!this.fly(bullet, nowMs)) {
        this.letGo(bullet);
        continue;
      }
      // Kept ones move up, so the oldest stay in front.
      this.bullets[i] = this.bullets[kept];
      this.bullets[kept] = bullet;
      kept += 1;
    }
    this.inAir = kept;
    if (this.passer) this.showMiss(this.passer, nowMs);

    const targets = this.host.getTargets();
    for (let i = 0; i < targets.length; i += 1) {
      const handle = this.host.getHandle(targets[i].id);
      if (!handle) continue;
      if (targets[i].disabled || !handle.root.visible) handle.aliveFrom = undefined;
      else handle.aliveFrom ??= this.stepNo;
    }
    // A frame drawn while the range stands does not count: no target stands up in it.
    if (nowMs > this.lastMs) this.stepNo += 1;
    this.lastMs = nowMs;
  }

  /** Takes every bullet out of the air: nothing more lands. */
  clear(): void {
    for (let i = 0; i < this.inAir; i += 1) this.letGo(this.bullets[i]);
    this.inAir = 0;
    this.passer = null;
    this.ringShot = -1;
    this.ringAtMs = Number.NEGATIVE_INFINITY;
  }

  /** A free bullet; with all of them in the air, the oldest, which is lost. */
  private take(): Bullet {
    if (this.inAir === CAPACITY) {
      const oldest = this.bullets[0];
      this.bullets.copyWithin(0, 1);
      this.bullets[CAPACITY - 1] = oldest;
      return oldest;
    }
    this.inAir += 1;
    return this.bullets[this.inAir - 1];
  }

  /** Holds on to nothing of the map. */
  private letGo(bullet: Bullet) {
    bullet.world.object = undefined;
    bullet.world.face = null;
  }

  private keepWorld(bullet: Bullet, hit: WorldRaycastHit) {
    const { world } = bullet;
    world.point.copy(hit.point);
    world.normal.copy(hit.normal);
    world.distance = hit.distance;
    world.object = hit.object;
    world.face = hit.face;
    bullet.hasWorld = true;
  }

  private keepStanding(bullet: Bullet, at: number) {
    bullet.hasStanding = at <= bullet.stop + BULLET_HIT_EPSILON;
    bullet.standingAt = Math.min(at, bullet.stop);
  }

  /** The target's body if a bullet can hit it now. */
  private handleOf(target: TargetState): TargetVisualHandle | null {
    if (target.disabled) return null;
    const handle = this.host.getHandle(target.id);
    if (!handle?.root.visible || handle.aliveFrom === undefined) return null;
    return this.stepNo - handle.aliveFrom >= STEPS_TO_STAND_UP ? handle : null;
  }

  /** How far through this frame's time a moment is, 0 to 1. */
  private shareAt(ms: number, nowMs: number): number {
    const span = nowMs - this.lastMs;
    return span > 0 ? THREE.MathUtils.clamp((ms - this.lastMs) / span, 0, 1) : 0;
  }

  /** False when the flight is over. */
  private fly(bullet: Bullet, nowMs: number): boolean {
    const flownMs = Math.max(0, nowMs - bullet.firedAtMs);
    const instantTo = bullet.atMuzzle + bullet.instant;
    const reach = instantTo + (bullet.speed * flownMs) / 1000;
    if (reach <= bullet.flown) return true;
    const end = Math.min(reach, bullet.stop);

    if (bullet.flown < instantTo) {
      // Without time nothing moved: what was seen at the click is what is hit.
      const to = Math.min(end, instantTo);
      if (this.flyPiece(bullet, bullet.flown, to, 0, 0, nowMs)) return false;
      bullet.flown = Math.max(bullet.flown, to);
    }
    if (end > bullet.flown) {
      const from = bullet.flown;
      const share0 = this.shareAt(bullet.firedAtMs + ((from - instantTo) / bullet.speed) * 1000, nowMs);
      const share1 = this.shareAt(bullet.firedAtMs + ((end - instantTo) / bullet.speed) * 1000, nowMs);
      if (this.flyPiece(bullet, from, end, share0, share1, nowMs)) return false;
      bullet.flown = end;
    }

    const lands = end >= bullet.stop;
    if (lands) {
      if (bullet.pellet === 0 && bullet.passId === "") this.passBeyond(bullet);
      this.host.onStop(bullet, nowMs);
    }
    if (bullet.missAt >= 0 && !this.passer && (lands || !this.willHit(bullet, nowMs))) this.passer = bullet;
    return !lands;
  }

  /**
   * Tests the piece `s0` to `s1`, flown between two shares of this frame, and
   * lands the bullet on the first target in it.
   */
  private flyPiece(bullet: Bullet, s0: number, s1: number, share0: number, share1: number, nowMs: number): boolean {
    const { from, way } = bullet;
    const length = s1 - s0;
    let at = Number.POSITIVE_INFINITY;
    let share = 0;
    if (this.standingBy(bullet, s1)) {
      at = Math.max(s0, bullet.standingAt);
      copyHit(bullet.standing, _hit);
    }
    const targets = this.host.getTargets();
    const watchesMiss = bullet.pellet === 0;
    let hitTarget: TargetVisualHandle | null = null;
    for (let i = 0; i < targets.length; i += 1) {
      const handle = this.handleOf(targets[i]);
      if (!handle) continue;
      const { moved } = handle;
      if (moved && length > 0) {
        // The piece as this body, held still, would see it.
        _ray.origin.copy(from).addScaledVector(way, s0).addScaledVector(moved, -share0);
        _to.copy(from).addScaledVector(way, s1).addScaledVector(moved, -share1);
        const seenLength = _ray.direction.subVectors(_to, _ray.origin).length();
        if (seenLength > 1e-9) {
          _ray.direction.multiplyScalar(1 / seenLength);
          const nearest = Math.min(1, (at - s0) / length) * seenLength;
          if (raycastTarget(handle, _ray, nearest, _tested)) {
            const part = _tested.distance / seenLength;
            at = s0 + part * length;
            share = share0 + part * (share1 - share0);
            hitTarget = handle;
            copyHit(_tested, _hit);
          }
        }
      }
      if (watchesMiss) this.watchMiss(bullet, handle, s0, s1, share0, share1);
    }
    if (at === Number.POSITIVE_INFINITY) return false;

    // To where the body is drawn in this frame.
    _place.copy(_hit.point);
    if (hitTarget?.moved) {
      _place.addScaledVector(hitTarget.moved, share);
      _hit.point.add(hitTarget.moved);
    }
    _hit.distance = bullet.muzzle.distanceTo(_place);
    this.struck[bullet.shot % CAPACITY] = bullet.shot;
    if (this.ringShot === bullet.shot) {
      this.ringShot = -1;
      this.host.onMissTakenBack();
    }
    this.host.onTarget(bullet, _hit, Math.max(0, at - bullet.atMuzzle), nowMs);
    return true;
  }

  /**
   * Whether the standing target of the click is reached by `s1`. If something
   * else has shot it down meanwhile, the bullet flies on to the next one.
   */
  private standingBy(bullet: Bullet, s1: number): boolean {
    while (bullet.hasStanding && bullet.standingAt <= s1 + BULLET_HIT_EPSILON) {
      const targets = this.host.getTargets();
      for (let i = 0; i < targets.length; i += 1) {
        if (targets[i].id === bullet.standing.id && this.handleOf(targets[i])) return true;
      }
      bullet.hasStanding = false;
      let nearest = bullet.stop - bullet.flown;
      let found = false;
      _ray.origin.copy(bullet.from).addScaledVector(bullet.way, bullet.flown);
      _ray.direction.copy(bullet.way);
      for (let i = 0; i < targets.length; i += 1) {
        const handle = this.handleOf(targets[i]);
        if (!handle || handle.moved || !raycastTarget(handle, _ray, nearest, _tested)) continue;
        nearest = _tested.distance;
        found = true;
        copyHit(_tested, bullet.standing);
      }
      if (found) this.keepStanding(bullet, bullet.flown + nearest);
    }
    return false;
  }

  /** Sand or cover stopped it: whom its line would have gone past behind that. The miss ring stays out of it. */
  private passBeyond(bullet: Bullet) {
    const { missAt, missSide } = bullet;
    const targets = this.host.getTargets();
    for (let i = 0; i < targets.length; i += 1) {
      const handle = this.handleOf(targets[i]);
      if (!handle) continue;
      const { passId, passSide, passAhead, passUp } = bullet;
      this.watchMiss(bullet, handle, bullet.stop, bullet.stop + PASS_BEYOND, 1, 1);
      if (!this.onlyInSight || bullet.passId === passId || this.isInSight(bullet, handle)) continue;
      bullet.passId = passId;
      bullet.passSide = passSide;
      bullet.passAhead = passAhead;
      bullet.passUp = passUp;
    }
    bullet.missAt = missAt;
    bullet.missSide = missSide;
  }

  /** Whether the player sees the head or the chest of this body. */
  private isInSight(bullet: Bullet, { middle, root }: TargetVisualHandle): boolean {
    for (let i = 0; i < SEEN_AT.length; i += 1) {
      if (middle) _place.copy(middle);
      else {
        _place.setFromMatrixPosition(root.matrixWorld);
        _place.y += SEEN_AT[i];
      }
      const metres = _line.subVectors(_place, bullet.from).length();
      if (!this.host.castWorld(bullet.from, _line.multiplyScalar(1 / Math.max(metres, 1e-6)), metres)) return true;
    }
    return false;
  }

  /** Notes where the piece goes past a target's middle, if it does and near enough. */
  private watchMiss(
    bullet: Bullet,
    handle: TargetVisualHandle,
    s0: number,
    s1: number,
    share0: number,
    share1: number,
  ) {
    const { from, way } = bullet;
    const { moved, middle } = handle;
    if (middle) {
      _place.copy(middle);
    } else {
      _place.setFromMatrixPosition(handle.root.matrixWorld);
      _place.y += (BODY_LOW + BODY_HIGH) / 2;
    }
    // Depth of the middle ahead of the bullet, at both ends of the piece.
    _line.subVectors(_place, from);
    const depth = _line.dot(way);
    const drift = moved ? moved.dot(way) : 0;
    const before = depth + drift * share0 - s0;
    const after = depth + drift * share1 - s1;
    if (before <= 0 || after > 0) return;
    const part = before / (before - after);
    const s = s0 + part * (s1 - s0);
    if (moved) _place.addScaledVector(moved, share0 + part * (share1 - share0));
    _to.copy(from).addScaledVector(way, s);
    if (!middle) {
      const half = (BODY_HIGH - BODY_LOW) / 2;
      _place.y += THREE.MathUtils.clamp(_to.y - _place.y, -half, half);
    }
    const side = _to.distanceTo(_place);
    if (side < bullet.passSide) {
      bullet.passId = handle.targetId;
      bullet.passSide = side;
      bullet.passUp = _to.y - _place.y;
      const pace = moved ? Math.hypot(moved.x, moved.z) : 0;
      bullet.passAhead = moved && pace > 1e-5
        ? ((_to.x - _place.x) * moved.x + (_to.z - _place.z) * moved.z) / pace
        : 0;
    }
    if (!this.missRing || side >= bullet.missSide) return;
    bullet.missAt = s;
    bullet.missSide = side;
  }

  /** Whether the bullet will still hit somebody if all of them go on as they do now. */
  private willHit(bullet: Bullet, nowMs: number): boolean {
    const targets = this.host.getTargets();
    const span = nowMs - this.lastMs;
    const flights = span > 0 ? (((bullet.stop - bullet.flown) / bullet.speed) * 1000) / span : 0;
    const length = bullet.stop - bullet.flown;
    for (let i = 0; i < targets.length; i += 1) {
      const handle = this.handleOf(targets[i]);
      if (!handle) continue;
      const { moved } = handle;
      if (!moved) {
        if (bullet.hasStanding && bullet.standing.id === targets[i].id) return true;
        continue;
      }
      _ray.origin.copy(bullet.from).addScaledVector(bullet.way, bullet.flown).sub(moved);
      _ray.direction.copy(bullet.way).multiplyScalar(length).addScaledVector(moved, -flights);
      const seenLength = _ray.direction.length();
      if (seenLength < 1e-9) continue;
      _ray.direction.multiplyScalar(1 / seenLength);
      if (raycastTarget(handle, _ray, seenLength, _tested)) return true;
    }
    return false;
  }

  private showMiss(bullet: Bullet, nowMs: number) {
    const { missAt, missSide } = bullet;
    bullet.missAt = -1;
    if (!this.missRing || this.struck[bullet.shot % CAPACITY] === bullet.shot) return;
    const same = this.ringShot === bullet.shot && this.ringPellet === bullet.pellet;
    if (same ? missSide >= this.ringSide : nowMs - this.ringAtMs < RING_WAIT_MS) return;
    this.ringShot = bullet.shot;
    this.ringPellet = bullet.pellet;
    this.ringSide = missSide;
    if (!same) this.ringAtMs = nowMs;
    _place.copy(bullet.from).addScaledVector(bullet.way, Math.max(missAt - RING_BEFORE, missAt / 2));
    this.host.onMiss(_place, !same, nowMs);
  }
}
