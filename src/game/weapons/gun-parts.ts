import * as THREE from "three";
import {
  BOLT_AFTER_SHOT_S,
  CYLINDER_AFTER_SHOT_S,
  PUMP_AFTER_SHOT_S,
} from "../audio/gun-sounds";
import type { WeaponDryFireEvent, WeaponShotEvent } from "../Weapon";
import { getWeapon, type WeaponDefinition, type WeaponId } from "./catalog";
import { createGunReloadRig, type GunReloadRig, type ReloadFrame } from "./reload-choreography";

/**
 * Moving parts of the held gun: trigger, bolt or slide, pump, revolver
 * cylinder, crane and hammer, top cover, and the magazine. During a reload
 * the parts follow the reload choreography (reload-choreography.ts). Each part's rest
 * transform is stored once and every pose is relative to it.
 *
 * Axes are the gun's GLB frame (scripts/blender/make_review_guns.py): barrel
 * +Z, top +Y, each part's origin on its hinge or slide point. So "back" is -Z,
 * and a rotation about +X by a positive angle swings the part's lower end back
 * and its upper end forward.
 */

/** Per-gun travel, read off each model's ports and slots in the generator. */
type GunPartProfile = {
  /** How far the bolt or slide comes back, metres (about 70% of what the port shows). */
  boltTravel: number;
  /** Pump stroke, metres. */
  pumpTravel: number;
  /** Revolver chambers: the cylinder turns 1/n per shot. */
  chambers: number;
  /** The slide (part_bolt) locks back on an empty magazine (pistols). */
  slideLocks: boolean;
};

const DEFAULT_PROFILE: GunPartProfile = {
  boltTravel: 0.03,
  pumpTravel: 0,
  chambers: 6,
  slideLocks: false,
};

const GUN_PART_PROFILES: Partial<Record<WeaponId, Partial<GunPartProfile>>> = {
  // Ejection port 96-166 mm, carrier 64-178 mm.
  forge: { boltTravel: 0.045 },
  // Charging slot 90-150 mm, knob at 142: about 47 mm free.
  viper: { boltTravel: 0.032 },
  hush: { boltTravel: 0.032 },
  // Port 112-172 mm, charging slot 100-190 mm.
  tally: { boltTravel: 0.045 },
  // Rear port -182 to -118 mm, filled by the bolt.
  arc: { boltTravel: 0.045 },
  // Port 18-58 mm, knob slot 8-66 mm.
  lancer: { boltTravel: 0.028, slideLocks: true },
  // Feed port 110-170 mm.
  grinder: { boltTravel: 0.045 },
  // Pistol slides: ejection window about 36 mm.
  wren: { boltTravel: 0.024, slideLocks: true },
  hornet: { boltTravel: 0.024, slideLocks: true },
  // Bolt actions: the bolt face clears the port (96-172 / 104-170 mm).
  kestrel: { boltTravel: 0.06 },
  pike: { boltTravel: 0.055 },
  breach: { pumpTravel: 0.07 },
  // Six chambers (bores at 60 * k + 60 degrees).
  anvil: { chambers: 6 },
};

/** Trigger pull, radians about +X (the blade swings back). */
const TRIGGER_PULL_RAD = THREE.MathUtils.degToRad(14);
/** A semi or burst trigger stays pulled this long after a shot, then returns. */
const TRIGGER_HOLD_MS = 45;
const TRIGGER_RETURN_MS = 90;
/** Revolver hammer cocked angle: negative about +X swings the spur back. */
const HAMMER_COCK_RAD = THREE.MathUtils.degToRad(-42);
const HAMMER_FALL_MS = 14;

/** Auto/semi/burst bolt or slide: one cycle fits the fire interval, at most this long. */
const BOLT_CYCLE_MAX_MS = 100;
const BOLT_CYCLE_FRACTION = 0.85;
/** Share of the cycle spent going back (fast); the rest returns. */
const BOLT_BACK_SHARE = 0.35;

/**
 * Action timings, ms after the shot, laid over the sounds (gun-sounds.ts and
 * public/assets/audio/weapons/<id>/): each sound starts at its *_AFTER_SHOT
 * delay, and the offsets below follow the loud clacks inside the files.
 */
type StrokeTiming = { backFrom: number; backTo: number; forwardFrom: number; forwardTo: number };
const BOLT_MS = BOLT_AFTER_SHOT_S * 1000;
const PUMP_MS = PUMP_AFTER_SHOT_S * 1000;
const CYLINDER_MS = CYLINDER_AFTER_SHOT_S * 1000;
/** Kestrel bolt.wav (890 ms): opens 150-210, slides back 320-440, forward 590-680, locks 770-820. */
const KESTREL_BOLT: StrokeTiming = {
  backFrom: BOLT_MS + 150,
  backTo: BOLT_MS + 440,
  forwardFrom: BOLT_MS + 590,
  forwardTo: BOLT_MS + 820,
};
/** Pike bolt.wav (430 ms), straight pull: back 60-180, forward 200-240. */
const PIKE_BOLT: StrokeTiming = {
  backFrom: BOLT_MS + 60,
  backTo: BOLT_MS + 180,
  forwardFrom: BOLT_MS + 200,
  forwardTo: BOLT_MS + 240,
};
/** Breach pump.wav (570 ms): rack back 20-120 (stop clack), forward 240-330 (lock clack). */
const BREACH_PUMP: StrokeTiming = {
  backFrom: PUMP_MS + 20,
  backTo: PUMP_MS + 120,
  forwardFrom: PUMP_MS + 240,
  forwardTo: PUMP_MS + 330,
};
/** Anvil cyl_*.wav peaks about 40 ms in: the cylinder (and hammer) finish then. */
const CYLINDER_TURN_FROM_MS = CYLINDER_MS;
const CYLINDER_TURN_TO_MS = CYLINDER_MS + 40;

/** Double-action dry fire: the hammer comes back, then falls. */
const HAMMER_DRY_COCK_MS = 55;

type PartRest = {
  node: THREE.Object3D;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
};

/** What the animator reads from a shot event (the review page fakes these). */
export type GunPartShot = Pick<WeaponShotEvent, "timestamp" | "pelletIndex" | "weaponId">;
export type GunPartDryFire = Pick<WeaponDryFireEvent, "timestamp" | "weaponId">;

export type GunParts = {
  id: WeaponId;
  definition: WeaponDefinition;
  profile: GunPartProfile;
  trigger: PartRest | null;
  bolt: PartRest | null;
  pump: PartRest | null;
  cylinder: PartRest | null;
  hammer: PartRest | null;
  mag: PartRest | null;
  /** Anvil: the empty the cylinder swings out on (part_cylinder's parent). */
  crane: PartRest | null;
  /** Grinder: the top cover, hinged at its front. */
  cover: PartRest | null;
  /** Where the left hand goes during a reload, and the reload travel. */
  reload: GunReloadRig;
  posed: boolean;
};

function restOf(root: THREE.Object3D, name: string): PartRest | null {
  const node = root.getObjectByName(name);
  if (!node) return null;
  return {
    node,
    position: node.position.clone(),
    quaternion: node.quaternion.clone(),
    scale: node.scale.clone(),
  };
}

/** Finds the moving parts of a gun instance and records their rest transforms. */
export function createGunParts(root: THREE.Object3D, id: WeaponId): GunParts {
  return {
    id,
    definition: getWeapon(id),
    profile: { ...DEFAULT_PROFILE, ...GUN_PART_PROFILES[id] },
    trigger: restOf(root, "part_trigger"),
    bolt: restOf(root, "part_bolt"),
    pump: restOf(root, "part_pump"),
    cylinder: restOf(root, "part_cylinder"),
    hammer: restOf(root, "part_hammer"),
    mag: restOf(root, "part_mag"),
    crane: restOf(root, "part_crane"),
    cover: restOf(root, "part_cover"),
    reload: createGunReloadRig(root, id),
    posed: false,
  };
}

function restore(part: PartRest | null) {
  if (!part) return;
  part.node.position.copy(part.position);
  part.node.quaternion.copy(part.quaternion);
  part.node.scale.copy(part.scale);
}

/** Puts every moving part back at rest. */
export function resetGunParts(parts: GunParts) {
  if (!parts.posed) return;
  restore(parts.trigger);
  restore(parts.bolt);
  restore(parts.pump);
  restore(parts.cylinder);
  restore(parts.hammer);
  restore(parts.mag);
  restore(parts.crane);
  restore(parts.cover);
  parts.posed = false;
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const _tempQuat = new THREE.Quaternion();

function slideBack(part: PartRest | null, metres: number) {
  if (!part) return;
  part.node.position.copy(part.position);
  part.node.position.z -= metres;
}

function rotateAbout(part: PartRest | null, axis: THREE.Vector3, radians: number) {
  if (!part) return;
  part.node.quaternion.copy(part.quaternion).multiply(_tempQuat.setFromAxisAngle(axis, radians));
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const span = (t: number, from: number, to: number) => clamp01((t - from) / Math.max(1e-3, to - from));
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeIn = (t: number) => t * t;
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));

/** 0 at rest, 1 fully back, for a timed back-hold-forward stroke. */
function stroke(sinceShotMs: number, timing: StrokeTiming) {
  if (sinceShotMs < timing.backFrom || sinceShotMs >= timing.forwardTo) return 0;
  if (sinceShotMs < timing.backTo) return easeInOut(span(sinceShotMs, timing.backFrom, timing.backTo));
  if (sinceShotMs < timing.forwardFrom) return 1;
  return 1 - easeIn(span(sinceShotMs, timing.forwardFrom, timing.forwardTo));
}

/** A stroke runs faster when the next shot would come before its end (only a tuned gun is that quick). */
const hurry = (timing: StrokeTiming, fireIntervalMs: number) => Math.max(1, timing.forwardTo / fireIntervalMs);

/** 0 at rest, 1 fully back, for a recoil-driven bolt or slide. */
function recoilCycle(sinceShotMs: number, cycleMs: number) {
  if (sinceShotMs < 0 || sinceShotMs >= cycleMs) return 0;
  const back = cycleMs * BOLT_BACK_SHARE;
  if (sinceShotMs < back) return easeOut(sinceShotMs / back);
  return 1 - easeIn((sinceShotMs - back) / (cycleMs - back));
}

/**
 * Poses the displayed gun's moving parts each frame from the weapon state.
 * Holds one gun at a time: a weapon switch or loadout change puts the last
 * gun back at rest and starts the new one clean. No allocations per frame.
 */
export class GunPartAnimator {
  private parts: GunParts | null = null;
  private lastShotMs = -Infinity;
  private lastDryFireMs = -Infinity;
  private cylinderSteps = 0;
  private hammerAtShot = 0;
  private hammerCock = 0;

  private switchTo(parts: GunParts | null) {
    if (this.parts === parts) return;
    if (this.parts) resetGunParts(this.parts);
    this.parts = parts;
    this.lastShotMs = -Infinity;
    this.lastDryFireMs = -Infinity;
    this.cylinderSteps = 0;
    this.hammerAtShot = 0;
    this.hammerCock = 0;
  }

  /** Forget the current gun and put it back at rest. */
  reset() {
    this.switchTo(null);
  }

  /**
   * `parts` is the gun in the hand (null when holstered or mid-switch to
   * none); `shots` are this frame's shot events; `triggerHeld` the fire input;
   * `reload` the reload choreography of this gun (null when it isn't
   * reloading); `dryFires` this frame's empty trigger pulls; `magEmpty` that
   * its magazine is empty (pistol slides lock back); `boltElapsedMs` how far a
   * bolt gun's cycle has come (a switch can hold it up; by default the time
   * since its shot).
   */
  update(
    parts: GunParts | null,
    nowMs: number,
    shots: readonly GunPartShot[],
    triggerHeld: boolean,
    reload: ReloadFrame | null,
    dryFires: readonly GunPartDryFire[] = [],
    magEmpty = false,
    boltElapsedMs?: number,
  ) {
    this.switchTo(parts);
    if (!parts) return;
    if (reload && (!reload.active || reload.weaponId !== parts.id)) reload = null;

    for (const shot of shots) {
      if (shot.pelletIndex !== 0 || shot.weaponId !== parts.id) continue;
      if (Number.isFinite(this.lastShotMs)) this.cylinderSteps = (this.cylinderSteps + 1) % parts.profile.chambers;
      this.hammerAtShot = this.hammerCock;
      this.lastShotMs = shot.timestamp;
    }
    for (const dry of dryFires) {
      if (dry.weaponId === parts.id) this.lastDryFireMs = dry.timestamp;
    }
    // An empty pistol is also drawn with its slide back.
    const slideLocked = magEmpty && parts.profile.slideLocks;
    if (!Number.isFinite(this.lastShotMs) && !Number.isFinite(this.lastDryFireMs) && reload === null && !slideLocked && !(boltElapsedMs! < Infinity)) {
      resetGunParts(parts);
      return;
    }
    parts.posed = true;

    const { definition, profile } = parts;
    const rig = parts.reload;
    const since = nowMs - this.lastShotMs;
    const sinceDry = nowMs - this.lastDryFireMs;

    // Trigger: held back through an automatic string, a short pull otherwise
    // (a dry fire pulls it too).
    const autoHeld = definition.fireMode === "auto" &&
      triggerHeld &&
      since < definition.fireIntervalMs * 1.5 + 30;
    const sinceTrigger = Math.min(since, sinceDry);
    const pull = autoHeld || sinceTrigger < TRIGGER_HOLD_MS
      ? 1
      : 1 - easeOut(span(sinceTrigger, TRIGGER_HOLD_MS, TRIGGER_HOLD_MS + TRIGGER_RETURN_MS));
    rotateAbout(parts.trigger, X_AXIS, pull * TRIGGER_PULL_RAD);

    // Bolt or slide.
    if (parts.bolt) {
      let back: number;
      let recoilBackMs = 0;
      if (parts.id === "kestrel" || parts.id === "pike" || definition.fireMode === "bolt") {
        const timing = parts.id === "kestrel" ? KESTREL_BOLT : PIKE_BOLT;
        back = stroke((boltElapsedMs ?? since) * hurry(timing, definition.fireIntervalMs), timing);
      } else {
        const intervalMs = definition.burst ? definition.burst.intervalMs : definition.fireIntervalMs;
        const cycleMs = Math.min(BOLT_CYCLE_MAX_MS, intervalMs * BOLT_CYCLE_FRACTION);
        back = recoilCycle(since, cycleMs);
        recoilBackMs = cycleMs * BOLT_BACK_SHARE;
      }
      if (reload) {
        // After its last shot a bolt action is worked once, by the reload. With
        // rounds left the reload leaves the bolt alone and the shot's stroke runs on.
        back = rig.style === "boltAction" && reload.empty ? reload.bolt : Math.max(back, reload.bolt);
      }
      if (slideLocked && since >= recoilBackMs) {
        // Slide lock: the slide stays back after the shot that emptied the
        // magazine. A reload works it; one cut short leaves it back again.
        back = reload ? Math.max(back, reload.bolt + reload.release) : 1;
      }
      slideBack(parts.bolt, back * profile.boltTravel);
      if (rig.boltLift > 0) rotateAbout(parts.bolt, Z_AXIS, -(reload ? reload.boltLift : 0) * rig.boltLift);
    }

    // Pump: racked after each shot; after the last one only at the end of its
    // reload, also when a switch cuts that reload short.
    if (parts.pump) {
      const pump = reload?.empty ? reload.pump : magEmpty
        ? 0
        : stroke(since * hurry(BREACH_PUMP, definition.fireIntervalMs), BREACH_PUMP);
      slideBack(parts.pump, pump * profile.pumpTravel);
    }

    // Revolver: the cylinder turns one chamber and the hammer cocks with it;
    // the hammer falls on the next shot.
    const turn = Number.isFinite(this.lastShotMs)
      ? easeInOut(span(since, CYLINDER_TURN_FROM_MS, CYLINDER_TURN_TO_MS))
      : 0;
    if (parts.cylinder) {
      const step = (Math.PI * 2) / profile.chambers;
      rotateAbout(parts.cylinder, Z_AXIS, (this.cylinderSteps + turn) * step);
    }
    // The crane swings the cylinder out to the gun's left (about the barrel axis).
    if (parts.crane) rotateAbout(parts.crane, Z_AXIS, -(reload ? reload.crane : 0) * rig.craneSwing);
    if (parts.hammer) {
      if (Number.isFinite(this.lastShotMs)) {
        this.hammerCock = since < CYLINDER_TURN_FROM_MS
          ? this.hammerAtShot * (1 - span(since, 0, HAMMER_FALL_MS))
          : turn;
      }
      if (sinceDry < since) {
        // Dry fire, double action: the hammer comes back and falls on the empty chamber, then stays down.
        this.hammerCock = sinceDry < HAMMER_DRY_COCK_MS
          ? Math.max(this.hammerCock, easeIn(sinceDry / HAMMER_DRY_COCK_MS))
          : 1 - span(sinceDry, HAMMER_DRY_COCK_MS, HAMMER_DRY_COCK_MS + HAMMER_FALL_MS);
      }
      rotateAbout(parts.hammer, X_AXIS, this.hammerCock * HAMMER_COCK_RAD);
    }

    // Top cover: its rear edge comes up on the front hinge.
    if (parts.cover) rotateAbout(parts.cover, X_AXIS, (reload ? reload.cover : 0) * rig.coverOpen);

    // Magazine (the Breach's shell, the Grinder's box): out of the well,
    // hidden in a pouch, or in the hand (weapon-stance.ts puts it there; until
    // then it waits below the well).
    if (parts.mag) {
      const mag = parts.mag;
      mag.node.position.copy(mag.position);
      mag.node.quaternion.copy(mag.quaternion);
      if (reload) mag.node.position.y -= reload.magDrop * rig.magDropM;
      // Hidden by scale (visibility belongs to the scope mask).
      if (reload?.magMode === "hidden") mag.node.scale.setScalar(1e-4);
      else mag.node.scale.copy(mag.scale);
    }
  }
}
