import { loadAudioBuffer } from '../AssetLoader';

/**
 * The sounds of a kill: which there are, when each one starts and how it is
 * played. The files are made by scripts/audio/make_kill_sounds.py, those of `real`
 * from recordings by make_hit_sounds.py. Both set their loudness: they play at level 1 into the kill bus of Audio.ts.
 */

export const KILL_SOUNDS = [
  { id: 'real', name: 'Real', about: 'Metal plates giving way, and a short clatter. No notes.' },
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
export const DEFAULT_KILL_SOUND: KillSoundId = 'real';

/** What only a gun collection plays (`GunLook.killSound`). Not a choice of its own. */
export type SkinKillSoundId = 'squash';
type AnyKillSoundId = KillSoundId | SkinKillSoundId;

/** What a kill is heard as: the skin of the gun that fired comes first, but never before "Off". */
export function chooseKillSound(chosen: KillSoundId, skin: SkinKillSoundId | null, skinsOwn: boolean): AnyKillSoundId {
  return skin && skinsOwn && chosen !== 'off' ? skin : chosen;
}

export function readKillSound(value: unknown): KillSoundId {
  return KILL_SOUNDS.find(({ id }) => id === value)?.id ?? DEFAULT_KILL_SOUND;
}

/** The ones with files; the others are worked out in the browser or silent. */
export const hasKillFiles = (id: AnyKillSoundId) => id !== 'classic' && id !== 'off';

const KILL_SOUND_ROOT = '/assets/audio/kills/';
export const KILL_TAKES = { body: 3, head: 2 } as const;

export function killSoundUrls(id: AnyKillSoundId, head: boolean): string[] {
  if (!hasKillFiles(id)) return [];
  return Array.from({ length: head ? KILL_TAKES.head : KILL_TAKES.body }, (_, index) =>
    `${KILL_SOUND_ROOT}${id}${head ? '_head' : ''}_${index + 1}.flac`);
}

/** Two kills of one shot are heard one after the other, or they would be one sound twice as loud (ms). */
export const KILL_SPACING_MS = 70;
/** Later than this a sound no longer belongs to its kill: of more than three at once, three are heard (ms). */
const MOST_LATE_MS = 2 * KILL_SPACING_MS;

/** When a kill is heard. Times are those of the game clock. */
export class KillSpacing {
  private lastStartMs = -Infinity;

  /** Milliseconds until this kill is heard: 0, unless others fell just before. Null: not at all. */
  next(nowMs: number): number | null {
    const start = Math.max(nowMs, this.lastStartMs + KILL_SPACING_MS);
    if (start - nowMs > MOST_LATE_MS) return null;
    this.lastStartMs = start;
    return start - nowMs;
  }

  reset(): void {
    this.lastStartMs = -Infinity;
  }
}

type Takes = { buffers: AudioBuffer[]; last: number };

/** The loaded files, for the range and for the settings page alike. */
export class KillSoundBank {
  private readonly loading = new Map<string, Promise<boolean>>();
  private readonly takes = new Map<string, Takes>();

  /** Loads and decodes all takes of a sound; false when one is missing. */
  load(context: BaseAudioContext, id: AnyKillSoundId): Promise<boolean> {
    if (!hasKillFiles(id)) return Promise.resolve(true);
    const known = this.loading.get(id);
    if (known) return known;
    const request = Promise.all([false, true].map(async (head) => {
      const buffers = await Promise.all(killSoundUrls(id, head).map((url) => loadAudioBuffer(context, url)));
      const loaded = buffers.filter((buffer): buffer is AudioBuffer => buffer !== null);
      if (loaded.length > 0) this.takes.set(keyOf(id, head), { buffers: loaded, last: 0 });
      return loaded.length === buffers.length;
    })).then((complete) => {
      if (complete.every(Boolean)) return true;
      this.loading.delete(id);
      return false;
    });
    this.loading.set(id, request);
    return request;
  }

  /**
   * Another take than the last one, so that kills in a row do not sound like a machine.
   * `chosen` stands in where the sound of a skin has no file; its plain kill never does for a head kill, which is another thing.
   */
  pick(id: AnyKillSoundId, head: boolean, chosen: AnyKillSoundId = id): AudioBuffer | null {
    const takes = this.takes.get(keyOf(id, head)) ?? this.takes.get(keyOf(chosen, head)) ?? this.takes.get(keyOf(chosen, false));
    if (!takes) return null;
    const { buffers } = takes;
    if (buffers.length > 1) takes.last = (takes.last + 1 + Math.floor(Math.random() * (buffers.length - 1))) % buffers.length;
    return buffers[takes.last];
  }
}

const keyOf = (id: AnyKillSoundId, head: boolean) => (head ? `${id}+` : id);

/** The one before fades out over this as the next one starts (seconds). */
const TAKEOVER_S = 0.06;

/** Plays kill sounds one at a time: the newest takes over, so quick kills are no louder than one. */
export class KillVoice {
  private source: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;

  play(context: BaseAudioContext, destination: AudioNode, buffer: AudioBuffer, at: number): void {
    if (this.source && this.gain) {
      this.gain.gain.setValueAtTime(1, at);
      this.gain.gain.linearRampToValueAtTime(0, at + TAKEOVER_S);
      this.source.stop(at + TAKEOVER_S + 0.005);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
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
