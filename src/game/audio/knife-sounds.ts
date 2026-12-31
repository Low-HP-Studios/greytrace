import type { MeleeLookId } from '../weapons/melee-looks';
import { loadTakes, type TakesFile } from './takes';

/**
 * The sounds of a knife: its strikes, what it meets, and its own small noises. They are cut from recordings by
 * scripts/audio/make_melee_sounds.py, which also sets their loudness, and play at level 1 into the bus of the hits, as those
 * of the fist do. They are loaded only for a knife that is chosen, in two files. A missing file is silence.
 */

/** The blade in the air: a light strike, a big one, and one that is hooked in or thrust. */
export type KnifeSwing = 'slash' | 'heavy' | 'stab';
/** Into somebody: across; hooked in and pulled out; deep in and through. And on a wall, or on something of steel. */
export type KnifeHit = 'cut' | 'rip' | 'pierce' | 'wall' | 'wallMetal';
/**
 * `draw`: out of its sheath, `drawShort`: the same with the grip in the fist 0.2 s after its start, `seat`: the grip slaps into the palm at the
 * end of a long draw, `tick`: the ring on the finger, `turn`: the same while it goes round fast, `catch`: the glove on the grip, `clap`: the boards of a fan shut on it.
 */
type Hand = 'draw' | 'drawShort' | 'seat' | 'away' | 'tick' | 'turn' | 'catch' | 'clap';
export type KnifeSound = KnifeSwing | KnifeHit | Hand;

/** Order and slots as in `PACKS` of the script. */
type KnifeFiles = { strikes: TakesFile<KnifeSwing | KnifeHit>; hand: TakesFile<Hand> };
export const KNIFE_FILES: Record<MeleeLookId, KnifeFiles> = {
  fantail: {
    strikes: { slotS: 0.36, takes: { slash: 4, heavy: 3, stab: 3, cut: 4, rip: 2, pierce: 3, wall: 4, wallMetal: 2 } },
    hand: { slotS: 0.32, takes: { draw: 2, drawShort: 2, seat: 2, away: 2, tick: 7, turn: 6, catch: 4, clap: 3 } },
  },
};
export const getKnifeSounds = (look: MeleeLookId): readonly KnifeSound[] =>
  [...Object.keys(KNIFE_FILES[look].strikes.takes), ...Object.keys(KNIFE_FILES[look].hand.takes)] as KnifeSound[];
export const knifeSoundUrls = (look: MeleeLookId): string[] =>
  Object.keys(KNIFE_FILES[look]).map((file) => `/assets/audio/melee/${look}/${file}.flac`);

/** Seconds into a swing at which the blade lands (`KNIFE_LANDS` in the script). What follows is heard only if it meets nobody. */
export const KNIFE_LANDS_S: Record<KnifeSwing, number> = { slash: 0.18, heavy: 0.22, stab: 0.16 };

/** One to be played now. There is no pitch to ask for: what goes up with the speed of a spin sounds cheap. */
export type KnifeCue = { sound: KnifeSound; level?: number };

/** One that is cut short fades in this, or it would click; a swing that lands goes softer than that, under the hit; and one that is joined on its way comes in like this (seconds). */
const CUT_S = 0.02;
const LANDED_S = 0.05;
const JOINED_S = 0.012;
/** No two are quite the same. */
const RATE = { from: 0.98, more: 0.04 };

/** Turns that follow each other sooner than this are one spin (seconds), and the quietest of them. */
export const SPIN_HEARD = { apartS: 0.32, least: 0.4 };

/** The ring on the finger: one by one it ticks; the faster it goes round, the smaller and quieter each turn, so that a spin never buzzes and is as loud as a whole at any speed. */
export class SpinTicks {
  sound: 'tick' | 'turn' = 'tick';
  level = 1;
  private lastS = Number.NEGATIVE_INFINITY;

  next(nowS: number): this {
    const gap = nowS - this.lastS;
    this.lastS = nowS;
    const fast = gap >= 0 && gap < SPIN_HEARD.apartS;
    this.sound = fast ? 'turn' : 'tick';
    this.level = fast ? Math.max(SPIN_HEARD.least, Math.sqrt(gap / SPIN_HEARD.apartS)) : 1;
    return this;
  }
}

type Takes = { buffers: AudioBuffer[]; last: number; before: number };
type Playing = { source: AudioBufferSourceNode; gain: GainNode; level: number };

export class KnifeSounds {
  private look: MeleeLookId | null = null;
  private takes = new Map<KnifeSound, Takes>();
  private loading: Promise<void> | null = null;
  private readonly spin = new SpinTicks();
  /** What ends with a motion that is cut short: a strike in the air, and the noises of the hand. */
  private readonly playing: Record<'strike' | 'hand', Playing[]> = { strike: [], hand: [] };

  /** Loads what is there; asked again it tries once more for what was missing. */
  load(context: BaseAudioContext, look: MeleeLookId): Promise<void> {
    if (look !== this.look) this.unload();
    this.look = look;
    const { strikes, hand } = KNIFE_FILES[look];
    const [strikesUrl, handUrl] = knifeSoundUrls(look);
    this.loading ??= Promise.all([this.loadFile(context, look, strikesUrl, strikes), this.loadFile(context, look, handUrl, hand)]).then((complete) => {
      if (this.look === look && !complete.every(Boolean)) this.loading = null;
    });
    return this.loading;
  }

  private async loadFile<Sound extends KnifeSound>(context: BaseAudioContext, look: MeleeLookId, url: string, file: TakesFile<Sound>): Promise<boolean> {
    const loaded = await loadTakes(context, url, file);
    if (this.look === look) loaded?.forEach((buffers, sound) => this.takes.set(sound, { buffers, last: -1, before: -1 }));
    return loaded !== null;
  }

  /** It is no longer chosen. */
  unload(): void {
    this.look = this.loading = null;
    this.takes = new Map();
  }

  /** The blade is on its way and lands in `landsInS`: the swing starts later, or somewhere on its way, so that it is there with it. */
  strike(context: BaseAudioContext, destination: AudioNode, sound: KnifeSwing, landsInS: number): void {
    this.stop(context, 'strike');
    this.start(context, destination, sound, KNIFE_LANDS_S[sound] - landsInS, 1, 'strike');
  }

  /** In the frame it lands: the air ends on what it met. */
  land(context: BaseAudioContext, destination: AudioNode, on: KnifeHit): void {
    this.stop(context, 'strike', LANDED_S);
    this.start(context, destination, on, 0, 1, null);
  }

  hand(context: BaseAudioContext, destination: AudioNode, sound: KnifeSound, level: number): void {
    if (sound !== 'tick') return this.start(context, destination, sound, 0, level, 'hand');
    const spun = this.spin.next(context.currentTime);
    this.start(context, destination, spun.sound, 0, level * spun.level, 'hand');
  }

  stop(context: BaseAudioContext, kind: 'strike' | 'hand', inS = CUT_S): void {
    const now = context.currentTime;
    for (const { source, gain, level } of this.playing[kind]) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(level, now);
      gain.gain.linearRampToValueAtTime(0, now + inS);
      source.stop(now + inS + 0.005);
    }
    this.playing[kind].length = 0;
  }

  /** The bus they played on is gone. */
  forget(): void {
    this.playing.strike.length = this.playing.hand.length = 0;
  }

  /** `intoS`: how much of it has gone by already; below 0 it starts that much later. */
  private start(
    context: BaseAudioContext, destination: AudioNode, sound: KnifeSound, intoS: number, level: number, kind: 'strike' | 'hand' | null,
  ): void {
    const buffer = this.pick(sound);
    if (!buffer) return;
    const now = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = RATE.from + Math.random() * RATE.more;
    const gain = context.createGain();
    gain.gain.value = level;
    if (intoS > 0) {
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(level, now + JOINED_S);
    }
    source.connect(gain).connect(destination);
    source.start(now + Math.max(0, -intoS), Math.max(0, intoS));
    if (!kind) return;
    const list = this.playing[kind];
    const playing = { source, gain, level };
    list.push(playing);
    source.onended = () => {
      const at = list.indexOf(playing);
      if (at >= 0) list.splice(at, 1);
    };
  }

  /** Another take than the last one, and where there are enough, than the last two. */
  private pick(sound: KnifeSound): AudioBuffer | null {
    const takes = this.takes.get(sound);
    if (!takes) return null;
    const { buffers, last, before } = takes;
    const skipsTwo = buffers.length > 3;
    let left = buffers.length;
    if (left > 1 && last >= 0) left -= 1;
    if (skipsTwo && before >= 0) left -= 1;
    let nth = Math.floor(Math.random() * left);
    let take = 0;
    for (; take < buffers.length - 1; take += 1) {
      if ((take === last && buffers.length > 1) || (skipsTwo && take === before)) continue;
      if (nth === 0) break;
      nth -= 1;
    }
    takes.before = last;
    takes.last = take;
    return buffers[take];
  }
}
