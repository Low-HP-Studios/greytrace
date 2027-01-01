import type { WeaponId } from "./catalog";

/**
 * How each gun is held. The rifle-class stances follow
 * the right hand of the body's motion and only slide the gun so its butt sits
 * at the shoulder; the pistol is held out in front of the chest.
 *
 * Offsets are metres. "Character frame" is the body's own frame: +X its left,
 * +Y up, +Z forward.
 */
export type WeaponStance = "rifle" | "longRifle" | "heavy" | "shotgun" | "pistol";

type Vec3 = readonly [number, number, number];

export type StanceTweak = {
  /** Third person: extra slide along the barrel (+ towards the muzzle). */
  along?: number;
  /** Third person: raise (+) or lower the gun, character frame. */
  up?: number;
};

type StanceEntry = {
  stance: WeaponStance;
  tweak?: StanceTweak;
};

/**
 * The Lancer is a sidearm built on the pistol frame (build_lancer in
 * make_review_guns.py: 25 cm long, no stock, socket_hand_l at the grip), so it
 * takes the pistol stance like the other sidearms.
 */
const WEAPON_STANCES: Record<WeaponId, StanceEntry> = {
  forge: { stance: "rifle" },
  viper: { stance: "rifle" },
  hush: { stance: "rifle" },
  arc: { stance: "rifle" },
  tally: { stance: "rifle" },
  lancer: { stance: "pistol" },
  kestrel: { stance: "longRifle" },
  pike: { stance: "longRifle" },
  grinder: { stance: "heavy" },
  breach: { stance: "shotgun" },
  wren: { stance: "pistol" },
  hornet: { stance: "pistol" },
  anvil: { stance: "pistol" },
};

export function getWeaponStance(id: WeaponId): WeaponStance {
  return WEAPON_STANCES[id].stance;
}

export function getWeaponStanceTweak(id: WeaponId): StanceTweak | undefined {
  return WEAPON_STANCES[id].tweak;
}

/** Shouldered long guns: their pose follows the right hand of the motion. */
export function isShoulderedStance(stance: WeaponStance): boolean {
  return stance !== "pistol";
}

export type StanceProfile = {
  /** Third person: drop the gun towards the hip (character frame, metres). */
  hipDrop: number;
  /** ... and slide it forward (+) or back while dropped (back keeps the fore grip in reach). */
  hipForward: number;
  /** First person hip carry: grip position in camera space (right, up, forward). */
  firstPersonHip: Vec3;
  /**
   * First person sprint carry, the grip in camera space as above: a little lower
   * and closer, the stock in the shoulder. There is no turn: the barrel always
   * points where he looks, so a shot out of a run leaves along the gun.
   */
  firstPersonSprint: Vec3;
  /** Elbow pole hints, character frame: elbows down and out. */
  elbowRight: Vec3;
  elbowLeft: Vec3;
  /**
   * Strong hand's grip, radians: the hand turns this much in its palm plane
   * from the base grip (metacarpals 15 degrees below the bore), so the web
   * sits high under the slide and the wrist is straight in line with it.
   */
  gripRise: number;
  /**
   * Comfortable wrist range, radians (flexion/extension, radial/ulnar
   * deviation): a wrist bent further after the arm is solved is eased by
   * turning the hand on the gun (weapon-stance.ts solveComfortable). The ease
   * is held with 1.5 degrees of play, so a wrist may end up that much past.
   */
  wristFlexLimit: number;
  wristDeviationLimit: number;
  /** The hand turns at most this far on the gun (radians) to ease the wrist. */
  wristEaseMax: number;
};

const DEG = Math.PI / 180;

const SHOULDERED_ELBOWS = {
  elbowRight: [-0.75, -0.6, -0.25] as Vec3,
  elbowLeft: [0.5, -0.85, 0] as Vec3,
  gripRise: 0,
};
/** Shouldered guns, first person sprint: tight at the shoulder. */
const SHOULDERED_SPRINT: Vec3 = [0.125, -0.215, 0.215];
/** Shouldered guns: a wrist past 24 / 15 degrees is eased, the hand turning up to 30 on the gun. */
const SHOULDERED_GRIP = {
  wristFlexLimit: 24 * DEG,
  wristDeviationLimit: 15 * DEG,
  wristEaseMax: 30 * DEG,
};

export const STANCE_PROFILES: Record<WeaponStance, StanceProfile> = {
  rifle: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.13, -0.2, 0.26],
    firstPersonSprint: SHOULDERED_SPRINT,
    ...SHOULDERED_ELBOWS,
    ...SHOULDERED_GRIP,
  },
  longRifle: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.13, -0.2, 0.24],
    firstPersonSprint: SHOULDERED_SPRINT,
    ...SHOULDERED_ELBOWS,
    ...SHOULDERED_GRIP,
  },
  shotgun: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.13, -0.2, 0.24],
    firstPersonSprint: SHOULDERED_SPRINT,
    ...SHOULDERED_ELBOWS,
    ...SHOULDERED_GRIP,
    // The Breach is held at full reach (the pump far forward): walking swings the
    // wrist about 20 degrees radially, so the ease starts early to keep the peak in
    // range.
    wristDeviationLimit: 4 * DEG,
  },
  heavy: {
    hipDrop: 0.2,
    hipForward: 0,
    firstPersonHip: [0.14, -0.24, 0.24],
    firstPersonSprint: [0.135, -0.255, 0.2],
    elbowRight: [-0.6, -0.75, -0.3],
    elbowLeft: [0.45, -0.9, 0],
    gripRise: 0,
    ...SHOULDERED_GRIP,
    // As the shotgun: a long reach that swings the wrist in a walk.
    wristDeviationLimit: 10 * DEG,
  },
  pistol: {
    hipDrop: 0,
    hipForward: 0,
    // Lower and closer than the aim, as on main: the strong hand wraps the
    // grip in view, the support hand cups under it.
    firstPersonHip: [0.06, -0.165, 0.4],
    // Drawn in before the chest, both hands on it.
    firstPersonSprint: [0.05, -0.18, 0.32],
    // Isosceles: elbows down and a little out.
    elbowRight: [-0.6, -0.8, 0],
    elbowLeft: [0.6, -0.8, 0],
    gripRise: 0,
    wristFlexLimit: 21 * DEG,
    wristDeviationLimit: 12 * DEG,
    wristEaseMax: 20 * DEG,
  },
};

/** From the grip's middle to the butt plate of the rifle the motion holds (`HumanBody`). */
export const HELD_STOCK_LENGTH = 0.27;
