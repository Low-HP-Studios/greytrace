import { loadAudioBuffer } from '../AssetLoader';

/**
 * The sounds of a kill: which there are, when each one starts and how it is
 * played. The files are made by scripts/audio/make_kill_sounds.py, which also
 * sets their loudness: they play at level 1 into the kill bus of Audio.ts.
 */

export const KILL_SOUNDS = [
  { id: 'mallet', name: 'Mallet', about: 'Two soft notes on a wooden bar.' },
  { id: 'glass', name: 'Glass', about: 'A small glass bowl, clear and light.' },
  { id: 'steel', name: 'Steel', about: 'A short iron bar, struck once.' },
  { id: 'string', name: 'String', about: 'Three low strings, hit and damped.' },
  { id: 'drop', name: 'Drop', about: 'A deep note that falls away. Best on headphones.' },
  { id: 'pop', name: 'Pop', about: 'A bubble that bursts.' },
  { id: 'classic', name: 'Classic', about: 'The short blip the game had before.' },
  { id: 'off', name: 'Off', about: 'No extra sound. You still hear the hit.' },
] as const;

export type KillSoundId = (typeof KILL_SOUNDS)[number]['id'];
export const DEFAULT_KILL_SOUND: KillSoundId = 'mallet';

export function readKillSound(value: unknown): KillSoundId {
  return KILL_SOUNDS.find(({ id }) => id === value)?.id ?? DEFAULT_KILL_SOUND;
}

/** The ones with files; the others are worked out in the browser or silent. */
export const hasKillFiles = (id: KillSoundId) => id !== 'classic' && id !== 'off';

const KILL_SOUND_ROOT = '/assets/audio/kills/';
export const KILL_TAKES = { body: 3, head: 2 } as const;

export function killSoundUrls(id: KillSoundId, head: boolean): string[] {
  if (!hasKillFiles(id)) return [];
  return Array.from({ length: head ? KILL_TAKES.head : KILL_TAKES.body }, (_, index) =>
    `${KILL_SOUND_ROOT}${id}${head ? '_head' : ''}_${index + 1}.flac`);
}

/** Kills this close together belong to one run (ms). */
export const RUN_GAP_MS = 3000;
/** Half tones over the first kill of a run. The last one stays: a rise, not a tune. */
export const RUN_STEPS = [0, 2, 4, 7] as const;
/** Two kills of one shot are heard one after the other, or they would be one sound twice as loud (ms). */
export const KILL_SPACING_MS = 70;
/** Later than this a sound no longer belongs to its kill: of more than three at once, three are heard (ms). */
const MOST_LATE_MS = 2 * KILL_SPACING_MS;

/** When a kill is heard and how high. Times are those of the game clock, so a pause does not end a run. */
export class KillRun {
  /** Half tone step of the last `next`. */
  step = 0;
  private lastKillMs = -Infinity;
  private lastStartMs = -Infinity;

  /** Milliseconds until this kill is heard: 0, unless others fell just before. Null: not at all. */
  next(nowMs: number): number | null {
    this.step = nowMs - this.lastKillMs <= RUN_GAP_MS ? Math.min(this.step + 1, RUN_STEPS.length - 1) : 0;
    this.lastKillMs = nowMs;
    const start = Math.max(nowMs, this.lastStartMs + KILL_SPACING_MS);
    if (start - nowMs > MOST_LATE_MS) return null;
    this.lastStartMs = start;
    return start - nowMs;
  }

  reset(): void {
    this.step = 0;
    this.lastKillMs = -Infinity;
    this.lastStartMs = -Infinity;
  }
}

type Takes = { buffers: AudioBuffer[]; last: number };

/** The loaded files, for the range and for the settings page alike. */
export class KillSoundBank {
  private readonly loading = new Map<string, Promise<boolean>>();
  private readonly takes = new Map<string, Takes>();

  /** Loads and decodes all takes of a sound; false when one is missing. */
  load(context: BaseAudioContext, id: KillSoundId): Promise<boolean> {
    if (!hasKillFiles(id)) return Promise.resolve(true);
    const known = this.loading.get(id);
    if (known) return known;
    const request = Promise.all([false, true].map(async (head) => {
      const buffers = await Promise.all(killSoundUrls(id, head).map((url) => loadAudioBuffer(context, url)));
      const loaded = buffers.filter((buffer): buffer is AudioBuffer => buffer !== null);
      if (loaded.length > 0) this.takes.set(keyOf(id, head), { buffers: loaded, last: 0 });
      return loaded.length === buffers.length;
    })).then((complete) => complete.every(Boolean));
    this.loading.set(id, request);
    return request;
  }

  /** Another take than the last one, so that kills in a row do not sound like a machine. */
  pick(id: KillSoundId, head: boolean): AudioBuffer | null {
    const takes = this.takes.get(keyOf(id, head)) ?? this.takes.get(keyOf(id, false));
    if (!takes) return null;
    const { buffers } = takes;
    if (buffers.length > 1) takes.last = (takes.last + 1 + Math.floor(Math.random() * (buffers.length - 1))) % buffers.length;
    return buffers[takes.last];
  }
}

const keyOf = (id: KillSoundId, head: boolean) => (head ? `${id}+` : id);

/** The one before fades out over this as the next one starts (seconds). */
const TAKEOVER_S = 0.06;

/** Plays kill sounds one at a time: the newest takes over, so a run of kills is no louder than one. */
export class KillVoice {
  private source: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;

  play(context: BaseAudioContext, destination: AudioNode, buffer: AudioBuffer, at: number, step: number): void {
    if (this.source && this.gain) {
      this.gain.gain.setValueAtTime(1, at);
      this.gain.gain.linearRampToValueAtTime(0, at + TAKEOVER_S);
      this.source.stop(at + TAKEOVER_S + 0.005);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** (RUN_STEPS[step] / 12);
    const gain = context.createGain();
    source.connect(gain).connect(destination);
    source.start(at);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      this.gain = null;
    };
    this.source = source;
    this.gain = gain;
  }
}

/** Classic: a low and a high blip, worked out in the browser. Also what is heard while the files are missing. */
export function playClassicKill(context: BaseAudioContext, destination: AudioNode, now: number): void {
  const gain = context.createGain();
  gain.gain.value = 0.55;
  gain.connect(destination);

  const low = context.createOscillator();
  low.type = 'triangle';
  low.frequency.setValueAtTime(420, now);
  low.frequency.exponentialRampToValueAtTime(520, now + 0.05);
  const lowGain = context.createGain();
  lowGain.gain.setValueAtTime(0.001, now);
  lowGain.gain.exponentialRampToValueAtTime(0.16, now + 0.006);
  lowGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
  low.connect(lowGain);
  lowGain.connect(gain);

  const high = context.createOscillator();
  high.type = 'sine';
  high.frequency.setValueAtTime(980, now + 0.028);
  high.frequency.exponentialRampToValueAtTime(1240, now + 0.085);
  const highGain = context.createGain();
  highGain.gain.setValueAtTime(0.001, now + 0.02);
  highGain.gain.exponentialRampToValueAtTime(0.2, now + 0.03);
  highGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
  high.connect(highGain);
  highGain.connect(gain);

  low.start(now);
  low.stop(now + 0.1);
  high.start(now + 0.018);
  high.stop(now + 0.13);
}
