import { loadAudioBuffer } from '../AssetLoader';
import type { PunchWeight } from './fight-voice';

/**
 * The sounds of a punch: the arm in the air, and the fist on a body or on something
 * hard. The files are cut from recordings by scripts/audio/make_melee_sounds.py, which also sets their
 * loudness: they play at level 1 into the bus of the hits. A missing file is silence.
 */

export const MELEE_SOUNDS = ['swing', 'heavySwing', 'body', 'heavy', 'wall'] as const;
type MeleeSound = (typeof MELEE_SOUNDS)[number];
const TAKES: Record<MeleeSound, number> = { swing: 3, heavySwing: 2, body: 3, heavy: 3, wall: 3 };
export const meleeSoundUrls = (sound: MeleeSound) =>
  Array.from({ length: TAKES[sound] }, (_, index) => `/assets/audio/melee/${sound}-${index + 1}.flac`);

/** The swing fits a fist that lands so long after it sets off (ms); with another time it starts earlier or later. */
export const SWING_LANDS_MS = 120;
/** A swing that is cut short fades in this, or it would click (seconds). */
const CUT_S = 0.02;
/** No two are quite the same. */
const RATE = { from: 0.985, more: 0.03 };
/** On a head it is a touch brighter and louder, and a heavy fist on a wall lower and louder. */
const HEAD = { rate: 1.04, gain: 1.12 };
const HEAVY_WALL = { rate: 0.96, gain: 1.25 };
const PLAIN = { rate: 1, gain: 1 };

type Takes = { buffers: AudioBuffer[]; last: number };

export class MeleeSounds {
  private readonly takes = new Map<MeleeSound, Takes>();
  private loading: Promise<void> | null = null;
  private swinging: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

  /** Loads what is there; asked again it loads what was missing. */
  load(context: BaseAudioContext): Promise<void> {
    this.loading ??= Promise.all(MELEE_SOUNDS.map(async (sound) => {
      const buffers = await Promise.all(meleeSoundUrls(sound).map((url) => loadAudioBuffer(context, url)));
      const loaded = buffers.filter((buffer): buffer is AudioBuffer => buffer !== null);
      if (loaded.length > 0) this.takes.set(sound, { buffers: loaded, last: 0 });
      return loaded.length === buffers.length;
    })).then((complete) => {
      if (!complete.every(Boolean)) this.loading = null;
    });
    return this.loading;
  }

  /** `intoS`: how much of it has gone by already; below 0 it starts that much later. */
  swing(context: BaseAudioContext, destination: AudioNode, intoS: number, weight: PunchWeight = 'light'): void {
    this.stopSwing(context);
    const buffer = this.pick(weight === 'heavy' ? 'heavySwing' : 'swing');
    if (!buffer) return;
    const { source, gain } = this.play(context, destination, buffer, 1, 1, intoS);
    source.onended = () => {
      if (this.swinging?.source === source) this.swinging = null;
    };
    this.swinging = { source, gain };
  }

  stopSwing(context: BaseAudioContext): void {
    if (!this.swinging) return;
    const { source, gain } = this.swinging;
    const now = context.currentTime;
    gain.gain.setValueAtTime(1, now);
    gain.gain.linearRampToValueAtTime(0, now + CUT_S);
    source.stop(now + CUT_S + 0.005);
    this.swinging = null;
  }

  land(context: BaseAudioContext, destination: AudioNode, on: 'body' | 'head' | 'wall', weight: PunchWeight = 'light'): void {
    const isHeavy = weight === 'heavy';
    const buffer = this.pick(on === 'wall' ? 'wall' : isHeavy ? 'heavy' : 'body');
    const { gain, rate } = on === 'head' ? HEAD : on === 'wall' && isHeavy ? HEAVY_WALL : PLAIN;
    if (buffer) this.play(context, destination, buffer, gain, rate, 0);
  }

  /** The bus it played on is gone. */
  forget(): void {
    this.swinging = null;
  }

  private play(context: BaseAudioContext, destination: AudioNode, buffer: AudioBuffer, level: number, rate: number, intoS: number) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate * (RATE.from + Math.random() * RATE.more);
    const gain = context.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(destination);
    source.start(context.currentTime + Math.max(0, -intoS), Math.max(0, intoS));
    return { source, gain };
  }

  /** Another take than the last one. */
  private pick(sound: MeleeSound): AudioBuffer | null {
    const takes = this.takes.get(sound);
    if (!takes) return null;
    const { buffers } = takes;
    if (buffers.length > 1) takes.last = (takes.last + 1 + Math.floor(Math.random() * (buffers.length - 1))) % buffers.length;
    return buffers[takes.last];
  }
}
