/**
 * What the hands feel, as data: how strong the two motors of a controller run
 * and for how long, and how the trigger of a PS5 controller pushes back.
 *
 * Every number is a start value from a model, nobody's hands have judged it yet.
 * They are read at each use: the trial page (review/pad/) and the tuning menu
 * change them in place, so never keep a copy of one. The file knows no browser.
 *
 * Strengths go from 0 to 1, before the player's own strength slider. "strong" is
 * the heavy, slow motor on the left, "weak" the light, quick one on the right.
 */
import type { MoveEvent } from "../../sim/movement/state";
import { type GunRules, recoilAt } from "../weapons/gun-rules";
import type { ReloadCue } from "../weapons/reloads/plan";

export type Buzz = { strong: number; weak: number; ms: number };

export const FEEL = {
  /** The shot comes out of the gun's own rules (`shotFeel`): a tuned gun changes its feel by itself. */
  shot: {
    /** Damage of a whole shot and view kick in degrees that count as nothing and as the most. */
    hitLow: 7, hitHigh: 135,
    kickLow: 0.17, kickHigh: 4,
    /** From the lightest gun, and how much the heaviest has on top (weak: has less). */
    strongFrom: 0.2, strongMore: 0.8,
    weakFrom: 0.65, weakLess: 0.35,
    msFrom: 25, msMore: 85,
    /** A beat takes at most this share of the time to the next shot. */
    gapShare: 0.6,
    /** Guns quicker than this get one steady run instead of beats, which would melt together or get lost. */
    runUnderMs: 80,
    /** The run begins with this much at full strength, then goes on with `runShare` of it. */
    runFirstMs: 60,
    runShare: 0.7,
    /** Each shot carries the run on until this long after the next one is due. */
    runOverMs: 40,
    /** The small motor inside the right trigger of an Xbox controller, as a share of "strong". */
    triggerShare: 0.6,
  },
  dryFire: { strong: 0, weak: 0.35, ms: 18 },
  /** Only with "Hits" switched on: it drowns under the shots and says less than the mark. */
  hit: { strong: 0, weak: 0.7, ms: 15 },
  /** A fist that lands. */
  punch: { strong: 0.3, weak: 0.3, ms: 40 },
  heavyPunch: { strong: 0.7, weak: 0.5, ms: 90 },
  /** Above every gun's own "weak", so it comes through a spray. */
  kill: { strong: 0.25, weak: 1, ms: 45 },
  headKill: { strong: 0.45, weak: 1, ms: 70 },
  /** Kills of one shot: this far apart and this many. */
  kills: { apartMs: 70, most: 3 },
  /** What a reload's touches feel like; `CUE_TOUCH` says which is which. */
  reload: {
    light: { strong: 0, weak: 0.25, ms: 15 },
    seated: { strong: 0.35, weak: 0.3, ms: 30 },
    shut: { strong: 0.3, weak: 0.45, ms: 25 },
  },
  /** Nothing under `from` m/s, then 1 / `per` of "strong" for each m/s more. */
  landing: { from: 5, per: 16, most: 0.6, weak: 0.1, msFrom: 40, msMore: 40 },
  slide: { strong: 0.3, weak: 0.2, ms: 110 },
  slideWithoutPush: { strong: 0.15, weak: 0.1, ms: 60 },
  /** Times how good the kick was. */
  wallKick: { strong: 0.45, weak: 0.3, ms: 45 },
  /** A perfect boost; a good one is half of it, as its `quality` says. */
  ledgeThrow: { strong: 0.6, weak: 0.4, ms: 80 },
  /** The arcs of the boost's sign turn gold: a tick, far under the throw that may follow. */
  ledgeMoment: { strong: 0, weak: 0.3, ms: 20 },
  jumpPad: { strong: 0.5, weak: 0.3, ms: 140 },
  /** 3, 2, 1 and Go of a challenge. */
  count: { strong: 0, weak: 0.3, ms: 20 },
  go: { strong: 0, weak: 0.6, ms: 60 },
  /**
   * "Try it" in the settings: the pressure point alone, then one shot, three in a
   * row and a kill, with this much between them. `gapMs`: the gun's own time
   * between shots, but no less and no more than this.
   */
  tryOut: { wallMs: 2500, pauseMs: 700, tailMs: 400, gapMs: { least: 60, most: 350 } },
  /** Below this a motor only hums, so it stands still. */
  leastStrength: 0.05,
  /** The right trigger of a PS5 controller. Zones 0 to 9 of its way, strengths 1 to 8, 0 is loose. */
  trigger: {
    /**
     * The pressure point: it begins at zone `wallFrom` and gives way at `wallTo`.
     * It has to be where the game fires, or the shot does not break with it.
     */
    wallFrom: 2, wallTo: 3,
    /** Strength of the lightest gun, and how much the heaviest has on top. Thin on guns that are held down. */
    autoWallFrom: 1, autoWallMore: 3,
    wallStrengthFrom: 2, wallStrengthMore: 6,
    /** The kick against the finger. */
    kickFrom: 2, kickStrengthFrom: 3, kickStrengthMore: 5,
    /** Shot by shot: a beat of this speed for one beat at least (12 a second is one in 83 ms). */
    kickHz: 12, kickLeastMs: 85,
    /** 1: such a gun kicks with one steady push over the whole way instead of a beat. */
    kickIsPush: 0, pushMs: 60,
    /** Held down: beats go on until this long after the next shot is due. */
    autoOverMs: 40,
    /** A burst: until this long after its last shot. */
    burstOverMs: 60,
  },
};

export type ShotFeel = Buzz & {
  /** 0 for the lightest gun, 1 for the heaviest. */
  weight: number;
  /** Time to the next shot while it fires as fast as it can. */
  gapMs: number;
  /** One steady run instead of beats. */
  run: boolean;
};

const clamp = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));
/** Where a value lies between two others, by how many times larger it is: 0 to 1. */
const placeBetween = (value: number, low: number, high: number) =>
  value > low && high > low ? Math.min(1, Math.log(value / low) / Math.log(high / low)) : 0;

/** The view kick is taken from the first shots of a spray. */
const KICKS_SEEN = 4;

/** Which rules of a gun its feel is made of. */
export type FeltGun = Pick<GunRules, "fireMode" | "fireIntervalMs" | "burst" | "damage" | "pellets" | "recoil" | "hopUp">;

export function shotFeel(gun: FeltGun): ShotFeel {
  const { shot } = FEEL;
  const hit = gun.damage * (gun.pellets?.length ?? 1);
  const kick = (recoilAt(gun, KICKS_SEEN)[0] - recoilAt(gun, 0)[0]) / KICKS_SEEN + (gun.hopUp ?? 0);
  const weight = (placeBetween(hit, shot.hitLow, shot.hitHigh) + placeBetween(kick, shot.kickLow, shot.kickHigh)) / 2;
  const gapMs = gun.burst ? gun.burst.intervalMs : gun.fireIntervalMs;
  const run = gapMs < shot.runUnderMs;
  return {
    weight,
    gapMs,
    run,
    strong: clamp(shot.strongFrom + shot.strongMore * weight, 0, 1),
    weak: clamp(shot.weakFrom - shot.weakLess * weight, 0, 1),
    ms: run ? shot.runFirstMs : Math.min(shot.msFrom + shot.msMore * weight, shot.gapShare * gapMs),
  };
}

/**
 * One state of a trigger. `wall` gives way between two zones, `push` is steady
 * and `beat` knocks `hz` times a second, both from a zone on.
 */
export type TriggerFeel = Readonly<{
  kind: "off" | "wall" | "push" | "beat";
  from: number;
  to: number;
  strength: number;
  hz: number;
}>;

export const LOOSE: TriggerFeel = { kind: "off", from: 0, to: 0, strength: 0, hz: 0 };

export const sameTrigger = (a: TriggerFeel, b: TriggerFeel) => a === b || (
  a.kind === b.kind && a.from === b.from && a.to === b.to && a.strength === b.strength && a.hz === b.hz
);

export type GunTrigger = {
  /** While the gun is ready. */
  wall: TriggerFeel;
  /** When it fires, for `kickMs` after a shot (a burst: after its first one). */
  kick: TriggerFeel;
  kickMs: number;
};

export function gunTrigger(gun: FeltGun): GunTrigger {
  const { trigger } = FEEL;
  const { weight, gapMs, ms } = shotFeel(gun);
  const auto = gun.fireMode === "auto";
  const wallStrength = auto
    ? trigger.autoWallFrom + trigger.autoWallMore * weight
    : trigger.wallStrengthFrom + trigger.wallStrengthMore * weight;
  const wall: TriggerFeel = {
    kind: "wall", from: trigger.wallFrom, to: trigger.wallTo, strength: Math.round(wallStrength), hz: 0,
  };
  const strength = Math.round(trigger.kickStrengthFrom + trigger.kickStrengthMore * weight);
  const beat = (hz: number): TriggerFeel => ({ kind: "beat", from: trigger.kickFrom, to: 0, strength, hz: Math.round(hz) });
  if (auto) return { wall, kick: beat(1000 / gapMs), kickMs: gapMs + trigger.autoOverMs };
  if (gun.burst) return { wall, kick: beat(1000 / gapMs), kickMs: (gun.burst.count - 1) * gapMs + trigger.burstOverMs };
  if (trigger.kickIsPush) {
    return { wall, kick: { kind: "push", from: 0, to: 0, strength, hz: 0 }, kickMs: trigger.pushMs };
  }
  return { wall, kick: beat(trigger.kickHz), kickMs: Math.max(trigger.kickLeastMs, ms) };
}

type Touch = keyof typeof FEEL.reload;

/** Null: nothing meets metal there, or the next touch follows at once. */
export const CUE_TOUCH: Readonly<Record<ReloadCue, Touch | null>> = {
  magRelease: null, magOut: "light", magPouch: null, magIn: "seated", magSlap: "shut",
  chargingBack: "light", chargingForward: "light",
  slideRelease: "light",
  boltUp: "light", boltBack: "light", boltForward: "light", boltDown: "shut",
  shellInsert: "light", pumpBack: "light", pumpForward: "light",
  cylinderOpen: "light", shellsEject: "light", speedloaderIn: "seated", cylinderClose: "shut",
  coverOpen: "light", boxOut: "light", boxIn: "seated", beltLay: null, coverClose: "shut",
};

export type FeltMove = Pick<MoveEvent, "type" | "impact" | "quality" | "pushed" | "goesOn" | "boosted">;

/** What a step of the movement feels like, written into `out`; false for the many that are not felt. */
export function moveFeel(event: FeltMove, out: Buzz): boolean {
  const { landing } = FEEL;
  let share = 1;
  let felt: Buzz | null = null;
  switch (event.type) {
    case "landed": {
      const strong = clamp((event.impact - landing.from) / landing.per, 0, landing.most);
      if (strong <= 0) return false;
      out.strong = strong;
      out.weak = landing.weak;
      out.ms = landing.msFrom + landing.msMore * (strong / landing.most);
      return true;
    }
    case "slideStarted":
      // After a drop the same slide goes on.
      if (!event.goesOn) felt = event.pushed ? FEEL.slide : FEEL.slideWithoutPush;
      break;
    case "kicked":
      felt = FEEL.wallKick;
      share = clamp(event.quality, 0, 1);
      break;
    case "jumped":
      if (!event.boosted) break;
      felt = FEEL.ledgeThrow;
      share = clamp(event.quality, 0, 1);
      break;
    case "padLaunched":
      felt = FEEL.jumpPad;
      break;
  }
  if (!felt) return false;
  out.strong = felt.strong * share;
  out.weak = felt.weak * share;
  out.ms = felt.ms;
  return true;
}
