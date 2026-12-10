import * as THREE from "three";
import {
  BOLT_AFTER_SHOT_S,
  CYLINDER_AFTER_SHOT_S,
  PUMP_AFTER_SHOT_S,
} from "../audio/gun-sounds";
import type { WeaponShotEvent } from "../Weapon";
import { getWeapon, type WeaponDefinition, type WeaponId } from "./catalog";

/**
 * Moving parts of the held gun: trigger, bolt or slide, pump, revolver
 * cylinder and hammer, and a magazine drop during reloads. Each part's rest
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
  /** Whether part_mag drops out during a reload (not for the Breach's loose shell). */
  magDrops: boolean;
};

const DEFAULT_PROFILE: GunPartProfile = {
  boltTravel: 0.03,
  pumpTravel: 0,
  chambers: 6,
  magDrops: true,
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
  lancer: { boltTravel: 0.028 },
  // Feed port 110-170 mm.
  grinder: { boltTravel: 0.045 },
  // Pistol slides: ejection window about 36 mm.
  wren: { boltTravel: 0.024 },
  hornet: { boltTravel: 0.024 },
  // Bolt actions: the bolt face clears the port (96-172 / 104-170 mm).
  kestrel: { boltTravel: 0.06 },
  pike: { boltTravel: 0.055 },
  breach: { pumpTravel: 0.07, magDrops: false },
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

/** Reload magazine drop, as shares of the reload. */
const MAG_DROP_M = 0.25;
const MAG_OUT_FROM = 0.06;
const MAG_OUT_TO = 0.22;
const MAG_IN_FROM = 0.5;
const MAG_IN_TO = 0.72;

type PartRest = {
  node: THREE.Object3D;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
};

/** What the animator reads from a shot event (the review page fakes these). */
export type GunPartShot = Pick<WeaponShotEvent, "timestamp" | "pelletIndex" | "weaponId">;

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
  private cylinderSteps = 0;
  private hammerAtShot = 0;
  private hammerCock = 0;

  private switchTo(parts: GunParts | null) {
    if (this.parts === parts) return;
    if (this.parts) resetGunParts(this.parts);
    this.parts = parts;
    this.lastShotMs = -Infinity;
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
   * `reloadProgress` is 0-1 during a reload of this gun, else null.
   */
  update(
    parts: GunParts | null,
    nowMs: number,
    shots: readonly GunPartShot[],
    triggerHeld: boolean,
    reloadProgress: number | null,
  ) {
    this.switchTo(parts);
    if (!parts) return;

    for (const shot of shots) {
      if (shot.pelletIndex !== 0 || shot.weaponId !== parts.id) continue;
      if (Number.isFinite(this.lastShotMs)) this.cylinderSteps = (this.cylinderSteps + 1) % parts.profile.chambers;
      this.hammerAtShot = this.hammerCock;
      this.lastShotMs = shot.timestamp;
    }
    if (!Number.isFinite(this.lastShotMs) && reloadProgress === null) {
      resetGunParts(parts);
      return;
    }
    parts.posed = true;

    const { definition, profile } = parts;
    const since = nowMs - this.lastShotMs;

    // Trigger: held back through an automatic string, a short pull otherwise.
    const autoHeld = definition.fireMode === "auto" &&
      triggerHeld &&
      since < definition.fireIntervalMs * 1.5 + 30;
    const pull = autoHeld || since < TRIGGER_HOLD_MS
      ? 1
      : 1 - easeOut(span(since, TRIGGER_HOLD_MS, TRIGGER_HOLD_MS + TRIGGER_RETURN_MS));
    rotateAbout(parts.trigger, X_AXIS, pull * TRIGGER_PULL_RAD);

    // Bolt or slide.
    if (parts.bolt) {
      let back: number;
      if (parts.id === "kestrel") {
        back = stroke(since, KESTREL_BOLT);
      } else if (parts.id === "pike" || definition.fireMode === "bolt") {
        back = stroke(since, PIKE_BOLT);
      } else {
        const intervalMs = definition.burst ? definition.burst.intervalMs : definition.fireIntervalMs;
        back = recoilCycle(since, Math.min(BOLT_CYCLE_MAX_MS, intervalMs * BOLT_CYCLE_FRACTION));
      }
      slideBack(parts.bolt, back * profile.boltTravel);
    }

    // Pump: racked after each shot.
    if (parts.pump) slideBack(parts.pump, stroke(since, BREACH_PUMP) * profile.pumpTravel);

    // Revolver: the cylinder turns one chamber and the hammer cocks with it;
    // the hammer falls on the next shot.
    const turn = Number.isFinite(this.lastShotMs)
      ? easeInOut(span(since, CYLINDER_TURN_FROM_MS, CYLINDER_TURN_TO_MS))
      : 0;
    if (parts.cylinder) {
      const step = (Math.PI * 2) / profile.chambers;
      rotateAbout(parts.cylinder, Z_AXIS, (this.cylinderSteps + turn) * step);
    }
    if (parts.hammer) {
      if (Number.isFinite(this.lastShotMs)) {
        this.hammerCock = since < CYLINDER_TURN_FROM_MS
          ? this.hammerAtShot * (1 - span(since, 0, HAMMER_FALL_MS))
          : turn;
      }
      rotateAbout(parts.hammer, X_AXIS, this.hammerCock * HAMMER_COCK_RAD);
    }

    // Magazine: drops out, then the fresh one comes up from below.
    if (parts.mag && profile.magDrops) {
      let drop = 0;
      if (reloadProgress !== null) {
        drop = reloadProgress < MAG_IN_FROM
          ? easeIn(span(reloadProgress, MAG_OUT_FROM, MAG_OUT_TO))
          : 1 - easeOut(span(reloadProgress, MAG_IN_FROM, MAG_IN_TO));
      }
      const mag = parts.mag;
      mag.node.position.copy(mag.position);
      mag.node.position.y -= drop * MAG_DROP_M;
      // Fully out: hidden by scale (visibility belongs to the scope mask).
      if (drop >= 1) mag.node.scale.setScalar(1e-4);
      else mag.node.scale.copy(mag.scale);
    }
  }
}
