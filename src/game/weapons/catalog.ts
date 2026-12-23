/**
 * Greytrace weapon catalog: every gun as data.
 *
 * Names, patterns and numbers are original to Greytrace. The design goal is
 * stable, learnable shooting: accurate first shots when still, inaccuracy that
 * grows with speed, a fixed spray pattern per gun with small noise, and a
 * per-gun recovery time after the trigger is released. Automatic patterns are
 * easy to hold early (a few straight shots, a steady climb) and get harder the
 * longer the spray runs: the side-to-side sway widens and the noise grows, so
 * the end of a long spray is hard to keep on target.
 *
 * Units: angles in degrees, distances in metres, times in milliseconds.
 * Pitch up and yaw right are positive.
 */
import { DEFAULT_FINISH_ID, type FinishId } from './finishes/catalog';

export type WeaponId =
  | 'wren'
  | 'hornet'
  | 'anvil'
  | 'lancer'
  | 'viper'
  | 'hush'
  | 'breach'
  | 'arc'
  | 'forge'
  | 'tally'
  | 'pike'
  | 'kestrel'
  | 'grinder';

export type WeaponClass = 'sidearm' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'heavy';

/** Handling class ('sniper': DOM scope overlay, sniper camera, audio); models are per gun id. */
export type WeaponModelKind = 'rifle' | 'sniper';

export type FireMode = 'auto' | 'semi' | 'burst' | 'bolt';

export type DamageStep = {
  /** This step applies up to this distance; the last step covers everything beyond. */
  upTo: number;
  head: number;
  body: number;
  leg: number;
};

export type SpreadProfile = {
  /** Cone half-angle when standing still, from the hip. */
  base: number;
  /** Multiplier on base and bloom while aiming down sights. */
  adsMultiplier: number;
  /** Added at full move speed; scales linearly from the accurate-speed threshold. */
  move: number;
  /** Added on top of move at full sprint speed. */
  sprint: number;
  /** Added while airborne. */
  air: number;
  /** Multiplier while crouched. */
  crouchMultiplier: number;
  /** Bloom added per consecutive shot (negative tightens, as on the Grinder). */
  perShot: number;
  /** Bloom limits: the summed bloom stays within [minBloom, maxBloom]. */
  minBloom: number;
  maxBloom: number;
};

/** One camera kick per shot: [pitch, yaw] in degrees. */
export type SprayKick = readonly [number, number];

export type WeaponDefinition = {
  id: WeaponId;
  name: string;
  class: WeaponClass;
  slot: 'primary' | 'sidearm';
  model: WeaponModelKind;
  trains: string;
  /** What it is for, in one short sentence (the gun rack). */
  job: string;
  /** Where it works best, metres. */
  bestRange: readonly [from: number, to: number];
  fireMode: FireMode;
  /** Time between shots; for bursts, between bursts. */
  fireIntervalMs: number;
  burst?: { count: number; intervalMs: number };
  /** Bolt guns: time before the next shot can fire. */
  rechamberMs?: number;
  /** Shotguns: pellets per shot; damage below is per pellet. */
  pellets?: number;
  /** Fixed pellet cone for shotguns. */
  pelletSpread?: number;
  magazine: number;
  reloadMs: number;
  equipMs: number;
  damage: DamageStep[];
  spread: SpreadProfile;
  pattern: SprayKick[];
  /** Random kick noise added to each pattern step. */
  patternNoise: number;
  /** Noise at the last pattern step (grows linearly from patternNoise); default patternNoise. */
  patternNoiseLate?: number;
  /** After release, the spray index returns to zero over this time. */
  recoveryMs: number;
  /**
   * ADS zoom over the player's own hip field of view (weapons/ads.ts); the
   * mouse wheel steps through every entry. 2 and up is a scope, and its zoom is
   * what the scope says.
   */
  adsZoom: number[];
  /**
   * Field of view (vertical, degrees) the held gun and the arms are drawn with
   * while aiming, so the sight picture stays the same at any zoom or FOV setting.
   */
  adsGunFov: number;
};

/**
 * Builds a spray pattern: a few near-straight shots, a vertical climb, then a
 * side-to-side sway near the top that widens as the spray goes on.
 */
function buildPattern(options: {
  length: number;
  straight: number;
  straightKick: number;
  climbShots: number;
  climbKick: number;
  swayKick: number;
  swayAmplitude: number;
  swayPeriod: number;
  swayStartsRight: boolean;
  /** The sway widens by this share of its amplitude by the last shot. */
  swayGrowth?: number;
}): SprayKick[] {
  const kicks: SprayKick[] = [];
  const direction = options.swayStartsRight ? 1 : -1;
  for (let i = 0; i < options.length; i += 1) {
    if (i < options.straight) {
      kicks.push([options.straightKick, 0]);
    } else if (i < options.straight + options.climbShots) {
      const t = (i - options.straight) / Math.max(1, options.climbShots);
      kicks.push([options.climbKick, direction * 0.04 * t]);
    } else {
      const s = i - options.straight - options.climbShots;
      const swayShots = options.length - options.straight - options.climbShots;
      const widen = 1 + (options.swayGrowth ?? 0) * (s / Math.max(1, swayShots - 1));
      const phase = (s / options.swayPeriod) * Math.PI * 2;
      const yaw = direction * Math.cos(phase) * options.swayAmplitude * widen *
        ((Math.PI * 2) / options.swayPeriod);
      kicks.push([options.swayKick, yaw]);
    }
  }
  return kicks;
}

/** Semi-auto and bolt guns: the same kick each shot, growing slightly with fast tapping. */
function tapPattern(length: number, kick: number, growth: number, yawLean: number): SprayKick[] {
  const kicks: SprayKick[] = [];
  for (let i = 0; i < length; i += 1) {
    kicks.push([kick * (1 + growth * i), yawLean * (i % 2 === 0 ? 1 : -0.6)]);
  }
  return kicks;
}

function spread(overrides: Partial<SpreadProfile> & Pick<SpreadProfile, 'base'>): SpreadProfile {
  return {
    adsMultiplier: 0.75,
    move: 3.2,
    sprint: 2.5,
    air: 6,
    crouchMultiplier: 0.8,
    perShot: 0.3,
    minBloom: 0,
    maxBloom: 3,
    ...overrides,
  };
}

const WEAPONS: WeaponDefinition[] = [
  {
    id: 'wren',
    name: 'Wren',
    class: 'sidearm',
    slot: 'sidearm',
    model: 'rifle',
    trains: 'First-shot tapping',
    job: 'Quick, accurate single shots.',
    bestRange: [0, 25],
    fireMode: 'semi',
    fireIntervalMs: 155,
    magazine: 12,
    reloadMs: 1500,
    equipMs: 300,
    damage: [
      { upTo: 30, head: 78, body: 26, leg: 22 },
      { upTo: Infinity, head: 66, body: 22, leg: 18 },
    ],
    spread: spread({ base: 0.25, move: 2.4, perShot: 0.55, maxBloom: 2.6 }),
    pattern: tapPattern(12, 0.48, 0.06, 0.08),
    patternNoise: 0.08,
    recoveryMs: 360,
    adsZoom: [1.2],
    adsGunFov: 60,
  },
  {
    id: 'hornet',
    name: 'Hornet',
    class: 'sidearm',
    slot: 'sidearm',
    model: 'rifle',
    trains: 'Close tracking',
    job: "A short spray at arm's length.",
    bestRange: [0, 12],
    fireMode: 'auto',
    fireIntervalMs: 56,
    magazine: 18,
    reloadMs: 1700,
    equipMs: 300,
    damage: [
      { upTo: 20, head: 50, body: 18, leg: 15 },
      { upTo: Infinity, head: 40, body: 14, leg: 12 },
    ],
    spread: spread({ base: 0.9, move: 1.6, perShot: 0.22, maxBloom: 2.4, adsMultiplier: 0.85 }),
    pattern: buildPattern({
      length: 18, straight: 2, straightKick: 0.09, climbShots: 6, climbKick: 0.22,
      swayKick: 0.06, swayAmplitude: 0.42, swayPeriod: 6, swayStartsRight: true, swayGrowth: 0.8,
    }),
    patternNoise: 0.07,
    patternNoiseLate: 0.22,
    recoveryMs: 300,
    adsZoom: [1.2],
    adsGunFov: 60,
  },
  {
    id: 'anvil',
    name: 'Anvil',
    class: 'sidearm',
    slot: 'sidearm',
    model: 'rifle',
    trains: 'One-tap headshots',
    job: 'Two heavy hits, with a wait between.',
    bestRange: [5, 30],
    fireMode: 'semi',
    fireIntervalMs: 500,
    magazine: 6,
    reloadMs: 2400,
    equipMs: 450,
    damage: [
      { upTo: 30, head: 155, body: 52, leg: 44 },
      { upTo: Infinity, head: 138, body: 46, leg: 39 },
    ],
    spread: spread({ base: 0.1, move: 3.6, perShot: 1.8, maxBloom: 3.6 }),
    pattern: tapPattern(6, 2.8, 0.05, 0.3),
    patternNoise: 0.25,
    recoveryMs: 520,
    adsZoom: [1.25],
    adsGunFov: 58,
  },
  {
    id: 'lancer',
    name: 'Lancer',
    class: 'sidearm',
    slot: 'sidearm',
    model: 'rifle',
    trains: 'Burst timing',
    job: 'Tight bursts at medium range.',
    bestRange: [5, 25],
    fireMode: 'burst',
    fireIntervalMs: 420,
    burst: { count: 3, intervalMs: 68 },
    magazine: 21,
    reloadMs: 1800,
    equipMs: 320,
    damage: [
      { upTo: 25, head: 60, body: 20, leg: 17 },
      { upTo: Infinity, head: 48, body: 16, leg: 14 },
    ],
    spread: spread({ base: 0.3, move: 2.6, perShot: 0.35, maxBloom: 2.2 }),
    pattern: tapPattern(21, 0.4, 0.04, 0.12),
    patternNoise: 0.08,
    recoveryMs: 380,
    adsZoom: [1.2],
    adsGunFov: 60,
  },
  {
    id: 'viper',
    name: 'Viper',
    class: 'smg',
    slot: 'primary',
    model: 'rifle',
    trains: 'Aggressive spray',
    job: 'Wins up close and empties fast.',
    bestRange: [0, 15],
    fireMode: 'auto',
    fireIntervalMs: 57,
    magazine: 24,
    reloadMs: 2100,
    equipMs: 380,
    damage: [
      { upTo: 15, head: 60, body: 22, leg: 18 },
      { upTo: Infinity, head: 48, body: 18, leg: 15 },
    ],
    spread: spread({ base: 0.7, move: 1.4, perShot: 0.18, maxBloom: 2.2, adsMultiplier: 0.7 }),
    pattern: buildPattern({
      length: 24, straight: 2, straightKick: 0.12, climbShots: 8, climbKick: 0.29,
      swayKick: 0.07, swayAmplitude: 0.55, swayPeriod: 7, swayStartsRight: false, swayGrowth: 0.9,
    }),
    patternNoise: 0.08,
    patternNoiseLate: 0.26,
    recoveryMs: 340,
    adsZoom: [1.25],
    adsGunFov: 58,
  },
  {
    id: 'hush',
    name: 'Hush',
    class: 'smg',
    slot: 'primary',
    model: 'rifle',
    trains: 'Mid-range tracking',
    job: 'Easy to hold on a moving target.',
    bestRange: [5, 25],
    fireMode: 'auto',
    fireIntervalMs: 76,
    magazine: 30,
    reloadMs: 2200,
    equipMs: 380,
    damage: [
      { upTo: 25, head: 66, body: 25, leg: 21 },
      { upTo: Infinity, head: 57, body: 22, leg: 18 },
    ],
    spread: spread({ base: 0.6, move: 1.8, perShot: 0.16, maxBloom: 1.8, adsMultiplier: 0.4 }),
    pattern: buildPattern({
      length: 30, straight: 3, straightKick: 0.08, climbShots: 9, climbKick: 0.18,
      swayKick: 0.04, swayAmplitude: 0.36, swayPeriod: 9, swayStartsRight: true, swayGrowth: 0.8,
    }),
    patternNoise: 0.04,
    patternNoiseLate: 0.16,
    recoveryMs: 360,
    adsZoom: [1.3],
    adsGunFov: 55,
  },
  {
    id: 'breach',
    name: 'Breach',
    class: 'shotgun',
    slot: 'primary',
    model: 'rifle',
    trains: 'Close flicks',
    job: 'One heavy shot, close in.',
    bestRange: [0, 10],
    fireMode: 'semi',
    fireIntervalMs: 900,
    pellets: 8,
    pelletSpread: 3.2,
    magazine: 6,
    reloadMs: 2600,
    equipMs: 420,
    damage: [
      { upTo: 9, head: 24, body: 15, leg: 12 },
      { upTo: 15, head: 18, body: 11, leg: 9 },
      { upTo: Infinity, head: 8, body: 5, leg: 4 },
    ],
    spread: spread({ base: 0, move: 0.8, sprint: 1, perShot: 0, maxBloom: 0, adsMultiplier: 1 }),
    pattern: tapPattern(6, 2.6, 0, 0.2),
    patternNoise: 0.3,
    recoveryMs: 700,
    adsZoom: [1.15],
    adsGunFov: 62,
  },
  {
    id: 'arc',
    name: 'Arc',
    class: 'rifle',
    slot: 'primary',
    model: 'rifle',
    trains: 'Sustained spray control',
    job: 'Stays steady in a long spray.',
    bestRange: [10, 40],
    fireMode: 'auto',
    fireIntervalMs: 84,
    magazine: 30,
    reloadMs: 2300,
    equipMs: 420,
    damage: [
      { upTo: 30, head: 92, body: 34, leg: 28 },
      { upTo: Infinity, head: 84, body: 31, leg: 26 },
    ],
    spread: spread({ base: 0.12, move: 3.4, perShot: 0.12, maxBloom: 1.6, adsMultiplier: 0.8 }),
    pattern: buildPattern({
      length: 30, straight: 4, straightKick: 0.07, climbShots: 9, climbKick: 0.21,
      swayKick: 0.035, swayAmplitude: 0.45, swayPeriod: 10, swayStartsRight: true, swayGrowth: 1,
    }),
    patternNoise: 0.035,
    patternNoiseLate: 0.18,
    recoveryMs: 380,
    adsZoom: [1.35],
    adsGunFov: 52,
  },
  {
    id: 'forge',
    name: 'Forge',
    class: 'rifle',
    slot: 'primary',
    model: 'rifle',
    trains: 'First-bullet discipline',
    job: 'Hits hard, climbs harder.',
    bestRange: [10, 50],
    fireMode: 'auto',
    fireIntervalMs: 108,
    magazine: 25,
    reloadMs: 2500,
    equipMs: 450,
    damage: [{ upTo: Infinity, head: 150, body: 40, leg: 34 }],
    spread: spread({ base: 0.1, move: 3.8, perShot: 0.22, maxBloom: 2.4, adsMultiplier: 0.85 }),
    pattern: buildPattern({
      length: 25, straight: 3, straightKick: 0.11, climbShots: 7, climbKick: 0.34,
      swayKick: 0.06, swayAmplitude: 0.65, swayPeriod: 8, swayStartsRight: false, swayGrowth: 1,
    }),
    patternNoise: 0.06,
    patternNoiseLate: 0.24,
    recoveryMs: 420,
    adsZoom: [1.35],
    adsGunFov: 52,
  },
  {
    id: 'tally',
    name: 'Tally',
    class: 'rifle',
    slot: 'primary',
    model: 'rifle',
    trains: 'Mid-range tapping',
    job: 'One clean shot at a time.',
    bestRange: [20, 60],
    fireMode: 'semi',
    fireIntervalMs: 222,
    magazine: 18,
    reloadMs: 2400,
    equipMs: 450,
    damage: [
      { upTo: 50, head: 120, body: 50, leg: 42 },
      { upTo: Infinity, head: 108, body: 45, leg: 38 },
    ],
    spread: spread({ base: 0.08, move: 3.6, perShot: 0.5, maxBloom: 2, adsMultiplier: 0.5 }),
    pattern: tapPattern(18, 0.78, 0.04, 0.1),
    patternNoise: 0.1,
    recoveryMs: 400,
    adsZoom: [2],
    adsGunFov: 46,
  },
  {
    id: 'pike',
    name: 'Pike',
    class: 'sniper',
    slot: 'primary',
    model: 'sniper',
    trains: 'Quick-scope flicks',
    job: 'Two hits from far away.',
    bestRange: [30, 70],
    fireMode: 'bolt',
    fireIntervalMs: 620,
    rechamberMs: 600,
    magazine: 5,
    reloadMs: 2300,
    equipMs: 500,
    damage: [{ upTo: Infinity, head: 160, body: 80, leg: 68 }],
    spread: spread({ base: 3, move: 4, perShot: 0, maxBloom: 0, adsMultiplier: 0.01 }),
    pattern: tapPattern(5, 2.4, 0, 0.2),
    patternNoise: 0.2,
    recoveryMs: 500,
    adsZoom: [4],
    adsGunFov: 52,
  },
  {
    id: 'kestrel',
    name: 'Kestrel',
    class: 'sniper',
    slot: 'primary',
    model: 'sniper',
    trains: 'Patience and timing',
    job: 'One hit, then a slow bolt.',
    bestRange: [40, 70],
    fireMode: 'bolt',
    fireIntervalMs: 1300,
    rechamberMs: 1300,
    magazine: 5,
    reloadMs: 3200,
    equipMs: 650,
    damage: [{ upTo: Infinity, head: 255, body: 160, leg: 128 }],
    spread: spread({ base: 5, move: 6, perShot: 0, maxBloom: 0, adsMultiplier: 0.004 }),
    pattern: tapPattern(5, 3.4, 0, 0.3),
    patternNoise: 0.3,
    recoveryMs: 700,
    adsZoom: [4, 8],
    adsGunFov: 52,
  },
  {
    id: 'grinder',
    name: 'Grinder',
    class: 'heavy',
    slot: 'primary',
    model: 'rifle',
    trains: 'Long tracking',
    job: 'Slow to raise, hard to stop.',
    bestRange: [10, 40],
    fireMode: 'auto',
    fireIntervalMs: 68,
    magazine: 80,
    reloadMs: 4200,
    equipMs: 700,
    damage: [
      { upTo: 30, head: 66, body: 28, leg: 23 },
      { upTo: Infinity, head: 57, body: 24, leg: 20 },
    ],
    spread: spread({
      base: 1.8, move: 2.8, perShot: -0.08, minBloom: -1.2, maxBloom: 0, adsMultiplier: 0.75,
    }),
    pattern: buildPattern({
      length: 80, straight: 2, straightKick: 0.1, climbShots: 10, climbKick: 0.16,
      swayKick: 0.015, swayAmplitude: 0.3, swayPeriod: 14, swayStartsRight: true, swayGrowth: 0.7,
    }),
    patternNoise: 0.045,
    patternNoiseLate: 0.14,
    recoveryMs: 520,
    adsZoom: [1.25],
    adsGunFov: 54,
  },
];

export const WEAPON_CATALOG: Readonly<Record<WeaponId, WeaponDefinition>> =
  Object.fromEntries(WEAPONS.map((weapon) => [weapon.id, weapon])) as Record<
    WeaponId,
    WeaponDefinition
  >;

export const WEAPON_IDS: readonly WeaponId[] = WEAPONS.map((weapon) => weapon.id);

export const PRIMARY_WEAPON_IDS: readonly WeaponId[] = WEAPONS
  .filter((weapon) => weapon.slot === 'primary')
  .map((weapon) => weapon.id);

export const SIDEARM_WEAPON_IDS: readonly WeaponId[] = WEAPONS
  .filter((weapon) => weapon.slot === 'sidearm')
  .map((weapon) => weapon.id);

export const WEAPON_CLASS_LABELS: Record<WeaponClass, string> = {
  sidearm: 'Sidearm',
  smg: 'SMG',
  shotgun: 'Shotgun',
  rifle: 'Rifle',
  sniper: 'Sniper',
  heavy: 'Heavy',
};

export type WeaponLoadout = {
  primary: WeaponId;
  sidearm: WeaponId;
  /** Chosen finish per gun; a gun that is not listed has the factory look. */
  finishes?: WeaponFinishes;
};

export type WeaponFinishes = Partial<Record<WeaponId, FinishId>>;

export function getLoadoutFinish(loadout: WeaponLoadout, id: WeaponId): FinishId {
  return loadout.finishes?.[id] ?? DEFAULT_FINISH_ID;
}

/** The loadout with another finish on one gun (kept per gun, equipped or not). */
export function withLoadoutFinish(
  loadout: WeaponLoadout,
  id: WeaponId,
  finish: FinishId,
): WeaponLoadout {
  const finishes = { ...loadout.finishes };
  if (finish === DEFAULT_FINISH_ID) delete finishes[id];
  else finishes[id] = finish;
  return { ...loadout, finishes };
}

export const DEFAULT_WEAPON_LOADOUT: WeaponLoadout = {
  primary: 'arc',
  sidearm: 'wren',
};

export function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === 'string' && value in WEAPON_CATALOG;
}

export function getWeapon(id: WeaponId): WeaponDefinition {
  return WEAPON_CATALOG[id];
}

/** Damage for one bullet (or pellet) at a distance and hit zone. */
export function resolveWeaponDamage(
  id: WeaponId,
  zone: 'head' | 'body' | 'leg',
  distance: number,
): number {
  const steps = WEAPON_CATALOG[id].damage;
  const step = steps.find((candidate) => distance <= candidate.upTo) ??
    steps[steps.length - 1];
  return step[zone];
}

/** Pattern kick for a spray index; past the end, the sway section repeats. */
export function resolvePatternKick(
  pattern: readonly SprayKick[],
  index: number,
): SprayKick {
  if (pattern.length === 0) {
    return [0, 0];
  }
  if (index < pattern.length) {
    return pattern[index];
  }
  const loopStart = Math.floor(pattern.length / 2);
  const loopLength = Math.max(1, pattern.length - loopStart);
  return pattern[loopStart + ((index - loopStart) % loopLength)];
}

/** Rounds per minute, for display. */
export function weaponRpm(weapon: WeaponDefinition): number {
  if (weapon.burst) {
    return Math.round((60000 / weapon.fireIntervalMs) * weapon.burst.count);
  }
  return Math.round(60000 / weapon.fireIntervalMs);
}
