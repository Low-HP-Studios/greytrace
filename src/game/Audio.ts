import { loadAudioBuffer } from './AssetLoader';
import { GunSoundPlayer, type ReloadCue } from './audio/gun-sounds';
import type { LookCue } from './weapons/collections';
import {
  chooseKillSound, DEFAULT_KILL_SOUND, type KillSoundId, KillSoundBank, KillSpacing, KillVoice, playClassicKill, readKillSound,
  type SkinKillSoundId,
} from './audio/kill-sounds';
import { ECHO, HallEcho, type HallEchoId } from './audio/hall-echo';
import { type KnifeCue, KnifeSounds } from './audio/knife-sounds';
import { MeleeSounds } from './audio/melee-sounds';
import type { FistCue } from './melee/fist-show';
import type { MeleeLookId } from './weapons/melee-looks';
import { MenuSounds } from './audio/menu-sounds';
import { RangeHold } from './audio/range-hold';
import { type StepSurface, SurfaceStepPlayer } from './audio/surface-steps';
import { gameNow, onGameFreeze } from './game-clock';
import { isPhone } from './phone/phone-profile';
import type { WeaponKind } from './Weapon';
import type { WeaponId } from './weapons/catalog';

export type FootstepVariant = 'left' | 'right' | 'sometimes';
/** Ground under the feet: the beach surfaces have their own steps. */
export type FootstepSurfaceKind = 'default' | StepSurface;

export type AudioVolumeSettings = {
  master: number;
  gunshot: number;
  footsteps: number;
  hit: number;
  kill: number;
  ui: number;
};

type LoadedBuffers = {
  rifleShot: AudioBuffer | null;
  sniperShot: AudioBuffer | null;
  sniperShell: AudioBuffer | null;
  rifleReload: AudioBuffer | null;
  sniperReload: AudioBuffer | null;
  dryFire: AudioBuffer | null;
  footstepLeft: AudioBuffer | null;
  footstepRight: AudioBuffer | null;
  footstepSometimes: AudioBuffer | null;
  crouchEnter: AudioBuffer | null;
  slide1: AudioBuffer | null;
  slide2: AudioBuffer | null;
  slide3: AudioBuffer | null;
  hit: AudioBuffer | null;
  uiHover: AudioBuffer | null;
  uiPress: AudioBuffer | null;
};

type BufferSourceUrls = {
  rifleShot: string | null;
  sniperShot: string | null;
  sniperShell: string | null;
  rifleReload: string | null;
  sniperReload: string | null;
  dryFire: string | null;
  footstepLeft: string | null;
  footstepRight: string | null;
  footstepSometimes: string | null;
  crouchEnter: string | null;
  slide1: string | null;
  slide2: string | null;
  slide3: string | null;
  hit: string | null;
  uiHover: string | null;
  uiPress: string | null;
};

type LoadedAudioBuffer = {
  buffer: AudioBuffer | null;
  url: string | null;
};

export type AudioBufferKey = keyof LoadedBuffers;
type FootstepBufferKey = 'footstepLeft' | 'footstepRight' | 'footstepSometimes';
type SlideBufferKey = 'slide1' | 'slide2' | 'slide3';

const AUDIO_DEBUG = import.meta.env.DEV;
const TARGET_FOOTSTEP_PEAK = 0.12;
const MAX_FOOTSTEP_FILE_GAIN = 12;
const FOOTSTEP_MAX_SECONDS = 0.32;
const RIFLE_SHOT_FADE_TAIL_SECONDS = 0.12;
const SNIPER_SHOT_FADE_TAIL_SECONDS = 0.18;
const HIT_SOUND_GAIN_SCALE = 0.25;
/** `hit.wav` is silent for its first 101 ms: played from its start, every hit was heard a tenth of a second late. */
const HIT_SOUND_STARTS_S = 0.1005;
/** How far away a blow by hand lands (metres). */
const AT_ARMS_LENGTH = 1;
const FOOTSTEP_BUFFER_KEYS: readonly FootstepBufferKey[] = [
  'footstepLeft',
  'footstepRight',
  'footstepSometimes',
];
/** The same sounds for a slide without the push. */
const PLAIN_SLIDE = { rate: 0.8, lowpassHz: 620, volume: 0.7, fadeFromS: 0.22, lastsS: 0.6 };

const SLIDE_BUFFER_KEYS: readonly SlideBufferKey[] = [
  'slide1',
  'slide2',
  'slide3',
];
const FOOTSTEP_BUFFER_KEY_BY_VARIANT: Record<
  FootstepVariant,
  FootstepBufferKey
> = {
  left: 'footstepLeft',
  right: 'footstepRight',
  sometimes: 'footstepSometimes',
};
const FOOTSTEP_VARIANT_BY_BUFFER_KEY: Record<
  FootstepBufferKey,
  FootstepVariant
> = {
  footstepLeft: 'left',
  footstepRight: 'right',
  footstepSometimes: 'sometimes',
};
const AUDIO_BUFFER_KEYS: AudioBufferKey[] = [
  'rifleShot',
  'sniperShot',
  'sniperShell',
  'rifleReload',
  'sniperReload',
  'dryFire',
  ...FOOTSTEP_BUFFER_KEYS,
  'crouchEnter',
  ...SLIDE_BUFFER_KEYS,
  'hit',
  'uiHover',
  'uiPress',
];

// Gun shots, reloads, dry fire and the kill confirm have no bundled file here:
// each gun's own set (audio/gun-sounds.ts) covers shots, reload cues and dry
// fire; dry fire before a set loads uses the synth fallback below. The kill
// sounds are in audio/kill-sounds.ts.
const AUDIO_URL_CANDIDATES: Record<AudioBufferKey, readonly string[]> = {
  rifleShot: [],
  sniperShot: [],
  sniperShell: [],
  rifleReload: [],
  sniperReload: [],
  dryFire: [],
  footstepLeft: ['/assets/audio/footsteps/left-leg.wav'],
  footstepRight: ['/assets/audio/footsteps/right-left.wav'],
  footstepSometimes: ['/assets/audio/footsteps/sometimes.wav'],
  crouchEnter: ['/assets/audio/footsteps/crouch.wav'],
  slide1: ['/assets/audio/footsteps/slide/slide-1.wav'],
  slide2: ['/assets/audio/footsteps/slide/slide-2.wav'],
  slide3: ['/assets/audio/footsteps/slide/slide-3.wav'],
  hit: ['/assets/audio/hit.wav'],
  uiHover: ['/assets/audio/ui/hover.wav'],
  uiPress: ['/assets/audio/ui/press.wav'],
};

export const DEFAULT_AUDIO_VOLUMES: AudioVolumeSettings = {
  master: 0.5,
  gunshot: 1,
  footsteps: 0.1,
  hit: 1,
  kill: 1,
  ui: 0.5,
};

export class AudioManager {
  private context: AudioContext | null = null;
  /** The context's way out; stands still with the range. */
  private hold: RangeHold | null = null;
  private held = false;
  private readonly menuSounds = new MenuSounds(createAudioContext);
  private masterGain: GainNode | null = null;
  private gunGain: GainNode | null = null;
  private footstepGain: GainNode | null = null;
  private hitGain: GainNode | null = null;
  private killGain: GainNode | null = null;
  private killSound: KillSoundId = DEFAULT_KILL_SOUND;
  /** Skins use their own kill sound. */
  private skinsOwnKill = true;
  /** Of the skins the carried guns wear. */
  private skinKills: readonly SkinKillSoundId[] = [];
  private readonly killSounds = new KillSoundBank();
  private readonly killSpacing = new KillSpacing();
  private readonly killVoice = new KillVoice();
  private previewTurn = 0;
  private readonly meleeSounds = new MeleeSounds();
  private readonly knifeSounds = new KnifeSounds();
  private knife: MeleeLookId | null = null;
  private uiGain: GainNode | null = null;
  /** The room one stands in on the range (audio/hall-echo.ts). */
  private echo: HallEcho | null = null;
  private hall: HallEchoId | null = null;
  /** Noise burst of the drone break cue, made on first use. */
  private droneNoiseBuffer: AudioBuffer | null = null;
  private gunVoicePool: GainNode[] = [];
  private nextGunVoiceIndex = 0;
  /** Each gun's own sound set; until one is loaded the gun uses playGunshot. */
  private gunSounds: GunSoundPlayer | null = null;
  /** Sand and shallow-water steps (beach), made with the context. */
  private surfaceSteps: SurfaceStepPlayer | null = null;
  private wantedGunSounds: (readonly [WeaponId, string | null])[] = [];
  /** The sounds of the collection a gun in the picture wears. */
  private readonly gunLooks = new Map<WeaponId, string | null>();
  private buffers: LoadedBuffers = {
    rifleShot: null,
    sniperShot: null,
    sniperShell: null,
    rifleReload: null,
    sniperReload: null,
    dryFire: null,
    footstepLeft: null,
    footstepRight: null,
    footstepSometimes: null,
    crouchEnter: null,
    slide1: null,
    slide2: null,
    slide3: null,
    hit: null,
    uiHover: null,
    uiPress: null,
  };
  private sourceUrls: BufferSourceUrls = {
    rifleShot: null,
    sniperShot: null,
    sniperShell: null,
    rifleReload: null,
    sniperReload: null,
    dryFire: null,
    footstepLeft: null,
    footstepRight: null,
    footstepSometimes: null,
    crouchEnter: null,
    slide1: null,
    slide2: null,
    slide3: null,
    hit: null,
    uiHover: null,
    uiPress: null,
  };
  private volumes: AudioVolumeSettings = { ...DEFAULT_AUDIO_VOLUMES };
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private footstepFileGains: Record<FootstepVariant, number> = {
    left: 1,
    right: 1,
    sometimes: 1,
  };
  private crouchEnterFileGain = 1;
  private slideFileGains: Record<SlideBufferKey, number> = {
    slide1: 1,
    slide2: 1,
    slide3: 1,
  };
  private footstepDebugCounter = 0;
  private slideDebugCounter = 0;
  private gunshotDebugCounter = 0;
  private reloadDebugCounter = 0;
  private shellingDebugCounter = 0;
  private lastDryFireAtSeconds = -Infinity;
  private reloadSource: AudioBufferSourceNode | null = null;
  private reloadGain: GainNode | null = null;
  private shellingSource: AudioBufferSourceNode | null = null;
  private shellingGain: GainNode | null = null;
  private bufferLoadPromises = new Map<AudioBufferKey, Promise<boolean>>();

  async prepare(): Promise<void> {
    const context = this.ensureContext();
    if (!context) {
      return;
    }

    await Promise.all([
      ...AUDIO_BUFFER_KEYS.map((key) => this.prepareBuffer(key)),
      this.surfaceSteps?.preload(),
      this.prepareKillSound(),
      this.meleeSounds.load(context),
      this.prepareKnife(),
      this.echo?.build(),
    ]);
  }

  /** The hall of the range the player stands in, or null outdoors: its echo, and less of the forest in the guns' own. */
  setHall(hall: HallEchoId | null) {
    if (hall === this.hall) return;
    this.hall = hall;
    this.tellHall();
  }

  private tellHall() {
    this.echo?.enter(this.hall);
    if (this.gunSounds) this.gunSounds.tailLevel = this.hall ? (isPhone ? ECHO.forestShort : ECHO.forest) : 1;
  }

  /** The knife he has chosen: only its sounds are loaded. Null: none. */
  async preloadKnife(look: MeleeLookId | null): Promise<void> {
    this.knife = look;
    if (!look) this.knifeSounds.unload();
    await this.prepareKnife();
  }

  private async prepareKnife(): Promise<void> {
    if (!this.knife) return;
    const context = this.ensureContext();
    if (context) await this.knifeSounds.load(context, this.knife);
  }

  /** Loads the chosen kill sound and those of the skins carried before they are needed. */
  async prepareKillSound(): Promise<boolean> {
    const loaded = await Promise.all([this.killSound, ...(this.skinsOwnKill ? this.skinKills : [])].map((id) => this.loadKillSound(id)));
    return loaded.every(Boolean);
  }

  private async loadKillSound(id: KillSoundId | SkinKillSoundId): Promise<boolean> {
    const context = this.ensureContext();
    return context !== null && this.killSounds.load(context, id);
  }

  /** `skinsOwn`: a gun in a skin with a kill sound of its own plays that one. */
  setKillSound(id: KillSoundId, skinsOwn: boolean) {
    this.killSound = id;
    this.skinsOwnKill = skinsOwn;
    // Before the first click nothing is loaded yet; `prepare` does it then.
    if (this.context) void this.prepareKillSound();
  }

  /** The kill sounds of the skins the carried guns wear. */
  async preloadSkinKills(ids: readonly SkinKillSoundId[]): Promise<void> {
    this.skinKills = ids;
    if (ids.length > 0) await this.prepareKillSound();
  }

  /** The settings page plays a kill sound, also while the range stands still. */
  async previewKill(id: KillSoundId | SkinKillSoundId, head = false) {
    const turn = ++this.previewTurn;
    if (id === 'off') return this.menuSounds.endPreview();
    // Where a file of a skin's sound is missing, the chosen one is heard, as on the range.
    const chosen = readKillSound(id) === id ? id : this.killSound;
    if (!await this.loadKillSound(id)) await this.loadKillSound(chosen);
    // Another button was pressed while this one was loading.
    if (turn !== this.previewTurn) return;
    this.menuSounds.preview(this.volumes.kill, (context, output) => {
      const buffer = this.killSounds.pick(id, head, chosen);
      if (buffer) new KillVoice().play(context, output, buffer, context.currentTime);
      else playClassicKill(context, output, context.currentTime);
    });
  }

  async prepareBuffer(key: AudioBufferKey): Promise<boolean> {
    const context = this.ensureContext();
    if (!context) {
      return false;
    }

    if (this.buffers[key]) {
      return true;
    }

    const existing = this.bufferLoadPromises.get(key);
    if (existing) {
      return existing;
    }

    const request = (async () => {
      const loaded = await loadFirstAudioBuffer(
        context,
        AUDIO_URL_CANDIDATES[key],
      );
      this.buffers[key] = loaded.buffer;
      this.sourceUrls[key] = loaded.url;

      if (isFootstepBufferKey(key)) {
        this.handleFootstepBufferLoaded(key, loaded);
      } else if (isSlideBufferKey(key)) {
        this.handleSlideBufferLoaded(key, loaded);
      } else if (key === 'crouchEnter') {
        this.handleCrouchEnterBufferLoaded(loaded);
      } else if (AUDIO_DEBUG && loaded.url) {
        console.info('[Audio] Buffer loaded', {
          key,
          url: loaded.url,
        });
      }

      return loaded.buffer !== null;
    })()
      .catch((error: unknown) => {
        if (AUDIO_DEBUG) {
          console.warn(`[Audio] Failed to prepare ${key}`, error);
        }
        return false;
      })
      .finally(() => {
        if (!this.buffers[key]) {
          this.bufferLoadPromises.delete(key);
        }
      });

    this.bufferLoadPromises.set(key, request);
    return request;
  }

  /** The browser lets the page make sounds, and the range is not held. */
  get isAwake(): boolean {
    return this.context?.state === 'running';
  }

  /** Seconds the clock of the sounds has run. One that stands while the context "runs" is not heard. */
  get clockS(): number {
    return this.context?.currentTime ?? 0;
  }

  /** From a tap, when the clock stands although the context says it runs. */
  startAgain() {
    this.hold?.startAgain();
  }

  ensureStarted() {
    const context = this.ensureContext();
    if (!context) {
      return;
    }

    void this.prepare();

    this.hold?.start();
  }

  /** The range stands still, and its sounds with it, or both go on. The buttons of the menu are heard all the same. */
  setHeld(held: boolean) {
    this.held = held;
    this.hold?.set(held);
    if (held) return;
    // A kill tried out in the pause menu must not pass for one on the range.
    this.previewTurn += 1;
    this.menuSounds.endPreview();
  }

  /** Back to the menu: nothing of the range is heard any more. What was cut off by the pause must not go on there. */
  stopRange() {
    this.cancelReload();
    this.cancelSniperShelling();
    this.gunSounds?.stopAll();
    this.killSpacing.reset();
    this.meleeSounds.forget();
    this.knifeSounds.forget();
    // The short sounds are not kept anywhere: they end with the bus they play on.
    if (!this.context || !this.masterGain) return;
    this.footstepGain?.disconnect();
    this.hitGain?.disconnect();
    this.killGain?.disconnect();
    this.uiGain?.disconnect();
    this.echo?.cut();
    this.createShortBuses(this.context, this.masterGain);
    this.applyVolumeSettings();
  }

  private createShortBuses(context: AudioContext, master: GainNode) {
    this.footstepGain = context.createGain();
    this.hitGain = context.createGain();
    this.killGain = context.createGain();
    this.uiGain = context.createGain();
    for (const bus of [this.footstepGain, this.hitGain, this.killGain, this.uiGain]) bus.connect(master);
    if (this.surfaceSteps) this.surfaceSteps.destination = this.footstepGain;
    this.echo?.listen({ steps: this.footstepGain, hits: [this.hitGain, this.killGain] });
  }

  setVolumes(next: Partial<AudioVolumeSettings>) {
    this.volumes = {
      ...this.volumes,
      ...next,
    };
    this.applyVolumeSettings();
  }

  playFootstep(
    variant: FootstepVariant,
    filePlaybackRate?: number,
    surface: FootstepSurfaceKind = 'default',
  ) {
    if (!this.context || !this.hold?.canPlay) {
      return;
    }
    if (surface !== 'default' && this.surfaceSteps?.play(surface, filePlaybackRate ?? 1)) {
      return;
    }
    this.playFootstepInternal(variant, filePlaybackRate);
  }

  playCrouchEnter() {
    if (
      !this.context ||
      !this.hold?.canPlay ||
      !this.footstepGain
    ) {
      return;
    }

    if (this.buffers.crouchEnter) {
      const source = this.context.createBufferSource();
      source.buffer = this.buffers.crouchEnter;
      source.playbackRate.value = 0.98 + Math.random() * 0.04;
      const gain = this.context.createGain();
      const tone = this.context.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 1800;
      gain.gain.value = 0.92 * this.crouchEnterFileGain;
      source.connect(tone);
      tone.connect(gain);
      gain.connect(this.footstepGain);
      const now = this.context.currentTime;
      source.start(now);
      source.stop(now + source.buffer.duration);
      return;
    }

    if (AUDIO_DEBUG) {
      console.warn('[Audio] Crouch enter file buffer unavailable.');
    }
    void this.prepareBuffer('crouchEnter');
  }

  /** `pushed`: with the push of a fresh slide; without it the sound is duller, softer and shorter. */
  playSlide(pushed = true) {
    if (
      !this.context ||
      !this.hold?.canPlay ||
      !this.footstepGain
    ) {
      return;
    }

    const loadedKeys = SLIDE_BUFFER_KEYS.filter((key) => this.buffers[key]);
    const slideKey = loadedKeys.length > 0
      ? loadedKeys[Math.floor(Math.random() * loadedKeys.length)]
      : null;

    if (slideKey) {
      const buffer = this.buffers[slideKey];
      if (buffer) {
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = (pushed ? 0.95 : PLAIN_SLIDE.rate) + Math.random() * 0.08;
        const gain = this.context.createGain();
        const tone = this.context.createBiquadFilter();
        tone.type = 'lowpass';
        tone.frequency.value = pushed ? 1600 : PLAIN_SLIDE.lowpassHz;
        const volume = (pushed ? 0.95 : PLAIN_SLIDE.volume) * this.slideFileGains[slideKey];
        gain.gain.value = volume;
        source.connect(tone);
        tone.connect(gain);
        gain.connect(this.footstepGain);
        const now = this.context.currentTime;
        source.start(now);
        if (pushed) source.stop(now + source.buffer.duration);
        else {
          gain.gain.setValueAtTime(volume, now + PLAIN_SLIDE.fadeFromS);
          gain.gain.linearRampToValueAtTime(0, now + PLAIN_SLIDE.lastsS);
          source.stop(now + PLAIN_SLIDE.lastsS);
        }
        if (AUDIO_DEBUG) {
          this.slideDebugCounter += 1;
          if (this.slideDebugCounter % 6 === 0) {
            console.debug('[Audio] Slide trigger', {
              source: this.sourceUrls[slideKey],
              fileGain: Number(this.slideFileGains[slideKey].toFixed(2)),
              mixVolume: Number(this.volumes.footsteps.toFixed(2)),
            });
          }
        }
        return;
      }
    }

    if (AUDIO_DEBUG) {
      console.warn('[Audio] Slide file buffer unavailable.');
    }
    this.playCrouchEnter();
    void Promise.all(SLIDE_BUFFER_KEYS.map((key) => this.prepareBuffer(key)));
  }

  playLanding() {
    if (
      !this.context ||
      !this.hold?.canPlay ||
      !this.footstepGain
    ) {
      return;
    }

    const bufferKey: FootstepBufferKey =
      Math.random() < 0.5 ? 'footstepLeft' : 'footstepRight';
    const variant = FOOTSTEP_VARIANT_BY_BUFFER_KEY[bufferKey];
    const buffer = this.buffers[bufferKey];

    if (buffer) {
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = 0.72 + Math.random() * 0.06;
      const gain = this.context.createGain();
      const tone = this.context.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 1400;
      gain.gain.value = 1.3 * this.footstepFileGains[variant];
      source.connect(tone);
      tone.connect(gain);
      gain.connect(this.footstepGain);
      const now = this.context.currentTime;
      source.start(now);
      source.stop(now + Math.min(0.4, source.buffer.duration));
      return;
    }

    if (AUDIO_DEBUG) {
      console.warn('[Audio] Landing footstep buffer unavailable.');
    }
    void this.prepareBuffer(bufferKey);
  }

  playJumpPadLaunch() {
    if (
      !this.context ||
      !this.hold?.canPlay ||
      !this.footstepGain
    ) {
      return;
    }

    const now = this.context.currentTime;
    const launchGain = this.context.createGain();
    launchGain.gain.setValueAtTime(0.001, now);
    launchGain.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
    launchGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    launchGain.connect(this.footstepGain);

    const chirp = this.context.createOscillator();
    const chirpGain = this.context.createGain();
    chirp.type = 'triangle';
    chirp.frequency.setValueAtTime(180, now);
    chirp.frequency.exponentialRampToValueAtTime(540, now + 0.09);
    chirp.frequency.exponentialRampToValueAtTime(240, now + 0.22);
    chirpGain.gain.setValueAtTime(0.001, now);
    chirpGain.gain.exponentialRampToValueAtTime(0.14, now + 0.012);
    chirpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    chirp.connect(chirpGain);
    chirpGain.connect(launchGain);
    chirp.start(now);
    chirp.stop(now + 0.2);

    if (this.whiteNoiseBuffer) {
      const noise = this.context.createBufferSource();
      const highpass = this.context.createBiquadFilter();
      const bandpass = this.context.createBiquadFilter();
      const noiseGain = this.context.createGain();
      noise.buffer = this.whiteNoiseBuffer;
      highpass.type = 'highpass';
      highpass.frequency.setValueAtTime(850, now);
      bandpass.type = 'bandpass';
      bandpass.frequency.setValueAtTime(1800, now);
      bandpass.Q.value = 0.65;
      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.22, now + 0.01);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      noise.connect(highpass);
      highpass.connect(bandpass);
      bandpass.connect(noiseGain);
      noiseGain.connect(launchGain);
      noise.start(now);
      noise.stop(now + 0.2);
    }
  }

  /**
   * Loads the sound sets of these guns (the loadout) in the background. Safe
   * before the first user gesture: decoding works on a suspended context.
   * `lookDirs`: for each gun the sounds of the collection it wears, or null.
   * They are heard once `setGunLook` says that the gun is in the picture with it.
   */
  async preloadGunSounds(ids: readonly WeaponId[], lookDirs: readonly (string | null)[] = []): Promise<void> {
    this.wantedGunSounds = ids.map((id, index) => [id, lookDirs[index] ?? null] as const);
    this.ensureContext();
    await this.loadWantedGunSounds();
  }

  private async loadWantedGunSounds(): Promise<void> {
    await Promise.all(this.wantedGunSounds.map(([id, dir]) => this.gunSounds?.preload(id, dir)));
  }

  /** One gun with the sounds of its collection, and what its kills sound like. */
  async loadGunSounds(id: WeaponId, dir: string | null, kill: SkinKillSoundId | null): Promise<void> {
    this.ensureContext();
    await Promise.all([this.gunSounds?.preload(id, dir), kill && this.skinsOwnKill ? this.loadKillSound(kill) : null]);
  }

  /** What the gun in the picture wears: so sound and shape change together. */
  setGunLook(id: WeaponId, dir: string | null) {
    this.gunLooks.set(id, dir);
    this.gunSounds?.setLook(id, dir);
  }

  /** Another gun comes up, or play starts: until then a gun keeps the sound it began with. */
  letGunSoundsGo() {
    this.gunSounds?.letGo();
  }

  /** True once this gun's own sound set (with its bolt, pump, ...) is ready. */
  hasGunSoundSet(id: WeaponId | null): boolean {
    return this.gunSounds?.has(id) ?? false;
  }

  /**
   * One trigger shot of this gun with its own sound set and extras. Falls back
   * to the generic `playGunshot(kind)` until the set has loaded. `worksAction`:
   * the bolt or pump follows (not after the last round, where the reload works it).
   */
  playGunShot(id: WeaponId, kind: WeaponKind, worksAction = true) {
    if (!this.context || !this.hold?.canPlay || !this.gunGain) {
      return;
    }
    this.echo?.shot();
    if (this.gunSounds?.playShot(id, worksAction)) {
      return;
    }
    void this.gunSounds?.preload(id);
    this.playGunshot(kind);
  }

  /** Per frame, before the frame's shots: ends a run once the trigger is up and the gun quiet. */
  updateGunSounds(triggerHeld: boolean) {
    this.gunSounds?.update(triggerHeld);
  }

  /** Ends the current run of shots now (weapon switch, reload, menu). `cutAction` also fades a bolt or pump that is still sounding. */
  endGunRun(cutAction = false) {
    this.gunSounds?.endRun(cutAction);
  }

  /** An empty case or a belt link touches something; only gun-leavings.ts knows when. */
  playCasing(id: WeaponId, isLink: boolean, surface: 'hard' | 'sand' | 'water') {
    if (this.hold?.canPlay) this.gunSounds?.playCasing(id, isLink, surface);
  }

  /** The steam of a hot gun goes with its smoke and ends with it. */
  playSteam(id: WeaponId, long: boolean) {
    if (this.hold?.canPlay) this.gunSounds?.playSteam(id, long);
  }

  stopSteam() {
    this.gunSounds?.stopSteam();
  }

  /** The rest of a bolt cycle that a weapon switch had cut (ms after its shot). */
  resumeBolt(id: WeaponId | null, elapsedMs: number) {
    if (id && this.hold?.canPlay) this.gunSounds?.resumeBolt(id, elapsedMs / 1000);
  }

  /**
   * True once this gun's reload cues have loaded (with its shots, see
   * preloadGunSounds). While true, `playReload` stays silent for the gun so the
   * old reload sound never doubles the cues.
   */
  hasReloadCues(id: WeaponId | null): boolean {
    return this.gunSounds?.hasReloadCues(id) ?? false;
  }

  /**
   * One reload cue of this gun (magOut, magIn, chargingBack, ...) through the
   * gun bus, fired by the reload choreography at the moment it happens. Picks a
   * variation without immediate repeats, with a little pitch jitter; plays
   * nothing when the gun's family has no file for the cue or its set is not
   * loaded yet (that starts the load).
   */
  playReloadCue(id: WeaponId, cue: ReloadCue | LookCue, gain = 1, rate = 1) {
    if (!this.context || !this.hold?.canPlay || !this.gunSounds) {
      return;
    }
    if (this.gunSounds.playReloadCue(id, cue, gain, rate)) {
      return;
    }
    if (!this.gunSounds.has(id)) {
      void this.gunSounds.preload(id);
    }
  }

  /** Fades out reload cues still sounding: call when a reload is interrupted (switch, menu). */
  stopReloadCues() {
    this.gunSounds?.stopReloadCues();
  }

  playGunshot(kind: WeaponKind = 'rifle') {
    if (!this.context || !this.hold?.canPlay || !this.gunGain) {
      return;
    }

    const now = this.context.currentTime;
    const voice = this.gunVoicePool[this.nextGunVoiceIndex];
    this.nextGunVoiceIndex =
      (this.nextGunVoiceIndex + 1) % this.gunVoicePool.length;

    voice.gain.cancelScheduledValues(now);
    voice.gain.setValueAtTime(0, now);

    const shotBuffer =
      kind === 'sniper'
        ? (this.buffers.sniperShot ?? this.buffers.rifleShot)
        : (this.buffers.rifleShot ?? this.buffers.sniperShot);
    const shotSourceUrl =
      kind === 'sniper'
        ? (this.sourceUrls.sniperShot ?? this.sourceUrls.rifleShot)
        : (this.sourceUrls.rifleShot ?? this.sourceUrls.sniperShot);

    if (shotBuffer) {
      const source = this.context.createBufferSource();
      source.buffer = shotBuffer;
      source.playbackRate.value =
        kind === 'sniper' ? 1 : 0.96 + Math.random() * 0.1;
      source.connect(voice);
      const playbackSeconds = source.buffer.duration;
      voice.gain.setValueAtTime(1, now);
      if (kind === 'sniper') {
        voice.gain.setValueAtTime(
          1,
          now + Math.max(0, playbackSeconds - SNIPER_SHOT_FADE_TAIL_SECONDS),
        );
        voice.gain.exponentialRampToValueAtTime(0.0001, now + playbackSeconds);
      } else {
        voice.gain.setValueAtTime(
          1,
          now + Math.max(0, playbackSeconds - RIFLE_SHOT_FADE_TAIL_SECONDS),
        );
        voice.gain.exponentialRampToValueAtTime(0.0001, now + playbackSeconds);
      }
      source.start(now);
      source.stop(now + playbackSeconds);
      if (AUDIO_DEBUG) {
        this.gunshotDebugCounter += 1;
        if (this.gunshotDebugCounter % 8 === 0) {
          console.debug('[Audio] Gunshot trigger', {
            kind,
            source: shotSourceUrl,
          });
        }
      }
      return;
    }

    if (kind === 'sniper') {
      voice.gain.setValueAtTime(1, now);
      voice.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

      const thump = this.context.createOscillator();
      const thumpGain = this.context.createGain();
      thump.type = 'triangle';
      thump.frequency.setValueAtTime(130 + Math.random() * 18, now);
      thump.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      thumpGain.gain.setValueAtTime(0.001, now);
      thumpGain.gain.exponentialRampToValueAtTime(0.5, now + 0.004);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      thump.connect(thumpGain);
      thumpGain.connect(voice);
      thump.start(now);
      thump.stop(now + 0.18);

      const crack = this.context.createOscillator();
      const crackGain = this.context.createGain();
      crack.type = 'square';
      crack.frequency.setValueAtTime(880 + Math.random() * 110, now);
      crack.frequency.exponentialRampToValueAtTime(220, now + 0.045);
      crackGain.gain.setValueAtTime(0.001, now);
      crackGain.gain.exponentialRampToValueAtTime(0.22, now + 0.002);
      crackGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      crack.connect(crackGain);
      crackGain.connect(voice);
      crack.start(now);
      crack.stop(now + 0.06);

      if (this.whiteNoiseBuffer) {
        const noiseSource = this.context.createBufferSource();
        noiseSource.buffer = this.whiteNoiseBuffer;
        const highpass = this.context.createBiquadFilter();
        const noiseGain = this.context.createGain();
        highpass.type = 'highpass';
        highpass.frequency.value = 1400;
        noiseGain.gain.setValueAtTime(0.001, now);
        noiseGain.gain.exponentialRampToValueAtTime(0.38, now + 0.003);
        noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
        noiseSource.connect(highpass);
        highpass.connect(noiseGain);
        noiseGain.connect(voice);
        noiseSource.start(now);
        noiseSource.stop(now + 0.09);
      }
      return;
    }

    voice.gain.setValueAtTime(1, now);
    voice.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

    const osc = this.context.createOscillator();
    const oscGain = this.context.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160 + Math.random() * 40, now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.07);
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.exponentialRampToValueAtTime(0.35, now + 0.005);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    osc.connect(oscGain);
    oscGain.connect(voice);

    if (this.whiteNoiseBuffer) {
      const noiseSource = this.context.createBufferSource();
      noiseSource.buffer = this.whiteNoiseBuffer;
      const bandpass = this.context.createBiquadFilter();
      const noiseGain = this.context.createGain();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1600 + Math.random() * 600;
      bandpass.Q.value = 0.6;
      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.55, now + 0.003);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      noiseSource.connect(bandpass);
      bandpass.connect(noiseGain);
      noiseGain.connect(voice);
      noiseSource.start(now);
      noiseSource.stop(now + 0.07);
    }

    osc.start(now);
    osc.stop(now + 0.09);
  }

  /**
   * Empty-trigger click. With `gunId`, plays that gun's own dryfire file when
   * its set has one; otherwise (or without `gunId`) the generic click below.
   */
  playDryFire(gunId?: WeaponId) {
    if (!this.context || !this.hold?.canPlay || !this.gunGain) {
      return;
    }

    const now = this.context.currentTime;
    if (now - this.lastDryFireAtSeconds < 0.12) {
      return;
    }
    this.lastDryFireAtSeconds = now;

    if (gunId && this.gunSounds) {
      if (this.gunSounds.playDryFire(gunId)) {
        return;
      }
      if (!this.gunSounds.has(gunId)) {
        void this.gunSounds.preload(gunId);
      }
    }

    if (this.buffers.dryFire) {
      const source = this.context.createBufferSource();
      source.buffer = this.buffers.dryFire;
      source.playbackRate.value = 0.98 + Math.random() * 0.05;
      const gain = this.context.createGain();
      gain.gain.value = 0.72;
      source.connect(gain);
      gain.connect(this.gunGain);
      source.start(now);
      source.stop(now + Math.min(0.32, source.buffer.duration));
      return;
    }

    const click = this.context.createOscillator();
    const clickGain = this.context.createGain();
    click.type = 'square';
    click.frequency.setValueAtTime(1300, now);
    click.frequency.exponentialRampToValueAtTime(700, now + 0.045);
    clickGain.gain.setValueAtTime(0.001, now);
    clickGain.gain.exponentialRampToValueAtTime(0.085, now + 0.002);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    click.connect(clickGain);
    clickGain.connect(this.gunGain);
    click.start(now);
    click.stop(now + 0.07);

    void this.prepareBuffer('dryFire');
  }

  cancelReload() {
    if (this.reloadSource) {
      try {
        this.reloadSource.stop();
      } catch {
        // Source may already be stopped by the browser.
      }
      this.reloadSource = null;
    }
    if (this.reloadGain && this.context) {
      const now = this.context.currentTime;
      this.reloadGain.gain.cancelScheduledValues(now);
      this.reloadGain.gain.setValueAtTime(0, now);
      this.reloadGain = null;
    }
  }

  /**
   * The old whole-reload sound (one file per weapon kind, none bundled now).
   * Pass `gunId`: guns whose reload cues have loaded stay silent here, since
   * the choreography plays their cues (`playReloadCue`).
   */
  playReload(
    kind: WeaponKind = 'rifle',
    maxDurationSeconds?: number,
    gunId?: WeaponId,
  ) {
    if (!this.context || !this.hold?.canPlay || !this.gunGain) {
      return;
    }
    if (gunId && this.hasReloadCues(gunId)) {
      this.cancelReload();
      return;
    }

    this.cancelReload();

    const now = this.context.currentTime;
    const reloadBuffer =
      kind === 'sniper'
        ? (this.buffers.sniperReload ?? this.buffers.rifleReload)
        : (this.buffers.rifleReload ?? this.buffers.sniperReload);
    const reloadSourceUrl =
      kind === 'sniper'
        ? (this.sourceUrls.sniperReload ?? this.sourceUrls.rifleReload)
        : (this.sourceUrls.rifleReload ?? this.sourceUrls.sniperReload);

    if (reloadBuffer) {
      const source = this.context.createBufferSource();
      source.buffer = reloadBuffer;
      source.playbackRate.value = 1;
      const gain = this.context.createGain();
      gain.gain.value = kind === 'sniper' ? 0.86 : 0.82;
      source.connect(gain);
      gain.connect(this.gunGain);
      source.start(now);

      const resolvedStopDuration =
        typeof maxDurationSeconds === 'number' &&
        Number.isFinite(maxDurationSeconds)
          ? Math.max(0, maxDurationSeconds)
          : null;
      if (resolvedStopDuration !== null) {
        source.stop(
          now + Math.min(resolvedStopDuration, source.buffer.duration),
        );
      }

      this.reloadSource = source;
      this.reloadGain = gain;
      source.onended = () => {
        if (this.reloadSource === source) {
          this.reloadSource = null;
          this.reloadGain = null;
        }
      };
      if (AUDIO_DEBUG) {
        this.reloadDebugCounter += 1;
        if (this.reloadDebugCounter % 4 === 0) {
          console.debug('[Audio] Reload trigger', {
            kind,
            source: reloadSourceUrl,
          });
        }
      }
      return;
    }

    void this.prepareBuffer(kind === 'sniper' ? 'sniperReload' : 'rifleReload');
  }

  cancelSniperShelling() {
    if (this.shellingSource) {
      try {
        this.shellingSource.stop();
      } catch {
        /* already stopped */
      }
      this.shellingSource = null;
    }
    if (this.shellingGain && this.context) {
      const now = this.context.currentTime;
      this.shellingGain.gain.cancelScheduledValues(now);
      this.shellingGain.gain.setValueAtTime(0, now);
      this.shellingGain = null;
    }
  }

  playSniperShelling() {
    if (!this.context || !this.hold?.canPlay || !this.gunGain) {
      return;
    }

    this.cancelSniperShelling();

    const now = this.context.currentTime;
    if (this.buffers.sniperShell) {
      const source = this.context.createBufferSource();
      source.buffer = this.buffers.sniperShell;
      source.playbackRate.value = 1;
      const gain = this.context.createGain();
      gain.gain.value = 0.8;
      source.connect(gain);
      gain.connect(this.gunGain);
      source.start(now);
      this.shellingSource = source;
      this.shellingGain = gain;
      source.onended = () => {
        if (this.shellingSource === source) {
          this.shellingSource = null;
          this.shellingGain = null;
        }
      };
      if (AUDIO_DEBUG) {
        this.shellingDebugCounter += 1;
        if (this.shellingDebugCounter % 4 === 0) {
          console.debug('[Audio] Sniper shelling trigger', {
            source: this.sourceUrls.sniperShell,
          });
        }
      }
      return;
    }

    const click = this.context.createOscillator();
    const clickGain = this.context.createGain();
    click.type = 'square';
    click.frequency.setValueAtTime(2100, now);
    click.frequency.exponentialRampToValueAtTime(1200, now + 0.06);
    clickGain.gain.setValueAtTime(0.001, now);
    clickGain.gain.exponentialRampToValueAtTime(0.1, now + 0.003);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    click.connect(clickGain);
    clickGain.connect(this.gunGain);
    click.start(now);
    click.stop(now + 0.08);
  }

  playHit(kind: 'body' | 'head' = 'body') {
    if (!this.context || !this.hold?.canPlay || !this.hitGain) {
      return;
    }

    const now = this.context.currentTime;

    if (this.buffers.hit) {
      const source = this.context.createBufferSource();
      source.buffer = this.buffers.hit;
      source.playbackRate.value =
        kind === 'head'
          ? 1.2 + Math.random() * 0.08
          : 0.95 + Math.random() * 0.15;
      const gain = this.context.createGain();
      gain.gain.value = (kind === 'head' ? 1.05 : 0.9) * HIT_SOUND_GAIN_SCALE;
      source.connect(gain);
      gain.connect(this.hitGain);
      source.start(now, HIT_SOUND_STARTS_S);
      source.stop(now + 0.2 - HIT_SOUND_STARTS_S / source.playbackRate.value);
      return;
    }

    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(kind === 'head' ? 1120 : 720, now);
    osc.frequency.exponentialRampToValueAtTime(
      kind === 'head' ? 620 : 480,
      now + 0.05,
    );
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(
      (kind === 'head' ? 0.32 : 0.25) * HIT_SOUND_GAIN_SCALE,
      now + 0.004,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.hitGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** Before the sound of a hit or a kill: how far away it happens. The further, the more of it is the room. */
  setHitDistance(metres: number) {
    this.echo?.hitAt(metres);
  }

  /** The hand goes out for a punch: `intoS` seconds into its sound, before 0 it starts that much later. */
  playSwing(intoS: number) {
    if (!this.context || !this.hold?.canPlay || !this.hitGain) return;
    this.setHitDistance(AT_ARMS_LENGTH);
    this.meleeSounds.swing(this.context, this.hitGain, intoS);
  }

  /** What his fists do with nobody near (`FIST_CUES` in audio/melee-sounds.ts). */
  playFistCue(cue: FistCue) {
    if (!this.context || !this.hold?.canPlay || !this.hitGain) return;
    this.meleeSounds.fists(this.context, this.hitGain, cue);
  }

  /** ... was cut short. */
  stopFistCues() {
    if (this.context) this.meleeSounds.stopFists(this.context);
  }

  /** ... with a knife in it. */
  playKnifeSwing(sound: 'slash' | 'stab', intoS: number) {
    if (!this.context || !this.hold?.canPlay || !this.hitGain) return;
    this.setHitDistance(AT_ARMS_LENGTH);
    this.knifeSounds.strike(this.context, this.hitGain, sound, intoS);
  }

  /** In the frame a knife lands, instead of `playPunch`. */
  playKnife(on: 'cut' | 'pierce' | 'wall') {
    if (!this.context || !this.hold?.canPlay || !this.hitGain) return;
    this.setHitDistance(AT_ARMS_LENGTH);
    this.knifeSounds.land(this.context, this.hitGain, on);
  }

  /** The small noises of a knife in the hand. */
  playKnifeCue({ sound, level = 1, rate = 1, take = 0 }: Readonly<KnifeCue>) {
    if (!this.context || !this.hold?.canPlay || !this.hitGain) return;
    this.knifeSounds.hand(this.context, this.hitGain, sound, level, rate, take);
  }

  /** What the hand did with it was cut short. */
  stopKnifeCues() {
    if (this.context) this.knifeSounds.stop(this.context, 'hand');
  }

  /** The punch was cut short. */
  stopSwing() {
    if (!this.context) return;
    this.meleeSounds.stopSwing(this.context);
    this.knifeSounds.stop(this.context, 'strike');
  }

  /** In the frame the fist lands, instead of `playHit`. */
  playPunch(on: 'body' | 'head' | 'wall') {
    if (!this.context || !this.hold?.canPlay || !this.hitGain) return;
    this.setHitDistance(AT_ARMS_LENGTH);
    this.meleeSounds.land(this.context, this.hitGain, on);
  }

  /** In the frame the target dies, for bots, dummies and drones alike. `skin`: the kill sound of the gun that fired, if it has one. */
  playKill(head = false, skin: SkinKillSoundId | null = null) {
    if (!this.context || !this.hold?.canPlay || !this.killGain || this.killSound === 'off') {
      return;
    }

    const now = this.context.currentTime;
    const buffer = this.killSounds.pick(chooseKillSound(this.killSound, skin, this.skinsOwnKill), head, this.killSound);
    if (!buffer) {
      playClassicKill(this.context, this.killGain, now);
      return;
    }
    const delayMs = this.killSpacing.next(gameNow());
    if (delayMs === null) return;
    this.killVoice.play(this.context, this.killGain, buffer, now + delayMs / 1000);
  }

  /**
   * Synthesized playground cues (no sound files): checkpoint, finish and a
   * missed gate of the lab's course, a drone breaking apart (a short crackle and falling chirp), a
   * section powering up or down (a rising or falling sweep) and an option
   * plate click.
   */
  playPlaygroundCue(
    kind: 'checkpoint' | 'finish' | 'fail' | 'droneBreak' | 'sectionOn' | 'sectionOff' | 'option',
  ) {
    const context = this.context;
    const output = kind === 'droneBreak' ? this.hitGain : this.uiGain;
    if (!context || !this.hold?.canPlay || !output) {
      return;
    }
    const now = context.currentTime;

    if (kind === 'droneBreak') {
      if (!this.droneNoiseBuffer) {
        const length = Math.floor(context.sampleRate * 0.18);
        const buffer = context.createBuffer(1, length, context.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i += 1) {
          const fade = 1 - i / length;
          data[i] = (Math.random() * 2 - 1) * fade * fade;
        }
        this.droneNoiseBuffer = buffer;
      }
      const noise = context.createBufferSource();
      noise.buffer = this.droneNoiseBuffer;
      noise.playbackRate.value = 0.9 + Math.random() * 0.2;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 2600;
      filter.Q.value = 0.8;
      const noiseGain = context.createGain();
      noiseGain.gain.value = 0.32 * HIT_SOUND_GAIN_SCALE;
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(output);
      noise.start(now);

      const chirp = context.createOscillator();
      chirp.type = 'square';
      chirp.frequency.setValueAtTime(1500, now);
      chirp.frequency.exponentialRampToValueAtTime(170, now + 0.16);
      const chirpGain = context.createGain();
      chirpGain.gain.setValueAtTime(0.0001, now);
      chirpGain.gain.exponentialRampToValueAtTime(0.07 * HIT_SOUND_GAIN_SCALE, now + 0.006);
      chirpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
      chirp.connect(chirpGain);
      chirpGain.connect(output);
      chirp.start(now);
      chirp.stop(now + 0.18);
      return;
    }

    if (kind === 'sectionOn' || kind === 'sectionOff' || kind === 'option') {
      const on = kind === 'sectionOn';
      const sweep = context.createOscillator();
      sweep.type = kind === 'option' ? 'square' : 'sawtooth';
      const [from, to, length] = kind === 'option'
        ? [1250, 1250, 0.05]
        : on
        ? [240, 960, 0.2]
        : [820, 180, 0.24];
      sweep.frequency.setValueAtTime(from, now);
      sweep.frequency.exponentialRampToValueAtTime(to, now + length);
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = kind === 'option' ? 3200 : 2200;
      const sweepGain = context.createGain();
      sweepGain.gain.setValueAtTime(0.0001, now);
      sweepGain.gain.exponentialRampToValueAtTime(kind === 'option' ? 0.05 : 0.09, now + 0.012);
      sweepGain.gain.exponentialRampToValueAtTime(0.0001, now + length + 0.04);
      sweep.connect(filter);
      filter.connect(sweepGain);
      sweepGain.connect(output);
      sweep.start(now);
      sweep.stop(now + length + 0.06);
      if (on) {
        // A bright confirm blip at the top of the sweep.
        const blip = context.createOscillator();
        blip.type = 'sine';
        blip.frequency.setValueAtTime(1440, now + 0.17);
        const blipGain = context.createGain();
        blipGain.gain.setValueAtTime(0.0001, now + 0.17);
        blipGain.gain.exponentialRampToValueAtTime(0.12, now + 0.18);
        blipGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
        blip.connect(blipGain);
        blipGain.connect(output);
        blip.start(now + 0.17);
        blip.stop(now + 0.34);
      }
      return;
    }

    const notes = kind === 'checkpoint'
      ? [880, 1320]
      : kind === 'finish'
      ? [660, 880, 1320]
      : [420, 280];
    notes.forEach((frequency, index) => {
      const start = now + index * 0.075;
      const osc = context.createOscillator();
      osc.type = kind === 'fail' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(frequency, start);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(gain);
      gain.connect(output);
      osc.start(start);
      osc.stop(start + 0.18);
    });
  }

  playUiHover() {
    this.playUiSound('uiHover', 0.72, [0.98, 1.04]);
  }

  playUiPress() {
    this.playUiSound('uiPress', 0.9, [0.96, 1.01]);
  }

  dispose() {
    this.bufferLoadPromises.clear();
    this.cancelReload();
    this.cancelSniperShelling();
    this.gunSounds?.stopAll();
    this.gunSounds = null;
    this.surfaceSteps = null;
    this.gunVoicePool = [];
    if (this.context) {
      void this.context.close();
      this.context = null;
    }
    this.hold = null;
    this.menuSounds.dispose();
    this.masterGain = null;
    this.gunGain = null;
    this.footstepGain = null;
    this.hitGain = null;
    this.killGain = null;
    this.uiGain = null;
    this.echo = null;
    this.droneNoiseBuffer = null;
    this.whiteNoiseBuffer = null;
  }

  private ensureContext(): AudioContext | null {
    if (this.context) {
      return this.context;
    }

    const context = createAudioContext();
    if (!context) {
      return null;
    }
    this.context = context;
    this.hold = new RangeHold(context);
    this.hold.set(this.held);

    this.masterGain = context.createGain();
    this.gunGain = context.createGain();
    this.masterGain.connect(this.hold.input);
    this.gunGain.connect(this.masterGain);
    this.echo = new HallEcho(context, this.masterGain, isPhone);
    this.echo.listen({ gun: this.gunGain });
    this.createShortBuses(context, this.masterGain);

    this.gunVoicePool = Array.from({ length: 8 }, () => {
      const voiceGain = this.context!.createGain();
      voiceGain.gain.value = 0;
      voiceGain.connect(this.gunGain!);
      return voiceGain;
    });

    this.applyVolumeSettings();
    this.whiteNoiseBuffer = createWhiteNoiseBuffer(this.context, 0.2);
    this.gunSounds = new GunSoundPlayer(this.context, this.gunGain);
    for (const [id, dir] of this.gunLooks) this.gunSounds.setLook(id, dir);
    this.tellHall();
    this.surfaceSteps = new SurfaceStepPlayer(this.context, this.footstepGain!);
    void this.loadWantedGunSounds();
    return this.context;
  }

  private handleFootstepBufferLoaded(
    key: FootstepBufferKey,
    footstep: LoadedAudioBuffer,
  ) {
    const variant = FOOTSTEP_VARIANT_BY_BUFFER_KEY[key];
    if (footstep.buffer) {
      const analysis = analyzeBuffer(footstep.buffer);
      this.footstepFileGains[variant] = clamp(
        TARGET_FOOTSTEP_PEAK / Math.max(analysis.peak, 0.001),
        1,
        MAX_FOOTSTEP_FILE_GAIN,
      );
      if (AUDIO_DEBUG) {
        console.info('[Audio] Footstep loaded', {
          variant,
          url: footstep.url,
          duration: Number(footstep.buffer.duration.toFixed(3)),
          peak: Number(analysis.peak.toFixed(4)),
          rms: Number(analysis.rms.toFixed(4)),
          appliedFileGain: Number(this.footstepFileGains[variant].toFixed(2)),
        });
      }
    } else if (AUDIO_DEBUG) {
      console.warn('[Audio] Footstep file not found.', { variant });
    }

    if (AUDIO_DEBUG) {
      console.info('[Audio] Weapon buffers', {
        rifleShot: this.sourceUrls.rifleShot,
        sniperShot: this.sourceUrls.sniperShot,
        sniperShell: this.sourceUrls.sniperShell,
      });
      console.info('[Audio] Buffer sources', this.sourceUrls);
    }
  }

  private handleCrouchEnterBufferLoaded(crouchEnter: LoadedAudioBuffer) {
    if (crouchEnter.buffer) {
      const analysis = analyzeBuffer(crouchEnter.buffer);
      this.crouchEnterFileGain = clamp(
        TARGET_FOOTSTEP_PEAK / Math.max(analysis.peak, 0.001),
        1,
        MAX_FOOTSTEP_FILE_GAIN,
      );
      if (AUDIO_DEBUG) {
        console.info('[Audio] Crouch enter loaded', {
          url: crouchEnter.url,
          duration: Number(crouchEnter.buffer.duration.toFixed(3)),
          peak: Number(analysis.peak.toFixed(4)),
          rms: Number(analysis.rms.toFixed(4)),
          appliedFileGain: Number(this.crouchEnterFileGain.toFixed(2)),
        });
      }
    } else if (AUDIO_DEBUG) {
      console.warn('[Audio] Crouch enter file not found.');
    }
  }

  private handleSlideBufferLoaded(
    key: SlideBufferKey,
    slide: LoadedAudioBuffer,
  ) {
    if (slide.buffer) {
      const analysis = analyzeBuffer(slide.buffer);
      this.slideFileGains[key] = clamp(
        TARGET_FOOTSTEP_PEAK / Math.max(analysis.peak, 0.001),
        1,
        MAX_FOOTSTEP_FILE_GAIN,
      );
      if (AUDIO_DEBUG) {
        console.info('[Audio] Slide loaded', {
          key,
          url: slide.url,
          duration: Number(slide.buffer.duration.toFixed(3)),
          peak: Number(analysis.peak.toFixed(4)),
          rms: Number(analysis.rms.toFixed(4)),
          appliedFileGain: Number(this.slideFileGains[key].toFixed(2)),
        });
      }
    } else if (AUDIO_DEBUG) {
      console.warn('[Audio] Slide file not found.', { key });
    }
  }

  private playFootstepInternal(
    variant: FootstepVariant,
    filePlaybackRate?: number,
  ) {
    if (
      !this.context ||
      !this.hold?.canPlay ||
      !this.footstepGain
    ) {
      return;
    }

    const now = this.context.currentTime;
    const key = FOOTSTEP_BUFFER_KEY_BY_VARIANT[variant];
    const buffer = this.buffers[key];

    if (buffer) {
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      const fileRate = clamp(filePlaybackRate ?? 1, 0.72, 1.8);
      const rateMix = clamp((fileRate - 0.72) / 1.08, 0, 1);
      source.playbackRate.value = fileRate;
      const gain = this.context.createGain();
      const tone = this.context.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 2100 + rateMix * 1100;
      gain.gain.value =
        (0.88 + rateMix * 0.2) * this.footstepFileGains[variant];
      source.connect(tone);
      tone.connect(gain);
      gain.connect(this.footstepGain);
      source.start(now);
      source.stop(now + Math.min(FOOTSTEP_MAX_SECONDS, source.buffer.duration));
      if (AUDIO_DEBUG) {
        this.footstepDebugCounter += 1;
        if (this.footstepDebugCounter % 8 === 0) {
          console.debug('[Audio] Footstep trigger', {
            variant,
            source: this.sourceUrls[key],
            fileGain: Number(this.footstepFileGains[variant].toFixed(2)),
            fileRate: Number(fileRate.toFixed(2)),
            mixVolume: Number(this.volumes.footsteps.toFixed(2)),
          });
        }
      }
      return;
    }
    if (AUDIO_DEBUG) {
      console.warn('[Audio] Footstep file buffer unavailable.', { variant });
    }
    void this.prepareBuffer(key);
  }

  private playUiSound(
    key: 'uiHover' | 'uiPress',
    gainValue: number,
    playbackRateRange: readonly [number, number],
  ) {
    const play = () => {
      const buffer = this.buffers[key];
      if (!buffer) return;
      const [minRate, maxRate] = playbackRateRange;
      this.menuSounds.play(buffer, gainValue, minRate + Math.random() * (maxRate - minRate));
    };
    if (this.buffers[key]) play();
    else void this.prepareBuffer(key).then(play);
  }

  private applyVolumeSettings() {
    this.menuSounds.setVolumes(this.volumes.master, this.volumes.ui);
    if (
      !this.masterGain ||
      !this.gunGain ||
      !this.footstepGain ||
      !this.hitGain ||
      !this.killGain ||
      !this.uiGain
    ) {
      return;
    }

    this.masterGain.gain.value = this.volumes.master;
    this.gunGain.gain.value = this.volumes.gunshot;
    this.footstepGain.gain.value = this.volumes.footsteps;
    this.hitGain.gain.value = this.volumes.hit;
    this.killGain.gain.value = this.volumes.kill;
    this.uiGain.gain.value = this.volumes.ui;
  }
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const maybeWindow = window as Window & {
    webkitAudioContext?: typeof AudioContext;
  };
  return globalThis.AudioContext ?? maybeWindow.webkitAudioContext ?? null;
}

function createAudioContext(): AudioContext | null {
  const ContextCtor = getAudioContextConstructor();
  try {
    return ContextCtor && new ContextCtor();
  } catch (error) {
    if (AUDIO_DEBUG) {
      console.warn('[Audio] Context creation failed', error);
    }
    return null;
  }
}

function createWhiteNoiseBuffer(
  context: AudioContext,
  lengthSeconds: number,
): AudioBuffer {
  const frameCount = Math.max(
    1,
    Math.floor(context.sampleRate * lengthSeconds),
  );
  const buffer = context.createBuffer(1, frameCount, context.sampleRate);
  const data = buffer.getChannelData(0);

  for (let i = 0; i < frameCount; i += 1) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / frameCount);
  }

  return buffer;
}

async function loadFirstAudioBuffer(
  context: BaseAudioContext,
  urls: readonly string[],
): Promise<LoadedAudioBuffer> {
  for (const url of urls) {
    const buffer = await loadAudioBuffer(context, url);
    if (buffer) {
      return { buffer, url };
    }
  }
  return { buffer: null, url: null };
}

function analyzeBuffer(buffer: AudioBuffer): { peak: number; rms: number } {
  let peak = 0;
  let powerSum = 0;
  let sampleCount = 0;
  const stride = 16;

  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += stride) {
      const value = Math.abs(data[i]);
      if (value > peak) {
        peak = value;
      }
      powerSum += value * value;
      sampleCount += 1;
    }
  }

  const rms = sampleCount > 0 ? Math.sqrt(powerSum / sampleCount) : 0;
  return { peak, rms };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export const sharedAudioManager = new AudioManager();
onGameFreeze((frozen) => sharedAudioManager.setHeld(frozen));

function isFootstepBufferKey(key: AudioBufferKey): key is FootstepBufferKey {
  return FOOTSTEP_BUFFER_KEYS.includes(key as FootstepBufferKey);
}

function isSlideBufferKey(key: AudioBufferKey): key is SlideBufferKey {
  return SLIDE_BUFFER_KEYS.includes(key as SlideBufferKey);
}
