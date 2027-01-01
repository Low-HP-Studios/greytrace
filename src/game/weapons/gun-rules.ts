/**
 * How every gun shoots, as data: three families and what each gun adds.
 *
 * The numbers are the owner's. He tuned the guns himself (24 December 2026),
 * played these and kept them (31 December), and had all bullets made faster and
 * the Anvil calmer and quicker (1 January 2027): nobody changes, rounds or balances
 * one without his word. tests/settled/guns.cjs has them a second time, and
 * tests/gun-rules.test.mjs compares the two.
 *
 * The rules a player has to know:
 * - Sight all the way up: the bullet goes exactly where the sight points.
 * - From the hip it goes there too, but for three guns: the Grinder, Pike and
 *   Kestrel have a ring, and the bullet lands somewhere inside it.
 * - The aim kicks along the gun's path, the same one every time, and what the
 *   mouse pulls against it stays.
 * - A head hit counts double, or what the gun's `headFactor` says; everything else the same.
 * - Close guns do less damage past their own line, 10 to 30 m away; the Forge past 40 m.
 *
 * Units: degrees, metres, milliseconds. Up and right are positive.
 */
import type { WeaponId } from './catalog';
import type { RecoilKick } from './recoil-spring';

export type GunFamily = 'close' | 'middle' | 'far';

export type FamilyRules = {
  /** Metres a second, after the first 5 m, which take no time (`scene/runtime/bullets.ts`). No bullet falls. Read it through `getBulletSpeed`. */
  bulletSpeed: number;
  /** `damageFar` counts past this distance (Infinity: never). */
  farFrom: number;
  /** Every hip shot lands inside this half angle, whatever the player does. */
  hipRing: number;
  /** Speed on foot while aiming, as a share of the jog. */
  aimShare: number;
};

export const GUN_FAMILIES: Readonly<Record<GunFamily, FamilyRules>> = {
  close: { bulletSpeed: 610, farFrom: 30, hipRing: 1.8, aimShare: 0.9 },
  middle: { bulletSpeed: 860, farFrom: Infinity, hipRing: 3, aimShare: 0.6 },
  far: { bulletSpeed: 1350, farFrom: Infinity, hipRing: 7, aimShare: 0.45 },
};

export type FireMode = 'auto' | 'semi' | 'burst' | 'bolt';

/** The aim after so many shots, from the first one on; straight lines in between. */
export type RecoilPoint = readonly [shots: number, up: number, right: number];

export type GunRules = {
  family: GunFamily;
  fireMode: FireMode;
  /** Time between shots; for bursts, from the last shot of one to the first of the next. */
  fireIntervalMs: number;
  burst?: { count: number; intervalMs: number };
  magazine: number;
  /** A whole reload; with `reloadRoundMs`, what it takes besides the rounds. */
  reloadMs: number;
  /** Guns loaded round by round: the time for each. */
  reloadRoundMs?: number;
  equipMs: number;
  /** From pressing aim until the sight is in place, which is when the shot is exact. */
  raiseMs: number;
  /** The way back down to the hip; `LOWER_MS` (ads.ts) unless given. */
  lowerMs?: number;
  /** One bullet (or pellet) on the body. The head takes `HEAD_FACTOR` times as much. */
  damage: number;
  /** `HEAD_FACTOR` unless given. */
  headFactor?: number;
  damageFar?: number;
  /** Where this gun differs from its family. */
  farFrom?: number;
  /** Where this gun differs from its family. */
  bulletSpeed?: number;
  recoil: readonly RecoilPoint[];
  /** The view jumps up by this much with every shot and is back by itself: not the mouse's business. */
  hopUp?: number;
  /** The aim comes back by itself: pulling against the kick is not needed, and is not taken off the return. No gun has it since 31 December 2026; the tuning menu can still switch it on. */
  ownReturn?: boolean;
  /** The kick is quickest this long after the shot; about 26 ms unless given. */
  kickEaseMs?: number;
  /** Time the aim takes to come back. */
  returnMs: number;
  /** How long it waits before that (`returnDelayMs`); 40 ms on automatic and burst guns, else 50, unless given. */
  returnWaitMs?: number;
  /** Where this gun differs from its family. */
  hipRing?: number;
  /** The hip ring closes to `ring` over the first `shots` of a spray. */
  hipSettle?: { ring: number; shots: number };
  /** Shotguns: where each pellet goes, [right, up] of the aim. The same every shot. */
  pellets?: readonly (readonly [right: number, up: number])[];
  /** What it is for, in at most 40 letters. */
  job: string;
  /**
   * Where it works best, metres: up to its fall-off line, and no further than
   * where a player of some skill, aiming at a target that strafes, takes twice
   * as long to kill as at the gun's best distance. Worked out in the fight model.
   */
  bestRange: readonly [from: number, to: number];
};

export const HEAD_FACTOR = 2;
const DEG = Math.PI / 180;

/** The same step with every shot. */
const steps = (up: number, right = 0): readonly RecoilPoint[] => [[0, 0, 0], [1, up, right]];

export const GUN_RULES: Readonly<Record<WeaponId, GunRules>> = {
  wren: {
    family: 'close', fireMode: 'semi', fireIntervalMs: 180,
    magazine: 15, reloadMs: 1300, equipMs: 250, raiseMs: 110,
    damage: 20, damageFar: 14, hipRing: 0, bulletSpeed: 500,
    recoil: steps(0.7), returnMs: 260,
    job: 'Quick to draw and quick to reload', bestRange: [0, 30],
  },
  hornet: {
    family: 'close', fireMode: 'auto', fireIntervalMs: 56,
    magazine: 26, reloadMs: 1600, equipMs: 300, raiseMs: 110,
    damage: 9, damageFar: 6, hipRing: 0, bulletSpeed: 540,
    recoil: [[0, 0, 0], [20, 3.52, 0.7]], returnMs: 280,
    job: 'Sprays from the hip, but hits softly', bestRange: [0, 20],
  },
  anvil: {
    family: 'close', fireMode: 'semi', fireIntervalMs: 330,
    magazine: 6, reloadMs: 2200, equipMs: 400, raiseMs: 150,
    damage: 55, damageFar: 38, hipRing: 0, bulletSpeed: 580,
    recoil: steps(1.4), returnMs: 280,
    job: 'One to the head, two to the body', bestRange: [0, 30],
  },
  lancer: {
    family: 'close', fireMode: 'burst', fireIntervalMs: 225, burst: { count: 3, intervalMs: 60 },
    magazine: 21, reloadMs: 1700, equipMs: 300, raiseMs: 120,
    damage: 17, damageFar: 12, hipRing: 0,
    recoil: steps(0.2, -0.06), returnMs: 220,
    job: 'One good burst to the head kills', bestRange: [0, 30],
  },
  viper: {
    family: 'close', fireMode: 'auto', fireIntervalMs: 60,
    magazine: 28, reloadMs: 1500, equipMs: 240, raiseMs: 100, lowerMs: 110,
    damage: 17, damageFar: 11, farFrom: 15, hipRing: 0, bulletSpeed: 580,
    recoil: [[0, 0, 0], [1, 0.0855, 0], [2, 0.3705, 0], [4, 0.9405, -0.12], [27, 4.9305, -1.5]], hopUp: 0.1, kickEaseMs: 52,
    returnMs: 300,
    job: 'Melts targets, but only up to 15 m', bestRange: [0, 15],
  },
  hush: {
    family: 'close', fireMode: 'auto', fireIntervalMs: 90,
    magazine: 30, reloadMs: 1700, equipMs: 350, raiseMs: 130,
    damage: 15, headFactor: 1.9, damageFar: 10, farFrom: 15, hipRing: 0, bulletSpeed: 440,
    recoil: [[0, 0, 0], [1, 0.2736, 0], [2, 0.4176, 0], [30, 4.4496, 0.8]], hopUp: 0.1, kickEaseMs: 95,
    returnMs: 320, returnWaitMs: 100,
    job: 'A calm, quiet spray for close fights', bestRange: [0, 15],
  },
  breach: {
    family: 'close', fireMode: 'semi', fireIntervalMs: 850,
    magazine: 5, reloadMs: 560, reloadRoundMs: 340, equipMs: 400, raiseMs: 140,
    damage: 15, damageFar: 5, farFrom: 10, hipRing: 0, bulletSpeed: 470,
    pellets: [
      [0, 0],
      [0, 0.5], [0.43, -0.25], [-0.43, -0.25],
      [0.94, 1.29], [1.52, -0.49], [0, -1.6], [-1.52, -0.49], [-0.94, 1.29],
    ],
    recoil: [[0, 0, 0], [1, 4.224, -0.264], [2, 7.744, -0.484]], hopUp: 0.3, kickEaseMs: 20,
    returnMs: 500,
    job: 'One good shot up close kills', bestRange: [0, 8],
  },
  arc: {
    family: 'middle', fireMode: 'burst', fireIntervalMs: 180, burst: { count: 4, intervalMs: 70 },
    magazine: 28, reloadMs: 2200, equipMs: 400, raiseMs: 180,
    damage: 18, hipRing: 0, bulletSpeed: 1100,
    recoil: [[0, 0, 0], [1, 0.275, 0], [2, 0.55, 0.064], [26, 5.28, 1.6]], hopUp: 0.1, kickEaseMs: 21,
    returnMs: 320,
    job: 'One burst to the head, two to the body', bestRange: [0, 40],
  },
  forge: {
    family: 'middle', fireMode: 'auto', fireIntervalMs: 109,
    magazine: 25, reloadMs: 2400, equipMs: 450, raiseMs: 270,
    damage: 30, headFactor: 3.5, damageFar: 26, farFrom: 40, hipRing: 0, bulletSpeed: 790,
    recoil: [[0, 0, 0], [1, 0.1417, -0.025], [14, 2.7742, -0.4893]], hopUp: 0.2, kickEaseMs: 37,
    returnMs: 380,
    job: 'One to the head kills, four to the body', bestRange: [0, 40],
  },
  tally: {
    family: 'far', fireMode: 'semi', fireIntervalMs: 375,
    magazine: 8, reloadMs: 2300, equipMs: 450, raiseMs: 230,
    damage: 50, headFactor: 3, hipRing: 0, bulletSpeed: 1280,
    recoil: [[0, 0, 0], [1, 1.638, 0.26], [2, 2.898, 0.46]], hopUp: 0.3, kickEaseMs: 11,
    returnMs: 340, returnWaitMs: 50,
    job: 'Two hits kill far away, one to the head', bestRange: [5, 70],
  },
  pike: {
    family: 'far', fireMode: 'bolt', fireIntervalMs: 450,
    magazine: 5, reloadMs: 2300, equipMs: 450, raiseMs: 170,
    damage: 70, hipRing: 0.6, bulletSpeed: 1500,
    recoil: steps(1.12), returnMs: 420,
    job: 'Quick scope: one to the head', bestRange: [10, 70],
  },
  kestrel: {
    family: 'far', fireMode: 'bolt', fireIntervalMs: 1500,
    magazine: 2, reloadMs: 3200, equipMs: 650, raiseMs: 450,
    damage: 100, headFactor: 3, hipRing: 2, bulletSpeed: 1800,
    recoil: steps(1.2), returnMs: 700,
    job: 'Two rounds: one hit anywhere kills', bestRange: [10, 70],
  },
  grinder: {
    family: 'middle', fireMode: 'auto', fireIntervalMs: 70,
    magazine: 60, reloadMs: 4000, equipMs: 700, raiseMs: 330,
    damage: 15, hipRing: 2, hipSettle: { ring: 0.8, shots: 15 },
    recoil: [[0, 0, 0], [1, 0.3682, 0.1117], [11, 1.7318, 0.5253], [22, 3.2318, -0.3847], [33, 4.2318, 0.0703], [80, 5.9318, 0.0703]], hopUp: 0.2, kickEaseMs: 18,
    returnMs: 500,
    job: 'Many targets: hold it down, 60 rounds', bestRange: [0, 50],
  },
};

/** The aim after `shots` shots of a spray, [up, right]; past the last point the last line goes on. */
export function recoilAt(rules: Pick<GunRules, 'recoil'>, shots: number): [up: number, right: number] {
  const { recoil } = rules;
  let i = 1;
  while (i < recoil.length - 1 && shots > recoil[i][0]) i += 1;
  const [fromShots, fromUp, fromRight] = recoil[i - 1];
  const [toShots, toUp, toRight] = recoil[i];
  const t = (shots - fromShots) / (toShots - fromShots);
  return [fromUp + (toUp - fromUp) * t, fromRight + (toRight - fromRight) * t];
}

/** What shot number `shot` of a spray (from 0) adds to the aim, [up, right]. */
export function kickAt(rules: Pick<GunRules, 'recoil'>, shot: number): [up: number, right: number] {
  const [up, right] = recoilAt(rules, shot);
  const [nextUp, nextRight] = recoilAt(rules, shot + 1);
  return [nextUp - up, nextRight - right];
}

/** From a shot until the aim starts to come back: at once on guns fired shot by shot, else once no other shot follows. */
export function returnDelayMs({ fireMode, fireIntervalMs, burst, returnWaitMs }: GunRules): number {
  if (burst) return burst.intervalMs + (returnWaitMs ?? 40);
  return fireMode === 'auto' ? fireIntervalMs + (returnWaitMs ?? 40) : returnWaitMs ?? 50;
}

/** What shot number `shot` of a spray (from 0) does to the aim, for `RecoilSpring.addKick`. */
export function shotKick(rules: GunRules, shot: number): RecoilKick {
  const [up, right] = kickAt(rules, shot);
  return {
    pitch: up * DEG,
    // Yaw counts to the left.
    yaw: -right * DEG,
    hop: (rules.hopUp ?? 0) * DEG,
    easeMs: rules.kickEaseMs,
    ownReturn: rules.ownReturn ?? false,
    returnMs: rules.returnMs,
    returnDelayMs: returnDelayMs(rules),
  };
}

/** The hip ring at shot number `shot` of a spray (from 0). */
export function hipRingAt({ family, hipRing = GUN_FAMILIES[family].hipRing, hipSettle }: GunRules, shot: number): number {
  if (!hipSettle) return hipRing;
  return Math.max(hipSettle.ring, hipRing - ((hipRing - hipSettle.ring) * shot) / hipSettle.shots);
}

/** Worked out once per pattern, because the HUD asks every frame. A tuned gun gets a new pattern. */
const reaches = new WeakMap<NonNullable<GunRules['pellets']>, number>();

/** Half angle of the fixed pellet pattern (0 without pellets). */
export function pelletReach({ pellets }: Pick<GunRules, 'pellets'>): number {
  if (!pellets) return 0;
  let reach = reaches.get(pellets);
  if (reach === undefined) {
    reach = Math.max(...pellets.map(([right, up]) => Math.hypot(right, up)));
    reaches.set(pellets, reach);
  }
  return reach;
}

export function reloadDurationMs({ reloadMs, reloadRoundMs = 0 }: GunRules, rounds: number): number {
  return reloadMs + reloadRoundMs * rounds;
}

/** `damageFar` counts past this many metres. */
export function farDistance({ family, farFrom = GUN_FAMILIES[family].farFrom }: Pick<GunRules, 'family' | 'farFrom'>): number {
  return farFrom;
}

/** What one bullet (or pellet) takes at a distance. */
export function damageAt(rules: GunRules, zone: 'head' | 'body' | 'leg', distance: number): number {
  const { damage, damageFar = damage, headFactor = HEAD_FACTOR } = rules;
  return (distance > farDistance(rules) ? damageFar : damage) * (zone === 'head' ? headFactor : 1);
}
