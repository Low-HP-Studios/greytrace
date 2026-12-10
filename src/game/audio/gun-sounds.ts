import { loadAudioBuffer } from "../AssetLoader";
import { getWeapon, type WeaponDefinition, type WeaponId } from "../weapons/catalog";

/**
 * Each gun's own sound set (public/assets/audio/weapons/<id>/) and the rules
 * that play it, ported from the review page (review/sound.ts): shot variation,
 * tail, bolt/pump/cylinder, casings, belt links, barrel hiss and the casing
 * cascade.
 *
 * The review page knows its whole shot pattern up front. The game does not, so
 * a "run" of shots ends when the trigger is up and the gun has been quiet for
 * 1.5x its own cadence, when another gun fires, or when the caller ends it
 * (weapon switch, reload). While the trigger is held a frame hitch does not
 * split the run.
 */

const WEAPON_MANIFEST_URL = "/assets/weapons/weapons.json";

/**
 * Level of the whole set into the gun bus, where the old shot sample plays at
 * 1. The review page played these sets and the old shot (its reference) through
 * the same 0.7 master, so 1 keeps the balance the sets were picked at.
 * Measured (energy over 400 ms, shot + tail): forge -18.1 dBFS vs the old
 * rifle shot -16.7 dBFS; peaks -1.0 vs -0.2 dBFS, so no new clipping.
 */
const GUN_SET_GAIN = 1;

const PITCH_JITTER = 0.03;
const CASING_PITCH_JITTER = 0.04;
const CASING_MIN_GAIN_DB = -3;
const LINK_EXTRA_DELAY_S: readonly [number, number] = [0.01, 0.04];
const CASCADE_AFTER_LAST_CASING_S = 0.09;
const HISS_AFTER_LAST_SHOT_S = 0.12;
export const BOLT_AFTER_SHOT_S = 0.12;
export const PUMP_AFTER_SHOT_S = 0.25;
export const CYLINDER_AFTER_SHOT_S = 0.27;
/** A bolt, pump or cut tail still sounding when the next shot fires fades out over this. */
const CUT_FADE_S = 0.02;
/** Guns this slow (revolver, bolt, pump) let each shot's echo ring out, not just the last. */
const TAIL_EVERY_SHOT_MIN_GAP_S = 0.4;
/** A gap longer than this many times the gun's cadence ends the run. */
const RUN_END_CADENCE_FACTOR = 1.5;
/** Semi-auto guns are tapped by hand, never exactly at full rate: allow at least this gap. */
const SEMI_RUN_END_MIN_S = 0.3;

const MAX_SHOT_VOICES = 6;
const MAX_TAIL_VOICES = 4;
const MAX_CASING_VOICES = 4;
const MAX_LINK_VOICES = 4;
const MAX_CYLINDER_VOICES = 2;
const MAX_END_VOICES = 2;

export type GunSoundSet = {
  shots: AudioBuffer[];
  tail: AudioBuffer | null;
  tailDelayS: number;
  bolt: AudioBuffer | null;
  pump: AudioBuffer | null;
  cylinder: AudioBuffer[];
  casings: AudioBuffer[];
  links: AudioBuffer[];
  casingCascade: AudioBuffer | null;
  casingDelayS: readonly [number, number];
  hissShort: AudioBuffer | null;
  hissLong: AudioBuffer | null;
  hissMinShots: number;
  hissLongShots: number;
};

type ManifestEntry = { sound?: { dir?: unknown } };

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
const stringOrNull = (value: unknown) => (typeof value === "string" ? value : null);
const numberOr = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
const loaded = (buffers: Array<AudioBuffer | null>) =>
  buffers.filter((buffer): buffer is AudioBuffer => buffer !== null);

let manifestRequest: Promise<Record<string, ManifestEntry>> | null = null;

function loadManifest(): Promise<Record<string, ManifestEntry>> {
  manifestRequest ??= fetch(WEAPON_MANIFEST_URL)
    .then((response) => (response.ok ? response.json() : {}))
    .catch((error: unknown) => {
      console.warn("[Audio] Could not read the weapon manifest", error);
      return {};
    }) as Promise<Record<string, ManifestEntry>>;
  return manifestRequest;
}

async function loadGunSoundSet(
  context: BaseAudioContext,
  id: WeaponId,
): Promise<GunSoundSet | null> {
  const manifest = await loadManifest();
  const rawDir = stringOrNull(manifest[id]?.sound?.dir) ?? `/assets/audio/weapons/${id}/`;
  const dir = rawDir.endsWith("/") ? rawDir : `${rawDir}/`;
  const info = await (fetch(`${dir}info.json`)
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null) as Promise<Record<string, unknown> | null>);
  const extras = info?.extras && typeof info.extras === "object"
    ? (info.extras as Record<string, unknown>)
    : null;

  const buffer = (file: string) => loadAudioBuffer(context, `${dir}${file}`);
  const optional = (file: string | null) => (file ? buffer(file) : Promise.resolve(null));
  // The sound build may put these at the top level or under extras.
  const files = {
    casings: stringList(extras?.casings),
    links: stringList(extras?.links ?? info?.links),
    casingCascade: stringOrNull(extras?.casingCascade),
    hissShort: stringOrNull(extras?.hissShort),
    hissLong: stringOrNull(extras?.hissLong),
    bolt: stringOrNull(info?.bolt) ?? stringOrNull(extras?.bolt),
    pump: stringOrNull(info?.pump) ?? stringOrNull(extras?.pump),
    cylinder: stringList(info?.cylinder ?? extras?.cylinder),
  };
  const [shots, tail, casings, casingCascade, hissShort, hissLong, bolt, pump, cylinder, links] =
    await Promise.all([
      Promise.all(["shot_1.wav", "shot_2.wav", "shot_3.wav"].map(buffer)),
      buffer("tail.wav"),
      Promise.all(files.casings.map(buffer)),
      optional(files.casingCascade),
      optional(files.hissShort),
      optional(files.hissLong),
      optional(files.bolt),
      optional(files.pump),
      Promise.all(files.cylinder.map(buffer)),
      Promise.all(files.links.map(buffer)),
    ]);

  const shotBuffers = loaded(shots);
  if (shotBuffers.length === 0) {
    console.warn(`[Audio] No shot sounds for ${id} in ${dir}`);
    return null;
  }
  const delay = Array.isArray(extras?.casingDelayMs) ? extras.casingDelayMs : [];
  const minDelayMs = numberOr(delay[0], 380);
  const maxDelayMs = Math.max(minDelayMs, numberOr(delay[1], 520));
  return {
    shots: shotBuffers,
    tail,
    tailDelayS: numberOr(info?.tailDelayMs, 0) / 1000,
    bolt,
    pump,
    cylinder: loaded(cylinder),
    casings: loaded(casings),
    links: loaded(links),
    casingCascade,
    casingDelayS: [minDelayMs / 1000, maxDelayMs / 1000],
    hissShort,
    hissLong,
    hissMinShots: numberOr(extras?.hissMinShots, 6),
    hissLongShots: numberOr(extras?.hissLongShots, 15),
  };
}

/** Fixed-size set of voices: a new sound past the cap stops the oldest one. */
class VoicePool {
  private readonly sources: Array<AudioBufferSourceNode | null>;
  private readonly gains: Array<GainNode | null>;
  private readonly levels: Float64Array;
  private readonly starts: Float64Array;
  private readonly ends: Float64Array;
  private lastIndex = -1;

  constructor(
    private readonly capacity: number,
    /** Fade the evicted voice out instead of stopping it dead. */
    private readonly fadeOnEvict: boolean,
  ) {
    this.sources = new Array<AudioBufferSourceNode | null>(capacity).fill(null);
    this.gains = new Array<GainNode | null>(capacity).fill(null);
    this.levels = new Float64Array(capacity);
    this.starts = new Float64Array(capacity);
    this.ends = new Float64Array(capacity);
  }

  /** A free slot at `time`, or the oldest voice's slot after stopping it there. */
  claim(time: number): number {
    let oldest = 0;
    for (let i = 0; i < this.capacity; i += 1) {
      if (!this.sources[i] || this.ends[i] <= time) return i;
      if (this.starts[i] < this.starts[oldest]) oldest = i;
    }
    this.cut(oldest, time, this.fadeOnEvict);
    return oldest;
  }

  set(index: number, source: AudioBufferSourceNode, gain: GainNode | null, level: number, start: number, end: number) {
    this.sources[index] = source;
    this.gains[index] = gain;
    this.levels[index] = level;
    this.starts[index] = start;
    this.ends[index] = end;
    this.lastIndex = index;
  }

  /** The most recent voice, if it is still sounding at `time`. */
  latestSounding(time: number): number {
    const index = this.lastIndex;
    return index >= 0 && this.sources[index] && this.ends[index] > time ? index : -1;
  }

  /** Stops a voice at `time`, with a short fade when it has its own gain. */
  cut(index: number, time: number, fade: boolean) {
    const source = this.sources[index];
    if (!source) return;
    const gain = this.gains[index];
    const context = source.context;
    const at = Math.max(time, context.currentTime);
    try {
      if (fade && gain) {
        const fadeStart = Math.max(context.currentTime, at - CUT_FADE_S);
        gain.gain.cancelScheduledValues(fadeStart);
        gain.gain.setValueAtTime(this.levels[index], fadeStart);
        gain.gain.linearRampToValueAtTime(0, at);
        source.stop(at + 0.005);
      } else {
        source.stop(at);
      }
    } catch {
      // Already stopped.
    }
    this.ends[index] = Math.min(this.ends[index], at);
    if (this.ends[index] <= context.currentTime) {
      this.sources[index] = null;
      this.gains[index] = null;
    }
  }

  stopAll() {
    for (let i = 0; i < this.capacity; i += 1) {
      const source = this.sources[i];
      if (source) {
        try {
          source.stop();
        } catch {
          // Already stopped.
        }
      }
      this.sources[i] = null;
      this.gains[i] = null;
      this.ends[i] = 0;
    }
    this.lastIndex = -1;
  }
}

type GunTiming = {
  /** Shortest gap between two shots (burst guns: inside a burst). */
  minGapS: number;
  tailEveryShot: boolean;
  /** A longer gap than this ends the run (burst guns: 1.5x the start-to-start burst period). */
  runEndAfterS: number;
};

function resolveTiming(weapon: WeaponDefinition): GunTiming {
  if (weapon.fireMode === "burst" && weapon.burst) {
    const { count, intervalMs } = weapon.burst;
    const minGapS = intervalMs / 1000;
    const cadenceS = (weapon.fireIntervalMs + (count - 1) * intervalMs) / 1000;
    return {
      minGapS,
      tailEveryShot: minGapS >= TAIL_EVERY_SHOT_MIN_GAP_S,
      runEndAfterS: cadenceS * RUN_END_CADENCE_FACTOR,
    };
  }
  const intervalMs = weapon.fireMode === "bolt"
    ? Math.max(weapon.rechamberMs ?? 0, weapon.fireIntervalMs)
    : weapon.fireIntervalMs;
  const cadenceS = intervalMs / 1000;
  const runEndAfterS = cadenceS * RUN_END_CADENCE_FACTOR;
  return {
    minGapS: cadenceS,
    tailEveryShot: cadenceS >= TAIL_EVERY_SHOT_MIN_GAP_S,
    runEndAfterS: weapon.fireMode === "semi" ? Math.max(SEMI_RUN_END_MIN_S, runEndAfterS) : runEndAfterS,
  };
}

/** A random entry, never the same one twice in a row. */
function pickNoRepeat(buffers: AudioBuffer[], previous: AudioBuffer | null): AudioBuffer {
  let pick = buffers[Math.floor(Math.random() * buffers.length)];
  for (let tries = 0; pick === previous && buffers.length > 1 && tries < 8; tries += 1) {
    pick = buffers[Math.floor(Math.random() * buffers.length)];
  }
  return pick;
}

const jitter = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;
const randomIn = (range: readonly [number, number]) => range[0] + Math.random() * (range[1] - range[0]);

/**
 * Loads and plays the per-gun sound sets. All sounds go through `output`
 * (connected to the gun volume bus by the AudioManager).
 */
export class GunSoundPlayer {
  private readonly output: GainNode;
  private readonly sets = new Map<WeaponId, GunSoundSet>();
  private readonly loading = new Map<WeaponId, Promise<GunSoundSet | null>>();
  private readonly timings = new Map<WeaponId, GunTiming>();

  private readonly shotVoices = new VoicePool(MAX_SHOT_VOICES, true);
  private readonly tailVoices = new VoicePool(MAX_TAIL_VOICES, true);
  private readonly actionVoices = new VoicePool(1, true);
  private readonly cylinderVoices = new VoicePool(MAX_CYLINDER_VOICES, false);
  private readonly casingVoices = new VoicePool(MAX_CASING_VOICES, false);
  private readonly linkVoices = new VoicePool(MAX_LINK_VOICES, false);
  private readonly endVoices = new VoicePool(MAX_END_VOICES, true);

  private lastCasing: AudioBuffer | null = null;
  private lastLink: AudioBuffer | null = null;
  private lastCylinder: AudioBuffer | null = null;

  // The current run of shots (no object per run: these are reset in place).
  private runGun: WeaponId | null = null;
  private runSet: GunSoundSet | null = null;
  private runShots = 0;
  private runLastShotTime = 0;
  private runLastCasingTime = -1;
  private runEndAfterS = 0;
  private triggerHeld = false;

  constructor(private readonly context: AudioContext, destination: AudioNode) {
    this.output = context.createGain();
    this.output.gain.value = GUN_SET_GAIN;
    this.output.connect(destination);
  }

  has(id: WeaponId | null): boolean {
    return id !== null && this.sets.has(id);
  }

  /** Loads a gun's set once; later calls share the same request. */
  preload(id: WeaponId): Promise<GunSoundSet | null> {
    const ready = this.sets.get(id);
    if (ready) return Promise.resolve(ready);
    const pending = this.loading.get(id);
    if (pending) return pending;
    const request = loadGunSoundSet(this.context, id)
      .catch((error: unknown) => {
        console.warn(`[Audio] Could not load the ${id} sounds`, error);
        return null;
      })
      .then((set) => {
        if (set) this.sets.set(id, set);
        else this.loading.delete(id);
        return set;
      });
    this.loading.set(id, request);
    return request;
  }

  /** Plays one trigger shot of `id`. Returns false when its set is not loaded yet. */
  playShot(id: WeaponId): boolean {
    const set = this.sets.get(id);
    if (!set) return false;
    const timing = this.timing(id);
    const now = this.context.currentTime;

    let time = now;
    const sameRun = this.runGun === id &&
      (this.triggerHeld || now - this.runLastShotTime <= this.runEndAfterS);
    if (!sameRun) {
      this.endRun(false);
    } else if (time - this.runLastShotTime < timing.minGapS * 0.5) {
      // Several shots in one frame (a long frame at a high fire rate): keep their spacing.
      time = this.runLastShotTime + timing.minGapS;
    }
    if (!sameRun) {
      this.runGun = id;
      this.runSet = set;
      this.runShots = 0;
      this.runLastCasingTime = -1;
      this.runEndAfterS = timing.runEndAfterS;
    }
    this.runShots += 1;
    this.runLastShotTime = time;

    // Shot, with a little pitch variation.
    const shot = set.shots[Math.floor(Math.random() * set.shots.length)];
    this.play(this.shotVoices, shot, time, jitter(PITCH_JITTER), 1, true);

    // Tail: every shot on slow guns; otherwise each shot's tail is cut by the
    // next shot of the run, so only the last one rings out.
    if (set.tail) {
      if (!timing.tailEveryShot && sameRun) {
        const previous = this.tailVoices.latestSounding(time);
        if (previous >= 0) this.tailVoices.cut(previous, time, true);
      }
      this.play(this.tailVoices, set.tail, time + set.tailDelayS, 1, 1, true);
    }

    // The bolt or pump of the previous shot gives way to this one.
    const previousAction = this.actionVoices.latestSounding(time);
    if (previousAction >= 0) this.actionVoices.cut(previousAction, time, true);
    if (set.bolt) {
      this.play(this.actionVoices, set.bolt, time + BOLT_AFTER_SHOT_S, 1, 1, true);
    } else if (set.pump) {
      this.play(this.actionVoices, set.pump, time + PUMP_AFTER_SHOT_S, 1, 1, true);
    }
    if (set.cylinder.length > 0) {
      this.lastCylinder = pickNoRepeat(set.cylinder, this.lastCylinder);
      this.play(this.cylinderVoices, this.lastCylinder, time + CYLINDER_AFTER_SHOT_S, jitter(PITCH_JITTER), 1, false);
    }

    // One casing per shot, at a random point in casingDelayMs (on bolt guns it
    // already includes the bolt opening).
    if (set.casings.length > 0) {
      const casingTime = time + randomIn(set.casingDelayS);
      this.lastCasing = pickNoRepeat(set.casings, this.lastCasing);
      this.play(this.casingVoices, this.lastCasing, casingTime, jitter(CASING_PITCH_JITTER), casingLevel(), false);
      this.runLastCasingTime = Math.max(this.runLastCasingTime, casingTime);
    }
    // One belt link per shot, just after the casing timing.
    if (set.links.length > 0) {
      const linkTime = time + randomIn(set.casingDelayS) + randomIn(LINK_EXTRA_DELAY_S);
      this.lastLink = pickNoRepeat(set.links, this.lastLink);
      this.play(this.linkVoices, this.lastLink, linkTime, jitter(CASING_PITCH_JITTER), casingLevel(), false);
    }
    return true;
  }

  /**
   * Call every frame, before the frame's shots: ends the run once the trigger
   * is up and the gun has been quiet long enough. Allocation-free.
   */
  update(triggerHeld: boolean) {
    this.triggerHeld = triggerHeld;
    if (
      !triggerHeld &&
      this.runGun !== null &&
      this.context.currentTime - this.runLastShotTime > this.runEndAfterS
    ) {
      this.endRun(false);
    }
  }

  /**
   * Ends the current run now (weapon switch, reload): plays its hiss and
   * cascade, timed from the last shot. `cutAction` also fades a bolt or pump
   * that is still sounding.
   */
  endRun(cutAction: boolean) {
    if (cutAction) {
      const action = this.actionVoices.latestSounding(this.context.currentTime);
      if (action >= 0) this.actionVoices.cut(action, this.context.currentTime, true);
    }
    const set = this.runSet;
    const shots = this.runShots;
    const last = this.runLastShotTime;
    const lastCasing = this.runLastCasingTime;
    this.runGun = null;
    this.runSet = null;
    this.runShots = 0;
    this.runLastCasingTime = -1;
    if (!set || shots === 0) return;

    if (shots >= set.hissLongShots) {
      if (set.casingCascade) {
        const casingTime = lastCasing >= 0 ? lastCasing : last + set.casingDelayS[1];
        this.play(this.endVoices, set.casingCascade, casingTime + CASCADE_AFTER_LAST_CASING_S, 1, 1, true);
      }
      // A long run without the long file still gets the short one.
      const hiss = set.hissLong ?? set.hissShort;
      if (hiss) this.play(this.endVoices, hiss, last + HISS_AFTER_LAST_SHOT_S, 1, 1, true);
    } else if (shots >= set.hissMinShots && set.hissShort) {
      this.play(this.endVoices, set.hissShort, last + HISS_AFTER_LAST_SHOT_S, 1, 1, true);
    }
  }

  stopAll() {
    this.runGun = null;
    this.runSet = null;
    this.runShots = 0;
    this.shotVoices.stopAll();
    this.tailVoices.stopAll();
    this.actionVoices.stopAll();
    this.cylinderVoices.stopAll();
    this.casingVoices.stopAll();
    this.linkVoices.stopAll();
    this.endVoices.stopAll();
  }

  private timing(id: WeaponId): GunTiming {
    let timing = this.timings.get(id);
    if (!timing) {
      timing = resolveTiming(getWeapon(id));
      this.timings.set(id, timing);
    }
    return timing;
  }

  private play(
    pool: VoicePool,
    buffer: AudioBuffer,
    time: number,
    rate: number,
    level: number,
    ownGain: boolean,
  ) {
    const context = this.context;
    const start = Math.max(time, context.currentTime);
    const index = pool.claim(start);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    let gain: GainNode | null = null;
    if (ownGain || level !== 1) {
      gain = context.createGain();
      gain.gain.value = level;
      source.connect(gain).connect(this.output);
    } else {
      source.connect(this.output);
    }
    source.start(start);
    pool.set(index, source, gain, level, start, start + buffer.duration / rate);
  }
}

/** Casings and links land at a random level within the top 3 dB. */
function casingLevel() {
  return 10 ** ((Math.random() * CASING_MIN_GAIN_DB) / 20);
}
