import * as THREE from 'three';
import type { RandomSource } from '../sim/contracts';
import { gameNow } from './game-clock';
import { gameRandom } from './game-random';
import {
  getWeapon,
  resolvePatternKick,
  type WeaponDefinition,
  type WeaponId,
  type WeaponModelKind,
} from './weapons/catalog';

/** Handling class of a gun ('rifle' or 'sniper'); the model is chosen by weapon id. */
export type WeaponKind = WeaponModelKind;

export type WeaponShotEvent = {
  /** Time of the frame that fired the shot. */
  timestamp: number;
  /**
   * Exact time of the shot: the click, or the gun's own cadence mid-spray. At or
   * before `timestamp`; the same when the frame came more than 100 ms late.
   */
  firedAtMs: number;
  shotIndex: number;
  /** Pellet number within one trigger shot; 0 for single-projectile guns. */
  pelletIndex: number;
  weaponId: WeaponId;
  weaponType: WeaponKind;
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  recoilPitchRadians: number;
  recoilYawRadians: number;
  /** How long the camera kick takes to settle after firing stops. */
  recoveryMs: number;
  /** Earliest time the camera may start recovering. */
  recoveryDelayMs: number;
};

/** The trigger was pulled on an empty magazine or during a reload: one per press. */
export type WeaponDryFireEvent = {
  timestamp: number;
  weaponId: WeaponId;
};

export type WeaponSlotId = 'slotA' | 'slotB';

export type WeaponSlotState = {
  weaponId: WeaponId | null;
  weaponKind: WeaponKind | null;
  hasWeapon: boolean;
  magAmmo: number;
  reserveAmmo: number;
  infiniteReserveAmmo: boolean;
  maxMagAmmo: number;
  maxReserveAmmo: number;
  maxPacks: number;
  packAmmo: number;
};

export type WeaponLoadoutState = {
  activeSlot: WeaponSlotId;
  weaponRaised: boolean;
  slotA: WeaponSlotState;
  slotB: WeaponSlotState;
};

export type WeaponReloadKind = 'empty' | 'tactical';

export type WeaponReloadState = {
  active: boolean;
  weaponKind: WeaponKind | null;
  weaponId: WeaponId | null;
  progress: number;
  remainingMs: number;
  /** 'empty': started with an empty magazine (needs the bolt or slide worked); else 'tactical'. */
  kind: WeaponReloadKind;
  empty: boolean;
  /** Rounds this reload loads (the Breach loads one shell per missing round in the same time). */
  roundsToLoad: number;
  /** Increments with every reload started; tells reloads apart for cue tracking. */
  serial: number;
};

export type WeaponFireBlockReason =
  | "none"
  | "noWeapon"
  | "switching"
  | "reloading"
  | "empty"
  | "sniperRechamber";

export type WeaponFireState = {
  blocked: boolean;
  reason: WeaponFireBlockReason;
};

export type WeaponWorldState = {
  activeSlot: WeaponSlotId;
  loadout: WeaponLoadoutState;
  reload: WeaponReloadState;
};

export type SniperRechamberState = {
  active: boolean;
  progress: number;
  remainingMs: number;
};

export type WeaponSwitchState = {
  active: boolean;
  /** Slot of the gun in the hands (null: empty). Changes when the old gun is all the way down. */
  shownSlot: WeaponSlotId | null;
  /** Slot that will be up at the end (null: empty hands). */
  toSlot: WeaponSlotId | null;
  /** How far the shown gun is on its way down to its holster: 0 up, 1 away. */
  lowered: number;
  remainingMs: number;
};

const WEAPON_HOLSTER_DURATION_MS = 200;
const CROUCH_RECOIL_SCALE = 0.9;
const RESERVE_MAGAZINES = 8;
/** Below this planar speed the shot counts as standing still. */
const ACCURATE_SPEED = 1.1;
const MOVE_REFERENCE_SPEED = 5.3;
const SPRINT_REFERENCE_SPEED = 8.2;
const DEG = Math.PI / 180;
/** Extra slack before recovery starts, so frame jitter never counts as a pause. */
const SPRAY_GRACE_MS = 30;
/**
 * A click this long before the gun is ready still fires as soon as it is
 * (interval, bolt, reload or draw). A trigger that stays down waits for longer.
 */
const CLICK_BUFFER_MS = 150;
/** Dry-fire clicks are at least this far apart. */
const DRY_FIRE_MIN_INTERVAL_MS = 150;

const INACTIVE_RELOAD: WeaponReloadState = Object.freeze({
  active: false,
  weaponKind: null,
  weaponId: null,
  progress: 1,
  remainingMs: 0,
  kind: 'tactical',
  empty: false,
  roundsToLoad: 0,
  serial: 0,
});

function emptySlot(): WeaponSlotState {
  return {
    weaponId: null,
    weaponKind: null,
    hasWeapon: false,
    magAmmo: 0,
    reserveAmmo: 0,
    infiniteReserveAmmo: false,
    maxMagAmmo: 0,
    maxReserveAmmo: 0,
    maxPacks: 0,
    packAmmo: 0,
  };
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function pelletCone(definition: WeaponDefinition) {
  return (definition.pellets ?? 1) > 1 ? definition.pelletSpread ?? 0 : 0;
}

export class WeaponSystem {
  private slotA: WeaponSlotState = emptySlot();
  private slotB: WeaponSlotState = emptySlot();
  /** The gun asked for last. */
  private activeSlot: WeaponSlotId = 'slotA';
  /** The gun in the hands, also while it goes down or comes up. */
  private raisedSlot: WeaponSlotId | null = null;

  private triggerHeld = false;
  private triggerPressPending = false;
  private triggerPressedAtMs = -Infinity;
  /** Per gun: one that has just fired does not hold up the other. */
  private nextShotAtMs: Record<WeaponSlotId, number> = { slotA: 0, slotB: 0 };
  private lastShotAtMs = -Infinity;
  private shotIndex = 0;
  private burstRemaining = 0;

  private rechamberStartedAtMs = 0;
  private rechamberUntilMs = 0;
  /** A bolt cycle cut by a switch: it goes on from here once its gun is up again. */
  private cutBolt: { slot: WeaponSlotId; doneMs: number; durationMs: number } | null = null;

  // A switch: the shown gun goes down until `switchSwapAtMs`, then the wanted
  // one comes up. The swap lies in the past if that gun was already in the hands.
  private switchActive = false;
  private switchToSlot: WeaponSlotId | null = null;
  private switchSwapAtMs = 0;
  private switchLowerMs = 0;
  private switchRaiseMs = 0;
  /** This switch began with empty hands. */
  private switchFromUnarmed = false;

  private reloadSlot: WeaponSlotId | null = null;
  private reloadWeaponKind: WeaponKind | null = null;
  private reloadStartedAtMs = 0;
  private reloadUntilMs = 0;
  private reloadAmmoToLoad = 0;
  private reloadWeaponId: WeaponId | null = null;
  private reloadEmpty = false;
  private reloadSerial = 0;
  private completedReloadSerial = 0;

  private dryFirePressPending = false;
  /** An automatic gun ran dry with the trigger held: click once at this time. */
  private dryFireRunOutAtMs: number | null = null;
  private lastDryFireAtMs = -Infinity;
  private dryFireEvents: WeaponDryFireEvent[] = [];

  private planarSpeed = 0;
  private sprinting = false;
  private crouched = false;
  private grounded = true;
  private aiming = false;

  private tempOrigin = new THREE.Vector3();
  private tempAim = new THREE.Vector3();
  private tempDirection = new THREE.Vector3();
  private tempSpreadRight = new THREE.Vector3();
  private tempSpreadUp = new THREE.Vector3();

  /** `random` decides spread and recoil noise. */
  constructor(private readonly random: RandomSource = gameRandom) {}

  /**
   * The trigger went down. Called from the input event, not the frame, so a
   * click that is over before the next frame still fires its shot.
   */
  pressTrigger(nowMs: number) {
    this.triggerHeld = true;
    this.triggerPressPending = true;
    this.triggerPressedAtMs = nowMs;
    this.dryFirePressPending = true;
  }

  /** The trigger went up. A click still waiting for the gun stays buffered. */
  releaseTrigger() {
    this.triggerHeld = false;
    this.dryFireRunOutAtMs = null;
  }

  /** Lets go of the trigger and forgets a waiting click (pause, lost pointer). */
  cancelTrigger() {
    this.releaseTrigger();
    this.triggerPressPending = false;
    this.dryFirePressPending = false;
  }

  setMovementState(state: {
    planarSpeed: number;
    sprinting: boolean;
    crouched: boolean;
    grounded: boolean;
  }) {
    this.planarSpeed = state.planarSpeed;
    this.sprinting = state.sprinting;
    this.crouched = state.crouched;
    this.grounded = state.grounded;
  }

  setAiming(aiming: boolean) {
    this.aiming = aiming;
  }

  equipSlotWithWeapon(
    slotId: WeaponSlotId,
    id: WeaponId,
    options?: { infiniteReserveAmmo?: boolean },
  ) {
    const hadOwnedWeapon = this.slotA.hasWeapon || this.slotB.hasWeapon;
    const hadRaisedWeapon = this.raisedSlot !== null;
    this.fillSlot(slotId, id, options);

    if (!this.getSlotById(this.activeSlot).hasWeapon) {
      this.activeSlot = slotId;
    }
    if (!hadOwnedWeapon && !hadRaisedWeapon) {
      this.activeSlot = slotId;
      this.raisedSlot = slotId;
    }
    this.activeWeaponChanged();
  }

  /**
   * Puts a gun in its slot and takes it in hand in one go (the gun rack). A gun
   * that is already there keeps its rounds. One that replaces the gun in the
   * hands is drawn: the old one is gone at once, and the new one comes up over
   * its own `equipMs`. Also in the middle of a switch. True if anything changed.
   */
  takeInHand(
    slotId: WeaponSlotId,
    id: WeaponId,
    nowMs: number,
    options?: { infiniteReserveAmmo?: boolean },
  ): boolean {
    this.applyPendingSwitch(nowMs);
    if (this.getSlotById(slotId).weaponId === id) {
      return this.beginSwitchToSlot(slotId, nowMs);
    }
    const shown = this.resolveRaisedSlotState() ? this.raisedSlot : null;
    this.fillSlot(slotId, id, options);
    this.nextShotAtMs[slotId] = 0;
    if (this.cutBolt?.slot === slotId) {
      this.cutBolt = null;
    }
    if (shown === slotId) {
      this.beginDraw(slotId, nowMs);
    } else if (this.switchActive && this.switchToSlot === slotId) {
      // Already on its way to the gun this one replaces: only the way up changes.
      this.switchRaiseMs = (WEAPON_HOLSTER_DURATION_MS + getWeapon(id).equipMs) / 2;
    } else {
      this.beginSwitchToSlot(slotId, nowMs);
    }
    return true;
  }

  /**
   * Called every frame with the gun whose model is on screen for this slot. As
   * long as that is not the slot's gun, the gun stays down and cannot fire.
   */
  waitForModel(slotId: WeaponSlotId, modelId: WeaponId | null, nowMs: number) {
    const { weaponId } = this.getSlotById(slotId);
    if (!weaponId || weaponId === modelId) {
      return;
    }
    this.applyPendingSwitch(nowMs);
    if (this.raisedSlot === slotId && (!this.switchActive || this.switchToSlot === slotId)) {
      this.beginDraw(slotId, nowMs);
    }
  }

  /** The gun in this slot comes up from its holster, with no gun going down first. */
  private beginDraw(slotId: WeaponSlotId, nowMs: number) {
    const { weaponId } = this.getSlotById(slotId);
    if (!this.switchActive) {
      this.switchFromUnarmed = false;
    }
    this.activeSlot = slotId;
    this.raisedSlot = slotId;
    this.switchActive = true;
    this.switchToSlot = slotId;
    this.switchSwapAtMs = nowMs;
    this.switchLowerMs = 0;
    this.switchRaiseMs = weaponId ? getWeapon(weaponId).equipMs : 0;
    this.clearRechamber();
    this.cancelReload();
    this.resetSpray();
    this.triggerPressPending = false;
    this.dryFireRunOutAtMs = null;
  }

  private fillSlot(
    slotId: WeaponSlotId,
    id: WeaponId,
    options?: { infiniteReserveAmmo?: boolean },
  ) {
    const definition = getWeapon(id);
    const infinite = options?.infiniteReserveAmmo ?? false;
    const maxReserve = definition.magazine * RESERVE_MAGAZINES;
    this.setSlotById(slotId, {
      weaponId: id,
      weaponKind: definition.model,
      hasWeapon: true,
      magAmmo: definition.magazine,
      reserveAmmo: maxReserve,
      infiniteReserveAmmo: infinite,
      maxMagAmmo: definition.magazine,
      maxReserveAmmo: maxReserve,
      maxPacks: RESERVE_MAGAZINES,
      packAmmo: definition.magazine,
    });
    if (this.reloadSlot === slotId) {
      this.cancelReload();
    }
  }

  private getSlotById(slotId: WeaponSlotId): WeaponSlotState {
    return slotId === 'slotA' ? this.slotA : this.slotB;
  }

  private setSlotById(slotId: WeaponSlotId, next: WeaponSlotState) {
    if (slotId === 'slotA') {
      this.slotA = { ...next };
    } else {
      this.slotB = { ...next };
    }
  }

  private resolveActiveSlot(): WeaponSlotState {
    return this.getSlotById(this.activeSlot);
  }

  private resolveRaisedSlotState(): WeaponSlotState | null {
    if (!this.raisedSlot) {
      return null;
    }
    const slot = this.getSlotById(this.raisedSlot);
    return slot.hasWeapon ? slot : null;
  }

  private resolveRaisedDefinition(): WeaponDefinition | null {
    const raised = this.resolveRaisedSlotState();
    return raised?.weaponId ? getWeapon(raised.weaponId) : null;
  }

  private resolveRaisedWeaponKind(): WeaponKind | null {
    return this.resolveRaisedSlotState()?.weaponKind ?? null;
  }

  private clearRechamber() {
    this.rechamberStartedAtMs = 0;
    this.rechamberUntilMs = 0;
  }

  private startRechamber(nowMs: number, rechamberMs: number) {
    if (rechamberMs <= 0) {
      return;
    }
    this.rechamberStartedAtMs = nowMs;
    this.rechamberUntilMs = nowMs + rechamberMs;
  }

  private cancelReload() {
    this.reloadWeaponKind = null;
    this.reloadWeaponId = null;
    this.reloadSlot = null;
    this.reloadStartedAtMs = 0;
    this.reloadUntilMs = 0;
    this.reloadAmmoToLoad = 0;
    this.reloadEmpty = false;
  }

  private isSwitching(nowMs: number) {
    return this.switchActive && nowMs < this.switchSwapAtMs + this.switchRaiseMs;
  }

  private clearSwitchState() {
    this.switchActive = false;
    this.switchToSlot = null;
    this.switchSwapAtMs = 0;
    this.switchLowerMs = 0;
    this.switchRaiseMs = 0;
    this.switchFromUnarmed = false;
  }

  /** How far the gun in the hands is down, at an even pace: 0 up, 1 away. */
  private loweredAt(nowMs: number) {
    if (!this.switchActive) {
      return 0;
    }
    const toSwapMs = this.switchSwapAtMs - nowMs;
    return clamp01(
      toSwapMs > 0
        ? 1 - toSwapMs / this.switchLowerMs
        : this.switchToSlot === null
        ? 1
        : 1 + toSwapMs / this.switchRaiseMs,
    );
  }

  /**
   * Goes for a gun (null: empty hands), also in the middle of another switch:
   * the last call wins. The gun in the hands goes on from where it is, so one
   * that was only on its way down is back as fast as it left. False if there is
   * nothing to do.
   */
  private beginSwitchToSlot(slotId: WeaponSlotId | null, nowMs: number) {
    this.applyPendingSwitch(nowMs);

    const wanted = slotId ? this.getSlotById(slotId) : null;
    if (wanted && (!wanted.hasWeapon || !wanted.weaponId)) {
      return false;
    }
    const shown = this.resolveRaisedSlotState() ? this.raisedSlot : null;
    // Empty hands keep the gun they put away as the active one.
    this.activeSlot = slotId ?? shown ?? this.activeSlot;
    if (slotId === (this.switchActive ? this.switchToSlot : shown)) {
      return false;
    }

    const lowered = this.loweredAt(nowMs);
    if (!this.switchActive) {
      this.switchFromUnarmed = shown === null;
    }
    if (shown === slotId) {
      // On its way down: the same way back up.
      this.switchRaiseMs = this.switchLowerMs;
      this.switchSwapAtMs = nowMs - (1 - lowered) * this.switchRaiseMs;
    } else {
      const drawMs = wanted?.weaponId ? getWeapon(wanted.weaponId).equipMs : 0;
      // From gun to gun, half of the time is the way down and half the way up.
      this.switchLowerMs = !shown
        ? 0
        : wanted
        ? (WEAPON_HOLSTER_DURATION_MS + drawMs) / 2
        : WEAPON_HOLSTER_DURATION_MS;
      this.switchRaiseMs = shown && wanted ? this.switchLowerMs : drawMs;
      this.switchSwapAtMs = nowMs + (1 - lowered) * this.switchLowerMs;
    }
    this.switchActive = true;
    this.switchToSlot = slotId;

    if (shown && this.rechamberUntilMs > nowMs) {
      // After the last shot the reload works the bolt, and it starts anew.
      if (this.getSlotById(shown).magAmmo > 0) {
        this.cutBolt = {
          slot: shown,
          doneMs: nowMs - this.rechamberStartedAtMs,
          durationMs: this.rechamberUntilMs - this.rechamberStartedAtMs,
        };
      }
      this.clearRechamber();
    }
    this.cancelReload();
    this.burstRemaining = 0;
    this.triggerPressPending = false;
    this.dryFireRunOutAtMs = null;
    this.applyPendingSwitch(nowMs);
    return true;
  }

  private applyPendingSwitch(nowMs: number) {
    if (!this.switchActive || nowMs < this.switchSwapAtMs) {
      return;
    }
    if (this.raisedSlot !== this.switchToSlot) {
      this.raisedSlot = this.switchToSlot;
      this.shotIndex = 0;
    }
    if (this.isSwitching(nowMs)) {
      return;
    }
    this.clearSwitchState();
    const { cutBolt } = this;
    if (cutBolt && cutBolt.slot === this.raisedSlot) {
      this.rechamberStartedAtMs = nowMs - cutBolt.doneMs;
      this.rechamberUntilMs = this.rechamberStartedAtMs + cutBolt.durationMs;
      this.cutBolt = null;
    }
  }

  private applyPendingReloadCompletion(nowMs: number) {
    if (
      !this.reloadWeaponKind ||
      !this.reloadSlot ||
      nowMs < this.reloadUntilMs
    ) {
      return;
    }

    const slot = this.getSlotById(this.reloadSlot);
    if (slot.hasWeapon && slot.weaponKind === this.reloadWeaponKind) {
      const needed = Math.max(0, slot.maxMagAmmo - slot.magAmmo);
      const availableReserve = slot.infiniteReserveAmmo
        ? this.reloadAmmoToLoad
        : slot.reserveAmmo;
      const load = Math.min(needed, this.reloadAmmoToLoad, availableReserve);
      if (load > 0) {
        slot.magAmmo = Math.min(slot.maxMagAmmo, slot.magAmmo + load);
        slot.reserveAmmo = slot.infiniteReserveAmmo
          ? slot.maxReserveAmmo
          : Math.max(0, slot.reserveAmmo - load);
        this.setSlotById(this.reloadSlot, slot);
      }
    }

    this.completedReloadSerial = this.reloadSerial;
    this.cancelReload();
  }

  private resetSpray() {
    this.shotIndex = 0;
    this.burstRemaining = 0;
    this.triggerPressPending = false;
  }

  /**
   * Spray index after recovery: it decays back to zero over the gun's recovery
   * time once shots stop coming at the gun's cadence. Pure, so it can be read
   * every frame and only committed when a shot fires.
   */
  private recoveredSprayIndex(nowMs: number, definition: WeaponDefinition) {
    if (this.shotIndex <= 0) {
      return 0;
    }
    const idleMs = nowMs - this.lastShotAtMs - definition.fireIntervalMs - SPRAY_GRACE_MS;
    if (idleMs <= 0) {
      return this.shotIndex;
    }
    const remaining = 1 - idleMs / Math.max(1, definition.recoveryMs);
    return remaining <= 0 ? 0 : this.shotIndex * remaining;
  }

  private resolveSpreadDegrees(
    definition: WeaponDefinition,
    bloomIndex: number,
    aiming = this.aiming,
    planarSpeed = this.planarSpeed,
    grounded = this.grounded,
  ) {
    const profile = definition.spread;
    const bloom = Math.max(
      profile.minBloom,
      Math.min(profile.maxBloom, bloomIndex * profile.perShot),
    );
    let cone = Math.max(0, profile.base + bloom);
    if (aiming) {
      cone *= profile.adsMultiplier;
    }

    const moveT = clamp01(
      (planarSpeed - ACCURATE_SPEED) / (MOVE_REFERENCE_SPEED - ACCURATE_SPEED),
    );
    const sprintT = this.sprinting
      ? clamp01(
        (planarSpeed - MOVE_REFERENCE_SPEED) /
          (SPRINT_REFERENCE_SPEED - MOVE_REFERENCE_SPEED),
      )
      : 0;
    cone += profile.move * moveT + profile.sprint * sprintT;
    if (!grounded) {
      cone += profile.air;
    }
    if (this.crouched) {
      cone *= profile.crouchMultiplier;
    }
    return cone;
  }

  /** Largest angle the raised gun's next shot can miss the aim by, in degrees. */
  getCurrentSpreadDegrees(nowMs: number): number {
    const definition = this.resolveRaisedDefinition();
    return definition
      ? this.resolveSpreadDegrees(
        definition,
        this.recoveredSprayIndex(nowMs, definition),
      ) + pelletCone(definition)
      : 0;
  }

  /** The same for a first shot, aimed and standing still. */
  getStillAimedSpreadDegrees(): number {
    const definition = this.resolveRaisedDefinition();
    return definition
      ? this.resolveSpreadDegrees(definition, 0, true, 0, true) + pelletCone(definition)
      : 0;
  }

  private applyCone(direction: THREE.Vector3, coneDegrees: number) {
    if (coneDegrees <= 0) {
      return;
    }
    this.tempSpreadUp.set(0, 1, 0);
    this.tempSpreadRight.crossVectors(direction, this.tempSpreadUp).normalize();
    this.tempSpreadUp.crossVectors(this.tempSpreadRight, direction).normalize();
    const angle = this.random() * Math.PI * 2;
    const radius = Math.tan(coneDegrees * DEG) * Math.sqrt(this.random());
    direction
      .addScaledVector(this.tempSpreadRight, Math.cos(angle) * radius)
      .addScaledVector(this.tempSpreadUp, Math.sin(angle) * radius)
      .normalize();
  }

  private wantsToFire(definition: WeaponDefinition) {
    if (this.burstRemaining > 0) {
      return true;
    }
    if (this.triggerPressPending) {
      return true;
    }
    return definition.fireMode === 'auto' && this.triggerHeld;
  }

  update(
    _deltaSeconds: number,
    nowMs: number,
    camera: THREE.Camera,
  ): WeaponShotEvent[] {
    const shotEvents = this.resolveShots(nowMs, camera);
    // Checked after the shots, so every click gets at least one frame's
    // chance to fire, however long that frame took.
    if (
      this.triggerPressPending &&
      !this.triggerHeld &&
      nowMs - this.triggerPressedAtMs >= CLICK_BUFFER_MS
    ) {
      this.triggerPressPending = false;
    }
    return shotEvents;
  }

  private resolveShots(nowMs: number, camera: THREE.Camera): WeaponShotEvent[] {
    const shotEvents: WeaponShotEvent[] = [];
    this.dryFireEvents.length = 0;

    this.applyPendingSwitch(nowMs);
    this.applyPendingReloadCompletion(nowMs);

    const raisedSlotId = this.raisedSlot;
    const activeSlot = this.resolveRaisedSlotState();
    const definition = this.resolveRaisedDefinition();
    const reloading = this.isReloading(nowMs);

    // Dry fire: a trigger press on an empty magazine or during a reload
    // clicks once (an empty magazine still starts the reload below). An
    // automatic gun that runs dry with the trigger held clicks once too.
    const pressed = this.dryFirePressPending;
    this.dryFirePressPending = false;
    if (activeSlot && definition && !this.isSwitching(nowMs)) {
      const dry = reloading || activeSlot.magAmmo <= 0;
      // A click the buffer will turn into a shot is not a dry one.
      const readySoon = reloading && this.reloadUntilMs - nowMs < CLICK_BUFFER_MS;
      if (pressed && dry && !readySoon) {
        this.emitDryFire(nowMs, definition.id);
      }
      if (this.dryFireRunOutAtMs !== null && nowMs >= this.dryFireRunOutAtMs) {
        if (this.triggerHeld && dry) this.emitDryFire(nowMs, definition.id);
        this.dryFireRunOutAtMs = null;
      }
    }

    if (
      !reloading &&
      !this.isSwitching(nowMs) &&
      activeSlot &&
      definition &&
      activeSlot.magAmmo <= 0 &&
      (activeSlot.infiniteReserveAmmo || activeSlot.reserveAmmo > 0)
    ) {
      this.beginReload(nowMs);
      return shotEvents;
    }

    if (this.isSwitching(nowMs) || !activeSlot || !definition || !raisedSlotId || reloading) {
      return shotEvents;
    }

    if (activeSlot.magAmmo <= 0 || this.rechamberUntilMs > nowMs) {
      return shotEvents;
    }

    // Catch-up loop so high fire rates stay exact at low frame rates.
    let guard = 0;
    while (guard < 4 && this.wantsToFire(definition) && nowMs >= this.nextShotAtMs[raisedSlotId]) {
      guard += 1;
      // A gun mid-spray keeps its exact cadence, an idle one fires when it was
      // clicked, so a late click never shortens the wait for the next shot.
      const earliestMs = this.triggerPressPending && this.burstRemaining <= 0
        ? Math.max(this.nextShotAtMs[raisedSlotId], this.triggerPressedAtMs)
        : this.nextShotAtMs[raisedSlotId];
      const shotAtMs = earliestMs < nowMs - 100 ? nowMs : earliestMs;
      this.fireOnce(definition, activeSlot, camera, nowMs, shotAtMs, shotEvents);
      this.lastShotAtMs = shotAtMs;

      if (definition.fireMode === 'burst' && definition.burst) {
        if (this.burstRemaining <= 0) {
          this.burstRemaining = definition.burst.count - 1;
          this.triggerPressPending = false;
        } else {
          // A click during the burst waits for the next one.
          this.burstRemaining -= 1;
        }
        this.nextShotAtMs[raisedSlotId] = shotAtMs +
          (this.burstRemaining > 0 ? definition.burst.intervalMs : definition.fireIntervalMs);
      } else {
        this.nextShotAtMs[raisedSlotId] = shotAtMs + definition.fireIntervalMs;
        this.triggerPressPending = false;
      }

      if (definition.fireMode === 'bolt' && definition.rechamberMs) {
        this.startRechamber(nowMs, definition.rechamberMs);
      }

      this.setSlotById(raisedSlotId, activeSlot);
      if (activeSlot.magAmmo <= 0) {
        this.burstRemaining = 0;
        if (definition.fireMode === 'auto' && this.triggerHeld) {
          this.dryFireRunOutAtMs = this.nextShotAtMs[raisedSlotId];
        }
        this.beginReload(nowMs);
        break;
      }
      if (definition.fireMode === 'bolt') {
        break;
      }
    }

    return shotEvents;
  }

  private emitDryFire(nowMs: number, weaponId: WeaponId) {
    if (nowMs - this.lastDryFireAtMs < DRY_FIRE_MIN_INTERVAL_MS) {
      return;
    }
    this.lastDryFireAtMs = nowMs;
    this.dryFireEvents.push({ timestamp: nowMs, weaponId });
  }

  /** Dry-fire clicks from the last update() (at most one per trigger press). */
  getDryFireEvents(): readonly WeaponDryFireEvent[] {
    return this.dryFireEvents;
  }

  /** Serial of the last reload that ran to completion (0 if none). */
  getCompletedReloadSerial(): number {
    return this.completedReloadSerial;
  }

  private fireOnce(
    definition: WeaponDefinition,
    slot: WeaponSlotState,
    camera: THREE.Camera,
    nowMs: number,
    shotAtMs: number,
    out: WeaponShotEvent[],
  ) {
    camera.getWorldPosition(this.tempOrigin);
    camera.getWorldDirection(this.tempAim).normalize();

    this.shotIndex = this.recoveredSprayIndex(nowMs, definition);
    const shotIndex = Math.floor(this.shotIndex + 1e-6);
    const coneDegrees = this.resolveSpreadDegrees(definition, shotIndex);
    const [kickPitch, kickYaw] = resolvePatternKick(definition.pattern, shotIndex);
    // Noise grows over the pattern, so the end of a long spray is hard to hold.
    const late = definition.pattern.length > 1
      ? Math.min(1, shotIndex / (definition.pattern.length - 1))
      : 0;
    const noise = definition.patternNoise +
      ((definition.patternNoiseLate ?? definition.patternNoise) - definition.patternNoise) * late;
    const recoilScale = this.crouched ? CROUCH_RECOIL_SCALE : 1;
    const recoilPitch = (kickPitch + (this.random() - 0.5) * noise) * DEG * recoilScale;
    const recoilYaw = (kickYaw + (this.random() - 0.5) * noise) * DEG * recoilScale;
    const pellets = Math.max(1, definition.pellets ?? 1);

    for (let pellet = 0; pellet < pellets; pellet += 1) {
      this.tempDirection.copy(this.tempAim);
      this.applyCone(this.tempDirection, coneDegrees);
      if (pellets > 1) {
        this.applyCone(this.tempDirection, definition.pelletSpread ?? 0);
      }
      out.push({
        timestamp: nowMs,
        firedAtMs: shotAtMs,
        shotIndex,
        pelletIndex: pellet,
        weaponId: definition.id,
        weaponType: definition.model,
        origin: this.tempOrigin.clone(),
        direction: this.tempDirection.clone(),
        recoilPitchRadians: pellet === 0 ? recoilPitch : 0,
        recoilYawRadians: pellet === 0 ? recoilYaw : 0,
        recoveryMs: definition.recoveryMs,
        recoveryDelayMs: definition.burst
          ? definition.burst.intervalMs + 40
          : definition.fireIntervalMs + 40,
      });
    }

    this.shotIndex += 1;
    slot.magAmmo = Math.max(0, slot.magAmmo - 1);
  }

  /** Model archetype of the active gun, used for placeholder visuals, audio and camera. */
  getActiveWeapon(): WeaponKind {
    this.applyPendingSwitch(gameNow());
    return this.resolveActiveSlot().weaponKind ??
      this.slotA.weaponKind ??
      this.slotB.weaponKind ??
      'rifle';
  }

  getActiveWeaponId(): WeaponId | null {
    this.applyPendingSwitch(gameNow());
    return this.resolveActiveSlot().weaponId ??
      this.slotA.weaponId ??
      this.slotB.weaponId ??
      null;
  }

  getRaisedWeapon(): WeaponKind | null {
    this.applyPendingSwitch(gameNow());
    return this.resolveRaisedWeaponKind();
  }

  /** Slot of the gun in the hands, also during a switch (null: empty); mirrors getRaisedWeapon. */
  getRaisedSlot(): WeaponSlotId | null {
    this.applyPendingSwitch(gameNow());
    return this.resolveRaisedSlotState() ? this.raisedSlot : null;
  }

  getLoadoutState(): WeaponLoadoutState {
    this.applyPendingSwitch(gameNow());
    return {
      activeSlot: this.activeSlot,
      weaponRaised: this.isEquipped(),
      slotA: { ...this.slotA },
      slotB: { ...this.slotB },
    };
  }

  getWorldState(): WeaponWorldState {
    return {
      activeSlot: this.activeSlot,
      loadout: this.getLoadoutState(),
      reload: this.getReloadState(gameNow()),
    };
  }

  private activeWeaponChanged() {
    this.triggerHeld = false;
    this.nextShotAtMs.slotA = 0;
    this.nextShotAtMs.slotB = 0;
    this.lastShotAtMs = -Infinity;
    this.resetSpray();
    this.clearRechamber();
    this.cutBolt = null;
    // A switch under way ends here, with the gun it was going for.
    if (this.switchActive) {
      this.raisedSlot = this.switchToSlot;
    }
    if (this.raisedSlot && !this.getSlotById(this.raisedSlot).hasWeapon) {
      this.raisedSlot = null;
    }
    this.clearSwitchState();
  }

  /** Takes this gun in hand. True if that starts or changes a switch. */
  setActiveSlot(slotId: WeaponSlotId, nowMs = gameNow()): boolean {
    return this.beginSwitchToSlot(slotId, nowMs);
  }

  /** Puts the gun away. True if that starts or changes a switch. */
  unarm(nowMs: number): boolean {
    return this.beginSwitchToSlot(null, nowMs);
  }

  beginReload(nowMs: number): boolean {
    this.applyPendingReloadCompletion(nowMs);
    this.applyPendingSwitch(nowMs);

    const slotId = this.raisedSlot;
    if (this.isReloading(nowMs) || this.isSwitching(nowMs) || !slotId) {
      return false;
    }
    const slot = this.getSlotById(slotId);
    if (!slot.hasWeapon || !slot.weaponId) {
      return false;
    }

    const need = Math.max(0, slot.maxMagAmmo - slot.magAmmo);
    if (need <= 0 || (!slot.infiniteReserveAmmo && slot.reserveAmmo <= 0)) {
      return false;
    }

    this.reloadSlot = slotId;
    this.reloadWeaponKind = slot.weaponKind;
    this.reloadWeaponId = slot.weaponId;
    this.reloadEmpty = slot.magAmmo <= 0;
    this.reloadSerial += 1;
    this.reloadAmmoToLoad = slot.infiniteReserveAmmo
      ? need
      : Math.min(need, slot.reserveAmmo);
    this.reloadStartedAtMs = nowMs;
    this.reloadUntilMs = nowMs + getWeapon(slot.weaponId).reloadMs;
    this.resetSpray();
    return true;
  }

  getReloadState(nowMs: number): WeaponReloadState {
    if (this.reloadUntilMs <= nowMs || this.reloadWeaponKind === null) {
      return INACTIVE_RELOAD;
    }

    const duration = Math.max(1, this.reloadUntilMs - this.reloadStartedAtMs);
    const elapsed = Math.max(0, nowMs - this.reloadStartedAtMs);
    return {
      active: true,
      weaponKind: this.reloadWeaponKind,
      weaponId: this.reloadWeaponId,
      progress: Math.min(1, elapsed / duration),
      remainingMs: Math.max(0, this.reloadUntilMs - nowMs),
      kind: this.reloadEmpty ? 'empty' : 'tactical',
      empty: this.reloadEmpty,
      roundsToLoad: this.reloadAmmoToLoad,
      serial: this.reloadSerial,
    };
  }

  isReloading(nowMs: number) {
    return this.reloadUntilMs > nowMs;
  }

  getFireState(nowMs: number): WeaponFireState {
    const active = this.resolveRaisedSlotState();
    if (!active || !active.weaponId) {
      return { blocked: true, reason: "noWeapon" };
    }

    if (this.isSwitching(nowMs)) {
      return { blocked: true, reason: "switching" };
    }

    if (this.isReloading(nowMs)) {
      return { blocked: true, reason: "reloading" };
    }

    if (this.rechamberUntilMs > nowMs) {
      return { blocked: true, reason: "sniperRechamber" };
    }

    if (active.magAmmo <= 0) {
      return { blocked: true, reason: "empty" };
    }

    return { blocked: false, reason: "none" };
  }

  getSniperRechamberState(nowMs: number): SniperRechamberState {
    if (this.rechamberUntilMs <= nowMs) {
      return {
        active: false,
        progress: 1,
        remainingMs: 0,
      };
    }

    const duration = Math.max(1, this.rechamberUntilMs - this.rechamberStartedAtMs);
    const elapsed = Math.max(0, nowMs - this.rechamberStartedAtMs);
    return {
      active: true,
      progress: Math.min(1, elapsed / duration),
      remainingMs: Math.max(0, this.rechamberUntilMs - nowMs),
    };
  }

  /**
   * How long the bolt of the gun in the hands has been cycling: it stands still
   * during a switch that cut it and goes on from there. Infinity: not cycling.
   */
  getBoltElapsedMs(nowMs: number): number {
    if (this.cutBolt && this.cutBolt.slot === this.raisedSlot) {
      return this.cutBolt.doneMs;
    }
    return this.rechamberUntilMs > nowMs ? nowMs - this.rechamberStartedAtMs : Infinity;
  }

  getSwitchState(nowMs: number): WeaponSwitchState {
    this.applyPendingSwitch(nowMs);
    const shownSlot = this.resolveRaisedSlotState() ? this.raisedSlot : null;
    const active = this.switchActive;
    return {
      active,
      shownSlot,
      toSlot: active ? this.switchToSlot : shownSlot,
      lowered: this.loweredAt(nowMs),
      remainingMs: active
        ? Math.max(0, this.switchSwapAtMs + this.switchRaiseMs - nowMs)
        : 0,
    };
  }

  /** A gun is in the hands, also one on its way out; one drawn with empty hands counts once it is up. */
  isArmed(): boolean {
    return this.isEquipped() ||
      (this.switchActive && !this.switchFromUnarmed && this.resolveRaisedSlotState() !== null);
  }

  isEquipped(): boolean {
    this.applyPendingSwitch(gameNow());
    return !this.switchActive && this.resolveRaisedSlotState() !== null;
  }

  reset() {
    this.slotA = emptySlot();
    this.slotB = emptySlot();
    this.activeSlot = 'slotA';
    this.raisedSlot = null;

    this.triggerHeld = false;
    this.nextShotAtMs.slotA = 0;
    this.nextShotAtMs.slotB = 0;
    this.lastShotAtMs = -Infinity;
    this.resetSpray();
    this.clearRechamber();
    this.cutBolt = null;
    this.clearSwitchState();
    this.cancelReload();
    this.dryFirePressPending = false;
    this.dryFireRunOutAtMs = null;
    this.dryFireEvents.length = 0;

    this.planarSpeed = 0;
    this.sprinting = false;
    this.aiming = false;
  }
}
