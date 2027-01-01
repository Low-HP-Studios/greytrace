import { loadAudioBuffer } from '../AssetLoader';
import { type SheetPlan, TakeSheet } from './take-sheet';

/**
 * What the player's feet and clothes sound like, by the ground he is on.
 *
 * Concrete and rubber mats (`hall/`), running, the push of a jump, a landing, a
 * slide, a crouch, a kick off a wall and a throw off a ledge (`moves.flac`) are recordings, cut and levelled by
 * scripts/audio/make_move_sounds.py: they play at level 1 into the bus of the
 * footsteps. Sand and shallow water (`beach/`) are made by make_beach_steps.py
 * and levelled here. Never the same take twice in a row, and a left foot takes
 * a left step: files and slots 1 and 3 are the left foot, 2 and 4 the right one.
 */

export type StepSurface = 'sand' | 'water' | 'concrete' | 'rubber';
export type Foot = 'left' | 'right';

const VARIANTS = 4;
const SURFACES: readonly StepSurface[] = ['sand', 'water', 'concrete', 'rubber'];
const FOLDER: Record<StepSurface, string> = { sand: 'beach', water: 'beach', concrete: 'hall', rubber: 'hall' };
/** Peak a made step is levelled to. The recordings (null) are used as they are. */
const PEAK: Record<StepSurface, number | null> = { sand: 0.126, water: 0.15, concrete: null, rubber: null };

export const MOVE_SHEET = {
  url: '/assets/audio/footsteps/moves.flac', slotS: 0.75, takes: { run: 4, jump: 2, land: 2, slide: 2, crouch: 2, kick: 3, throw: 2 },
} as const satisfies SheetPlan<string>;

/** The recordings were made on concrete: what is left of a landing or a slide on other ground (Hz, and how loud). */
const SOFTER: Record<StepSurface, { hz: number; level: number } | null> = {
  concrete: null,
  rubber: { hz: 900, level: 0.8 },
  sand: { hz: 1300, level: 0.75 },
  water: { hz: 800, level: 0.65 },
};
/** A slide without the push: duller, softer and shorter. */
const PLAIN_SLIDE = { rate: 0.94, hz: 800, level: 0.7, lastsS: 0.5 };
const between = (from: number, to: number) => from + Math.random() * (to - from);

type Step = { buffer: AudioBuffer; gain: number };

/** The kick off a wall and the throw off a ledge stand out over steps and landings by this much more than their file holds. */
const TRICK_LEVEL = 1.5;

export class SurfaceStepPlayer {
  private readonly steps: Record<StepSurface, (Step | null)[]> = { sand: [], water: [], concrete: [], rubber: [] };
  /** By ground, and for the recordings by foot too: made steps have no left and right. */
  private readonly last = new Map<string, number>();
  private readonly moves = new TakeSheet(MOVE_SHEET);
  private loading: Promise<void> | null = null;

  constructor(
    private readonly context: AudioContext,
    public destination: AudioNode,
  ) {}

  preload(): Promise<void> {
    this.loading ??= Promise.all([
      this.moves.load(this.context),
      ...SURFACES.flatMap((surface) => Array.from({ length: VARIANTS }, async (_, i) => {
        const buffer = await loadAudioBuffer(this.context, `/assets/audio/footsteps/${FOLDER[surface]}/${surface}_${i + 1}.ogg`);
        const peak = PEAK[surface];
        this.steps[surface][i] = buffer && { buffer, gain: peak === null ? 1 : peak / Math.max(peakOf(buffer), 0.001) };
      })),
    ]).then(() => undefined);
    return this.loading;
  }

  /** One step. `rate`: how fast his feet go, 1 for a walk. `sprints`: harder ones. False when its sounds are not there yet. */
  play(surface: StepSurface, foot: Foot, rate: number, sprints = false): boolean {
    if (surface === 'concrete' && sprints && this.moves.isLoaded) {
      this.moves.play(this.context, this.destination, 'run', { foot, rate: between(0.97, 1.03), level: between(0.9, 1) });
      return true;
    }
    const list = this.steps[surface];
    const made = PEAK[surface] !== null;
    const key = made ? surface : surface + foot;
    let index = made ? Math.floor(Math.random() * VARIANTS) : (foot === 'left' ? 0 : 1) + (Math.random() < 0.5 ? 0 : 2);
    if (index === this.last.get(key)) index = (index + (made ? 1 : 2)) % VARIANTS;
    this.last.set(key, index);
    const step = list[index] ?? list.find(Boolean);
    if (!step) {
      void this.preload();
      return false;
    }
    const source = this.context.createBufferSource();
    source.buffer = step.buffer;
    // A recording is only a little faster at a faster pace: it is the same boot.
    source.playbackRate.value = made
      ? Math.min(1.35, Math.max(0.8, rate)) * between(0.95, 1.05)
      : Math.min(1.04, Math.max(0.96, rate)) * between(0.98, 1.02);
    const gain = this.context.createGain();
    gain.gain.value = step.gain * (made ? between(0.9, 1.1) : between(0.85, 1));
    source.connect(gain).connect(this.destination);
    source.start(this.context.currentTime);
    return true;
  }

  /** His feet leave the ground by a jump. */
  jump(surface: StepSurface): void {
    this.move('jump', surface);
  }

  land(surface: StepSurface): void {
    this.move('land', surface);
    // The boots alone would be a knock from under the sand or the water.
    if (surface === 'sand' || surface === 'water') this.play(surface, 'left', 0.85);
  }

  /** `pushed`: with the push of a fresh slide. */
  slide(surface: StepSurface, pushed: boolean): void {
    const soft = SOFTER[surface];
    if (pushed) return this.move('slide', surface);
    this.moves.play(this.context, this.destination, 'slide', {
      rate: PLAIN_SLIDE.rate * between(0.98, 1.02), lowpassHz: Math.min(PLAIN_SLIDE.hz, soft?.hz ?? Infinity),
      level: PLAIN_SLIDE.level * (soft?.level ?? 1), lastsS: PLAIN_SLIDE.lastsS,
    });
  }

  /** Clothes, wherever he is. */
  crouch(): void {
    this.move('crouch', 'concrete');
  }

  /** Off a wall, whatever the ground is; `quality`: how well it was timed, 1 is perfect. */
  kick(quality: number): void {
    this.moves.play(this.context, this.destination, 'kick', { rate: between(0.97, 1.03), level: TRICK_LEVEL * (0.6 + 0.4 * quality) });
  }

  /** Thrown on off a ledge: a push and a rush of air, where a jump is only the push. */
  throwOn(): void {
    this.moves.play(this.context, this.destination, 'throw', { rate: between(0.98, 1.03), level: TRICK_LEVEL });
  }

  private move(kind: keyof typeof MOVE_SHEET.takes, surface: StepSurface): void {
    const soft = SOFTER[surface];
    this.moves.play(this.context, this.destination, kind, { rate: between(0.97, 1.03), lowpassHz: soft?.hz, level: soft?.level });
  }
}

function peakOf(buffer: AudioBuffer): number {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
    }
  }
  return peak;
}
