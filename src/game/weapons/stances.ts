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

export type StanceTweak = {
  /** Third person: extra slide along the barrel (+ towards the muzzle). */
  along?: number;
  /** Third person: raise (+) or lower the gun, character frame. */
  up?: number;
};

type StanceEntry = { stance: WeaponStance; tweak?: StanceTweak };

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

/** Shouldered long guns: their pose follows the clips' rifle hand. */
export function isShoulderedStance(stance: WeaponStance): boolean {
  return stance !== "pistol";
}

type Vec3 = readonly [number, number, number];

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
   * from the clips' rifle grip (metacarpals 15 degrees below the bore), so the
   * web sits high under the slide and the wrist is straight in line with it.
   */
  gripRise: number;
  /** First person ADS: the eye point sits this far behind the camera's eye (metres; real eye relief). */
  adsEyeRelief: number;
};

const SHOULDERED_ELBOWS = {
  elbowRight: [-0.75, -0.6, -0.25] as Vec3,
  elbowLeft: [0.5, -0.85, 0] as Vec3,
  gripRise: 0,
  adsEyeRelief: 0,
};

export const STANCE_PROFILES: Record<WeaponStance, StanceProfile> = {
  rifle: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.13, -0.2, 0.26],
    ...SHOULDERED_ELBOWS,
  },
  longRifle: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.13, -0.2, 0.24],
    ...SHOULDERED_ELBOWS,
  },
  shotgun: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.13, -0.2, 0.24],
    ...SHOULDERED_ELBOWS,
  },
  heavy: {
    hipDrop: 0.2,
    hipForward: 0,
    firstPersonHip: [0.14, -0.24, 0.24],
    elbowRight: [-0.6, -0.75, -0.3],
    elbowLeft: [0.45, -0.9, 0],
    gripRise: 0,
    adsEyeRelief: 0,
  },
  pistol: {
    hipDrop: 0,
    hipForward: 0,
    firstPersonHip: [0.05, -0.15, 0.4],
    // Isosceles: elbows down and a little out.
    elbowRight: [-0.6, -0.8, 0],
    elbowLeft: [0.6, -0.8, 0],
    gripRise: 18 * Math.PI / 180,
    adsEyeRelief: 0.22,
  },
};

/** make_anims.py STOCK_LEN: grip centre to butt plate in every rifle clip. */
export const CLIP_STOCK_LENGTH = 0.27;
