import { loadAudioBuffer } from "../src/game/AssetLoader";
import type { WeaponDefinition } from "../src/game/weapons/catalog";

export type SoundSet = {
  shots: AudioBuffer[];
  tail: AudioBuffer | null;
  farShot: AudioBuffer | null;
  farTail: AudioBuffer | null;
  /** Tail start relative to the last shot (info.json `tailDelayMs`, default 0). */
  tailDelayMs: number;
  /** Play the close shot when there is no far version (the game reference). */
  farFallsBackToClose: boolean;
  /** Bolt being worked after each shot (bolt guns); casings then follow the bolt. */
  bolt: AudioBuffer | null;
  /** Pump being racked after each shot (pump shotguns). */
  pump: AudioBuffer | null;
  /** Revolver cylinder turning after each shot. */
  cylinder: AudioBuffer[];
  /** Casings and barrel hiss (info.json `extras`); null when the option has none. */
  extras: SoundExtras | null;
};

export type SoundExtras = {
  casings: AudioBuffer[];
  /** Belt-link clinks (belt-fed guns): one per shot, just after the casing timing. */
  links: AudioBuffer[];
  /** Many casings settling, after a long burst. */
  casingCascade: AudioBuffer | null;
  /** Each casing lands this long after its shot, random within [min, max]; on a bolt gun the range already includes the bolt opening. */
  casingDelayMs: [number, number];
  hissShort: AudioBuffer | null;
  hissLong: AudioBuffer | null;
  /** Bursts of at least this many shots end with the short hiss... */
  hissMinShots: number;
  /** ...and of at least this many with the long hiss and the cascade. */
  hissLongShots: number;
};

/** Shot start times of one burst, in milliseconds from the first shot. */
export type ShotPattern = number[];

const PITCH_JITTER = 0.03;
const SCHEDULE_AHEAD_S = 0.12;
const SCHEDULER_TICK_MS = 25;
/** Silence between repeats, counted from the last shot. */
const LOOP_GAP_S = 1.5;
const START_DELAY_S = 0.03;
const FALLBACK_INTERVAL_MS = 150;
const CASING_PITCH_JITTER = 0.04;
const CASING_MIN_GAIN_DB = -3;
const MAX_CASING_VOICES = 4;
/** A link lands this long after the casing timing: random within [min, max]. */
const LINK_EXTRA_DELAY_S: [number, number] = [0.01, 0.04];
const CASCADE_AFTER_LAST_CASING_S = 0.09;
const HISS_AFTER_LAST_SHOT_S = 0.12;
const BOLT_AFTER_SHOT_S = 0.12;
const PUMP_AFTER_SHOT_S = 0.25;
/** A bolt or pump still sounding when the next shot fires fades out over this. */
const ACTION_CUT_FADE_S = 0.02;
// Late enough that the click is heard after the shot body (0.3-0.45 s), not under it.
const CYLINDER_AFTER_SHOT_S = 0.27;
/** Guns this slow (revolver, bolt) let each shot's echo ring out, not just the last. */
const TAIL_EVERY_SHOT_MIN_GAP_MS = 400;

/** Shot timing of `shots` rounds fired as fast as the gun allows. */
export function buildShotPattern(
  weapon: WeaponDefinition | null,
  shots: number,
): ShotPattern {
  const pattern: ShotPattern = [];
  if (!weapon) {
    for (let i = 0; i < shots; i += 1) pattern.push(i * FALLBACK_INTERVAL_MS);
    return pattern;
  }
  if (weapon.fireMode === "burst" && weapon.burst) {
    const { count, intervalMs } = weapon.burst;
    const burstPeriod = weapon.fireIntervalMs + (count - 1) * intervalMs;
    for (let i = 0; i < shots; i += 1) {
      pattern.push(Math.floor(i / count) * burstPeriod + (i % count) * intervalMs);
    }
    return pattern;
  }
  const interval = weapon.fireMode === "bolt"
    ? Math.max(weapon.rechamberMs ?? 0, weapon.fireIntervalMs)
    : weapon.fireIntervalMs;
  for (let i = 0; i < shots; i += 1) pattern.push(i * interval);
  return pattern;
}

/** Shots per trigger pull: a whole burst on a burst gun, else one. */
export function shotsPerPull(weapon: WeaponDefinition | null): number {
  return weapon?.fireMode === "burst" && weapon.burst ? weapon.burst.count : 1;
}

/** How many shots fit in `durationMs` of holding (or tapping) the trigger; whole bursts on a burst gun. */
export function shotsWithin(weapon: WeaponDefinition | null, durationMs: number): number {
  const magazine = weapon?.magazine ?? 30;
  const pattern = buildShotPattern(weapon, magazine);
  const count = pattern.filter((time) => time <= durationMs).length;
  const perPull = shotsPerPull(weapon);
  return Math.max(perPull, Math.floor(count / perPull) * perPull);
}

type Run = {
  pattern: ShotPattern;
  loop: boolean;
  /** Context time of the current burst's first shot. */
  startTime: number;
  nextShot: number;
  /** Start of the burst's latest casing, for the cascade that follows it. */
  lastCasingTime: number | null;
};

/** A random entry, never the same one twice in a row. */
function pickNoRepeat(buffers: AudioBuffer[], previous: AudioBuffer | null): AudioBuffer {
  const choices = buffers.length > 1 ? buffers.filter((buffer) => buffer !== previous) : buffers;
  return choices[Math.floor(Math.random() * choices.length)];
}

type CasingVoice = { source: AudioBufferSourceNode; end: number };

/**
 * Plays shot patterns with Web Audio. Shots are scheduled just ahead of time
 * from whichever option is active at that moment, so switching the option
 * while a loop repeats is heard on the very next shot.
 */
export class ReviewAudio {
  readonly context: AudioContext;
  private readonly master: GainNode;
  private readonly sets = new Map<string, SoundSet>();
  private readonly live = new Set<AudioBufferSourceNode>();
  private run: Run | null = null;
  private timer: number | null = null;
  private endTimer: number | null = null;
  activeOption: string | null = null;
  far = false;
  /** Casings and barrel hiss, for options that have them (never in far mode). */
  extrasEnabled = true;
  private casingVoices: CasingVoice[] = [];
  private linkVoices: CasingVoice[] = [];
  private lastCasing: AudioBuffer | null = null;
  private lastLink: AudioBuffer | null = null;
  private lastCylinder: AudioBuffer | null = null;
  /** The bolt or pump of the previous shot: the gun cannot fire while it is still moving. */
  private actionVoice: GainNode | null = null;
  onPlayingChange: ((playing: boolean) => void) | null = null;

  constructor() {
    this.context = new AudioContext();
    this.master = this.context.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(this.context.destination);
  }

  loadBuffer(url: string): Promise<AudioBuffer | null> {
    return loadAudioBuffer(this.context, url);
  }

  setSoundSet(option: string, set: SoundSet | null) {
    if (set) this.sets.set(option, set);
    else this.sets.delete(option);
  }

  setVolume(volume: number) {
    this.master.gain.setTargetAtTime(volume, this.context.currentTime, 0.015);
  }

  play(pattern: ShotPattern, loop: boolean) {
    if (pattern.length === 0) return;
    this.clearRun();
    void this.context.resume();
    this.run = {
      pattern,
      loop,
      startTime: this.context.currentTime + START_DELAY_S,
      nextShot: 0,
      lastCasingTime: null,
    };
    this.onPlayingChange?.(true);
    this.timer = window.setInterval(() => this.schedule(), SCHEDULER_TICK_MS);
    this.schedule();
  }

  /** Applies to the running pattern too: it repeats, or ends after this burst. */
  setLoop(loop: boolean) {
    if (this.run) this.run.loop = loop;
  }

  /** Stops the pattern; `cut` also silences what is still ringing. */
  stop(cut = true) {
    this.clearRun();
    if (cut) {
      for (const source of this.live) {
        try {
          source.stop();
        } catch {
          // Already stopped.
        }
      }
      this.live.clear();
      this.casingVoices = [];
      this.linkVoices = [];
      this.actionVoice = null;
    }
    this.onPlayingChange?.(false);
  }

  dispose() {
    this.onPlayingChange = null;
    this.stop();
    void this.context.close();
  }

  private clearRun() {
    this.run = null;
    if (this.timer !== null) window.clearInterval(this.timer);
    if (this.endTimer !== null) window.clearTimeout(this.endTimer);
    this.timer = null;
    this.endTimer = null;
  }

  private schedule() {
    const run = this.run;
    if (!run) return;
    const horizon = this.context.currentTime + SCHEDULE_AHEAD_S;
    for (;;) {
      const time = run.startTime + run.pattern[run.nextShot] / 1000;
      if (time > horizon) return;
      const last = run.nextShot === run.pattern.length - 1;
      this.fire(run, time, last);
      if (!last) {
        run.nextShot += 1;
        continue;
      }
      if (run.loop) {
        run.startTime = time + LOOP_GAP_S;
        run.nextShot = 0;
        run.lastCasingTime = null;
        continue;
      }
      // Let the UI show "playing" until the last shot has actually sounded.
      const remainingMs = Math.max(0, time - this.context.currentTime) * 1000 + 250;
      this.clearRun();
      this.endTimer = window.setTimeout(() => {
        this.endTimer = null;
        this.onPlayingChange?.(false);
      }, remainingMs);
      return;
    }
  }

  private fire(run: Run, time: number, last: boolean) {
    const set = this.activeOption ? this.sets.get(this.activeOption) : undefined;
    if (!set) return;
    const useFar = this.far && !(set.farFallsBackToClose && !set.farShot);
    const shot = useFar
      ? set.farShot
      : set.shots[Math.floor(Math.random() * set.shots.length)] ?? null;
    if (shot) {
      this.start(shot, time, 1 + (Math.random() * 2 - 1) * PITCH_JITTER);
    }
    const tail = useFar ? set.farTail : set.tail;
    const gapMs = run.pattern.length > 1 ? run.pattern[1] - run.pattern[0] : 0;
    const tailEveryShot = gapMs >= TAIL_EVERY_SHOT_MIN_GAP_MS;
    if ((last || tailEveryShot) && tail) {
      this.start(tail, time + set.tailDelayMs / 1000, 1);
    }

    // The gun's own mechanics, casings and hiss would not carry to the far listener.
    if (this.far || !shot) return;
    // On a fast bolt gun (Pike: 620 ms) a long bolt sample would run into the
    // next shot, so that shot fades out whatever is left of it.
    if (this.actionVoice) {
      const gain = this.actionVoice.gain;
      gain.setValueAtTime(1, Math.max(this.context.currentTime, time - ACTION_CUT_FADE_S));
      gain.linearRampToValueAtTime(0, Math.max(this.context.currentTime, time));
      this.actionVoice = null;
    }
    const action = set.bolt ?? set.pump;
    if (action) {
      const level = this.context.createGain();
      level.connect(this.master);
      this.start(action, time + (set.bolt ? BOLT_AFTER_SHOT_S : PUMP_AFTER_SHOT_S), 1, level);
      this.actionVoice = level;
    }
    if (set.cylinder.length > 0) {
      this.lastCylinder = pickNoRepeat(set.cylinder, this.lastCylinder);
      this.start(this.lastCylinder, time + CYLINDER_AFTER_SHOT_S, 1 + (Math.random() * 2 - 1) * PITCH_JITTER);
    }

    const extras = set.extras;
    if (!extras || !this.extrasEnabled) return;
    const [minDelay, maxDelay] = extras.casingDelayMs;
    if (extras.casings.length > 0) {
      // Measured from the shot. On a bolt gun the sound set's casingDelayMs
      // already includes the bolt opening, so it is not added again here.
      const casingTime = time + (minDelay + Math.random() * (maxDelay - minDelay)) / 1000;
      this.lastCasing = pickNoRepeat(extras.casings, this.lastCasing);
      this.casingVoices = this.startCasing(this.lastCasing, casingTime, this.casingVoices);
      run.lastCasingTime = Math.max(run.lastCasingTime ?? 0, casingTime);
    }
    if (extras.links.length > 0) {
      const [minExtra, maxExtra] = LINK_EXTRA_DELAY_S;
      const linkTime = time + (minDelay + Math.random() * (maxDelay - minDelay)) / 1000 +
        minExtra + Math.random() * (maxExtra - minExtra);
      this.lastLink = pickNoRepeat(extras.links, this.lastLink);
      this.linkVoices = this.startCasing(this.lastLink, linkTime, this.linkVoices);
    }
    if (!last) return;
    const shots = run.pattern.length;
    if (shots >= extras.hissLongShots) {
      if (extras.casingCascade) {
        const lastCasing = run.lastCasingTime ?? time + maxDelay / 1000;
        this.start(extras.casingCascade, lastCasing + CASCADE_AFTER_LAST_CASING_S, 1);
      }
      // A long burst without the long file still gets the short one.
      const hiss = extras.hissLong ?? extras.hissShort;
      if (hiss) this.start(hiss, time + HISS_AFTER_LAST_SHOT_S, 1);
    } else if (shots >= extras.hissMinShots && extras.hissShort) {
      this.start(extras.hissShort, time + HISS_AFTER_LAST_SHOT_S, 1);
    }
  }

  /** Starts a casing or link in its own voice pool and returns the pool. */
  private startCasing(buffer: AudioBuffer, time: number, pool: CasingVoice[]): CasingVoice[] {
    // Long sprays would smear: the oldest voice gives way to the newest.
    const voices = pool.filter((voice) => voice.end > time);
    while (voices.length >= MAX_CASING_VOICES) {
      const oldest = voices.shift();
      try {
        oldest?.source.stop(time);
      } catch {
        // Already stopped.
      }
    }

    const rate = 1 + (Math.random() * 2 - 1) * CASING_PITCH_JITTER;
    const gain = 10 ** ((Math.random() * CASING_MIN_GAIN_DB) / 20);
    const source = this.start(buffer, time, rate, gain);
    voices.push({ source, end: time + buffer.duration / rate });
    return voices;
  }

  private start(buffer: AudioBuffer, time: number, rate: number, gain: number | GainNode = 1) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    if (gain === 1) {
      source.connect(this.master);
    } else if (typeof gain !== "number") {
      source.connect(gain);
    } else {
      const level = this.context.createGain();
      level.gain.value = gain;
      source.connect(level).connect(this.master);
    }
    source.onended = () => this.live.delete(source);
    this.live.add(source);
    source.start(Math.max(time, this.context.currentTime));
    return source;
  }
}
