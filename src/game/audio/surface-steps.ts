import { loadAudioBuffer } from '../AssetLoader';

/**
 * Footsteps for the beach surfaces: sand steps and shallow-water splashes
 * (synthesized by scripts/audio/make_beach_steps.py, project-owned). Four
 * variants each, picked at random without repeating the last one, levelled
 * to the same peak as the default footsteps.
 */

export type StepSurface = 'sand' | 'water';

const VARIANTS = 4;
const URL_BASE = '/assets/audio/footsteps/beach/';
/** Peak each step is levelled to (matches TARGET_FOOTSTEP_PEAK in Audio.ts). */
const TARGET_PEAK = 0.12;
/** Water splashes sit a little above the sand steps. */
const SURFACE_GAIN: Record<StepSurface, number> = { sand: 1.05, water: 1.25 };

export class SurfaceStepPlayer {
  private readonly buffers: Record<StepSurface, AudioBuffer[]> = { sand: [], water: [] };
  private readonly gains: Record<StepSurface, number[]> = { sand: [], water: [] };
  private readonly last: Record<StepSurface, number> = { sand: -1, water: -1 };
  private loading: Promise<void> | null = null;

  constructor(
    private readonly context: AudioContext,
    private readonly destination: AudioNode,
  ) {}

  preload(): Promise<void> {
    if (!this.loading) {
      this.loading = Promise.all(
        (['sand', 'water'] as const).flatMap((surface) =>
          Array.from({ length: VARIANTS }, async (_, i) => {
            const buffer = await loadAudioBuffer(this.context, `${URL_BASE}${surface}_${i + 1}.ogg`);
            if (!buffer) return;
            this.buffers[surface].push(buffer);
            this.gains[surface].push(TARGET_PEAK / Math.max(peakOf(buffer), 0.001));
          }),
        ),
      ).then(() => undefined);
    }
    return this.loading;
  }

  /** Plays one step; false when the surface's sounds have not loaded yet. */
  play(surface: StepSurface, playbackRate: number): boolean {
    const list = this.buffers[surface];
    if (list.length === 0) {
      void this.preload();
      return false;
    }
    let index = Math.floor(Math.random() * list.length);
    if (index === this.last[surface] && list.length > 1) index = (index + 1) % list.length;
    this.last[surface] = index;
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    source.buffer = list[index];
    source.playbackRate.value = Math.min(1.35, Math.max(0.8, playbackRate)) * (0.95 + Math.random() * 0.1);
    const gain = this.context.createGain();
    gain.gain.value = this.gains[surface][index] * SURFACE_GAIN[surface] * (0.9 + Math.random() * 0.2);
    source.connect(gain);
    gain.connect(this.destination);
    source.start(now);
    return true;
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
