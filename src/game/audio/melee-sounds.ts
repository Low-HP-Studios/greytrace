import { loadAudioBuffer } from '../AssetLoader';
import type { FistCue } from '../melee/fist-show';
import type { PunchWeight } from './fight-voice';
import { loadTakes, type TakesFile } from './takes';

/**
 * The sounds of a punch: the arm in the air, and the fist on a body or on something
 * hard. They are cut from recordings by scripts/audio/make_melee_sounds.py, which also sets their loudness and
 * puts them into one file: they play at level 1 into the bus of the hits. Without the file it is silent.
 */

export const MELEE_SOUNDS = ['swing', 'heavySwing', 'body', 'heavy', 'wall'] as const;
type MeleeSound = (typeof MELEE_SOUNDS)[number];
export const PUNCHES_URL = '/assets/audio/melee/punches.flac';
export const PUNCHES: TakesFile<MeleeSound> = { slotS: 0.36, takes: { swing: 3, heavySwing: 2, body: 3, heavy: 3, wall: 3 } };

/**
 * What is heard of fists that nobody is near (`melee/fist-show.ts` says when). `takes`: how many recordings there are, as
 * /assets/audio/melee/fists/<cue>-1.flac and on; with 0 no file is asked for and it is silent, but for `borrows`.
 * The air is the swing of a punch, quieter, and the breath is his voice (`fight-voice.ts`). A take starts with its sound, for it is played in the frame it is seen.
 */
export const FIST_CUES: Record<FistCue, { takes: number; level: number; borrows?: MeleeSound }> = {
  air: { takes: 0, level: 0.4, borrows: 'swing' },
  /** The fingers as the guns go away: twice, and the short one if he has just done it. */
  crack: { takes: 3, level: 1 },
  squeeze: { takes: 2, level: 1 },
  /** Knuckles on knuckles, and the neck. */
  knock: { takes: 2, level: 1 },
  neck: { takes: 2, level: 1 },
  /** Out through the nose: a head that ducks, and the end of a round. */
  breath: { takes: 0, level: 1 },
};
export const fistCueUrls = (cue: FistCue): string[] =>
  Array.from({ length: FIST_CUES[cue].takes }, (_, index) => `/assets/audio/melee/fists/${cue}-${index + 1}.flac`);
const CUES = Object.keys(FIST_CUES) as FistCue[];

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
type Playing = { source: AudioBufferSourceNode; gain: GainNode; level: number };

export class MeleeSounds {
  private readonly takes = new Map<MeleeSound | FistCue, Takes>();
  private loading: Promise<void> | null = null;
  private swinging: Playing | null = null;
  /** The last thing his fists did for themselves. */
  private showing: Playing | null = null;

  /** Asked again it tries once more for a file that was missing. */
  load(context: BaseAudioContext): Promise<void> {
    this.loading ??= Promise.all([
      loadTakes(context, PUNCHES_URL, PUNCHES).then((loaded) => {
        loaded?.forEach((buffers, sound) => this.takes.set(sound, { buffers, last: 0 }));
        return loaded !== null;
      }),
      ...CUES.map(async (cue) => {
        const buffers = await Promise.all(fistCueUrls(cue).map((url) => loadAudioBuffer(context, url)));
        const loaded = buffers.filter((buffer): buffer is AudioBuffer => buffer !== null);
        if (loaded.length > 0) this.takes.set(cue, { buffers: loaded, last: 0 });
        return loaded.length === buffers.length;
      }),
    ]).then((complete) => {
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
    this.swinging = { source, gain, level: 1 };
  }

  stopSwing(context: BaseAudioContext): void {
    if (this.swinging) fade(context, this.swinging);
    this.swinging = null;
  }

  /** In the frame it is seen. The next one takes over from the one before. */
  fists(context: BaseAudioContext, destination: AudioNode, cue: FistCue): void {
    const { level, borrows } = FIST_CUES[cue];
    const buffer = this.pick(cue) ?? (borrows ? this.pick(borrows) : null);
    if (!buffer) return;
    const playing = { ...this.play(context, destination, buffer, level, 1, 0), level };
    playing.source.onended = () => {
      if (this.showing === playing) this.showing = null;
    };
    this.showing = playing;
  }

  stopFists(context: BaseAudioContext): void {
    if (this.showing) fade(context, this.showing);
    this.showing = null;
  }

  land(context: BaseAudioContext, destination: AudioNode, on: 'body' | 'head' | 'wall', weight: PunchWeight = 'light'): void {
    const isHeavy = weight === 'heavy';
    const buffer = this.pick(on === 'wall' ? 'wall' : isHeavy ? 'heavy' : 'body');
    const { gain, rate } = on === 'head' ? HEAD : on === 'wall' && isHeavy ? HEAVY_WALL : PLAIN;
    if (buffer) this.play(context, destination, buffer, gain, rate, 0);
  }

  /** The bus it played on is gone. */
  forget(): void {
    this.swinging = this.showing = null;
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
  private pick(sound: MeleeSound | FistCue): AudioBuffer | null {
    const takes = this.takes.get(sound);
    if (!takes) return null;
    const { buffers } = takes;
    if (buffers.length > 1) takes.last = (takes.last + 1 + Math.floor(Math.random() * (buffers.length - 1))) % buffers.length;
    return buffers[takes.last];
  }
}

function fade(context: BaseAudioContext, { source, gain, level }: Playing): void {
  const now = context.currentTime;
  gain.gain.setValueAtTime(level, now);
  gain.gain.linearRampToValueAtTime(0, now + CUT_S);
  source.stop(now + CUT_S + 0.005);
}
