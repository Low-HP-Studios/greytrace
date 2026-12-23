/**
 * What the parts of the simulation hand to each other: plain numbers and
 * strings, so it can be recorded, replayed and sent. Types only. Nothing in
 * src/sim may import three, React or the game (see eslint.config.js).
 *
 * The game itself still steps once per rendered frame. TickTime, InputRecord
 * and GameEvent are the agreed shapes for the fixed 120 Hz step to come.
 */

/** 120 Hz tick plus the exact moment inside it. offsetMs is 0 <= x < TICK_MS. */
export type TickTime = { tick: number; offsetMs: number };

// ---- input: one record per tick ----

/** Buttons physically down at the end of the tick. Walk is a toggle, see the walkToggle edge. */
export type HeldButtons = {
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  aim: boolean;
  fire: boolean;
  peekLeft: boolean;
  peekRight: boolean;
};

export type InputEdge =
  /** Yaw and pitch: the aim at that instant (radians). */
  | { kind: "firePress" | "fireRelease"; offsetMs: number; yaw: number; pitch: number }
  | {
    kind: "jump" | "crouchPress" | "crouchRelease" | "walkToggle" | "reload" | "unarm" | "toggleView";
    offsetMs: number;
  }
  | { kind: "equip"; slot: "slotA" | "slotB"; offsetMs: number }
  | { kind: "zoom"; step: 1 | -1; offsetMs: number };

export type InputRecord = {
  tick: number;
  /** -1..1, not normalised. */
  moveX: number;
  moveY: number;
  /** Absolute aim at the end of the tick (radians). */
  yaw: number;
  pitch: number;
  held: HeldButtons;
  /** In time order. */
  edges: readonly InputEdge[];
};

// ---- random ----

/** The next number in [0, 1). */
export type RandomSource = () => number;

// ---- events ----

export type HitZone = "head" | "body" | "leg";
export type Vec3 = readonly [number, number, number];

export type GameEvent = { at: TickTime; actorId: string } & (
  | {
    type: "shotFired";
    shotId: number;
    weaponId: string;
    seed: number;
    origin: Vec3;
    /** One per pellet. */
    directions: readonly Vec3[];
  }
  | {
    type: "shotLanded";
    shotId: number;
    pellet: number;
    point: Vec3;
    normal: Vec3;
    hit:
      | { kind: "target"; targetId: string; zone: HitZone; damage: number; hpAfter: number; killed: boolean }
      | { kind: "world" };
  }
  | { type: "dryFire" | "boltStarted" | "reloadFinished"; weaponId: string }
  | { type: "reloadStarted"; weaponId: string; empty: boolean; durationMs: number }
  | { type: "switchStarted"; from: string | null; to: string | null; durationMs: number }
  | { type: "targetRespawned"; targetId: string }
  | { type: "jumped" | "slideStarted" | "slideEnded" | "wallKicked" }
  | { type: "landed"; impactSpeed: number }
  | { type: "padLaunched"; padIndex: number }
  | { type: "traversalStarted"; kind: "mantle" | "vault"; height: number }
);

// ---- animation input ----

/**
 * The only thing an animator may read. One reused object: fill it in place.
 * Speeds in m/s, angles in radians, progress 0..1.
 */
export type AnimationInput = {
  // Movement, in the aim frame.
  velocityRight: number;
  velocityForward: number;
  speed: number;
  moveX: number;
  moveY: number;
  tier: "walk" | "jog" | "run";
  // Stance. `crouch` is 0..1 and `lean` -1..1, both eased.
  crouch: number;
  lean: number;
  sprintCarry: boolean;
  // Air.
  grounded: boolean;
  verticalSpeed: number;
  airTimeS: number;
  // Aim.
  aimYaw: number;
  aimPitch: number;
  bodyYaw: number;
  headYawOffset: number;
  /** 0 third person .. 1 first person. */
  firstPerson: number;
  // Weapon.
  weaponId: string | null;
  /** The names of WeaponStance in game/weapons/stances.ts. */
  weaponStance: "rifle" | "longRifle" | "heavy" | "shotgun" | "pistol" | null;
  aiming: boolean;
  aimBlend: number;
  firing: boolean;
  // Last frame's values: the gun is placed later in the same frame.
  pistolHeld: boolean;
  pistolRaise: number;
  /** Chest untwist and head counter-turn. */
  pistolTwist: number;
  // Actions.
  slide: {
    active: boolean;
    phase: "none" | "entry" | "glide" | "recover";
    progress: number;
    headingYaw: number;
  };
  action: {
    kind: "none" | "slide" | "mantle" | "vault" | "wallKick" | "land";
    progress: number;
    /** Ledge height above the start (m). */
    height: number;
    headingYaw: number;
  };
  /** `weight` is last frame's reload look. */
  reload: { active: boolean; progress: number; weight: number };
  weaponSwitch: { active: boolean; progress: number };
};
