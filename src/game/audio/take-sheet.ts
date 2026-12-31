import { loadAudioBuffer } from '../AssetLoader';

/**
 * Several takes of short sounds in one file: one request instead of ten. Every
 * take starts at a multiple of `slotS`, the kinds one after the other in the
 * order of `takes`. The files are FLAC, whose starts are exact to the sample,
 * made by scripts/audio/recordings.py (`write_sheet`) at the level they are
 * played at.
 */
export type SheetPlan<Kind extends string> = {
  readonly url: string;
  readonly slotS: number;
  readonly takes: Readonly<Record<Kind, number>>;
};

export type TakeOptions = {
  rate?: number;
  level?: number;
  /** Everything above is taken off (Hz): the same thing on softer ground. */
  lowpassHz?: number;
  /** It is gone after this long, faded from half of it (seconds). */
  lastsS?: number;
  /** Only takes of this foot: the first, third ... are the left one. */
  foot?: 'left' | 'right';
};

export class TakeSheet<Kind extends string> {
  /** Null: not there (yet). */
  buffer: AudioBuffer | null = null;
  private loading: Promise<boolean> | null = null;
  private readonly firsts = new Map<Kind, number>();
  /** By kind and foot. */
  private readonly lasts = new Map<string, number>();
  readonly slots: number;

  constructor(readonly plan: SheetPlan<Kind>) {
    let slot = 0;
    for (const kind of Object.keys(plan.takes) as Kind[]) {
      this.firsts.set(kind, slot);
      slot += plan.takes[kind];
    }
    this.slots = slot;
  }

  get isLoaded() {
    return this.buffer !== null;
  }

  load(context: BaseAudioContext): Promise<boolean> {
    return this.loading ??= loadAudioBuffer(context, this.plan.url).then((buffer) => {
      this.buffer = buffer;
      if (!buffer) this.loading = null;
      return buffer !== null;
    });
  }

  /** The slot of another take than the last one. */
  pick(kind: Kind, foot?: 'left' | 'right'): number {
    const count = this.plan.takes[kind];
    const key = foot ? kind + foot : kind;
    const step = foot ? 2 : 1;
    const from = foot === 'right' ? 1 : 0;
    const choices = Math.ceil((count - from) / step);
    let take = from + step * Math.floor(Math.random() * choices);
    if (take === this.lasts.get(key) && choices > 1) take = from + (take - from + step) % (choices * step);
    this.lasts.set(key, take);
    return this.firsts.get(kind)! + take;
  }

  /** Plays a take now. Null: the file is not there (yet). */
  play(context: BaseAudioContext, destination: AudioNode, kind: Kind, options: TakeOptions = {}): AudioBufferSourceNode | null {
    if (!this.buffer) {
      void this.load(context);
      return null;
    }
    const { rate = 1, level = 1, lowpassHz, lastsS, foot } = options;
    const source = context.createBufferSource();
    source.buffer = this.buffer;
    source.playbackRate.value = rate;
    let out: AudioNode = source;
    if (lowpassHz) {
      const tone = context.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = lowpassHz;
      out = out.connect(tone);
    }
    const now = context.currentTime;
    if (level !== 1 || lastsS) {
      const gain = context.createGain();
      gain.gain.value = level;
      if (lastsS) {
        gain.gain.setValueAtTime(level, now + lastsS / 2);
        gain.gain.linearRampToValueAtTime(0, now + lastsS);
      }
      out = out.connect(gain);
    }
    out.connect(destination);
    const { slotS } = this.plan;
    source.start(now, this.pick(kind, foot) * slotS, lastsS ? Math.min(slotS, lastsS * rate) : slotS);
    return source;
  }
}
