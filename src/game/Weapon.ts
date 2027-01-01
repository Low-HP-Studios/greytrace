import * as THREE from 'three';
import type { RandomSource } from '../sim/contracts';
import { gameNow } from './game-clock';
import { gameRandom } from './game-random';
import {
  getWeapon,
  type WeaponDefinition,
  type WeaponId,
  type WeaponModelKind,
} from './weapons/catalog';
import { hipRingAt, pelletReach, reloadDurationMs, returnDelayMs, shotKick } from './weapons/gun-rules';
import type { RecoilKick } from './weapons/recoil-spring';
import { getPlan } from './weapons/reloads';
import { getWeaponStance, isShoulderedStance } from './weapons/stances';
import type { Plan } from './weapons/reloads/plan';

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
  /** What the shot does to the aim: once per trigger shot, so null on the other pellets. */
  kick: RecoilKick | null;
  /** The magazine is empty now: the reload works the bolt or pump, not the shot. */
  lastRound: boolean;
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

/**
 * 'empty': started with an empty magazine (needs the bolt or slide worked),
 * 'tactical': with rounds left, 'action': only the bolt or slide, after a reload
 * of an empty gun was stopped with the rounds already in.
 */
export type WeaponReloadKind = 'empty' | 'tactical' | 'action';

/** What the gun in a slot needs before it can fire; `open`: its bolt already stands open. */
export type WeaponNeed = Readonly<{ kind: 'empty' | 'action'; open: boolean }>;
/** Asked for every frame, so the four there are are made once. */
const NEEDS: Record<WeaponNeed['kind'], { open: WeaponNeed; closed: WeaponNeed }> = {
  empty: { open: { kind: 'empty', open: true }, closed: { kind: 'empty', open: false } },
  action: { open: { kind: 'action', open: true }, closed: { kind: 'action', open: false } },
};

export type WeaponReloadState = {
  active: boolean;
  weaponKind: WeaponKind | null;
  weaponId: WeaponId | null;
  /** 0-1 of the reload's plan (weapons/reloads). */
  progress: number;
  remainingMs: number;
  kind: WeaponReloadKind;
  /** The gun was empty: 'empty' or 'action'. */
  empty: boolean;
  /** Rounds this reload loads (the Breach loads shell by shell). */
  roundsToLoad: number;
  /** The time of the whole reload, also for an 'action', which takes only the end of it. */
  wholeMs: number;
  /** The bolt already stood open when it began. */
  open: boolean;
  /** Left out of the reload's plan, because a click stopped it (null: nothing). */
  skip: { from: number; to: number } | null;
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
  /** How long the way down takes, and the way up of the next gun. */
  lowerMs: number;
  raiseMs: number;
};

/**
 * A switch is as long as his hand needs for it, seen from outside: with the gun to its place on the back or on the
 * thigh and off it, then to the next one. Before his own eyes it takes the same time, so neither view has an advantage.
 * `reach` comes on top of the gun's own `equipMs`: the way of the hand to it.
 */
const HAND_MS = {
  back: { away: 240, reach: 90 },
  thigh: { away: 180, reach: 40 },
} as const;
/** Straight from one gun to the next the hand has no way back to the front: so much less for the second (ms). */
const STRAIGHT_ON_MS = 60;
const handMs = (id: WeaponId) => HAND_MS[isShoulderedStance(getWeaponStance(id)) ? 'back' : 'thigh'];
/** From the gun's place on the body into both hands, until it can fire. */
export const getDrawMs = (id: WeaponId): number => getWeapon(id).equipMs + handMs(id).reach;
/** Out of the hands to its place on the body. */
export const getAwayMs = (id: WeaponId): number => handMs(id).away;
/** From one gun to the next, or to or from empty hands (null), until the next one can fire (ms). */
export const getSwitchMs = (from: WeaponId | null, to: WeaponId | null): number =>
  (from ? getAwayMs(from) : 0) + (to ? getDrawMs(to) : 0) - (from && to ? STRAIGHT_ON_MS : 0);
/** In each of the two this much of the time, at the holster's end, the hand is without the gun: on its way to it or off it. */
export const HAND_ALONE = 0.4;
const RESERVE_MAGAZINES = 8;
const DEG = Math.PI / 180;
/** Extra slack before recovery starts, so frame jitter never counts as a pause. */
const SPRAY_GRACE_MS = 30;
/**
 * A click this long before the gun is ready still fires as soon as it is
 * (interval, bolt, reload or draw). A trigger that stays down waits for longer.
 */
const CLICK_BUFFER_MS = 150;
/** After the last round the automatic reload waits this long, so that its hit or miss is seen. */
const LAST_ROUND_LOOK_MS = 200;
/** Dry-fire clicks are at least this far apart. */
const DRY_FIRE_MIN_INTERVAL_MS = 150;

type Reload = {
  slot: WeaponSlotId;
  weaponId: WeaponId;
  weaponKind: WeaponKind | null;
  kind: WeaponReloadKind;
  plan: Plan;
  wholeMs: number;
  startedAtMs: number;
  untilMs: number;
  /** Rounds it loads, and how often some of them have counted already. */
  rounds: number;
  seated: number;
  open: boolean;
  /** Left out of the plan, because a click stopped it. */
  skip: { from: number; to: number } | null;
};

const INACTIVE_RELOAD: WeaponReloadState = Object.freeze({
  active: false,
  weaponKind: null,
  weaponId: null,
  progress: 1,
  remainingMs: 0,
  kind: 'tactical',
  empty: false,
  roundsToLoad: 0,
  wholeMs: 0,
  open: false,
  skip: null,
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

const NO_PELLETS: readonly (readonly [number, number])[] = [[0, 0]];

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

  private reload: Reload | null = null;
  /** The last round is fired: also with new ones in, the gun needs its bolt, slide or pump worked before it fires. */
  private actionLeft: Record<WeaponSlotId, boolean> = { slotA: false, slotB: false };
  /** A reload that was stopped had opened the bolt. */
  private leftOpen: Record<WeaponSlotId, boolean> = { slotA: false, slotB: false };
  private reloadSerial = 0;
  private completedReloadSerial = 0;
  private autoReloadAtMs = 0;
  /** The left hand is off the gun until then, at a punch: no reload before it is back. */
  private handBackAtMs = -Infinity;
  /** A reload was cut for it, or asked for meanwhile: it starts as soon as the hand is back. */
  private reloadWaits = false;

  /** The press that is still down stopped a reload: let go, it is no shot. */
  private pressStoppedReload = false;
  private dryFirePressPending = false;
  /** An automatic gun ran dry with the trigger held: click once at this time. */
  private dryFireRunOutAtMs: number | null = null;
  private lastDryFireAtMs = -Infinity;
  private dryFireEvents: WeaponDryFireEvent[] = [];

  /** How far the sight is up: 0 at the hip, exactly 1 when it is in place. */
  private raised = 0;

  private tempOrigin = new THREE.Vector3();
  private tempAim = new THREE.Vector3();
  private tempDirection = new THREE.Vector3();
  private tempRight = new THREE.Vector3();
  private tempUp = new THREE.Vector3();

  /** `random` decides where in the ring a hip shot lands. */
  constructor(private readonly random: RandomSource = gameRandom) {}

  /**
   * The trigger went down. Called from the input event, not the frame, so a
   * click that is over before the next frame still fires its shot.
   */
  pressTrigger(nowMs: number) {
    this.triggerHeld = true;
    this.triggerPressPending = true;
    this.triggerPressedAtMs = nowMs;
    // The Breach is loaded shell by shell: a click ends that and does not click
    // dry. One that comes after it is a click like any other.
    const stoppable = this.isReloading(nowMs) && this.reload?.plan.stop && !this.reload.skip;
    this.dryFirePressPending = !stoppable;
    this.pressStoppedReload = stoppable ? this.stopReload(nowMs) : false;
  }

  /** The trigger went up. A click still waiting for the gun stays buffered. */
  releaseTrigger() {
    this.triggerHeld = false;
    if (this.pressStoppedReload) {
      this.pressStoppedReload = false;
      this.triggerPressPending = false;
    }
    this.dryFireRunOutAtMs = null;
  }

  /** Lets go of the trigger and forgets a waiting click (pause, lost pointer). */
  cancelTrigger() {
    this.releaseTrigger();
    this.triggerPressPending = false;
    this.dryFirePressPending = false;
  }

  /**
   * The left hand leaves the gun for a punch. It fires again from `fireAtMs` on, and a click up to
   * then waits like any early one. A reload is cut as by a switch, what was in stays in, and starts
   * again by itself at `backAtMs`. True if one was cut.
   */
  lendLeftHand(fireAtMs: number, backAtMs: number, nowMs: number): boolean {
    this.stepReload(nowMs);
    this.applyPendingSwitch(nowMs);
    const slotId = this.raisedSlot;
    if (!slotId) {
      return false;
    }
    const cut = this.reload !== null;
    this.cancelReload();
    this.reloadWaits ||= cut;
    this.handBackAtMs = backAtMs;
    this.burstRemaining = 0;
    this.dryFireRunOutAtMs = null;
    this.nextShotAtMs[slotId] = Math.max(this.nextShotAtMs[slotId], fireAtMs);
    return cut;
  }

  /** `raised`: `PlayerControllerApi.getAdsLerp`. Shots are exact at 1, not before. */
  setAiming(raised: number) {
    this.raised = raised;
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
   * its own time (`getDrawMs`). Also in the middle of a switch. True if anything changed.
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
      this.switchRaiseMs = getDrawMs(id) - (this.switchLowerMs > 0 ? STRAIGHT_ON_MS : 0);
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

  /** The switch under way is over at once. */
  finishSwitch(nowMs: number) {
    if (!this.switchActive) return;
    this.switchSwapAtMs = nowMs - this.switchRaiseMs;
    this.applyPendingSwitch(nowMs);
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
    this.switchRaiseMs = weaponId ? getDrawMs(weaponId) : 0;
    this.clearRechamber();
    this.cancelReload();
    this.takeHandBack();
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
    this.actionLeft[slotId] = false;
    this.leftOpen[slotId] = false;
    if (this.reload?.slot === slotId) {
      this.cancelReload();
    }
  }

  /**
   * The tuning menu can change a magazine while it is in use: the rounds that
   * were fired stay fired, but at least one is left if there was one.
   */
  private followMagazine(slot: WeaponSlotState) {
    if (!slot.weaponId) return;
    const { magazine } = getWeapon(slot.weaponId);
    if (magazine === slot.maxMagAmmo) return;
    slot.magAmmo = Math.max(Math.min(1, slot.magAmmo), slot.magAmmo + magazine - slot.maxMagAmmo);
    slot.maxMagAmmo = slot.packAmmo = magazine;
    slot.maxReserveAmmo = magazine * RESERVE_MAGAZINES;
    slot.reserveAmmo = Math.min(slot.reserveAmmo, slot.maxReserveAmmo);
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

  private startRechamber(shotAtMs: number, durationMs: number) {
    this.rechamberStartedAtMs = shotAtMs;
    this.rechamberUntilMs = shotAtMs + durationMs;
  }

  private cancelReload() {
    this.reload = null;
  }

  /** Another gun knows nothing of the punch. */
  private takeHandBack() {
    this.handBackAtMs = -Infinity;
    this.reloadWaits = false;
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
      const held = shown ? this.getSlotById(shown).weaponId : null;
      this.switchLowerMs = held ? getAwayMs(held) : 0;
      this.switchRaiseMs = getSwitchMs(held, wanted?.weaponId ?? null) - this.switchLowerMs;
      this.switchSwapAtMs = nowMs + (1 - lowered) * this.switchLowerMs;
    }
    this.switchActive = true;
    this.switchToSlot = slotId;

    if (shown && this.rechamberUntilMs > nowMs) {
      this.cutBolt = {
        slot: shown,
        doneMs: nowMs - this.rechamberStartedAtMs,
        durationMs: this.rechamberUntilMs - this.rechamberStartedAtMs,
      };
      this.clearRechamber();
    }
    this.cancelReload();
    this.takeHandBack();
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

  /** 0-1 of the reload's plan, past the part a click left out. */
  private planProgress({ plan, startedAtMs, skip }: Reload, nowMs: number) {
    const t = clamp01((nowMs - startedAtMs) / Math.max(1, plan.ms));
    return skip && t > skip.from ? Math.min(1, t + skip.to - skip.from) : t;
  }

  /** The rounds count as they go in; at the end the gun is ready. */
  private stepReload(nowMs: number) {
    const { reload } = this;
    if (!reload) {
      return;
    }
    const t = nowMs >= reload.untilMs ? 1 : this.planProgress(reload, nowMs);
    const { seats, opensAt, workedAt } = reload.plan;
    while (reload.kind !== 'action' && reload.seated < seats.length && t >= seats[reload.seated]) {
      const seat = seats[reload.seated];
      reload.seated += 1;
      if (reload.skip && seat > reload.skip.from && seat < reload.skip.to) continue;
      this.loadRounds(reload.slot, seats.length > 1 ? 1 : reload.rounds);
    }
    if (opensAt !== null && t >= opensAt) {
      this.leftOpen[reload.slot] = true;
    }
    if (workedAt !== null && t >= workedAt) {
      this.actionLeft[reload.slot] = false;
      this.leftOpen[reload.slot] = false;
    }
    if (nowMs < reload.untilMs) {
      return;
    }
    this.actionLeft[reload.slot] = false;
    this.leftOpen[reload.slot] = false;
    this.completedReloadSerial = this.reloadSerial;
    this.cancelReload();
  }

  private loadRounds(slotId: WeaponSlotId, rounds: number) {
    const slot = this.getSlotById(slotId);
    const needed = Math.max(0, slot.maxMagAmmo - slot.magAmmo);
    const load = Math.min(needed, rounds, slot.infiniteReserveAmmo ? rounds : slot.reserveAmmo);
    if (load <= 0) {
      return;
    }
    slot.magAmmo += load;
    slot.reserveAmmo = slot.infiniteReserveAmmo ? slot.maxReserveAmmo : slot.reserveAmmo - load;
    this.setSlotById(slotId, slot);
  }

  /** Ends the running reload after the shell in the hand. False if there is nothing to leave out. */
  private stopReload(nowMs: number): boolean {
    this.stepReload(nowMs);
    const { reload } = this;
    if (!reload?.plan.stop) {
      return false;
    }
    const { stop } = reload.plan;
    const t = this.planProgress(reload, nowMs);
    const index = stop.after.findIndex((moment) => moment >= t);
    const from = stop.after[index];
    const to = stop.to[index];
    if (index < 0 || from >= to) {
      return false;
    }
    reload.skip = { from, to };
    reload.untilMs -= (to - from) * reload.plan.ms;
    return true;
  }

  private resetSpray() {
    this.shotIndex = 0;
    this.burstRemaining = 0;
    this.triggerPressPending = false;
  }

  /**
   * Spray index after a pause: it goes back to zero with the aim, over the
   * gun's return time, once shots stop coming at the gun's cadence. Pure, so it
   * can be read every frame and only committed when a shot fires.
   */
  private recoveredSprayIndex(nowMs: number, definition: WeaponDefinition) {
    if (this.shotIndex <= 0) {
      return 0;
    }
    // A return that waits longer than the usual 40 ms holds the path as well.
    const graceMs = Math.max(SPRAY_GRACE_MS, returnDelayMs(definition) - definition.fireIntervalMs - 10);
    const idleMs = nowMs - this.lastShotAtMs - definition.fireIntervalMs - graceMs;
    if (idleMs <= 0) {
      return this.shotIndex;
    }
    const remaining = 1 - idleMs / Math.max(1, definition.returnMs);
    return remaining <= 0 ? 0 : this.shotIndex * remaining;
  }

  /** The gun in the hands, also on its way down or up; null: none. */
  getRaisedWeaponId(): WeaponId | null {
    return this.resolveRaisedSlotState()?.weaponId ?? null;
  }

  /** Every shot of the raised gun lands inside this angle of the aim, in degrees. */
  getCurrentSpreadDegrees(nowMs: number): number {
    const definition = this.resolveRaisedDefinition();
    return definition
      ? this.hipSpread(definition, this.recoveredSprayIndex(nowMs, definition)) + pelletReach(definition)
      : 0;
  }

  /** The hip ring, which closes as the sight comes up and is gone when it is in place. */
  private hipSpread(definition: WeaponDefinition, shotIndex: number) {
    return hipRingAt(definition, shotIndex) * (1 - this.raised);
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

    this.followMagazine(this.slotA);
    this.followMagazine(this.slotB);
    this.applyPendingSwitch(nowMs);
    this.stepReload(nowMs);
    if (this.reloadWaits && nowMs >= this.handBackAtMs) {
      this.reloadWaits = false;
      this.beginReload(nowMs);
    }

    const raisedSlotId = this.raisedSlot;
    const activeSlot = this.resolveRaisedSlotState();
    const definition = this.resolveRaisedDefinition();
    const reloading = this.isReloading(nowMs);
    const empty = !activeSlot || !raisedSlotId || activeSlot.magAmmo <= 0 || this.actionLeft[raisedSlotId];

    // Dry fire: a trigger press on an empty magazine or during a reload
    // clicks once (an empty magazine still starts the reload below). An
    // automatic gun that runs dry with the trigger held clicks once too.
    const pressed = this.dryFirePressPending;
    this.dryFirePressPending = false;
    if (activeSlot && definition && !this.isSwitching(nowMs)) {
      const dry = reloading || empty;
      // A click the buffer will turn into a shot is not a dry one.
      const readySoon = this.reload !== null && this.reload.untilMs - nowMs < CLICK_BUFFER_MS;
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
      empty &&
      nowMs >= this.autoReloadAtMs &&
      nowMs >= this.handBackAtMs &&
      (activeSlot.magAmmo > 0 || activeSlot.infiniteReserveAmmo || activeSlot.reserveAmmo > 0)
    ) {
      this.beginReload(nowMs);
      return shotEvents;
    }

    if (this.isSwitching(nowMs) || !activeSlot || !definition || !raisedSlotId || reloading) {
      return shotEvents;
    }

    if (empty || this.rechamberUntilMs > nowMs) {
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

      // After the last round the reload works the bolt.
      if (definition.fireMode === 'bolt' && activeSlot.magAmmo > 0) {
        this.startRechamber(shotAtMs, definition.fireIntervalMs);
      }

      this.setSlotById(raisedSlotId, activeSlot);
      if (activeSlot.magAmmo <= 0) {
        this.burstRemaining = 0;
        if (definition.fireMode === 'auto' && this.triggerHeld) {
          this.dryFireRunOutAtMs = this.nextShotAtMs[raisedSlotId];
        }
        this.actionLeft[raisedSlotId] = true;
        this.leftOpen[raisedSlotId] = false;
        this.autoReloadAtMs = shotAtMs + LAST_ROUND_LOOK_MS;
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

    this.tempRight.setFromMatrixColumn(camera.matrixWorld, 0);
    this.tempUp.setFromMatrixColumn(camera.matrixWorld, 1);

    this.shotIndex = this.recoveredSprayIndex(shotAtMs, definition);
    const shotIndex = Math.floor(this.shotIndex + 1e-6);
    const kick = shotKick(definition, shotIndex);

    // Spread evenly over the ring.
    let ringRight = 0;
    let ringUp = 0;
    const spread = this.hipSpread(definition, shotIndex);
    if (spread > 0) {
      const angle = this.random() * Math.PI * 2;
      const radius = Math.tan(spread * DEG) * Math.sqrt(this.random());
      ringRight = Math.cos(angle) * radius;
      ringUp = Math.sin(angle) * radius;
    }

    slot.magAmmo = Math.max(0, slot.magAmmo - 1);
    const pellets = definition.pellets ?? NO_PELLETS;
    for (let pellet = 0; pellet < pellets.length; pellet += 1) {
      const [right, up] = pellets[pellet];
      this.tempDirection.copy(this.tempAim)
        .addScaledVector(this.tempRight, ringRight + Math.tan(right * DEG))
        .addScaledVector(this.tempUp, ringUp + Math.tan(up * DEG))
        .normalize();
      out.push({
        timestamp: nowMs,
        firedAtMs: shotAtMs,
        shotIndex,
        pelletIndex: pellet,
        weaponId: definition.id,
        weaponType: definition.model,
        origin: this.tempOrigin.clone(),
        direction: this.tempDirection.clone(),
        kick: pellet === 0 ? kick : null,
        lastRound: slot.magAmmo === 0,
      });
    }

    this.shotIndex += 1;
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
    this.takeHandBack();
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
    this.stepReload(nowMs);
    this.applyPendingSwitch(nowMs);

    const slotId = this.raisedSlot;
    if (this.isReloading(nowMs) || this.isSwitching(nowMs) || !slotId) {
      return false;
    }
    const slot = this.getSlotById(slotId);
    if (!slot.hasWeapon || !slot.weaponId) {
      return false;
    }

    const missing = Math.max(0, slot.maxMagAmmo - slot.magAmmo);
    const need = this.getNeed(slotId);
    if (need?.kind !== 'action' && (missing <= 0 || (!slot.infiniteReserveAmmo && slot.reserveAmmo <= 0))) {
      return false;
    }
    // After the question whether there is anything to load, or R with a full magazine would keep the sight down for nothing.
    if (nowMs < this.handBackAtMs) {
      this.reloadWaits = true;
      return false;
    }

    const kind = need?.kind ?? 'tactical';
    // What is left of a stopped reload takes as long as in a whole one.
    const rounds = kind === 'action'
      ? slot.maxMagAmmo
      : slot.infiniteReserveAmmo
      ? missing
      : Math.min(missing, slot.reserveAmmo);
    const wholeMs = reloadDurationMs(getWeapon(slot.weaponId), rounds);
    const open = need?.open ?? false;
    const plan = getPlan(slot.weaponId, kind, { ms: wholeMs, rounds, open });
    this.reloadSerial += 1;
    this.reload = {
      slot: slotId,
      weaponId: slot.weaponId,
      weaponKind: slot.weaponKind,
      kind,
      plan,
      wholeMs,
      startedAtMs: nowMs,
      untilMs: nowMs + plan.ms,
      rounds,
      seated: 0,
      open,
      skip: null,
    };
    this.resetSpray();
    return true;
  }

  /** What the gun in this slot needs before it can fire, also how it is left if its reload is stopped now. Null: nothing. */
  getNeed(slotId: WeaponSlotId): WeaponNeed | null {
    const { weaponId, magAmmo } = this.getSlotById(slotId);
    if (!weaponId || (magAmmo > 0 && !this.actionLeft[slotId])) {
      return null;
    }
    return NEEDS[magAmmo > 0 ? 'action' : 'empty'][this.leftOpen[slotId] ? 'open' : 'closed'];
  }

  getReloadState(nowMs: number): WeaponReloadState {
    this.stepReload(nowMs);
    const { reload } = this;
    if (!reload) {
      return INACTIVE_RELOAD;
    }
    return {
      active: true,
      weaponKind: reload.weaponKind,
      weaponId: reload.weaponId,
      progress: this.planProgress(reload, nowMs),
      remainingMs: reload.untilMs - nowMs,
      kind: reload.kind,
      empty: reload.kind !== 'tactical',
      roundsToLoad: reload.rounds,
      wholeMs: reload.wholeMs,
      open: reload.open,
      skip: reload.skip,
      serial: this.reloadSerial,
    };
  }

  isReloading(nowMs: number) {
    return this.reload !== null && this.reload.untilMs > nowMs;
  }

  /** A reload that starts by itself once the left hand is back. */
  isReloadWaiting(): boolean {
    return this.reloadWaits;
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

    if (active.magAmmo <= 0 || (this.raisedSlot && this.actionLeft[this.raisedSlot])) {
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
      lowerMs: active ? this.switchLowerMs : 0,
      raiseMs: active ? this.switchRaiseMs : 0,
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
    this.takeHandBack();
    this.actionLeft = { slotA: false, slotB: false };
    this.leftOpen = { slotA: false, slotB: false };
    this.pressStoppedReload = false;
    this.dryFirePressPending = false;
    this.dryFireRunOutAtMs = null;
    this.dryFireEvents.length = 0;

    this.autoReloadAtMs = 0;
    this.raised = 0;
  }
}
