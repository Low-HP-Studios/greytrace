/** This long after the last button sound the context rests: awake it would cost a little for as long as he plays. */
const REST_AFTER_MS = 5000;

type Out = { context: AudioContext; master: GainNode; ui: GainNode };

/**
 * The sounds of buttons, with an audio context of their own: they are heard
 * while the range and its sounds stand still.
 */
export class MenuSounds {
  private out: Out | null = null;
  private volumes = { master: 1, ui: 1 };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private resting = false;

  constructor(private readonly createContext: () => AudioContext | null) {}

  setVolumes(master: number, ui: number): void {
    this.volumes = { master, ui };
    if (!this.out) return;
    this.out.master.gain.value = master;
    this.out.ui.gain.value = ui;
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
    ui.connect(master).connect(context.destination);
    master.gain.value = this.volumes.master;
    ui.gain.value = this.volumes.ui;
    return { context, master, ui };
  }
}
