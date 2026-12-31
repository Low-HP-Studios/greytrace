import { loadAudioBuffer } from '../AssetLoader';
import type { MeleeLookId } from '../weapons/melee-looks';

/**
 * The sounds of a knife: its strikes, what it meets, and its own small noises. The files are made by
 * scripts/audio/make_rigger_sounds.py and make_fantail_sounds.py and play at level 1 into the bus of the hits, as those of the fist do. They are
 * loaded only for a knife that is chosen. A missing file is silence.
 */
const STRIKES = { slash: 3, stab: 2, cut: 3, pierce: 2, wall: 3 } as const;
/** `tick`: the ring on the finger, `catch`: the grip in the hand, `clap`: the boards of a fan shut on it. */
type Hand = 'spin' | 'catch' | 'draw' | 'away' | 'flash' | 'bar' | 'tick' | 'clap';
export type KnifeSound = keyof typeof STRIKES | Hand;
const TAKES: Record<MeleeLookId, Partial<Record<KnifeSound, number>>> = {
  rigger: { ...STRIKES, spin: 3, catch: 2, draw: 1, away: 1, flash: 1, bar: 3 },
  fantail: { ...STRIKES, tick: 4, catch: 3, clap: 2, away: 1 },
};
/** One to be played now. `take`: which bar, 0 for the first. */
export type KnifeCue = { sound: KnifeSound; level?: number; rate?: number; take?: number };
export const getKnifeSounds = (look: MeleeLookId) => Object.keys(TAKES[look]) as readonly KnifeSound[];

export const knifeSoundUrls = (look: MeleeLookId, sound: KnifeSound): string[] => {
  const takes = TAKES[look][sound] ?? 0;
  return Array.from({ length: takes }, (_, i) => `/assets/audio/melee/${look}/${sound}${takes > 1 ? `-${i + 1}` : ''}.flac`);
};

/** One that is cut short fades in this, or it would click (seconds). */
const CUT_S = 0.02;
/** No two are quite the same. */
const RATE = { from: 0.97, more: 0.06 };
/** The bars are three notes, the first one for the first bar: no take of them is picked by chance, and none is out of tune. */
const isTuned = (sound: KnifeSound) => sound === 'bar' || sound === 'flash';

type Takes = { buffers: (AudioBuffer | null)[]; last: number };
type Playing = { source: AudioBufferSourceNode; gain: GainNode; level: number };

export class KnifeSounds {
  private look: MeleeLookId | null = null;
  private takes = new Map<KnifeSound, Takes>();
  private loading: Promise<void> | null = null;
  /** What ends with a motion that is cut short: a strike in the air, and the noises of the hand. */
  private readonly playing: Record<'strike' | 'hand', Playing[]> = { strike: [], hand: [] };

  /** Loads what is there; asked again it loads what was missing. */
  load(context: BaseAudioContext, look: MeleeLookId): Promise<void> {
    if (look !== this.look) this.unload();
    this.look = look;
    this.loading ??= Promise.all(getKnifeSounds(look).map(async (sound) => {
      const buffers = await Promise.all(knifeSoundUrls(look, sound).map((url) => loadAudioBuffer(context, url)));
      if (this.look === look) this.takes.set(sound, { buffers, last: 0 });
      return buffers.every(Boolean);
    })).then((complete) => {
      if (this.look === look && !complete.every(Boolean)) this.loading = null;
    });
    return this.loading;
  }

  /** It is no longer chosen. */
  unload(): void {
    this.look = this.loading = null;
    this.takes = new Map();
  }

  /** `intoS`: how much of it has gone by already; below 0 it starts that much later. */
  strike(context: BaseAudioContext, destination: AudioNode, sound: 'slash' | 'stab', intoS: number): void {
    this.stop(context, 'strike');
    this.start(context, destination, sound, intoS, 1, 1, 'strike');
  }

  /** In the frame it lands. */
  land(context: BaseAudioContext, destination: AudioNode, on: 'cut' | 'pierce' | 'wall'): void {
    this.start(context, destination, on, 0, 1, 1, null);
  }

  /** `take`: of the bars, 0 for the first. */
  hand(context: BaseAudioContext, destination: AudioNode, sound: KnifeSound, level: number, rate: number, take: number): void {
    this.start(context, destination, sound, 0, level, rate, 'hand', take);
  }

  stop(context: BaseAudioContext, kind: 'strike' | 'hand'): void {
    const now = context.currentTime;
    for (const { source, gain, level } of this.playing[kind]) {
      gain.gain.setValueAtTime(level, now);
      gain.gain.linearRampToValueAtTime(0, now + CUT_S);
      source.stop(now + CUT_S + 0.005);
    }
    this.playing[kind].length = 0;
  }

  /** The bus they played on is gone. */
  forget(): void {
    this.playing.strike.length = this.playing.hand.length = 0;
  }

  private start(
    context: BaseAudioContext, destination: AudioNode, sound: KnifeSound, intoS: number, level: number, rate: number,
    kind: 'strike' | 'hand' | null, take?: number,
  ): void {
    const buffer = this.pick(sound, take);
    if (!buffer) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = isTuned(sound) ? rate : rate * (RATE.from + Math.random() * RATE.more);
    const gain = context.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(destination);
    source.start(context.currentTime + Math.max(0, -intoS), Math.max(0, intoS));
    if (!kind) return;
    const list = this.playing[kind];
    const playing = { source, gain, level };
    list.push(playing);
    source.onended = () => {
      const at = list.indexOf(playing);
      if (at >= 0) list.splice(at, 1);
    };
  }

  /** Another take than the last one. */
  private pick(sound: KnifeSound, take?: number): AudioBuffer | null {
    const takes = this.takes.get(sound);
    if (!takes) return null;
    const { buffers } = takes;
    if (take !== undefined && isTuned(sound)) return buffers[Math.min(take, buffers.length - 1)];
    const from = buffers.length > 1 ? takes.last + 1 + Math.floor(Math.random() * (buffers.length - 1)) : 0;
    for (let i = 0; i < buffers.length; i += 1) {
      const n = (from + i) % buffers.length;
      if (!buffers[n]) continue;
      takes.last = n;
      return buffers[n];
    }
    return null;
  }
}
