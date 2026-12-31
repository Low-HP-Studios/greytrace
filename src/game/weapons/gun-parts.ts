import * as THREE from "three";
import { CYLINDER_AFTER_SHOT_S, PUMP_AFTER_SHOT_S } from "../audio/gun-sounds";
import type { WeaponDryFireEvent, WeaponShotEvent } from "../Weapon";
import { getWeapon, type WeaponDefinition, type WeaponId } from "./catalog";
import { type ReloadFrame, thingOf } from "./reload-choreography";
import { createGunReloadRig, type GunReloadRig } from "./reload-rig";
import { getPlan, GUN_RELOADS } from "./reloads";
import { evalScalar, MAG, type PartPose, PARTS_AT_REST, type Plan, type PlanNeed, smooth, SPARE } from "./reloads/plan";

/**
 * Moving parts of the held gun: trigger, bolt or slide, pump, revolver
 * cylinder, crane and hammer, top cover, and loose things like the magazine.
 * During a reload the parts follow its plan (reload-choreography.ts, reloads/).
 * Each part's rest transform is stored once and every pose is relative to it.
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
  /** How far a hand pulls it back in a reload or an inspect, metres: as far as the shot does, if the gun does not say. */
  handTravel: number;
  /** Pump stroke, metres. */
  pumpTravel: number;
  /** Revolver chambers: the cylinder turns 1/n per shot. */
  chambers: number;
};

const DEFAULT_PROFILE: GunPartProfile = {
  boltTravel: 0.03,
  handTravel: 0.03,
  pumpTravel: 0,
  chambers: 6,
};

const GUN_PART_PROFILES: Partial<Record<WeaponId, Partial<GunPartProfile>>> = {
  // Ejection port 96-166 mm, carrier 64-178 mm.
  forge: { boltTravel: 0.045, handTravel: 0.07 },
  // Charging slot 90-150 mm, knob at 142: about 47 mm free.
  viper: { boltTravel: 0.032, handTravel: 0.044 },
  hush: { boltTravel: 0.032, handTravel: 0.045 },
  // Port 112-172 mm, charging slot 100-190 mm.
  tally: { boltTravel: 0.045, handTravel: 0.07 },
  // Rear port -182 to -118 mm, filled by the bolt.
  arc: { boltTravel: 0.045, handTravel: 0.06 },
  // Port 18-58 mm, knob slot 8-66 mm.
  lancer: { boltTravel: 0.028, handTravel: 0.042 },
  // Feed port 110-170 mm.
  grinder: { boltTravel: 0.045 },
  // Pistol slides: ejection window about 36 mm.
  wren: { boltTravel: 0.024 },
  hornet: { boltTravel: 0.024 },
  // Bolt actions: the bolt face clears the port (96-172 / 104-170 mm).
  kestrel: { boltTravel: 0.06 },
  pike: { boltTravel: 0.055 },
  breach: { pumpTravel: 0.064 },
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
/** The hammer is down when a quarter of the crane's way is made. */
const HAMMER_DOWN_BY = 4;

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
const PUMP_MS = PUMP_AFTER_SHOT_S * 1000;
const CYLINDER_MS = CYLINDER_AFTER_SHOT_S * 1000;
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

/** What stands open on an empty gun opens over this after its last shot, if no recoil does it. */
const LEFT_OPEN_FROM_MS = 60;
const LEFT_OPEN_TO_MS = 190;

/** Double-action dry fire: the hammer comes back, then falls. */
const HAMMER_DRY_COCK_MS = 55;

export type PartRest = {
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
  /** A handle that only a hand moves, not the recoil. */
  charge: PartRest | null;
  pump: PartRest | null;
  cylinder: PartRest | null;
  hammer: PartRest | null;
  /** Anvil: the empty the cylinder swings out on (part_cylinder's parent). */
  crane: PartRest | null;
  /** Grinder: the top cover, hinged at its front. */
  cover: PartRest | null;
  /** What the gun's plans take out, carry or bring: the magazine and its copy, a shell, a loader. */
  things: readonly PartRest[];
  /** Where the hands go during a reload, and the reload travel. */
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

/** Smaller than this a node is not there: how the models and the plans hide one. */
const HIDDEN_SCALE = 1e-4;

/** A second magazine next to the first, for a plan that shows both. Shares everything with it but its place. */
function addSpareMag(root: THREE.Object3D): THREE.Object3D | null {
  const mag = root.getObjectByName(MAG);
  if (!mag?.parent) return null;
  const spare = mag.clone(true);
  spare.traverse((node) => {
    node.name += "_spare";
  });
  mag.parent.add(spare);
  return spare;
}

const SAMPLE_NEED: PlanNeed = { ms: 2000, rounds: 1, open: false };

/** The nodes the plans of this gun move as loose things. */
function thingNodes(id: WeaponId): Set<string> {
  const nodes = new Set([MAG, SPARE]);
  for (const kind of ["empty", "tactical", "action", "inspect"] as const) {
    for (const { node } of getPlan(id, kind, SAMPLE_NEED).things) nodes.add(node);
  }
  return nodes;
}

/** Finds the moving parts of a gun instance and records their rest transforms. */
export function createGunParts(root: THREE.Object3D, id: WeaponId): GunParts {
  const spare = GUN_RELOADS[id].spareMag ? addSpareMag(root) : null;
  const reload = createGunReloadRig(root, id);
  spare?.scale.setScalar(HIDDEN_SCALE);
  const own = GUN_PART_PROFILES[id];
  const profile = { ...DEFAULT_PROFILE, ...own };
  profile.handTravel = own?.handTravel ?? profile.boltTravel;
  return {
    id,
    definition: getWeapon(id),
    profile,
    trigger: restOf(root, "part_trigger"),
    bolt: restOf(root, "part_bolt"),
    charge: restOf(root, "part_charge"),
    pump: restOf(root, "part_pump"),
    cylinder: restOf(root, "part_cylinder"),
    hammer: restOf(root, "part_hammer"),
    crane: restOf(root, "part_crane"),
    cover: restOf(root, "part_cover"),
    things: [...thingNodes(id)].flatMap((name) => restOf(root, name) ?? []),
    reload,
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
  restore(parts.charge);
  restore(parts.pump);
  restore(parts.cylinder);
  restore(parts.hammer);
  restore(parts.crane);
  restore(parts.cover);
  for (const thing of parts.things) restore(thing);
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

const _turn = new THREE.Euler();

/** Where a loose thing is on its track (the arms move one that is in a hand or thrown, weapon-stance.ts). */
export function placeOnTrack(part: PartRest, reload: ReloadFrame | null) {
  const { node, position, quaternion, scale } = part;
  const state = reload && thingOf(reload, node.name);
  node.position.copy(position);
  node.quaternion.copy(quaternion);
  node.scale.copy(scale);
  if (!state) return;
  node.position.x += state.x;
  node.position.y += state.y;
  node.position.z += state.z;
  if (state.turnX !== 0 || state.turnY !== 0 || state.turnZ !== 0) {
    node.quaternion.premultiply(_tempQuat.setFromEuler(_turn.set(state.turnX, state.turnY, state.turnZ)));
  }
  // Hidden by scale: a mesh that is not visible would have to compile its shader when it comes.
  if (state.mode === "hidden") node.scale.setScalar(HIDDEN_SCALE);
  else if (scale.x < 0.01) node.scale.setScalar(1);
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
  /** The bolt after a shot, for a gun whose bolt is worked by hand. */
  private strokePlan: Plan | null = null;
  private lastShotMs = -Infinity;
  private lastDryFireMs = -Infinity;
  private cylinderSteps = 0;
  private hammerAtShot = 0;
  private hammerCock = 0;
  /** An opened cylinder lets the hammer down (0-1); it stays there until the next shot. */
  private hammerDown = 0;
  private cylinderOut = false;
  /** How far back the bolt or pump that a hand works is in this frame, 0 to 1: its empty case leaves near 1. */
  open = 0;

  private switchTo(parts: GunParts | null) {
    if (this.parts === parts) return;
    if (this.parts) resetGunParts(this.parts);
    this.parts = parts;
    this.strokePlan = null;
    this.lastShotMs = -Infinity;
    this.lastDryFireMs = -Infinity;
    this.cylinderSteps = 0;
    this.hammerAtShot = 0;
    this.hammerCock = 0;
    this.hammerDown = 0;
    this.cylinderOut = false;
  }

  /** The hammer goes on from where it is drawn. */
  private liftHammer() {
    this.hammerCock *= 1 - this.hammerDown;
    this.hammerDown = 0;
  }

  /** Forget the current gun and put it back at rest. */
  reset() {
    this.switchTo(null);
  }

  /**
   * `parts` is the gun in the hand (null when holstered or mid-switch to
   * none); `shots` are this frame's shot events; `triggerHeld` the fire input;
   * `reload` what is played on this gun (null: nothing); `dryFires` this
   * frame's empty trigger pulls; `standing` how the parts stand while the gun
   * is empty or its action not worked yet (null: it is ready); `boltElapsedMs`
   * how far a bolt gun's cycle has come (a switch can hold it up; by default
   * the time since its shot).
   */
  update(
    parts: GunParts | null,
    nowMs: number,
    shots: readonly GunPartShot[],
    triggerHeld: boolean,
    reload: ReloadFrame | null,
    dryFires: readonly GunPartDryFire[] = [],
    standing: PartPose | null = null,
    boltElapsedMs?: number,
  ) {
    this.switchTo(parts);
    this.open = 0;
    if (!parts) return;
    if (reload && (!reload.active || reload.weaponId !== parts.id)) reload = null;

    for (const shot of shots) {
      if (shot.pelletIndex !== 0 || shot.weaponId !== parts.id) continue;
      if (Number.isFinite(this.lastShotMs)) this.cylinderSteps = (this.cylinderSteps + 1) % parts.profile.chambers;
      this.liftHammer();
      this.hammerAtShot = this.hammerCock;
      this.lastShotMs = shot.timestamp;
    }
    for (const dry of dryFires) {
      if (dry.weaponId !== parts.id) continue;
      this.liftHammer();
      this.lastDryFireMs = dry.timestamp;
    }
    if (!Number.isFinite(this.lastShotMs) && !Number.isFinite(this.lastDryFireMs) && reload === null && !standing && !(boltElapsedMs! < Infinity)) {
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


    // An empty gun stands as its reload begins: a pistol's slide goes there with
    // the recoil of the last shot, a bolt or pump soon after it.
    const leftOpen = standing ? smooth(span(since, LEFT_OPEN_FROM_MS, LEFT_OPEN_TO_MS)) : 0;
    /** The reload of an empty gun works the action once, by itself. */
    const worked = reload?.empty === true;

    // Bolt or slide.
    if (parts.bolt) {
      /** Metres. */
      let back: number;
      let lift = 0;
      if (definition.fireMode === "bolt") {
        if (worked) {
          back = reload!.parts.bolt * profile.handTravel;
          lift = reload!.parts.boltLift;
        } else if (standing) {
          back = standing.bolt * leftOpen * profile.handTravel;
          lift = standing.boltLift * leftOpen;
        } else {
          // With rounds left the reload leaves the bolt alone and the shot's stroke runs on.
          // Asked for again only if the gun was tuned.
          if (this.strokePlan?.ms !== definition.fireIntervalMs) {
            this.strokePlan = getPlan(parts.id, "stroke", { ms: definition.fireIntervalMs, rounds: 0, open: false });
          }
          const plan = this.strokePlan;
          const t = (boltElapsedMs ?? since) / plan.ms;
          const stroking = t >= 0 && t < 1;
          back = Math.max(stroking ? evalScalar(plan.parts.bolt, t) : 0, reload ? reload.parts.bolt : 0) * profile.handTravel;
          lift = Math.max(stroking ? evalScalar(plan.parts.boltLift, t) : 0, reload ? reload.parts.boltLift : 0);
        }
      } else {
        const intervalMs = definition.burst ? definition.burst.intervalMs : definition.fireIntervalMs;
        const cycleMs = Math.min(BOLT_CYCLE_MAX_MS, intervalMs * BOLT_CYCLE_FRACTION);
        back = recoilCycle(since, cycleMs) * profile.boltTravel;
        if (since >= cycleMs * BOLT_BACK_SHARE) {
          back = Math.max(back, (reload ? reload.parts.bolt : standing ? standing.bolt : 0) * profile.handTravel);
          lift = reload ? reload.parts.boltLift : standing ? standing.boltLift : 0;
        }
      }
      if (definition.fireMode === "bolt") this.open = back / profile.handTravel;
      slideBack(parts.bolt, back);
      slideBack(parts.charge, reload ? reload.parts.bolt * profile.handTravel : 0);
      if (rig.boltLift !== 0) rotateAbout(parts.bolt, Z_AXIS, -lift * rig.boltLift);
    }

    // Pump: racked after each shot; after the last one only by its reload, also
    // when a switch cuts that reload short.
    if (parts.pump) {
      const pump = worked ? reload!.parts.pump : standing
        ? standing.pump * leftOpen
        : Math.max(stroke(since * hurry(BREACH_PUMP, definition.fireIntervalMs), BREACH_PUMP), reload ? reload.parts.pump : 0);
      this.open = pump;
      slideBack(parts.pump, pump * profile.pumpTravel);
    }

    // Revolver: the cylinder turns one chamber and the hammer cocks with it;
    // the hammer falls on the next shot.
    const { crane, cover, spin } = reload ? reload.parts : standing ?? PARTS_AT_REST;
    if (parts.cylinder) {
      // Opened, it stands on its first chamber again: the used ones are the first ones of a
      // reload, and the loader and its hand turn with it. Nobody can tell, the chambers are alike.
      if (!this.cylinderOut && crane > 0) {
        this.cylinderSteps = 0;
        this.lastShotMs = -Infinity;
        this.lastDryFireMs = -Infinity;
      }
      this.cylinderOut = crane > 0;
    }
    const turn = Number.isFinite(this.lastShotMs)
      ? easeInOut(span(since, CYLINDER_TURN_FROM_MS, CYLINDER_TURN_TO_MS))
      : 0;
    if (parts.cylinder) {
      const step = (Math.PI * 2) / profile.chambers;
      rotateAbout(parts.cylinder, Z_AXIS, (this.cylinderSteps + turn + spin) * step);
    }
    // The crane swings the cylinder out to the gun's left (about the barrel axis).
    if (parts.crane) rotateAbout(parts.crane, Z_AXIS, -crane * rig.craneSwing);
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
      this.hammerDown = Math.max(this.hammerDown, Math.min(1, crane * HAMMER_DOWN_BY));
      rotateAbout(parts.hammer, X_AXIS, this.hammerCock * (1 - this.hammerDown) * HAMMER_COCK_RAD);
    }

    // Top cover: its rear edge comes up on the front hinge.
    if (parts.cover) rotateAbout(parts.cover, X_AXIS, cover * rig.coverOpen);

    for (const thing of parts.things) placeOnTrack(thing, reload);
  }
}
