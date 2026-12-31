import { loadAudioBuffer } from '../AssetLoader';

/**
 * The voice of the player's body when he punches: with every heavy one, with about every third light one, and a small
 * breath while he boxes the air. Short efforts of real people, cut by scripts/audio/make_melee_sounds.py, which also
 * sets how loud they are: under the hit. They play into the bus of the hits. Off, or a missing file, is silence.
 * Only the voice of the body he plays is loaded.
 */
export type VoiceBody = 'male' | 'female';
export type PunchWeight = 'light' | 'heavy';
type VoiceSound = PunchWeight | 'breath';

const TAKES: Record<VoiceSound, number> = { light: 3, heavy: 3, breath: 2 };
const SOUNDS = Object.keys(TAKES) as VoiceSound[];
export const voiceUrls = (body: VoiceBody) => SOUNDS.flatMap((sound) =>
  Array.from({ length: TAKES[sound] }, (_, index) => `/assets/audio/melee/voice/${body}/${sound}-${index + 1}.flac`));
/** The body of a character (characters.ts). */
export const voiceOf = (characterId: string): VoiceBody => (characterId.startsWith('f-') ? 'female' : 'male');

/**
 * So long before the fist lands he begins (seconds). A fist that waits does so earlier than this on its way, so nobody has
 * said anything by then.
 */
export const VOICE_LEADS_S: Record<PunchWeight, number> = { light: 0.045, heavy: 0.06 };
/** Light punches without a voice between two with one: from, and so many more at most. On average every third one has it. */
export const QUIET_PUNCHES = { from: 1, more: 2 };
/** When the next one takes over (seconds). One man has one mouth. */
const CUT_S = 0.02;
const RATE = { from: 0.985, more: 0.03 };

/** Which punches are heard. */
export class VoiceRule {
  private quiet = 0;

  constructor(private readonly random: () => number = Math.random) {}

  speaks(weight: PunchWeight): boolean {
    if (weight === 'light' && this.quiet > 0) {
      this.quiet -= 1;
      return false;
    }
    this.quiet = QUIET_PUNCHES.from + Math.min(QUIET_PUNCHES.more, Math.floor(this.random() * (QUIET_PUNCHES.more + 1)));
    return true;
  }
}

type Playing = { source: AudioBufferSourceNode; gain: GainNode; startsAt: number };

export class FightVoice {
  private body: VoiceBody | null = null;
  private buffers = new Map<VoiceSound, (AudioBuffer | null)[]>();
  private readonly last: Record<VoiceSound, number> = { light: 0, heavy: 0, breath: 0 };
  private loading: Promise<void> | null = null;
  private playing: Playing | null = null;
  /** The punch he was asked about last, and what he says to it. */
  private punch = -1;
  private says: AudioBuffer | null = null;
  /** When he begins with it, on the audio clock. */
  private begins = Number.POSITIVE_INFINITY;

  constructor(private readonly rule = new VoiceRule(), private readonly random: () => number = Math.random) {}

  /** Null: no voice. */
  choose(body: VoiceBody | null): void {
    if (body === this.body) return;
    this.body = body;
    this.buffers = new Map();
    this.loading = null;
  }

  /** Loads what is there; asked again it loads what was missing. */
  load(context: BaseAudioContext): Promise<void> {
    const { body } = this;
    if (!body) return Promise.resolve();
    const urls = voiceUrls(body);
    this.loading ??= Promise.all(urls.map((url) => loadAudioBuffer(context, url))).then((loaded) => {
      if (this.body !== body) return;
      let from = 0;
      for (const sound of SOUNDS) {
        this.buffers.set(sound, loaded.slice(from, from + TAKES[sound]));
        from += TAKES[sound];
      }
      if (!loaded.every(Boolean)) this.loading = null;
    });
    return this.loading;
  }

  /**
   * As a fist sets off, and again if it had to wait. `punch` is its number: he makes up his mind once for each.
   * `landsInS`: until it lands.
   */
  effort(context: BaseAudioContext, destination: AudioNode, weight: PunchWeight, punch: number, landsInS: number): void {
    if (punch !== this.punch) {
      this.punch = punch;
      this.begins = Number.POSITIVE_INFINITY;
      this.says = this.rule.speaks(weight) ? this.pick(weight) : null;
    } else if (this.begins <= context.currentTime) return;
    if (!this.says) return;
    const inS = Math.max(0, landsInS - VOICE_LEADS_S[weight]);
    this.play(context, destination, this.says, inS);
    this.begins = context.currentTime + inS;
  }

  /** While he boxes the air. */
  breath(context: BaseAudioContext, destination: AudioNode): void {
    const buffer = this.pick('breath');
    if (buffer) this.play(context, destination, buffer, 0);
  }

  /** The punch was cut short, or waits: what he has not begun he does not say. What he has begun he ends. */
  stop(context: BaseAudioContext): void {
    if (!this.playing || this.playing.startsAt <= context.currentTime) return;
    this.playing.source.stop();
    this.playing = null;
    this.begins = Number.POSITIVE_INFINITY;
  }

  /** The bus it played on is gone. */
  forget(): void {
    this.playing = null;
  }

  private play(context: BaseAudioContext, destination: AudioNode, buffer: AudioBuffer, inS: number): void {
    const now = context.currentTime;
    this.stop(context);
    if (this.playing) {
      const { source, gain } = this.playing;
      gain.gain.setValueAtTime(1, now);
      gain.gain.linearRampToValueAtTime(0, now + CUT_S);
      source.stop(now + CUT_S + 0.005);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = RATE.from + this.random() * RATE.more;
    const gain = context.createGain();
    source.connect(gain).connect(destination);
    const playing = { source, gain, startsAt: now + inS };
    source.start(playing.startsAt);
    source.onended = () => {
      if (this.playing === playing) this.playing = null;
    };
    this.playing = playing;
  }

  /** Never the one before. */
  private pick(sound: VoiceSound): AudioBuffer | null {
    const takes = this.buffers.get(sound);
    if (!takes) return null;
    const next = this.last[sound] + 1 + Math.min(takes.length - 2, Math.floor(this.random() * (takes.length - 1)));
    this.last[sound] = next % takes.length;
    return takes[this.last[sound]];
  }
}
