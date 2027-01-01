/** This long after the last button sound the context rests: awake it would cost a little for as long as he plays. */
const REST_AFTER_MS = 5000;

/** What a sound of play that is tried in the menu is as loud as. */
export type PreviewBus = 'gun' | 'hit';
type Out = { context: AudioContext; master: GainNode; ui: GainNode } & Record<PreviewBus, GainNode>;

/**
 * The sounds of buttons, and of play that are tried in the menu, with an audio context of their own: they are
 * heard while the range and its sounds stand still.
 */
export class MenuSounds {
  private out: Out | null = null;
  private volumes = { master: 1, ui: 1, gun: 1, hit: 1 };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private resting = false;

  constructor(private readonly createContext: () => AudioContext | null) {}

  setVolumes(master: number, ui: number, gun: number, hit: number): void {
    this.volumes = { master, ui, gun, hit };
    if (this.out) this.applyVolumes(this.out);
  }

  private applyVolumes(out: Out): void {
    for (const bus of ['master', 'ui', 'gun', 'hit'] as const) out[bus].gain.value = this.volumes[bus];
  }

  play(buffer: AudioBuffer, level: number, rate: number): void {
    this.run(({ context, ui }) => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const gain = context.createGain();
      gain.gain.value = level;
      source.connect(gain).connect(ui);
      source.start();
    });
  }

  /** A sound of play, as loud as it is there whatever the volume of the buttons. */
  preview(bus: PreviewBus, sound: (context: AudioContext, output: AudioNode) => void): void {
    this.run((out) => sound(out.context, out[bus]));
  }

  private run(sound: (out: Out) => void): void {
    const out = this.out ??= this.create();
    if (!out) return;
    clearTimeout(this.timer);
    const { context } = out;
    const start = () => {
      if (context.state === 'running') sound(out);
    };
    // Told to rest, it still says "running" for a moment.
    if (context.state === 'running' && !this.resting) start();
    else void context.resume().then(start, () => undefined);
    this.resting = false;
    this.timer = setTimeout(() => {
      this.resting = true;
      void context.suspend().catch(() => undefined);
    }, REST_AFTER_MS);
  }

  dispose(): void {
    clearTimeout(this.timer);
    void this.out?.context.close();
    this.out = null;
  }

  private create() {
    const context = this.createContext();
    if (!context) return null;
    const master = context.createGain();
    const ui = context.createGain();
    const gun = context.createGain();
    const hit = context.createGain();
    for (const bus of [ui, gun, hit]) bus.connect(master);
    master.connect(context.destination);
    const out = { context, master, ui, gun, hit };
    this.applyVolumes(out);
    return out;
  }
}
