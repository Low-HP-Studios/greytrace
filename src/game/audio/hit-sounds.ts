import { gameNow } from '../game-clock';
import { type SheetPlan, TakeSheet } from './take-sheet';

/**
 * What a bullet sounds like when it arrives: on a target, a machine of metal
 * plates, and on a wall. Made from recordings by scripts/audio/make_hit_sounds.py,
 * which also sets their loudness: they play at level 1 into the bus of the hits.
 * One sound for the body and one for the head, for every gun; the hit that kills
 * is heard like any other.
 */

type HitPlan = SheetPlan<'body' | 'head'>;
const TAKES = { body: 5, head: 4 } as const;
const HIT_SLOT_S = 0.34;
export const HIT_SHEET: HitPlan = { url: '/assets/audio/hits.flac', slotS: HIT_SLOT_S, takes: TAKES };

/** What a gun collection has in place of that (`GunLook.hitSound`), made by make_squash_hits.py. */
export type SkinHitSoundId = 'squash';
export const SKIN_HIT_SHEETS: Record<SkinHitSoundId, HitPlan> = {
  squash: { url: '/assets/audio/hits-squash.flac', slotS: HIT_SLOT_S, takes: TAKES },
};

/** How hits in a row are heard. */
export const SPRAY = {
  /** So close together they are one: the pellets of a shell, two people in one line (ms). Less than the gap of the fastest gun. */
  togetherMs: 25,
  /** One this soon after another is heard short, or the ends of a spray run into one rattle (ms). */
  underMs: 170,
  /** Short: whole up to here, gone there. The clatter of a hit begins at 62 ms (seconds). */
  wholeS: 0.045,
  goneS: 0.085,
  /** The one before makes room for the newest in this (seconds). */
  takeoverS: 0.012,
};

export type WallKind = 'concrete' | 'metal';
export const WALL_SHEET = {
  url: '/assets/audio/walls.flac', slotS: 0.2, takes: { concrete: 3, metal: 3 },
} as const satisfies SheetPlan<string>;

/** How a bullet in a wall is heard: near ones only, and never a wall of noise in a spray. */
export const WALL_HEARD = {
  /** As loud as it is made up to here, nothing from there on (metres). */
  fullM: 4,
  goneM: 24,
  /** Of a spray only every so many milliseconds one, and of the pellets of one shot only the first. */
  apartMs: 150,
};

/** Up to 3% higher or lower. */
const JITTER = 0.03;
const jitter = () => 1 + (Math.random() * 2 - 1) * JITTER;

export class WallSpacing {
  private lastMs = -Infinity;

  /** How loud this one is, 0: not at all. */
  next(nowMs: number, metres: number): number {
    const { fullM, goneM, apartMs } = WALL_HEARD;
    const share = Math.min(1, Math.max(0, (goneM - metres) / (goneM - fullM)));
    if (share <= 0.05 || nowMs - this.lastMs < apartMs) return 0;
    this.lastMs = nowMs;
    return share * share;
  }

  reset(): void {
    this.lastMs = -Infinity;
  }
}

type Playing = { source: AudioBufferSourceNode; gain: GainNode };

/** Plays hits one at a time: the newest takes over, so a spray or a shell full of pellets is no louder than one. */
export class HitVoice {
  private playing: Playing | null = null;
  private lastMs = -Infinity;
  private lastHead = false;

  play(context: BaseAudioContext, output: AudioNode, sheet: TakeSheet<'body' | 'head'>, kind: 'body' | 'head', nowMs: number): void {
    const since = nowMs - this.lastMs;
    const head = kind === 'head';
    // Of those that count as one only a head is still worth saying.
    if (since < SPRAY.togetherMs && (this.lastHead || !head)) return;
    if (!sheet.buffer) {
      void sheet.load(context);
      return;
    }
    const now = context.currentTime;
    if (this.playing) {
      const { source, gain } = this.playing;
      // A short one may be on its way down already: from where it is.
      holdAt(gain.gain, now);
      gain.gain.linearRampToValueAtTime(0, now + SPRAY.takeoverS);
      source.stop(now + SPRAY.takeoverS + 0.005);
    }
    const source = context.createBufferSource();
    source.buffer = sheet.buffer;
    source.playbackRate.value = jitter();
    const gain = context.createGain();
    source.connect(gain).connect(output);
    source.start(now, sheet.pick(kind) * sheet.plan.slotS, sheet.plan.slotS);
    if (since < SPRAY.underMs) {
      gain.gain.setValueAtTime(1, now + SPRAY.wholeS);
      gain.gain.linearRampToValueAtTime(0, now + SPRAY.goneS);
      source.stop(now + SPRAY.goneS + 0.005);
    }
    const playing = this.playing = { source, gain };
    source.onended = () => {
      if (this.playing === playing) this.playing = null;
    };
    this.lastMs = nowMs;
    this.lastHead = head;
  }

  forget(): void {
    this.playing = null;
    this.lastMs = -Infinity;
  }
}

/** Stops what was planned for it and stays at the value it has now. */
function holdAt(param: AudioParam, now: number): void {
  if (param.cancelAndHoldAtTime) {
    param.cancelAndHoldAtTime(now);
    return;
  }
  const { value } = param;
  param.cancelScheduledValues(now);
  param.setValueAtTime(value, now);
}

export class HitSounds {
  private readonly hits = new TakeSheet(HIT_SHEET);
  private readonly skins: Record<SkinHitSoundId, TakeSheet<'body' | 'head'>> = { squash: new TakeSheet(SKIN_HIT_SHEETS.squash) };
  private readonly walls = new TakeSheet(WALL_SHEET);
  private readonly spacing = new WallSpacing();
  private readonly voice = new HitVoice();

  async load(context: BaseAudioContext): Promise<boolean> {
    return (await Promise.all([this.hits.load(context), this.walls.load(context)])).every(Boolean);
  }

  loadSkin(context: BaseAudioContext, skin: SkinHitSoundId): Promise<boolean> {
    return this.skins[skin].load(context);
  }

  /** In the frame a bullet meets somebody. `skin`: of the gun that fired; without its file the common one is heard. */
  hit(context: BaseAudioContext, output: AudioNode, kind: 'body' | 'head', skin: SkinHitSoundId | null): void {
    const own = skin && this.skins[skin];
    if (own && !own.isLoaded) void own.load(context);
    this.voice.play(context, output, own?.isLoaded ? own : this.hits, kind, gameNow());
  }

  /** In the frame a bullet stops in a wall, so many metres from the player. */
  wall(context: BaseAudioContext, output: AudioNode, kind: WallKind, metres: number): void {
    const level = this.spacing.next(gameNow(), metres);
    if (level > 0) this.walls.play(context, output, kind, { rate: jitter(), level });
  }

  forget(): void {
    this.spacing.reset();
    this.voice.forget();
  }
}
