import * as THREE from "three";
import type { WeaponId } from "./catalog";

/**
 * How each gun is held. The rifle-class stances keep the character clips'
 * rifle motion (scripts/blender/make_anims.py) and only slide the gun so its
 * butt sits at the shoulder; the pistol is held out in front of the chest.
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
  /**
   * Iron-sighted pistols: distance along the sight line from the rig's eye
   * point (sight_iron, moved back by gun-rig.ts PISTOL_EXTRA_EYE_BACK) to the
   * back face of the rear sight, metres. Measured from the models.
   */
  adsRearSight?: number;
  /**
   * Strong hand: move it this far on the gun (gun frame, metres: +X the gun's
   * left, +Y up, +Z towards the muzzle) where the stance's grip leaves the
   * palm or fingers in the gun (measured with ?ikdebug's finger fit).
   */
  rightGrip?: Vec3;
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
  lancer: { stance: "pistol", adsRearSight: 0.1763, rightGrip: [-0.008, 0, 0.012] },
  kestrel: { stance: "longRifle" },
  pike: { stance: "longRifle" },
  grinder: { stance: "heavy" },
  // The turned (rifle clip) grip leaves the Breach's knuckles under the receiver,
  // the middle finger in the trigger guard: down the stock's wrist.
  breach: { stance: "shotgun", rightGrip: [0, -0.03, 0] },
  wren: { stance: "pistol", adsRearSight: 0.2165, rightGrip: [-0.006, 0, 0.012] },
  hornet: { stance: "pistol", adsRearSight: 0.2165, rightGrip: [-0.004, 0, 0.008] },
  anvil: { stance: "pistol", adsRearSight: 0.2095, rightGrip: [-0.012, 0, 0.016] },
};

export function getWeaponStance(id: WeaponId): WeaponStance {
  return WEAPON_STANCES[id].stance;
}

export function getRightGripOffset(id: WeaponId): Vec3 | undefined {
  return WEAPON_STANCES[id].rightGrip;
}

export function getWeaponStanceTweak(id: WeaponId): StanceTweak | undefined {
  return WEAPON_STANCES[id].tweak;
}

/**
 * First person ADS: how far the camera sits from the rear of the sight
 * picture on the rifles (metres). The red dots' rear housing is 6.5 cm from
 * the camera and the iron-sighted rifles' rear blade (Hush, Arc) 7.6 cm, so
 * the pistols put their rear sight at the iron-sight distance too.
 */
export const ADS_REAR_SIGHT_DISTANCE = 0.076;

/**
 * First person ADS: slide the gun this far forward (+) or back (-) along the
 * view axis from "eye point on the camera", so a pistol's rear sight sits
 * ADS_REAR_SIGHT_DISTANCE from the camera. The sight line still runs through
 * the camera. 0 for guns aimed with their eye point on the camera (rifles).
 */
export function getAdsEyeShift(id: WeaponId): number {
  const rearSight = WEAPON_STANCES[id].adsRearSight;
  return rearSight === undefined ? 0 : ADS_REAR_SIGHT_DISTANCE - rearSight;
}

/** Shouldered long guns: their pose follows the clips' rifle hand. */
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
   * The strong hand's grip on this stance's guns, from the base grip in the
   * characters' weaponAttach: [rise, roll] in degrees (see CLIP_GRIP_TURN_DEG).
   * The shouldered stances hold the gun as the rifle clips do; the heavy, held
   * low at the hip with a flatter forearm, rises less. Pistols keep the base
   * grip and turn it by gripRise.
   */
  gripTurn: readonly [number, number];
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

/** make_anims.py GRIP_RAKE: the base grip's axis leans back this far from the gun's up. */
const CLIP_GRIP_RAKE = 15 * DEG;
/**
 * make_anims.py RIFLE_GRIP_RISE / RIFLE_GRIP_ROLL (degrees): how the rifle
 * clips hold every shouldered gun, from the base grip in the characters'
 * weaponAttach (which the pistols keep). The hand turns about the grip centre:
 * first it rises in its palm plane (metacarpals up towards the bore: a real
 * hand holds a pistol grip diagonally, from the heel of the hand to the base
 * of the index finger), then it rolls round the grip's axis (knuckles round
 * the front of the grip), so the forearm of a shouldered rifle's low, outward
 * elbow meets a nearly straight wrist.
 */
export const CLIP_GRIP_TURN_DEG = [35, 25] as const;

/**
 * A grip turn [rise, roll] (degrees) as a rotation of the hand about the grip
 * centre, in the weapon group frame (barrel +X, up +Y, the gun's right +Z).
 */
export function gripTurnQuaternion(turn: readonly [number, number], out = new THREE.Quaternion()) {
  const roll = new THREE.Vector3(Math.sin(CLIP_GRIP_RAKE), Math.cos(CLIP_GRIP_RAKE), 0);
  return out
    .setFromAxisAngle(roll, turn[1] * DEG)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), turn[0] * DEG));
}

const SHOULDERED_ELBOWS = {
  elbowRight: [-0.75, -0.6, -0.25] as Vec3,
  elbowLeft: [0.5, -0.85, 0] as Vec3,
  gripRise: 0,
};
/** Shouldered guns: the clips' grip; a wrist past 24 / 15 degrees is eased, the hand turning up to 30 on the gun. */
const SHOULDERED_GRIP = {
  gripTurn: CLIP_GRIP_TURN_DEG,
  wristFlexLimit: 24 * DEG,
  wristDeviationLimit: 15 * DEG,
  wristEaseMax: 30 * DEG,
};

export const STANCE_PROFILES: Record<WeaponStance, StanceProfile> = {
  rifle: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.13, -0.2, 0.26],
    ...SHOULDERED_ELBOWS,
    ...SHOULDERED_GRIP,
  },
  longRifle: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.13, -0.2, 0.24],
    ...SHOULDERED_ELBOWS,
    ...SHOULDERED_GRIP,
  },
  shotgun: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.13, -0.2, 0.24],
    ...SHOULDERED_ELBOWS,
    ...SHOULDERED_GRIP,
    // The Breach is held at full reach (the pump far forward): walking swings the
    // wrist about 20 degrees radially, so the ease starts early to keep the peak in
    // range (its hand sits lower on the stock: see rightGrip).
    wristDeviationLimit: 4 * DEG,
  },
  heavy: {
    hipDrop: 0.2,
    hipForward: 0,
    firstPersonHip: [0.14, -0.24, 0.24],
    elbowRight: [-0.6, -0.75, -0.3],
    elbowLeft: [0.45, -0.9, 0],
    gripRise: 0,
    ...SHOULDERED_GRIP,
    gripTurn: [5, 18],
    // As the shotgun: a long reach that swings the wrist in a walk.
    wristDeviationLimit: 10 * DEG,
  },
  pistol: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.05, -0.15, 0.4],
    // Isosceles: elbows down and a little out.
    elbowRight: [-0.6, -0.8, 0],
    elbowLeft: [0.6, -0.8, 0],
    gripRise: 18 * Math.PI / 180,
    gripTurn: [0, 0],
    wristFlexLimit: 21 * DEG,
    wristDeviationLimit: 12 * DEG,
    wristEaseMax: 20 * DEG,
  },
};

/** make_anims.py STOCK_LEN: grip centre to butt plate in every rifle clip. */
export const CLIP_STOCK_LENGTH = 0.27;
