import { gameNow } from '../game-clock';
import { type SheetPlan, TakeSheet } from './take-sheet';

/**
 * What a bullet sounds like when it arrives: on a target, a machine of metal
 * plates, and on a wall. Made from recordings by scripts/audio/make_hit_sounds.py,
 * which also sets their loudness: they play at level 1 into the bus of the hits.
 */

export const HIT_SHEET = {
  url: '/assets/audio/hits.flac', slotS: 0.2, takes: { body: 4, head: 3 },
} as const satisfies SheetPlan<string>;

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

/**
 * Nine pellets of one shell meet somebody in the same frame. All at full level they are 16 dB over one hit and louder
 * than the gun: the second counts half, the third a third, and so on.
 */
export class HitCrowd {
  private lastMs = -Infinity;
  private count = 0;

  /** How loud this one is. */
  next(nowMs: number): number {
    this.count = nowMs - this.lastMs < 1 ? this.count + 1 : 1;
    this.lastMs = nowMs;
    return 1 / this.count;
  }

  reset(): void {
    this.lastMs = -Infinity;
  }
}

export class HitSounds {
  private readonly hits = new TakeSheet(HIT_SHEET);
  private readonly walls = new TakeSheet(WALL_SHEET);
  private readonly spacing = new WallSpacing();
  private readonly crowd = new HitCrowd();

  async load(context: BaseAudioContext): Promise<boolean> {
    return (await Promise.all([this.hits.load(context), this.walls.load(context)])).every(Boolean);
  }

  /** In the frame a bullet meets somebody. */
  hit(context: BaseAudioContext, output: AudioNode, kind: 'body' | 'head'): void {
    this.hits.play(context, output, kind, { rate: jitter(), level: this.crowd.next(gameNow()) });
  }

  /** In the frame a bullet stops in a wall, so many metres from the player. */
  wall(context: BaseAudioContext, output: AudioNode, kind: WallKind, metres: number): void {
    const level = this.spacing.next(gameNow(), metres);
    if (level > 0) this.walls.play(context, output, kind, { rate: jitter(), level });
  }

  forget(): void {
    this.spacing.reset();
    this.crowd.reset();
  }
}
